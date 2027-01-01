const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const Redis = require('/app/node_modules/ioredis');
assert.equal(existsSync('/var/run/docker.sock'), false, 'web container must not mount Docker socket');
const { PrismaClient } = require('/app/node_modules/@prisma/client');
const prisma = new PrismaClient();
const origin = process.env.NEXTAUTH_URL;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const [repository, branch, run] = process.argv.slice(2);
const { redisConnectionOptions, redisQueuePrefix } = require('/app/packages/redis.cjs');
const queuePrefix = redisQueuePrefix();
const redis = new Redis({ ...redisConnectionOptions(), maxRetriesPerRequest: 1 });
async function probe(endpoint, body) {
  const response = await fetch('http://dockerprobe:8026' + endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  if (!response.ok) {
    const err = new Error(data.error || 'Docker probe failed');
    err.statusCode = data.statusCode || response.status;
    throw err;
  }
  return data;
}

const docker = {
  getContainer: (id) => ({
    inspect: () => probe('/inspect-container', { id }),
    kill: ({ signal } = {}) => probe('/container-action', { id, action: 'kill', signal }),
    wait: () => probe('/container-action', { id, action: 'wait' }),
    start: () => probe('/container-action', { id, action: 'start' }),
    stop: () => probe('/container-action', { id, action: 'stop' }),
  }),
  listContainers: ({ all, filters } = {}) => probe('/list-containers', { all, label: filters?.label || [] }),
};

async function verifyRunning(status) {
  const info = await docker.getContainer(status.containerId).inspect();
  assert.equal(info.State.Running, true);
  assert.equal(info.Config.Labels['cloudscale.testRun'], run);
  assert.equal(info.Config.Labels['cloudscale.deploymentId'], status.id);
  assert.equal(info.Config.Labels['cloudscale.projectId'], status.projectId);
  assert.equal(new URL(status.liveUrl).port, info.NetworkSettings.Ports['3000/tcp'][0].HostPort);
}

async function verifyWorkerInterruption(owner, projectId) {
  assert.match(run, /^cloudscale-phase4-[a-f0-9]{12}$/);
  const workers = await docker.listContainers({ filters: { label: [
    'com.docker.compose.project=' + run, 'com.docker.compose.service=worker',
  ] } });
  assert.equal(workers.length, 1, 'expected exactly one test worker');
  const worker = docker.getContainer(workers[0].Id);
  const info = await worker.inspect();
  assert.equal(info.Config.Labels['com.docker.compose.project'], run);
  assert.equal(info.Config.Labels['com.docker.compose.service'], 'worker');
  assert.ok(info.Config.Env.includes('CLOUDSCALE_TEST_RUN=' + run));
  assert.equal((await prisma.$queryRaw`SELECT current_database() AS name`)[0].name, 'cloudscale_fixture');
  let interrupted;
  await prisma.$transaction(async tx => {
    // Hold the worker at its first log INSERT, after the QUEUED -> VALIDATING claim.
    await tx.$executeRaw`LOCK TABLE "DeploymentLog" IN SHARE MODE`;
    const response = await expectStatus(await owner('/api/projects/' + projectId + '/deploy', json('POST', {})), 201, 'submit interruption fixture');
    interrupted = (await response.json()).id;
    const deadline = Date.now() + 30000;
    while ((await tx.deployment.findUniqueOrThrow({ where: { id: interrupted } })).status !== 'VALIDATING') {
      assert.ok(Date.now() < deadline, 'worker did not claim the job before interruption');
      await pause(200);
    }
    await worker.kill({ signal: 'SIGKILL' });
    await worker.wait();
  }, { timeout: 60000, isolationLevel: 'ReadCommitted' });
  await worker.start();
  const status = await poll(owner, interrupted, 'RUNNING');
  await verifyRunning(status);
  const containers = await docker.listContainers({ all: true, filters: { label: [
    'cloudscale.testRun=' + run, 'cloudscale.deploymentId=' + interrupted,
  ] } });
  assert.equal(containers.length, 1, 'stalled job produced duplicate containers');
  console.log('PASS active worker interruption and BullMQ redelivery');
  return interrupted;
}

function client() {
  const cookies = new Map();
  const request = async (path, options = {}) => {
    const headers = new Headers(options.headers);
    headers.set('cookie', [...cookies].map(([key, value]) => key + '=' + value).join('; '));
    const response = await fetch(origin + path, {
      redirect: 'manual', signal: AbortSignal.timeout(15000), ...options, headers,
    });
    for (const cookie of response.headers.getSetCookie()) {
      const entry = cookie.split(';', 1)[0];
      const split = entry.indexOf('=');
      cookies.set(entry.slice(0, split), entry.slice(split + 1));
    }
    return response;
  };
  request.sessionToken = () => cookies.get('cloudscale.session-token');
  return request;
}

async function expectStatus(response, status, label) {
  assert.equal(response.status, status, label);
  return response;
}
const json = (method, value) => ({
  method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(value),
});

async function signIn(email, password, request = client(), expected = 200) {
  const { csrfToken } = await (await request('/api/auth/csrf')).json();
  await request('/api/auth/callback/credentials', {
    method: 'POST', body: new URLSearchParams({ csrfToken, email, password, callbackUrl: origin + '/dashboard' }),
  });
  await expectStatus(await request('/api/projects'), expected, 'credential authentication result');
  return request;
}

async function login(suffix) {
  const request = client();
  const email = suffix + '@example.test';
  const password = 'Phase4!Disposable123';
  await expectStatus(await request('/api/auth/register', json('POST', { email, password, name: suffix })), 200, 'registration');
  const mail = await expectStatus(await fetch('http://mail:8025/?email=' + email), 200, 'local verification mail');
  const link = new URL((await mail.text()).match(/https?:\/\/\S+/)[0]);
  await expectStatus(await request('/api/auth/verify-email' + link.search), 200, 'email verification');
  await expectStatus(await request('/api/auth/verify-email' + link.search), 400, 'verification token cannot be reused');
  return signIn(email, password, request);
}

async function verifyAccountLifecycle(other) {
  const email = 'other@example.test';
  const originalPassword = 'Phase4!Disposable123';
  const newPassword = 'Phase4!ChangedPassword456';
  const name = 'Updated fixture account';
  const bcrypt = require('/app/node_modules/bcryptjs');
  const { encode } = await import('/app/node_modules/@auth/core/jwt.js');
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  assert.notEqual(user.password, originalPassword);
  assert.ok(await bcrypt.compare(originalPassword, user.password));
  const fixtureToken = {
    token: { id: user.id, sessionVersion: user.sessionVersion },
    secret: process.env.NEXTAUTH_SECRET, salt: 'cloudscale.session-token',
  };
  for (const [maxAge, status] of [[120, 200], [-120, 401]]) {
    const token = await encode({ ...fixtureToken, maxAge });
    await expectStatus(await fetch(origin + '/api/projects', {
      headers: { cookie: 'cloudscale.session-token=' + token },
    }), status, maxAge > 0 ? 'unexpired session control' : 'expired session denied');
  }
  await expectStatus(await other('/api/auth/update-profile', json('PATCH', { name })), 200, 'update profile');
  assert.equal((await (await other('/api/auth/session')).json()).user.name, name);
  await expectStatus(await other('/api/auth/change-password', json('POST', {
    currentPassword: 'incorrect', newPassword,
  })), 403, 'wrong current password');
  await expectStatus(await other('/api/auth/change-password', json('POST', {
    currentPassword: originalPassword, newPassword,
  })), 200, 'password update');
  await expectStatus(await other('/api/projects'), 401, 'password change invalidated session');
  await signIn(email, originalPassword, client(), 401);
  const changed = await signIn(email, newPassword);
  const parallelSession = await signIn(email, newPassword);
  await expectStatus(await changed('/api/auth/revoke-sessions', { method: 'POST' }), 200, 'revoke sessions');
  await expectStatus(await changed('/api/projects'), 401, 'current session revoked');
  await expectStatus(await parallelSession('/api/projects'), 401, 'parallel session revoked');
  const finalSession = await signIn(email, newPassword);
  await expectStatus(await finalSession('/api/auth/delete-account', json('DELETE', { password: newPassword })), 200, 'account deleted');
  await expectStatus(await finalSession('/api/projects'), 401, 'deleted account has no access');
  assert.equal(await prisma.user.count({ where: { id: user.id } }), 0);
  console.log('PASS profile update, password hashing and change, expiry, session revocation and account deletion');
}

async function poll(request, id, expected) {
  const deadline = Date.now() + 420000;
  while (Date.now() < deadline) {
    const response = await expectStatus(await request('/api/deployments/' + id + '/status'), 200, 'deployment status');
    const status = await response.json();
    if (status.status === expected) return status;
    assert.notEqual(status.status, 'FAILED', 'deployment ' + id + ' failed');
    await pause(1500);
  }
  throw new Error('Timed out waiting for ' + expected + ' on ' + id);
}

async function verifyStream(request, id, marker) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 12000);
  try {
    const response = await expectStatus(await request('/api/deployments/' + id + '/logs', { signal: abort.signal }), 200, 'SSE connection');
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    while (!text.includes('event: historical')) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error('SSE ended before history');
      text += decoder.decode(chunk.value, { stream: true });
    }
    assert.match(text, /RUNNING/, 'persisted deployment log');
    await redis.publish('logs:' + id, JSON.stringify({ id: marker, message: marker }));
    while (!text.includes(marker)) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error('SSE ended before live event');
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    clearTimeout(timer);
    abort.abort();
  }
}

