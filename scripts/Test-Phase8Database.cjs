// Run from the monorepo after Prisma generate. No connection settings are inherited by the test database.
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { readFileSync, cpSync, mkdtempSync, rmSync, readdirSync, mkdirSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: wait } = require('node:timers/promises');

const root = resolve(__dirname, '..');
const web = join(root, 'apps/web');
const fixture = 'cs-p8-db-' + randomUUID().slice(0, 12);
const password = randomBytes(24).toString('hex');
const vectorSql = readFileSync(join(root, 'infra/copilot/enable-vector.sql'), 'utf8');
const vectorImage = readFileSync(join(root, 'infra/copilot/compose.vector.yml'), 'utf8').match(/image:\s*(\S+)/)[1];
const cli = join(root, 'node_modules/prisma/build/index.js');
const latest = '20261206090000_copilot';
const schema = lineage => join(root, 'apps', lineage, 'prisma', 'schema.prisma');
const env = { ...process.env, POSTGRES_PASSWORD: password, POSTGRES_USER: 'fixture', POSTGRES_DB: 'fixture' };
const docker = (...args) => execFileSync('docker', args, { env, encoding: 'utf8', timeout: 120000 }).trim();
function sql(name, db, input, shouldFail = false) {
  const result = spawnSync('docker', ['exec', '-i', name, 'psql', '-X', '-qAt', '-U', 'fixture', '-d', db, '-v', 'ON_ERROR_STOP=1'],
    { input, encoding: 'utf8', timeout: 30000 });
  if (result.error) throw result.error;
  if (shouldFail) {
    assert.match(result.stderr, /division by zero|extension "vector" is not available/);
    assert.notEqual(result.status, 0);
  } else assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

async function withDatabase(suffix, image, run) {
  const name = fixture + '-' + suffix;
  const id = docker('run', '-d', '--name', name, '--label', 'cloudscale.testRun=' + fixture,
    '--memory=512m', '--cpus=1', '--tmpfs', '/var/lib/postgresql/data:rw,size=350m',
    '-p', '127.0.0.1::5432', '-e', 'POSTGRES_PASSWORD', '-e', 'POSTGRES_USER', '-e', 'POSTGRES_DB', image);
  assert.match(id, /^[a-f0-9]{64}$/);
  try {
    let ready = false;
    for (let i = 0; i < 45 && !ready; i++) {
      await wait(600);
      ready = spawnSync('docker', ['exec', id, 'pg_isready', '-h', '127.0.0.1', '-U', 'fixture', '-d', 'fixture']).status === 0;
    }
    assert.ok(ready, 'Disposable PostgreSQL did not become ready.');
    const port = docker('port', id, '5432/tcp').match(/^127\.0\.0\.1:(\d+)$/)[1];
    const databaseUrl = db => 'postgresql://fixture:' + password + '@127.0.0.1:' + port + '/' + db;
    const deploy = (db, path) => execFileSync(process.execPath, [cli, 'migrate', 'deploy', '--schema', path], {
      env: { ...env, DATABASE_URL: databaseUrl(db) }, timeout: 60000, encoding: 'utf8',
    });
    await run(id, deploy, databaseUrl);
  } finally {
    assert.equal(docker('inspect', '--format', '{{index .Config.Labels "cloudscale.testRun"}}', id), fixture);
    docker('rm', '-f', id);
    console.log('Removed isolated ' + suffix + ' fixture.');
  }
}

async function main() {
  assert.equal(readFileSync(schema('web'), 'utf8').replaceAll('\r', ''), readFileSync(schema('worker'), 'utf8').replaceAll('\r', ''));
  await withDatabase('stock', 'postgres:16', async (id, deploy) => {
    deploy('fixture', schema('web'));
    sql(id, 'fixture', vectorSql, true);
    assert.equal(sql(id, 'fixture', 'SELECT count(*) FROM "CopilotMessage";'), '0');
    console.log('PASS fresh stock PostgreSQL 16 and optional extension failure isolation.');
  });
  await withDatabase('vector', vectorImage, async (id, deploy, databaseUrl) => {
    for (const lineage of ['web', 'worker']) {
      sql(id, 'fixture', 'CREATE DATABASE ' + lineage);
      const stage = mkdtempSync(join(tmpdir(), 'cs-p8-migrations-'));
      try {
        const source = join(root, 'apps', lineage, 'prisma');
        const migrations = join(stage, 'migrations');
        mkdirSync(migrations);
        cpSync(schema(lineage), join(stage, 'schema.prisma'));
        const entries = readdirSync(join(source, 'migrations'));
        const copy = entry => cpSync(join(source, 'migrations', entry), join(migrations, entry), { recursive: true });
        entries.filter(entry => entry < '20261121090000' || entry === 'migration_lock.toml').forEach(copy);
        deploy(lineage, join(stage, 'schema.prisma'));
        sql(id, lineage, `
          INSERT INTO "User" (id,email,"updatedAt") VALUES ('owner','fixture@example.test',now());
          INSERT INTO "Project" (id,name,"githubRepo",port,"userId") VALUES ('project','demo','https://github.com/test/demo',3001,'owner');
          INSERT INTO "Deployment" (id,"projectId",status,"updatedAt") VALUES ('deployment','project','FAILED',now());`);
        entries.filter(entry => entry >= '20261121090000' && entry < latest).forEach(copy);
        deploy(lineage, join(stage, 'schema.prisma'));
        const migration = readFileSync(join(source, 'migrations', latest, 'migration.sql'), 'utf8');
        sql(id, lineage, migration.replace(/COMMIT;\s*$/, 'SELECT 1/0; COMMIT;'), true);
        assert.equal(sql(id, lineage, `SELECT to_regclass('"CopilotConversation"') IS NULL;`), 't');
        deploy(lineage, schema(lineage));
        deploy(lineage, schema(lineage));
        assert.equal(sql(id, lineage, `SELECT d.status FROM "Deployment" d JOIN "Project" p ON p.id=d."projectId"
          JOIN "User" u ON u.id=p."userId" WHERE u.id='owner' AND d.id='deployment';`), 'FAILED');
        assert.equal(sql(id, lineage, `SELECT 'search_path=pg_catalog, public, pg_temp' = ANY(proconfig)
          FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname='public' AND p.proname='cloudscale_enqueue_deployment_notice';`), 't');
        const shadowCount = sql(id, lineage, `
          INSERT INTO "User" (id,email,"emailVerified","deploymentNotifications","updatedAt")
            VALUES ('notice-owner','notice@example.test',now(),true,now()),
                   ('disabled-owner','disabled@example.test',now(),true,now());
          UPDATE "User" SET "identityDisabledAt"=now() WHERE id='disabled-owner';
          INSERT INTO "Project" (id,name,"githubRepo",port,"userId")
            VALUES ('notice-proj','notice-demo','https://github.com/test/demo',3091,'notice-owner'),
                   ('disabled-proj','disabled-demo','https://github.com/test/demo',3092,'disabled-owner');
          INSERT INTO "Deployment" (id,"projectId",status,"updatedAt")
            VALUES ('notice-dep','notice-proj','BUILDING',now()),
                   ('disabled-dep','disabled-proj','BUILDING',now());
          CREATE TEMP TABLE "NotificationDelivery" ("id" text, "userId" text, "deploymentId" text, "projectName" text, "outcome" text);
          SET search_path = pg_catalog;
          UPDATE public."Deployment" SET status='FAILED' WHERE id IN ('notice-dep','disabled-dep');
          RESET search_path;
          SELECT count(*) FROM pg_temp."NotificationDelivery";`);
        assert.equal(shadowCount, '0');
        assert.equal(sql(id, lineage, `SELECT count(*) FROM "NotificationDelivery" WHERE "deploymentId"='notice-dep' AND outcome='FAILED';`), '1');
        assert.equal(sql(id, lineage, `SELECT count(*) FROM "NotificationDelivery" WHERE "deploymentId"='disabled-dep';`), '0');
        console.log('PASS ' + lineage + ' historical → Phase 7 → injected rollback → Phase 8, trigger search_path pin, retry and ownership preservation.');
      } finally {
        assert.ok(stage.startsWith(join(tmpdir(), 'cs-p8-migrations-')));
        rmSync(stage, { recursive: true, force: true });
      }
    }
    deploy('fixture', schema('web'));
    sql(id, 'fixture', vectorSql);
    sql(id, 'fixture', vectorSql);
    console.log('pgvector', sql(id, 'fixture', "SELECT extversion FROM pg_extension WHERE extname='vector'"));
    const config = join(web, 'integration/vitest.database.mts');
    const vitest = require.resolve('vitest/package.json', { paths: [web] });
    execFileSync(process.execPath, [resolve(vitest, '../vitest.mjs'), 'run', '--config', config], {
      cwd: web, stdio: 'inherit', timeout: 240000, env: {
        ...env, DATABASE_URL: databaseUrl('fixture'), CLOUDSCALE_COPILOT_ENABLED: '1',
        CLOUDSCALE_TEST_DATABASE: fixture, CLOUDSCALE_TEST_REAL: process.argv.includes('--real') ? '1' : '0',
      },
    });
    sql(id, 'fixture', 'CREATE DATABASE restored;');
    docker('exec', id, 'pg_dump', '-U', 'fixture', '-Fc', '-f', '/tmp/fixture.dump', 'fixture');
    docker('exec', id, 'pg_restore', '-e', '-U', 'fixture', '-d', 'restored', '/tmp/fixture.dump');
    const restored = sql(id, 'restored', `SELECT count(*) FROM "CopilotMessage" m JOIN "CopilotConversation" c
      ON c.id=m."conversationId" JOIN "Deployment" d ON d.id=c."deploymentId" JOIN "Project" p ON p.id=d."projectId"
      JOIN "User" u ON u.id=p."userId" WHERE c."userId"=u.id AND d.status='FAILED';`);
    assert.equal(restored, '2');
    assert.equal(sql(id, 'restored', 'SELECT bool_and(vector_dims(embedding)=dimensions) FROM "CopilotEmbedding";'), 't');
    assert.equal(sql(id, 'restored', 'SELECT count(*) FROM "CopilotEmbedding";'), sql(id, 'fixture', 'SELECT count(*) FROM "CopilotEmbedding";'));
    sql(id, 'restored', 'DELETE FROM "User";');
    assert.equal(sql(id, 'restored', 'SELECT count(*) FROM "CopilotEmbedding" WHERE "deploymentId" IS NOT NULL;'), '0');
    assert.equal(sql(id, 'restored', 'SELECT count(*) FROM "CopilotMessage";'), '0');
    console.log('PASS pg_dump / pg_restore with vector checks, deployment ownership, conversations and deletion cascades.');
  });
}

main().catch(error => { console.error(error.message.replaceAll(password, '[redacted]')); process.exitCode = 1; });
