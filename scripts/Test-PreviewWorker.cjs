/** Run real worker processes against a disposable schema in the existing Preview
 * database. Credentials must be provided through the process environment. */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { copyFileSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomBytes } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { Queue, QueueEvents } = require('bullmq');
const { databaseCa, prismaConnectionOptions } = require('../packages/database.cjs');
const { redisConnectionOptions } = require('../packages/redis.cjs');
const { fixtureConfiguration, sendTestJob, fixtureRepository } = require('../apps/worker/test-producer');

const root = join(__dirname, '..');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const invoke = (command, args, env = process.env) => execFileSync(command, args, {
  cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024,
}).trim();
const docker = (...args) => invoke('docker', args);

async function until(action, timeout = 120_000) {
  const deadline = Date.now() + timeout;
  do { const value = await action(); if (value) return value; await pause(1000); } while (Date.now() < deadline);
  throw new Error('Timed out waiting for fixture state.');
}

const APPROVED_PREVIEW_PROJECT_REF = 'sltupmsjnrfiodpnmnlw';
const FORBIDDEN_ROLES = new Set([
  'postgres', 'cs_preview', 'public', 'anon', 'authenticated', 'service_role',
  'authenticator', 'supabase_admin', 'supabase_auth_admin', 'supabase_storage_admin',
]);

function validateHostedTarget(env = process.env) {
  let url;
  try { url = new URL(env.DATABASE_URL); } catch { throw new Error('DATABASE_URL must be a valid PostgreSQL URI.'); }
  const schema = url.searchParams.get('schema');
  const username = decodeURIComponent(url.username || '');
  const host = (url.hostname || '').toLowerCase();
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must use postgres:// or postgresql://.');
  }
  if (url.searchParams.getAll('schema').length !== 1 || !schema || FORBIDDEN_ROLES.has(schema.toLowerCase())) {
    throw new Error('Target schema must be a single explicit disposable cs_probe_<8-hex> schema.');
  }
  if (!/^cs_probe_[a-f0-9]{8}$/.test(schema)) {
    throw new Error('Target schema must match ^cs_probe_[a-f0-9]{8}$.');
  }
  if (env.CLOUDSCALE_ALLOW_PRODUCTION_DB === '1' || /(^|[.-])(prod|production)([.-]|$)/i.test(host)) {
    throw new Error('Production database targets are forbidden for this acceptance runner.');
  }
  if (env.CLOUDSCALE_CONFIRMED_PREVIEW_PROJECT !== APPROVED_PREVIEW_PROJECT_REF) {
    throw new Error(`Set CLOUDSCALE_CONFIRMED_PREVIEW_PROJECT=${APPROVED_PREVIEW_PROJECT_REF} after verifying the target is the isolated Preview project.`);
  }
  if (!host.endsWith('.pooler.supabase.com') || url.port !== '5432' || username !== `${schema}.${APPROVED_PREVIEW_PROJECT_REF}`) {
    throw new Error('This test requires the dedicated disposable schema on the designated Preview project session pooler (port 5432).');
  }
  const ca = databaseCa(env);
  const redis = redisConnectionOptions(env);
  if (!ca || !redis.tls || !redis.password || redis.username === 'default_ro' || !redis.host.endsWith('.upstash.io')) {
    throw new Error('Strict Preview TLS and Upstash read-write credentials are required.');
  }
  return { url, schema, ca, redis };
}

function buildDisposableAlterRoleSql(schema, validUntilDate = new Date(Date.now() + 30 * 60_000), passwordLiteral) {
  if (!/^cs_probe_[a-f0-9]{8}$/.test(schema || '') || FORBIDDEN_ROLES.has(String(schema || '').toLowerCase())) {
    throw new Error('Refusing to generate ALTER ROLE SQL for a non-disposable role.');
  }
  if (!(validUntilDate instanceof Date) || Number.isNaN(validUntilDate.getTime())) {
    throw new Error('validUntilDate must be a valid Date.');
  }
  if (typeof passwordLiteral !== 'string' || !/^[a-f0-9]{48}$/.test(passwordLiteral)) {
    throw new Error('Disposable role password must be a 48-character lowercase hex CSPRNG value.');
  }
  // PostgreSQL VALID UNTIL requires a constant string literal, not a volatile expression like now() + interval.
  const isoUtc = validUntilDate.toISOString().replace(/\.\d{3}Z$/, 'Z');
  return `ALTER ROLE ${schema} WITH LOGIN PASSWORD '${passwordLiteral}' VALID UNTIL '${isoUtc}';`;
}