(async () => {
  assert.equal(await redis.ping(), 'PONG');
  if (process.argv.includes('--benchmark-session')) {
    const owner = await signIn('owner@example.test', 'Phase4!Disposable123');
    const token = owner.sessionToken();
    assert.ok(token && /^[A-Za-z0-9._-]{80,2000}$/.test(token), 'fixture session token unavailable');
    process.stdout.write(token);
    return;
  }
  if (process.argv.includes('--collector-off')) {
    const owner = await signIn('owner@example.test', 'Phase4!Disposable123');
    const project = await (await expectStatus(await owner('/api/projects', json('POST', {
      name: run + '-no-collector', githubRepo: repository, branch,
    })), 201, 'project created with collector stopped')).json();
    await verifyRunning(await poll(owner, project.lastDeploymentId, 'RUNNING'));
    console.log('PASS real deployment completed with collector stopped');
    return;
  }
  const owner = await login('owner');
  const other = await login('other');
  const created = await expectStatus(await owner('/api/projects', json('POST', { name: run, githubRepo: repository, branch })), 201, 'project created');
  const project = await created.json();
  if (process.argv.includes('--seed-browser')) {
    await poll(owner, project.lastDeploymentId, 'RUNNING');
    if (process.argv.includes('--phase7')) {
      const id = project.lastDeploymentId;
      await expectStatus(await fetch(origin + '/api/monitoring'), 401, 'guest monitoring access');
      await expectStatus(await owner('/api/monitoring?range=90d'), 400, 'bounded time range');
      await expectStatus(await other('/api/monitoring/logs?deploymentId=' + id), 404, 'cross-tenant logs');
      const data = await (await expectStatus(await owner('/api/monitoring'), 200, 'owned monitoring')).json();
      assert.equal(data.counts.RUNNING, 1);
      const otherData = await (await expectStatus(await other('/api/monitoring'), 200, 'other owner monitoring')).json();
      assert.equal(otherData.deployments.length, 0);
      const history = await (await owner('/api/monitoring/logs?deploymentId=' + id)).json();
      assert.ok(history.logs.some((row) => row.stage === 'RUNNING'));
      console.log('PASS guest and cross-tenant denial, filter validation and owned deployment telemetry');
    }
    console.log('DEPLOYMENT_ID=' + project.lastDeploymentId);
    console.log('PROJECT_ID=' + project.id);
    return;
  }
  const id = project.lastDeploymentId;
  assert.ok(id);
  const denied = await other('/api/deployments/' + id + '/status');
  assert.ok([403, 404].includes(denied.status), 'tenant isolation');
  for (const [method, path] of [
    ['GET', '/api/projects/' + project.id],
    ['GET', '/api/deployments/' + id + '/logs'],
    ['GET', '/api/deployments/' + id + '/logs?view=history'],
    ['POST', '/api/deployments/' + id + '/stop'],
    ['DELETE', '/api/deployments/' + id + '/delete'],
  ]) {
    const response = await other(path, { method });
    assert.ok([403, 404].includes(response.status), 'tenant isolation: ' + method + ' ' + path);
  }
  const running = await poll(owner, id, 'RUNNING');
  assert.equal(running.project.name, project.name);
  await verifyRunning(running);
  for (const suffix of ['status', 'logs', 'start', 'stop', 'restart', 'delete']) {
    const method = ['status', 'logs'].includes(suffix) ? 'GET' : suffix === 'delete' ? 'DELETE' : 'POST';
    const path = '/api/deployments/' + id + '/' + suffix;
    await expectStatus(await fetch(origin + path, { method }), 401, 'guest denied ' + suffix);
    assert.ok([403, 404].includes((await other(path, { method })).status), 'second tenant denied ' + suffix);
  }
  assert.equal(new URL(running.liveUrl).hostname, id + ".localhost");
  await expectStatus(await owner('/deployments/' + id), 200, 'workload proxy');
  if (process.argv.includes('--bundled-fixture')) {
    const proxy = await expectStatus(await owner('/deployments/' + id + '?phase4-check=proxy', {
      headers: {
        authorization: 'Bearer disposable-fixture-value',
        'accept-encoding': 'identity',
      },
    }), 200, 'workload proxy credential handling');
    assert.deepEqual(await proxy.json(), { receivedCookie: false, receivedAuthorization: false });
    const workloadCookieEscaped = proxy.headers.getSetCookie()
      .some(cookie => cookie.split('=', 1)[0].trim() === 'fixture');
    assert.equal(workloadCookieEscaped, false, 'proxy forwarded the workload cookie');
    assert.equal(proxy.headers.get('content-encoding'), null);
    assert.match(proxy.headers.get('content-security-policy'), /(?:^|;\s*)sandbox allow-scripts(?:;|$)/);
    console.log('PASS workload proxy credential stripping and sandbox policy');
  }
  await verifyStream(owner, id, 'phase4-first');
  await verifyStream(owner, id, 'phase4-reconnect');

  if (process.argv.includes('--bundled-fixture')) {
    const result = await expectStatus(await owner('/api/projects', json('POST', {
      name: run + '-failure', githubRepo: repository, branch: run + '-failure',
    })), 201, 'create controlled failing build');
    const failedId = (await result.json()).lastDeploymentId;
    await poll(owner, failedId, 'FAILED');
    const failed = await prisma.deployment.findUniqueOrThrow({ where: { id: failedId } });
    assert.match(failed.logs, /BUILDING failed/i);
    const archive = await expectStatus(await owner('/api/deployments/' + failedId + '/logs?view=history'), 200, 'terminal saved history');
    assert.equal(archive.headers.get('cache-control'), 'private, no-store');
    assert.ok((await archive.json()).logs.some(row => row.stage === 'FAILED' && /BUILDING failed/i.test(row.message)));
    assert.equal(failed.liveUrl, null);
    assert.equal((await docker.listContainers({ all: true, filters: { label: [
      'cloudscale.testRun=' + run, 'cloudscale.deploymentId=' + failedId,
    ] } })).length, 0);
    console.log('PASS controlled build failure persisted without a workload container');
  }

  // Persist exactly the state left behind by a crash before queue submission.
  const orphan = await prisma.deployment.create({ data: { projectId: project.id } });
  assert.equal(await redis.exists(`${queuePrefix}:deployment-queue:${orphan.id}`), 0);
  const recovered = await poll(owner, orphan.id, 'RUNNING');
  await verifyRunning(recovered);
  const validationLogs = await prisma.deploymentLog.count({
    where: { deploymentId: orphan.id, message: 'Validating repository URL...' },
  });
  assert.equal(validationLogs, 1, 'recovered deployment should start once');
  console.log('PASS database-to-queue recovery');
  const interrupted = await verifyWorkerInterruption(owner, project.id);

  const action = (deployment, name, method = 'POST') =>
    owner('/api/deployments/' + deployment + '/' + name, { method });
  const stopResults = await Promise.all([action(id, 'stop'), action(id, 'stop')]);
  assert.ok(stopResults.some(r => r.status === 200));
  assert.ok(stopResults.every(r => r.status === 200),
    'overlapping stops must converge: HTTP ' + stopResults.map(r => r.status).join(', '));
  const stopped = await poll(owner, id, 'STOPPED');
  assert.equal(stopped.liveUrl, null);
  assert.equal(stopped.containerId, null);
  await assert.rejects(docker.getContainer(running.containerId).inspect(), { statusCode: 404 });
  await expectStatus(await owner('/deployments/' + id), 400, 'stopped proxy');
  await expectStatus(await action(id, 'stop'), 200, 'repeat stop');
  await verifyRunning(recovered);
  const started = await (await expectStatus(await action(id, 'start'), 200, 'start')).json();
  const startedState = await poll(owner, started.newDeploymentId, 'RUNNING');
  await verifyRunning(startedState);
  const [stopDuringRestart, restartDuringStop] = await Promise.all([
    action(started.newDeploymentId, 'stop'),
    action(started.newDeploymentId, 'restart'),
  ]);
  await expectStatus(stopDuringRestart, 200, 'stop during restart');
  const restarted = await (await expectStatus(restartDuringStop, 200, 'restart during stop')).json();
  assert.equal((await poll(owner, startedState.id, 'STOPPED')).liveUrl, null);
  const latest = await poll(owner, restarted.newDeploymentId, 'RUNNING');
  assert.notEqual(latest.id, startedState.id);
  await verifyRunning(latest);
  const cancelledJob = await prisma.deployment.create({ data: { projectId: project.id, status: 'QUEUED' } });
  await expectStatus(await other('/api/deployments/' + cancelledJob.id + '/cancel', { method: 'POST' }), 404, 'cross-tenant cancel denied');
  await expectStatus(await action(cancelledJob.id, 'cancel'), 202, 'cancel queued deployment');
  await expectStatus(await action(cancelledJob.id, 'cancel'), 200, 'repeat cancel is idempotent');
  let cancelledRow;
  const cancelDeadline = Date.now() + 30000;
  while (Date.now() < cancelDeadline) {
    const row = await prisma.deployment.findUniqueOrThrow({ where: { id: cancelledJob.id } });
    if (row.resourcesRemovedAt) { cancelledRow = row; break; }
    await pause(500);
  }
  assert.ok(cancelledRow, 'cancelled deployment was not retired by worker');
  assert.equal(cancelledRow.status, 'STOPPED');
  assert.equal(cancelledRow.retirementReason, 'cancelled');
  assert.equal(cancelledRow.containerId, null);
  await expectStatus(await action(cancelledJob.id, 'delete', 'DELETE'), 200, 'delete cancelled deployment');
  console.log('PASS user-initiated cancellation, cross-tenant denial, idempotency and worker retirement');
  await verifyAccountLifecycle(other);
  if (process.argv.includes('--bundled-fixture')) {
    for (const deployment of [recovered, latest]) {
      const info = await docker.getContainer(deployment.containerId).inspect();
      const response = await expectStatus(await owner('/deployments/' + deployment.id + '?phase4-check=instance'), 200, 'routed workload identity');
      assert.equal(await response.text(), info.Config.Hostname);
    }
  }
  await expectStatus(await action(orphan.id, 'stop'), 200, 'stop recovered deployment');
  for (const old of [id, started.newDeploymentId, orphan.id, interrupted]) {
    await expectStatus(await action(old, 'delete', 'DELETE'), 200, 'delete deployment');
    await expectStatus(await owner('/api/deployments/' + old + '/status'), 404, 'deleted deployment');
  }
  await assert.rejects(docker.getContainer(startedState.containerId).inspect(), { statusCode: 404 });
  await expectStatus(await action(id, 'delete', 'DELETE'), 404, 'repeat delete');
  await verifyRunning(latest);
  console.log('PASS registration, sign-in, ownership, Redis, deployment, proxy, SSE reconnect, lifecycle');
  console.log('WORKLOAD_URL=' + latest.liveUrl);
  console.log('PROJECT_ID=' + project.id);
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(async () => {
  redis.disconnect();
  await prisma.$disconnect();
});
