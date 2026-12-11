const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { setTimeout: pause } = require('node:timers/promises');
const { PrismaClient } = require('/app/node_modules/@prisma/client');
const prisma = new PrismaClient();
const mode = process.argv[2];
const local = 'http://127.0.0.1:3000';

async function json(url, headers) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(3500) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
  return response.json();
}

async function eventually(label, probe, milliseconds = 95_000) {
  const end = Date.now() + milliseconds;
  let reason = '';
  while (Date.now() < end) {
    try {
      const result = await probe();
      if (result) return result;
    } catch (error) {
      reason = error.message;
    }
    await pause(2000);
  }
  throw new Error(`Timed out waiting for ${label}. ${reason}`);
}

const metric = async (query) => (await json('http://prometheus:9090/api/v1/query?query=' + encodeURIComponent(query)))
  .data.result.map((item) => Number(item.value[1]));
const alerts = async () => (await json('http://prometheus:9090/api/v1/alerts')).data.alerts;

async function verify() {
  assert.equal((await fetch(local + '/internal/metrics')).status, 404);
  const token = readFileSync('/run/secrets/cloudscale_metrics', 'utf8').trim();
  const metrics = await fetch(local + '/internal/metrics', { headers: { authorization: 'Bearer ' + token } });
  assert.equal(metrics.status, 200);
  const scrape = await metrics.text();
  assert.match(scrape, /cloudscale_http_requests_total/);
  assert.match(scrape, /cloudscale_dependency_up/);
  assert.doesNotMatch(scrape, /deployment_id|project_id|trace_id|user_id/);
  await eventually('Prometheus web and worker targets', async () =>
    (await metric('sum(up{job=~"cloudscale-web|cloudscale-worker"})'))[0] === 2);
  await eventually('real deployment and API counters', async () =>
    (await metric('sum(cloudscale_operation_duration_seconds_count{operation="docker.build",result="ok"})'))[0] >= 1 &&
    (await metric('sum(cloudscale_http_duration_seconds_count{route="/api/projects",method="POST"})'))[0] >= 1);
  const logs = await eventually('Loki worker events', async () => {
    const data = await json('http://loki:3100/loki/api/v1/query_range?limit=40&query=' +
      encodeURIComponent('{service_name="cloudscale-worker"} |= "docker.build"'));
    return data.data.result.length && data;
  });
  assert.match(JSON.stringify(logs), /docker.build/);
  assert.doesNotMatch(JSON.stringify(logs), /DATABASE_URL|NEXTAUTH_SECRET|authorization/);
  const log = await prisma.deploymentLog.findFirst({ where: { traceId: { not: null }, stage: 'RUNNING' }, orderBy: { timestamp: 'asc' } });
  assert.match(log?.traceId ?? '', /^[a-f0-9]{32}$/);
  const expected = ['POST /api/projects', 'queue.enqueue', 'job.process', 'git.checkout', 'docker.build', 'workload.health'];
  await eventually('Tempo deployment trace across web and worker', async () => {
    const trace = await json('http://tempo:3200/api/traces/' + log.traceId);
    const serialized = JSON.stringify(trace);
    return expected.every((name) => serialized.includes(name));
  });
  const grafanaHeaders = {
    authorization: 'Basic ' + Buffer.from('admin:' + readFileSync('/run/secrets/cloudscale_grafana_admin', 'utf8').trim()).toString('base64'),
  };
  assert.equal((await fetch('http://grafana:3000/api/search?type=dash-db')).status, 401);
  await eventually('seven provisioned Grafana dashboards', async () =>
    (await json('http://grafana:3000/api/search?type=dash-db', grafanaHeaders)).length >= 7);
  for (const uid of ['cloudscale-prom', 'cloudscale-loki', 'cloudscale-tempo']) {
    assert.equal((await json('http://grafana:3000/api/datasources/uid/' + uid, grafanaHeaders)).uid, uid);
  }
  assert.ok(!(await alerts()).find((alert) => alert.labels.alertname === 'CloudScaleWorkerDown'));
  console.log('PASS access controls, real scrapes, job metrics, Grafana provisioning, Loki events and correlated Tempo trace');
}

async function main() {
  if (mode === 'verify') return verify();
  if (mode === 'collector-off') {
    assert.equal((await json(local + '/api/ready')).status, 'ready');
    console.log('PASS application readiness with collector stopped');
    return;
  }
  if (mode === 'database-off' || mode === 'database-restored') {
    const expected = mode === 'database-off' ? 503 : 200;
    let lastStatus;
    try {
      await eventually(mode, async () => {
        const response = await fetch(local + '/api/ready', { signal: AbortSignal.timeout(4000) });
        lastStatus = response.status;
        if (lastStatus !== expected) return false;
        if (mode === 'database-off') return true;
        const legacy = await fetch(local + '/api/health', { signal: AbortSignal.timeout(4000) });
        return legacy.status === 200;
      }, 80_000);
    } catch (error) {
      throw new Error(`${error.message} Last readiness response ${lastStatus ?? 'missing'}.`);
    }
    assert.equal((await fetch(local + '/api/live')).status, 200);
    console.log('PASS ' + mode + ' and independent liveness');
    return;
  }
  if (!['alert-fire', 'alert-clear'].includes(mode)) throw new Error('Unsupported verification mode');
  try {
    await eventually(mode, async () => {
      const down = (await alerts()).filter((alert) => alert.labels.alertname === 'CloudScaleWorkerDown');
      return mode === 'alert-fire' ? down.some((alert) => alert.state === 'firing') : down.length === 0;
    }, 150_000);
  } catch (error) {
    const workerTarget = await metric('up{job="cloudscale-worker"}').catch(() => []);
    const workerAlerts = await alerts().catch(() => []);
    const states = workerAlerts.filter((alert) => alert.labels.alertname === 'CloudScaleWorkerDown').map((alert) => alert.state);
    throw new Error(`${error.message} Worker target ${workerTarget.join(',') || 'missing'}, alert states ${states.join(',') || 'none'}.`);
  }
  if (mode === 'alert-fire') {
    await eventually('worker alert delivered to Alertmanager', async () => {
      const current = await json('http://alertmanager:9093/api/v2/alerts');
      return current.some((alert) => alert.labels.alertname === 'CloudScaleWorkerDown' && alert.status.state === 'active');
    });
  }
  const expected = mode === 'alert-fire' ? 'firing' : 'resolved';
  await eventually('worker alert delivered to disposable webhook receiver', async () =>
    (await json('http://mail:8025/alerts')).includes('CloudScaleWorkerDown:' + expected));
  console.log('PASS local webhook ' + expected + ' notification');
  console.log('PASS ' + mode);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
