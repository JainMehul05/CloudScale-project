const assert = require('node:assert/strict');
const { createHmac, randomUUID } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const { setTimeout: pause } = require('node:timers/promises');
const bcrypt = require('/app/node_modules/bcryptjs');
const { PrismaClient } = require('/app/node_modules/@prisma/client');
const Docker = require('/app/node_modules/dockerode');
const prisma = new PrismaClient();
const docker = new Docker({ socketPath: '/var/run/docker.sock' });
const origin = process.env.NEXTAUTH_URL;
const [repository, run, firstSha, secondSha] = process.argv.slice(2);
const productionCanary = 'isolated-production-value';
const previewCanary = 'isolated-preview-value';
const state = { access: true, tip: firstSha, pulls: {} };
const saveState = () => writeFileSync('/fixtures/github-state.json', JSON.stringify(state));

function client() {
  const cookies = new Map();
  return async (path, options) => {
    const headers = new Headers(options?.headers);
    headers.set('cookie', [...cookies.values()].join('; '));
    const response = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(20000), ...options, headers });
    for (const value of response.headers.getSetCookie()) {
      const entry = value.split(';', 1)[0];
      cookies.set(entry.split('=', 1)[0], entry);
    }
    return response;
  };
}

async function login(id) {
  const email = id + '@example.test';
  const password = 'Phase5!DisposableFixture';
  await prisma.user.create({ data: { id, email, emailVerified: new Date(), password: await bcrypt.hash(password, 12) } });
  const request = client();
  const { csrfToken } = await (await request('/api/auth/csrf')).json();
  await request('/api/auth/callback/credentials', {
    method: 'POST', body: new URLSearchParams({ csrfToken, email, password, callbackUrl: origin + '/dashboard' }),
  });
  assert.equal((await request('/api/projects')).status, 200, 'signed-in user');
  return request;
}

async function expectResponse(request, path, status, method = 'GET', value) {
  const response = await request(path, {
    method,
    ...(value && { body: JSON.stringify(value), headers: { 'content-type': 'application/json' } }),
  });
  const text = await response.text();
  assert.equal(response.status, status, path + ' ' + text.slice(0, 160));
  return text ? JSON.parse(text) : null;
}

async function delivery(event, payload, { id = randomUUID(), valid = true } = {}) {
  const body = JSON.stringify({ installation: { id: 101 }, repository: { id: 202 }, ...payload });
  const signature = createHmac('sha256', process.env.GITHUB_WEBHOOK_SECRET).update(valid ? body : body + ' ').digest('hex');
  const response = await fetch(origin + '/api/github/webhook', {
    method: 'POST', body, headers: {
      'x-hub-signature-256': 'sha256=' + signature, 'x-github-delivery': id, 'x-github-event': event,
    },
  });
  assert.equal(response.status, valid ? 202 : 401, 'signed webhook');
  return id;
}

async function waitFor(probe, label, timeout = 180000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await probe();
    if (value) return value;
    await pause(1000);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + label);
}

const accepted = (id) => waitFor(async () => (await prisma.gitHubDelivery.findUnique({ where: { id } }))?.processedAt, 'durable delivery ' + id);
const push = (after, options) => delivery('push', { after, ref: 'refs/heads/main' }, options);
const pull = (number, action) => delivery('pull_request', { number, action, pull_request: { number } });

async function deployed(owner, deliveryId, commit, body, environment) {
  const row = await waitFor(async () => {
    const current = await prisma.deployment.findFirst({ where: { githubDeliveryId: deliveryId } });
    assert.notEqual(current?.status, 'FAILED', (current?.logs || '').slice(0, 800));
    return current?.status === 'RUNNING' ? current : null;
  }, 'healthy Docker deployment for ' + deliveryId);
  assert.equal(row.commitSha, commit);
  assert.equal(row.environment, environment);
  const response = await owner('/deployments/' + row.id);
  assert.equal(response.status, 200, 'authenticated workload proxy');
  assert.equal(await response.text(), body);
  const inspection = await docker.getContainer(row.containerId).inspect();
  assert.equal(inspection.Config.Labels['cloudscale.testRun'], run);
  assert.equal(inspection.Config.Labels['cloudscale.deploymentId'], row.id);
  assert.equal(inspection.Config.Env.includes('PHASE5_CANARY=' + productionCanary), environment === 'PRODUCTION');
  assert.equal(inspection.Config.Env.includes('PHASE5_CANARY=' + previewCanary), environment === 'PREVIEW');
  assert.ok(inspection.Config.Env.every((entry) => !entry.startsWith('GITHUB_')));
  return row;
}