async function assertRoleIsolation(prisma, schema) {
  const [identity] = await prisma.$queryRaw`SELECT current_schema() AS schema, current_user AS role`;
  assert.equal(identity.schema, schema, 'Connected schema does not match disposable schema');
  assert.equal(identity.role, schema, 'Connected role does not match disposable role');
  const [flags] = await prisma.$queryRaw`
    SELECT rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolbypassrls
    FROM pg_roles WHERE rolname = current_user
  `;
  assert.ok(flags, 'Connected role record missing');
  assert.equal(flags.rolsuper, false, 'Disposable role must not be superuser');
  assert.equal(flags.rolinherit, false, 'Disposable role must not inherit privileges');
  assert.equal(flags.rolcreaterole, false, 'Disposable role must not create roles');
  assert.equal(flags.rolcreatedb, false, 'Disposable role must not create databases');
  assert.equal(flags.rolbypassrls, false, 'Disposable role must not bypass RLS');
  assert.equal(flags.rolcanlogin, true, 'Disposable role must allow login');
  const [memberships] = await prisma.$queryRaw`
    SELECT count(*)::int AS count
    FROM pg_auth_members m
    JOIN pg_roles u ON u.oid = m.member
    WHERE u.rolname = current_user
  `;
  assert.equal(memberships.count, 0, 'Disposable role must have zero role memberships');
  const [csPreview] = await prisma.$queryRaw`
    SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname = 'cs_preview') AS present
  `;
  if (csPreview.present) {
    const [priv] = await prisma.$queryRaw`
      SELECT has_schema_privilege(current_user, 'cs_preview', 'USAGE') AS can_usage,
             has_schema_privilege(current_user, 'cs_preview', 'CREATE') AS can_create
    `;
    assert.equal(priv.can_usage, false, 'Disposable role must not access cs_preview');
    assert.equal(priv.can_create, false, 'Disposable role must not create in cs_preview');
  }
  const [pubPriv] = await prisma.$queryRaw`
    SELECT has_schema_privilege(current_user, 'public', 'CREATE') AS can_create
  `;
  assert.equal(pubPriv.can_create, false, 'Disposable role must not create in public');
  const [tables] = await prisma.$queryRaw`SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema = current_schema()`;
  assert.equal(tables.count, 0, 'Fixture schema must start empty');
}

