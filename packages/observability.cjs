const { timingSafeEqual } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { performance } = require('node:perf_hooks');
const { redisPassword } = require('./redis.cjs');

const stateKey = Symbol.for('cloudscale.observability');
const stages = new Set(['QUEUED', 'VALIDATING', 'CLONING', 'DETECTING', 'BUILDING', 'STARTING', 'HEALTH_CHECK', 'RUNNING', 'FAILED', 'STOPPED']);
const operations = new Set(['queue.enqueue', 'job.process', 'git.checkout', 'docker.build', 'docker.start', 'workload.health', 'deployment.transition', 'database.claim', 'database.project_create', 'github.reconcile', 'deployments.cleanup']);
for (const stage of ['retrieve', 'embed', 'generate', 'validate', 'investigate']) operations.add('copilot.' + stage);
const copilotEvents = new Set(['completed', 'failed', 'cancelled', 'timeout', 'invalid', 'proposed', 'approved', 'rejected', 'action_failed']);
const levels = new Set(['info', 'warn', 'error']);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const traceparent = /^00-[a-f0-9]{32}-[a-f0-9]{16}-0[01]$/;
const buckets = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300, 600];

const protectedEnvironmentNames = [
  'DATABASE_URL', 'REDIS_URL', 'REDIS_PASSWORD', 'CLOUDSCALE_DB_PASSWORD', 'CLOUDSCALE_ACTION_SIGNING_SECRET', 'NEXTAUTH_SECRET', 'AUTH_SECRET', 'AUTH_OTP_SECRET',
  'CLERK_SECRET_KEY', 'CLERK_WEBHOOK_SIGNING_SECRET',
  'ENV_ENCRYPTION_KEY', 'GITHUB_APP_PRIVATE_KEY', 'GITHUB_WEBHOOK_SECRET',
  'GITHUB_OAUTH_CLIENT_SECRET', 'AUTH_GITHUB_SECRET', 'GOOGLE_CLIENT_SECRET', 'AUTH_GOOGLE_SECRET',
  'CLOUDSCALE_METRICS_TOKEN', 'VERIFICATION_MAIL_API_KEY', 'RESEND_API_KEY',
];