async function cleaned(owner, row) {
  await waitFor(async () => (await prisma.deployment.findUnique({ where: { id: row.id } }))?.resourcesRemovedAt, 'retired workload ' + row.id);
  await assert.rejects(docker.getContainer(row.containerId).inspect(), { statusCode: 404 });
  await assert.rejects(docker.getImage(row.imageName).inspect(), { statusCode: 404 });
  assert.equal((await owner('/deployments/' + row.id)).status, 400);
}

async function main() {
  assert.match(run, /^cloudscale-phase4-[a-f0-9]{12}$/);
  saveState();
  const owner = await login('phase5-owner');
  const other = await login('phase5-other');
  const project = await expectResponse(owner, '/api/projects', 201, 'POST', { name: run, githubRepo: repository, branch: 'main' });
  const projectPath = '/api/projects/' + project.id;
  const integration = projectPath + '/github';
  await expectResponse(other, integration, 404);
  await expectResponse(fetch.bind(globalThis), origin + integration, 401);
  const settings = {
    installationId: '101', repositoryId: '202', productionBranch: 'main', autoDeploy: true, previews: true,
  };
  await expectResponse(owner, integration, 404, 'PUT', { ...settings, installationId: '999' });
  await expectResponse(owner, integration, 422, 'PUT', { ...settings, repositoryId: '999' });
  const repositories = await expectResponse(owner, integration + '?installation=101', 200);
  assert.equal(repositories.repositories[0].id, '202');
  await expectResponse(owner, integration, 200, 'PUT', settings);
  for (const [environment, value] of [['PRODUCTION', productionCanary], ['PREVIEW', previewCanary]]) {
    await expectResponse(owner, projectPath + '/env', 201, 'POST', { environment, key: 'PHASE5_CANARY', value });
  }

  const invalid = await push(firstSha, { valid: false });
  assert.equal(await prisma.gitHubDelivery.count({ where: { id: invalid } }), 0);
  for (const ignored of [
    await delivery('push', { ref: 'refs/heads/unrelated', after: firstSha }),
    await delivery('push', { installation: { id: 808 }, ref: 'refs/heads/main', after: firstSha }),
  ]) {
    await accepted(ignored);
    assert.equal(await prisma.deployment.count({ where: { githubDeliveryId: ignored } }), 0);
  }
  await waitFor(async () => {
    const row = await prisma.deployment.findUnique({ where: { id: project.lastDeploymentId } });
    return row?.status === 'RUNNING';
  }, 'initial manual workload');
  state.unavailable = true;
  state.statusUnavailable = true;
  saveState();
  const redisContainers = await docker.listContainers({
    filters: { label: ['com.docker.compose.project=' + run, 'com.docker.compose.service=redis'] },
  });
  assert.equal(redisContainers.length, 1, 'isolated Redis identity');
  const redis = docker.getContainer(redisContainers[0].Id);
  await redis.stop();
  let first;
  try {
    first = await push(firstSha);
    await push(firstSha, { id: first });
    assert.equal(await prisma.gitHubDelivery.count({ where: { id: first } }), 1, 'durable acceptance with Redis stopped');
  } finally {
    await redis.start();
  }
  await waitFor(async () => (await prisma.gitHubDelivery.findUnique({ where: { id: first } }))?.attempts, 'GitHub API outage retry');
  state.unavailable = false;
  saveState();
  const production = await deployed(owner, first, firstSha, 'CloudScale Phase 4 fixture', 'PRODUCTION');
  assert.equal(await prisma.deployment.count({ where: { githubDeliveryId: first } }), 1);
  await waitFor(async () => (await prisma.deployment.findUnique({ where: { id: production.id } }))?.githubStatusAttempts, 'independent status retry');
  state.statusUnavailable = false;
  saveState();
  await waitFor(() => {
    try {
      return readFileSync('/fixtures/github-status.log', 'utf8').split('\n')
        .filter(Boolean).map(JSON.parse).find((status) => status.commit === firstSha &&
          status.state === 'success' && status.target_url.endsWith(production.id));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }, 'GitHub success status');
  console.log('PASS repository discovery, signed delivery, Redis outage, GitHub API and status retries, exact production revision');

  state.pulls[7] = { state: 'open', sha: firstSha };
  state.pulls[8] = { state: 'open', sha: secondSha, fork: true };
  saveState();
  const fork = await pull(8, 'opened');
  await accepted(fork);
  assert.equal(await prisma.deployment.count({ where: { githubDeliveryId: fork } }), 0);
  const previewA = await deployed(owner, await pull(7, 'opened'), firstSha, 'CloudScale Phase 4 fixture', 'PREVIEW');
  await expectResponse(other, '/api/deployments/' + previewA.id + '/status', 404);
  state.pulls[7].sha = secondSha;
  state.pulls[9] = { state: 'open', sha: firstSha };
  state.tip = secondSha;
  saveState();
  const stale = await push(firstSha);
  await accepted(stale);
  assert.equal(await prisma.deployment.count({ where: { githubDeliveryId: stale } }), 0);
  const previewB = await deployed(owner, await pull(7, 'synchronize'), secondSha, 'CloudScale Phase 5 second revision', 'PREVIEW');
  await cleaned(owner, previewA);
  const sibling = await deployed(owner, await pull(9, 'opened'), firstSha, 'CloudScale Phase 4 fixture', 'PREVIEW');
  state.pulls[7].state = 'closed';
  saveState();
  await accepted(await pull(7, 'closed'));
  await cleaned(owner, previewB);
  assert.equal((await owner('/deployments/' + production.id)).status, 200);
  assert.equal((await owner('/deployments/' + sibling.id)).status, 200);
  state.pulls[7].state = 'open';
  saveState();
  const reopened = await deployed(owner, await pull(7, 'reopened'), secondSha, 'CloudScale Phase 5 second revision', 'PREVIEW');
  const next = await deployed(owner, await push(secondSha), secondSha, 'CloudScale Phase 5 second revision', 'PRODUCTION');
  await cleaned(owner, production);
  state.pulls[10] = { state: 'open', sha: firstSha };
  saveState();
  const queuedEvent = await pull(10, 'opened');
  await accepted(queuedEvent);
  state.pulls[10].state = 'closed';
  saveState();
  await accepted(await pull(10, 'closed'));
  const cancelled = await waitFor(async () => {
    const row = await prisma.deployment.findFirst({ where: { githubDeliveryId: queuedEvent } });
    return row?.resourcesRemovedAt ? row : null;
  }, 'queued preview cancellation');
  assert.equal(cancelled.status, 'STOPPED');
  assert.equal(cancelled.containerId, null);

  state.access = false;
  saveState();
  await accepted(await delivery('installation_repositories', { action: 'removed', repositories_removed: [{ id: 202 }] }));
  assert.equal((await expectResponse(owner, integration, 200)).connection, null);
  await cleaned(owner, reopened);
  await cleaned(owner, sibling);
  state.access = true;
  saveState();
  await expectResponse(owner, integration, 200, 'PUT', settings);
  const beforeDisconnect = await deployed(owner, await pull(7, 'reopened'), secondSha, 'CloudScale Phase 5 second revision', 'PREVIEW');
  await expectResponse(owner, integration, 204, 'DELETE');
  await cleaned(owner, beforeDisconnect);
  assert.equal((await owner('/deployments/' + next.id)).status, 200);
  console.log('PASS fork denial, preview env isolation, update, close, reopen, supersession, revocation and disconnect');
  console.log('PROJECT_ID=' + project.id);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