async function main() {
  const { schema, ca, redis } = validateHostedTarget(process.env);
  const suffix = schema.slice('cs_probe_'.length);
  const run = `cs-test-${suffix}`;
  const image = `${run}-worker`;
  const network = `${run}-workloads`;
  const env = { ...process.env, CLOUDSCALE_TEST_RUN: run, CLOUDSCALE_QUEUE_PREFIX: run, CLOUDSCALE_PUBLIC_EXECUTION: '0' };
  fixtureConfiguration(env);
  const dir = mkdtempSync(join(tmpdir(), 'cloudscale-hosted-worker-'));
  // The migration process and native client both receive the same strict URL.
  const options = prismaConnectionOptions(env);
  const prisma = new PrismaClient(options);
  const connection = { ...redis, maxRetriesPerRequest: 1, connectTimeout: 5000, retryStrategy: () => null };
  const queue = new Queue('deployment-queue', { prefix: run, connection });
  const lifecycle = new Queue('lifecycle-queue', { prefix: run, connection });
  const events = new QueueEvents('lifecycle-queue', { prefix: run, connection: { ...connection, maxRetriesPerRequest: null } });
  for (const instance of [queue, lifecycle, events]) instance.on('error', () => {});
  const workerName = `${run}-worker`;
  let networkCreated = false, workerCreated = false, imageCreated = false;
  let queueOwned = false;
  const fixtureIds = [];
  try {
    await assertRoleIsolation(prisma, schema);
    invoke(process.execPath, [join(root, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--schema', 'apps/web/prisma/schema.prisma'], { ...env, DATABASE_URL: options.datasourceUrl });
    const [migrations] = await prisma.$queryRaw`SELECT count(*)::int AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
    assert.equal(migrations.count, 15);
    console.log('PASS isolated hosted target, strict TLS, 15 canonical migrations');
    assert.equal(await queue.getJobCountByTypes('waiting', 'active', 'completed', 'failed', 'delayed'), 0);
    assert.equal(await lifecycle.getJobCountByTypes('waiting', 'active', 'completed', 'failed', 'delayed'), 0);
    queueOwned = true;
    for (const file of ['Dockerfile', 'server.cjs']) copyFileSync(join(__dirname, 'phase4-fixture', file), join(dir, file));
    invoke('git', ['-C', dir, 'init', '-b', 'main']);
    invoke('git', ['-C', dir, 'add', '--', 'Dockerfile', 'server.cjs']);
    invoke('git', ['-C', dir, '-c', 'user.name=CloudScale Fixture', '-c', 'user.email=fixture@example.test', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=.git/disabled-hooks', 'commit', '-m', 'Trusted bundled fixture']);
    docker('build', '-f', 'apps/worker/Dockerfile', '-t', image, '.');
    imageCreated = true;
    docker('network', 'create', '--label', `cloudscale.testRun=${run}`, network);
    networkCreated = true;
    const workerEnv = { ...env, DATABASE_SSL_CA: ca, ENV_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
      CLOUDSCALE_WORKLOAD_NETWORK: network, CLOUDSCALE_EXECUTION_MODE: 'trusted-local', CLOUDSCALE_WORKER_READINESS: '1',
      CLOUDSCALE_REDIS_AUTH_REQUIRED: '1', CLOUDSCALE_ALLOW_FILE_GIT_FIXTURE: '1', GIT_CONFIG_COUNT: '3',
      GIT_CONFIG_KEY_0: 'url.file:///fixtures/repository.insteadOf', GIT_CONFIG_VALUE_0: fixtureRepository,
      GIT_CONFIG_KEY_1: 'protocol.file.allow', GIT_CONFIG_VALUE_1: 'always',
      GIT_CONFIG_KEY_2: 'safe.directory', GIT_CONFIG_VALUE_2: '/fixtures/repository' };
    const pass = ['DATABASE_URL', 'DATABASE_SSL_CA', 'ENV_ENCRYPTION_KEY', 'REDIS_URL', 'CLOUDSCALE_TEST_RUN', 'CLOUDSCALE_QUEUE_PREFIX',
      'CLOUDSCALE_PUBLIC_EXECUTION', 'CLOUDSCALE_WORKLOAD_NETWORK', 'CLOUDSCALE_EXECUTION_MODE', 'CLOUDSCALE_WORKER_READINESS',
      'CLOUDSCALE_REDIS_AUTH_REQUIRED', 'CLOUDSCALE_ALLOW_FILE_GIT_FIXTURE', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0',
      'GIT_CONFIG_KEY_1', 'GIT_CONFIG_VALUE_1', 'GIT_CONFIG_KEY_2', 'GIT_CONFIG_VALUE_2'];
    invoke('docker', ['run', '-d', '--name', workerName, '--network', network, '--group-add', '0',
      '-v', '/var/run/docker.sock:/var/run/docker.sock', '--mount', `type=bind,src=${dir},dst=/fixtures/repository,readonly`,
      ...pass.flatMap(key => ['-e', key]), image], workerEnv);
    workerCreated = true;
    const ready = () => until(() => { try { docker('exec', workerName, 'node', '-e', 'fetch("http://127.0.0.1:9464/ready").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'); return true; } catch { return false; } });
    await ready();
    await events.waitUntilReady();
    const deployment = await sendTestJob(prisma, queue, run);
    fixtureIds.push(deployment);
    async function running(fixture) {
      const row = await until(async () => {
        const data = await prisma.deployment.findUniqueOrThrow({ where: { id: fixture.deployment.id } });
        if (data.status === 'FAILED') throw new Error('Fixture deployment failed.');
        return data.status === 'RUNNING' && data.containerId ? data : null;
      });
      const response = await fetch(`http://127.0.0.1:${new URL(row.liveUrl).port}/health`, { signal: AbortSignal.timeout(5000) });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).status, 'healthy');
      await until(async () => (await (await queue.getJob(row.id))?.getState()) === 'completed');
      return row;
    }
    const row = await running(deployment);
    console.log('PASS project, queued deployment, BullMQ consumer, Docker build, running workload health');
    const stop = await lifecycle.add('stop', { action: 'stop', deploymentId: row.id, projectId: row.projectId, containerId: row.containerId }, { jobId: `stop-${row.id}-${row.containerId}` });
    assert.equal((await stop.waitUntilFinished(events, 35_000)).ok, true);
    assert.equal((await prisma.deployment.findUniqueOrThrow({ where: { id: row.id } })).status, 'STOPPED');
    const remove = await lifecycle.add('delete', { action: 'delete', deploymentId: row.id, projectId: row.projectId }, { jobId: `delete-${row.id}` });
    assert.equal((await remove.waitUntilFinished(events, 35_000)).ok, true);
    assert.equal(await prisma.deployment.count({ where: { id: row.id } }), 0);
    console.log('PASS actual lifecycle queue, QueueEvents, stop and delete');
    docker('stop', '--time', '25', workerName);
    const recovery = await sendTestJob(prisma, queue, run, false);
    fixtureIds.push(recovery);
    await prisma.deployment.update({ where: { id: recovery.deployment.id }, data: { createdAt: new Date(Date.now() - 20_000) } });
    assert.ok(!await queue.getJob(recovery.deployment.id));
    docker('start', workerName);
    await ready();
    const recovered = await running(recovery);
    console.log('PASS graceful shutdown, worker restart and database-to-queue recovery');
    const clean = await lifecycle.add('delete', { action: 'delete', deploymentId: recovered.id, projectId: recovered.projectId }, { jobId: `delete-${recovered.id}` });
    assert.equal((await clean.waitUntilFinished(events, 35_000)).ok, true);
    const cancel = await prisma.deployment.create({ data: { projectId: recovery.project.id, status: 'STOPPED', retirementReason: 'cancelled', completedAt: new Date() } });
    await until(async () => (await prisma.deployment.findUnique({ where: { id: cancel.id } }))?.resourcesRemovedAt);
    console.log('PASS cancelled deployment retired by real cleanup loop');
  } finally {
    const safeCleanup = (step, fn) => {
      try { return fn(); } catch (error) {
        console.warn('Preview worker cleanup warning:', step, error?.code || error?.name || 'error');
      }
    };
    const safeCleanupAsync = async (step, fn) => {
      try { return await fn(); } catch (error) {
        console.warn('Preview worker cleanup warning:', step, error?.code || error?.name || 'error');
      }
    };
    if (workerCreated) {
      safeCleanup('worker.stop', () => docker('stop', '--time', '25', workerName));
      safeCleanup('worker.rm', () => docker('rm', '-f', workerName));
    }
    // Only containers labeled by this test are eligible for cleanup.
    if (networkCreated) {
      const ids = safeCleanup('workload.list', () => docker('ps', '-aq', '--filter', `label=cloudscale.testRun=${run}`).split(/\s+/).filter(Boolean)) || [];
      for (const id of ids) safeCleanup('workload.rm', () => docker('rm', '-f', id));
      for (const fixture of fixtureIds) {
        const tag = `cloudscale/${fixture.project.id}:${fixture.deployment.id}`;
        safeCleanup('workload.image.rm', () => docker('image', 'rm', tag));
      }
      safeCleanup('network.rm', () => docker('network', 'rm', network));
    }
    if (imageCreated) safeCleanup('worker.image.rm', () => docker('image', 'rm', image));
    for (const fixture of fixtureIds) {
      await safeCleanupAsync('user.delete', () => prisma.user.deleteMany({ where: { id: fixture.user.id, email: fixture.user.email } }));
    }
    await safeCleanupAsync('events.close', () => events.close());
    for (const instance of [queue, lifecycle]) {
      if (queueOwned) await safeCleanupAsync('queue.obliterate', () => instance.obliterate({ force: true }));
      await safeCleanupAsync('queue.close', () => instance.close());
    }
    await safeCleanupAsync('prisma.disconnect', () => prisma.$disconnect());
    safeCleanup('tmp.rm', () => rmSync(dir, { recursive: true, force: true }));
  }
}

if (require.main === module) {
  main().catch(error => { console.error('Preview worker fixture failed:', error.code || error.name); process.exitCode = 1; });
}

module.exports = {
  APPROVED_PREVIEW_PROJECT_REF,
  FORBIDDEN_ROLES,
  validateHostedTarget,
  buildDisposableAlterRoleSql,
  assertRoleIsolation,
};