function redactText(input, values = []) {
  let text = String(input);
  if (text.length > 65536) return '[oversized record omitted]';
  text = text.replace(/\0/g, '');
  // Redis and metrics credentials are commonly mounted rather than stored in the environment.
  let mountedRedisPassword;
  let mountedMetricsToken;
  try { mountedRedisPassword = redisPassword(); } catch { /* connection setup reports invalid configuration */ }
  try {
    if (process.env.CLOUDSCALE_METRICS_TOKEN_FILE) {
      mountedMetricsToken = readFileSync(process.env.CLOUDSCALE_METRICS_TOKEN_FILE, 'utf8').trim();
    }
  } catch { /* scrape auth handles unreadable token files */ }
  const secrets = [...values, mountedRedisPassword, mountedMetricsToken, ...protectedEnvironmentNames.map(name => process.env[name])]
    .filter(value => typeof value === 'string' && value.length >= 4)
    .sort((a, b) => b.length - a.length);
  for (const value of new Set(secrets)) {
    text = text.replaceAll(value, '[redacted]');
  }
  return text
    .replace(/-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\n]*PRIVATE KEY-----|$)/gi, '[redacted private key]')
    .replace(/\b(?:postgres(?:ql)?|rediss?|mysql|https?):\/\/[^\s/@]+(?::[^\s/@]*)?@/gi, '[redacted credentials]@')
    .replace(/\b(?:github_pat_[\w]+|gh[pousr]_[\w]+|sk_(?:test|live)_[\w-]+|whsec_[\w+/=-]+|re_[A-Za-z0-9_]{16,}|xox[baprs]-[\w-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+|(?:AKIA|ASIA)[0-9A-Z]{16})\b/g, '[redacted token]')
    .replace(/\b(?:authorization|set-cookie|cookie)\s*:\s*[^\r\n]+/gi, '[redacted header]')
    .replace(/\b(?:bearer|basic)\s+[\w~+/=.-]+/gi, '[redacted authorization]')
    .replace(/((?:["']?[\w.-]*(?:password|secret|token|api[_-]?key|private[_-]?key|credential|database[_-]?url|redis[_-]?url)[\w.-]*["']?)\s*[=:]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)/gi, '$1[redacted]')
    .slice(0, 8192);
}

function enabled() {
  return process.env.CLOUDSCALE_OBSERVABILITY === '1';
}

function setup(service) {
  if (!enabled() || globalThis[stateKey]) return globalThis[stateKey];
  const { Counter, Histogram, Gauge, Registry, collectDefaultMetrics } = require('prom-client');
  const logger = require('pino')({ base: { service }, timestamp: require('pino').stdTimeFunctions.isoTime });
  const registry = new Registry();
  registry.setDefaultLabels({ service });
  collectDefaultMetrics({ register: registry, gcDurationBuckets: [0.01, 0.1, 1] });
  const metric = (Kind, name, help, labelNames, extra = {}) =>
    new Kind({ name: `cloudscale_${name}`, help, labelNames, registers: [registry], ...extra });
  const data = {
    registry,
    logger,
    http: metric(Counter, 'http_requests_total', 'HTTP handler responses', ['route', 'method', 'status_class']),
    latency: metric(Histogram, 'http_duration_seconds', 'HTTP handler duration', ['route', 'method', 'status_class'], { buckets }),
    active: metric(Gauge, 'http_active', 'HTTP handlers in progress', []),
    steps: metric(Histogram, 'operation_duration_seconds', 'Operation duration', ['operation', 'result'], { buckets }),
    jobs: metric(Counter, 'jobs_total', 'Worker events', ['event']),
    copilot: metric(Counter, 'copilot_events_total', 'Copilot request and approval outcomes', ['event']),
    stage: metric(Counter, 'deployment_transitions_total', 'Persisted deployment transitions', ['stage']),
    queue: metric(Gauge, 'queue_jobs', 'Queue job counts from BullMQ', ['state']),
    wait: metric(Histogram, 'job_wait_seconds', 'Time from enqueue to pickup', [], { buckets }),
    deps: metric(Gauge, 'dependency_up', 'Most recent dependency probe', ['dependency']),
    deployments: metric(Gauge, 'deployments', 'Persisted deployment records by status', ['stage']),
    disk: metric(Gauge, 'filesystem_free_bytes', 'Free bytes on the service filesystem', []),
  };
  globalThis[stateKey] = data;
  let endpoint;
  try {
    endpoint = new URL(process.env.CLOUDSCALE_OTLP_ENDPOINT || '');
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
        endpoint.search || endpoint.hash || endpoint.pathname !== '/') return data;
  } catch {
    return data;
  }
  try {
    const api = require('@opentelemetry/api');
    const { W3CTraceContextPropagator } = require('@opentelemetry/core');
    const { resourceFromAttributes } = require('@opentelemetry/resources');
    const { AsyncLocalStorageContextManager } = require('@opentelemetry/context-async-hooks');
    const { TracerProvider, ParentBasedSampler, TraceIdRatioBasedSampler, BatchSpanProcessor } = require('@opentelemetry/sdk-trace');
    const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
    const { LoggerProvider, BatchLogRecordProcessor } = require('@opentelemetry/sdk-logs');
    const { OTLPLogExporter } = require('@opentelemetry/exporter-logs-otlp-http');
    const resource = resourceFromAttributes({ 'service.name': `cloudscale-${service}` });
    const batch = new BatchSpanProcessor({
      exporter: new OTLPTraceExporter({ url: new URL('/v1/traces', endpoint).href, timeoutMillis: 2500 }),
      maxQueueSize: 256, maxExportBatchSize: 64, scheduledDelayMillis: 1000, exportTimeoutMillis: 2500,
    });
    // Next.js and other dependencies can create spans containing raw paths. Export only our scoped spans.
    const provider = new TracerProvider({
      resource,
      sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(Math.max(0, Math.min(1, Number(process.env.CLOUDSCALE_TRACE_SAMPLE || '0.1') || 0))) }),
      spanProcessors: [{
        onStart() {},
        onEnd: (item) => { if (item.instrumentationScope.name === 'cloudscale') batch.onEnd(item); },
        shutdown: () => batch.shutdown(),
        forceFlush: () => batch.forceFlush(),
      }],
    });
    const propagator = new W3CTraceContextPropagator();
    api.context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    const logs = new LoggerProvider({
      resource,
      processors: [new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({ url: new URL('/v1/logs', endpoint).href, timeoutMillis: 2500 }),
        maxQueueSize: 256, maxExportBatchSize: 64, scheduledDelayMillis: 1000, exportTimeoutMillis: 2500,
      })],
    });
    Object.assign(data, { api, propagator, provider, tracer: provider.getTracer('cloudscale'), logs, emitter: logs.getLogger('cloudscale') });
  } catch {
    logger.warn({ event: 'telemetry_setup_failed' });
  }
  return data;
}

