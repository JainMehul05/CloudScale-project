import { createServer } from 'node:http';
import { afterEach, expect, test, vi } from 'vitest';
import telemetry from '../../../packages/observability.cjs';

afterEach(() => vi.unstubAllEnvs());

test('redacts unlabeled operator credentials and masks longest overlapping secrets first', () => {
  vi.stubEnv('AUTH_SECRET', 'fixture-auth-secret');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'fixture-google-secret');
  vi.stubEnv('RESEND_API_KEY', 'fixture-mail-secret');
  const input = 'fixture-auth-secret fixture-google-secret fixture-mail-secret prefix-long';
  const output = telemetry.redactText(input, ['prefix', 'prefix-long']);
  expect(output).toBe('[redacted] [redacted] [redacted] [redacted]');
});

test('omits oversized records before an input boundary can cut through secret values', () => {
  expect(telemetry.redactText('x'.repeat(65532) + 'fixture-token', ['fixture-token'])).toBe('[oversized record omitted]');
});

test('redacts synthetic credentials, including private keys, and accepts only configured scrape authorization', () => {
  const fake = '0123456789012345678901234567890123456789';
  expect(telemetry.redactText(`DATABASE_URL=postgresql://fixture:fact@fixture.invalid/a\nTOKEN=${fake}\nBearer az123\nvalue custom-fixture`, ['custom-fixture']))
    .not.toMatch(/fact|0123456789|az123|custom-fixture/);
  expect(telemetry.redactText('-----BEGIN RSA PRIVATE KEY-----\nx\n-----END RSA PRIVATE KEY-----')).not.toContain('BEGIN');
  vi.stubEnv('CLOUDSCALE_OBSERVABILITY', '1');
  vi.stubEnv('CLOUDSCALE_METRICS_TOKEN', fake);
  expect(telemetry.authorized('Bearer ' + fake)).toBe(true);
  expect(telemetry.authorized('Bearer ' + '1'.repeat(fake.length))).toBe(false);
  expect(telemetry.authorized(null)).toBe(false);
});

test('collects bounded metrics and exports a correlated trace without operation secrets', async () => {
  const received = [];
  const server = createServer(async (req, res) => {
    const body = [];
    for await (const chunk of req) body.push(chunk);
    received.push({ path: req.url, content: Buffer.concat(body).toString() });
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let state;
  try {
    vi.stubEnv('CLOUDSCALE_OBSERVABILITY', '1');
    vi.stubEnv('CLOUDSCALE_TRACE_SAMPLE', '1');
    vi.stubEnv('CLOUDSCALE_OTLP_ENDPOINT', `http://127.0.0.1:${server.address().port}`);
    state = telemetry.setup('worker');
    expect(state.provider).toBeDefined();
    let parent;
    await telemetry.observeHttp('/api/projects/:id', 'POST', async () => {
      parent = telemetry.getTraceparent();
      return new Response(null, { status: 201 });
    });
    expect(parent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    await telemetry.operation('job.process', async () => {
      expect(telemetry.getTraceparent().split('-')[1]).toBe(parent.split('-')[1]);
      telemetry.event('fixture.event', 'info', { token: 'injected-credential' });
    }, { parent, kind: 'CONSUMER' });
    await telemetry.observeHttp('/api/projects/00000000?secret=private', 'GET', async () => new Response(null, { status: 503 }));
    await telemetry.operation('copilot.generate', async () => {
      telemetry.event('copilot.completed', 'info', { prompt: 'synthetic-private-prompt' });
    });
    telemetry.event('copilot.approved');
    const metrics = await state.registry.metrics();
    expect(metrics).toMatch(/cloudscale_http_requests_total\{[^\n]*route="\/api\/projects\/:id"[^\n]*status_class="2xx"/);
    expect(metrics).toContain('cloudscale_http_duration_seconds_bucket');
    expect(metrics).toContain('route="other"');
    expect(metrics).not.toContain('secret=private');
    expect(metrics).toMatch(/cloudscale_copilot_events_total\{[^\n]*event="completed"/);
    expect(metrics).toMatch(/cloudscale_copilot_events_total\{[^\n]*event="approved"/);
    expect(metrics).toMatch(/cloudscale_operation_duration_seconds_count\{[^\n]*operation="copilot.generate"/);
    expect(metrics).not.toContain('synthetic-private-prompt');
    await Promise.all([state.provider.forceFlush(), state.logs.forceFlush()]);
    expect(received.some((item) => item.path === '/v1/traces' && item.content.includes('job.process'))).toBe(true);
    expect(received.some((item) => item.path === '/v1/logs' && item.content.includes('fixture.event'))).toBe(true);
    expect(JSON.stringify(received)).not.toContain('injected-credential');
    expect(JSON.stringify(received)).not.toContain('synthetic-private-prompt');
  } finally {
    await Promise.allSettled([state?.provider?.shutdown(), state?.logs?.shutdown()]);
    await new Promise((resolve) => server.close(resolve));
  }
}, 12000);
