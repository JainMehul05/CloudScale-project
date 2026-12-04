import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const profiles = {
  smoke: { vus: 1, duration: '12s' },
  baseline: { vus: 3, duration: '30s' },
  moderate: { vus: 8, duration: '45s' },
  stress: { vus: 12, duration: '30s' },
};
const profile = __ENV.CLOUDSCALE_PROFILE || 'smoke';
if (!profiles[profile] || (profile === 'stress' && __ENV.ALLOW_STRESS !== '1')) throw new Error('Unsupported load profile.');
const base = __ENV.CLOUDSCALE_BASE || 'http://localhost:3000';
if (!/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(base)) throw new Error('Benchmarks require a local fixture.');
const deployment = __ENV.CLOUDSCALE_DEPLOYMENT_ID;
if (deployment && !/^[0-9a-f-]{36}$/i.test(deployment)) throw new Error('Invalid fixture deployment ID.');
const enqueue = __ENV.CLOUDSCALE_PROJECT_ID;
if (enqueue && !/^[0-9a-f-]{36}$/i.test(enqueue)) throw new Error('Invalid fixture project ID.');
const session = __ENV.CLOUDSCALE_FIXTURE_AUTH ? open('/run/secrets/cloudscale_benchmark_session').trim() : '';
if (enqueue && !/^[A-Za-z0-9._-]{80,2000}$/.test(session)) throw new Error('Fixture login is required.');
const failures = new Counter('cloudscale_check_failures');
const deploymentTime = new Trend('cloudscale_deployment_time', true);

function threshold(name, fallback, min, max) {
  const value = Number(__ENV[name] || fallback);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error('Invalid benchmark threshold.');
  return value;
}

export const options = {
  scenarios: {
    reads: { executor: 'constant-vus', exec: 'readEndpoints', ...profiles[profile], gracefulStop: '5s' },
    ...(enqueue && { deployment: { executor: 'shared-iterations', exec: 'queueDeployment', vus: 1, iterations: 1, maxDuration: '65s' } }),
  },
  thresholds: {
    http_req_failed: [`rate<${threshold('CLOUDSCALE_MAX_FAILURE_RATE', 0.01, 0.001, 0.5)}`],
    http_req_duration: [`p(95)<${threshold('CLOUDSCALE_MAX_P95_MS', 750, 50, 10000)}`],
    'http_reqs{scenario:reads}': [`rate>${threshold('CLOUDSCALE_MIN_READ_RPS', 1, 0.1, 100)}`],
    cloudscale_check_failures: [`count<=${threshold('CLOUDSCALE_MAX_ERRORS', 0, 0, 1000)}`],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

export function setup() {
  const cookie = session && 'cloudscale.session-token=' + session;
  if (cookie && http.get(base + '/api/projects', { headers: { Cookie: cookie }, redirects: 0 }).status !== 200) {
    throw new Error('Fixture login could not be verified.');
  }
  return { cookie };
}

export function readEndpoints(data) {
  const endpoints = ['/', '/api/live', '/api/health', '/api/ready'];
  if (data.cookie) {
    endpoints.push('/api/projects', '/api/deployments', '/api/monitoring?range=1h');
    if (deployment) endpoints.push('/api/deployments/' + deployment + '/status');
  }
  const endpoint = endpoints[__ITER % endpoints.length];
  const name = endpoint.replace(/\/api\/deployments\/[0-9a-f-]{36}\//i, '/api/deployments/:id/');
  const response = http.get(base + endpoint, {
    ...(data.cookie && { headers: { Cookie: data.cookie } }),
    tags: { name },
    redirects: 0,
    timeout: '5s',
  });
  failures.add(check(response, { 'returns 200': (r) => r.status === 200 }) ? 0 : 1);
  sleep(0.25);
}

export function queueDeployment(data) {
  const headers = { Cookie: data.cookie, 'Content-Type': 'application/json' };
  const started = Date.now();
  const receipt = http.post(base + '/api/projects/' + enqueue + '/deploy', '{}', {
    headers, tags: { name: '/api/projects/:id/deploy' }, timeout: '5s',
  });
  const accepted = check(receipt, { 'one deployment accepted': (response) => response.status === 201 });
  failures.add(accepted ? 0 : 1);
  if (!accepted) return;
  const id = receipt.json('id');
  if (!/^[0-9a-f-]{36}$/i.test(id)) { failures.add(1); return; }
  let status;
  while (Date.now() - started < 50_000) {
    const response = http.get(base + '/api/deployments/' + id + '/status', {
      headers, tags: { name: '/api/deployments/:id/status' }, timeout: '5s',
    });
    status = response.status === 200 ? response.json('status') : null;
    if (!status || ['RUNNING', 'FAILED', 'STOPPED'].includes(status)) break;
    sleep(1);
  }
  const running = check(status, { 'queued deployment reached RUNNING': (value) => value === 'RUNNING' });
  failures.add(running ? 0 : 1);
  if (running) deploymentTime.add(Date.now() - started);
}

export function handleSummary(data) {
  const metadata = {
    profile,
    runFinishedAt: new Date().toISOString(),
    suite: __ENV.CLOUDSCALE_BENCHMARK_SUITE,
    checkoutBaseCommit: __ENV.CLOUDSCALE_BENCHMARK_BASE_COMMIT,
    ...profiles[profile],
  };
  return {
    [__ENV.CLOUDSCALE_SUMMARY || '/results/phase7.json']: JSON.stringify({ metadata, ...data }, null, 2),
    stdout: JSON.stringify({ profile, ...data.metrics.http_reqs.values, duration: data.metrics.http_req_duration.values }),
  };
}