function event(name, level = 'info', details = {}) {
  const state = globalThis[stateKey];
  if (!state || !/^[a-z][a-z0-9_.]{0,70}$/.test(name) || !levels.has(level)) return;
  const context = state.api?.trace.getActiveSpan()?.spanContext();
  const record = { event: name };
  if (name.startsWith('copilot.') && copilotEvents.has(name.slice(8))) state.copilot.inc({ event: name.slice(8) });
  if (uuid.test(details.deploymentId || '')) record.deployment_id = details.deploymentId;
  if (stages.has(details.stage)) record.stage = details.stage;
  if (details.result === 'ok' || details.result === 'error') record.result = details.result;
  if (typeof details.status === 'number' && details.status >= 100 && details.status <= 599) record.status = details.status;
  if (Number.isFinite(details.durationMs)) record.duration_ms = Math.round(details.durationMs);
  if (context?.traceId) record.trace_id = context.traceId;
  state.logger[level](record);
  state.emitter?.emit({ body: name, severityText: level.toUpperCase(), severityNumber: { info: 9, warn: 13, error: 17 }[level], attributes: record });
}

function getTraceparent() {
  const state = globalThis[stateKey];
  if (!state?.api) return undefined;
  const carrier = {};
  state.propagator.inject(state.api.context.active(), carrier, {
    set: (fields, name, value) => { fields[name] = value; },
  });
  return traceparent.test(carrier.traceparent || '') ? carrier.traceparent : undefined;
}

function withSpan(name, fn, parent, kind) {
  const state = globalThis[stateKey];
  if (!state?.api) return fn();
  const api = state.api;
  let ctx = parent === undefined ? api.context.active() : api.ROOT_CONTEXT;
  if (traceparent.test(parent || '')) {
    ctx = state.propagator.extract(ctx, { traceparent: parent }, { keys: Object.keys, get: (fields, name) => fields[name] });
  }
  return state.tracer.startActiveSpan(name, { kind }, ctx, async (span) => {
    try {
      const result = await fn();
      if (result?.status >= 500) span.setStatus({ code: api.SpanStatusCode.ERROR });
      return result;
    } catch (error) {
      span.setStatus({ code: api.SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}

function observeHttp(route, method, fn) {
  const state = globalThis[stateKey];
  if (!state) return fn();
  const label = /^\/api(?:\/(?:[a-z-]+|:[a-zA-Z]+))*$/.test(route) ? route : 'other';
  const verb = ['GET', 'POST', 'PATCH', 'DELETE', 'PUT'].includes(method) ? method : 'OTHER';
  return withSpan(`${verb} ${label}`, async () => {
    const started = performance.now();
    let status = 500;
    state.active.inc();
    try {
      const response = await fn();
      status = response.status;
      return response;
    } finally {
      const durationMs = performance.now() - started;
      const tags = { route: label, method: verb, status_class: `${Math.floor(status / 100)}xx` };
      state.active.dec();
      state.http.inc(tags);
      state.latency.observe(tags, durationMs / 1000);
      state.api?.trace.getActiveSpan()?.setAttribute('http.response.status_code', status);
      if (status >= 400 || verb !== 'GET') event('http.response', status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info', { status, durationMs });
    }
  }, null, state.api?.SpanKind.SERVER);
}

function operation(name, fn, { deploymentId, parent, kind } = {}) {
  const state = globalThis[stateKey];
  if (!state || !operations.has(name)) return fn();
  return withSpan(name, async () => {
    const started = performance.now();
    let result = 'error';
    try {
      const value = await fn();
      result = 'ok';
      return value;
    } finally {
      const durationMs = performance.now() - started;
      state.steps.observe({ operation: name, result }, durationMs / 1000);
      event(name, result === 'ok' ? 'info' : 'error', { result, durationMs, deploymentId });
    }
  }, parent, state.api?.SpanKind[kind]);
}

function transition(stage, deploymentId) {
  if (!stages.has(stage)) return;
  globalThis[stateKey]?.stage.inc({ stage });
  event('deployment.transition', stage === 'FAILED' ? 'error' : 'info', { stage, deploymentId });
}

function authorized(header) {
  if (!enabled()) return false;
  try {
    const token = process.env.CLOUDSCALE_METRICS_TOKEN_FILE
      ? readFileSync(process.env.CLOUDSCALE_METRICS_TOKEN_FILE, 'utf8').trim()
      : process.env.CLOUDSCALE_METRICS_TOKEN;
    if (typeof token !== 'string' || token.length < 32 || typeof header !== 'string') return false;
    const expected = Buffer.from(`Bearer ${token}`);
    const actual = Buffer.from(header);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

const metrics = () => globalThis[stateKey];

module.exports = { enabled, setup, redactText, getTraceparent, observeHttp, operation, event, transition, authorized, metrics };
