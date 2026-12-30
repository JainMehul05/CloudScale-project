const { createServer } = require('node:http');
const { statfs } = require('node:fs/promises');
const telemetry = require('../../packages/observability.cjs');

function startWorkerMetrics(queue, worker, redis, prisma, getLifecycleWorker) {
  const lifecycleRunning = () => {
    const lifecycle = typeof getLifecycleWorker === 'function' ? getLifecycleWorker() : getLifecycleWorker;
    return !getLifecycleWorker || Boolean(lifecycle?.isRunning?.());
  };
  const state = telemetry.metrics();
  if (!state && process.env.CLOUDSCALE_WORKER_READINESS !== '1') return;
  const fallback = 9464;
  const configured = Number(process.env.CLOUDSCALE_WORKER_METRICS_PORT || fallback);
  const port = Number.isInteger(configured) && configured >= 1024 && configured <= 65535 ? configured : fallback;
  const states = ['waiting', 'active', 'delayed', 'failed', 'completed', 'paused', 'prioritized'];
  let last = 0;
  let pending;
  function sample() {
    if (pending || Date.now() - last < 10_000) return;
    pending = (async () => {
      const filesystem = await statfs(process.cwd()).catch(() => null);
      if (filesystem) state.disk.set(filesystem.bavail * filesystem.bsize);
      if (redis.status !== 'ready') {
        state.queue.reset();
        return;
      }
      const counts = await queue.getJobCounts(...states).catch(() => null);
      if (!counts) return state.queue.reset();
      for (const status of states) state.queue.set({ state: status }, counts[status] || 0);
    })().finally(() => {
      last = Date.now();
      pending = undefined;
    });
  }
  const server = createServer({ requestTimeout: 5000, headersTimeout: 4000 }, async (request, response) => {
    if (request.method === 'GET' && request.url === '/ready' &&
        process.env.CLOUDSCALE_WORKER_READINESS === '1' && request.socket.remoteAddress === '127.0.0.1') {
      try {
        if (!worker.isRunning() || !lifecycleRunning() || redis.status !== 'ready') return response.writeHead(503).end();
        await Promise.all([prisma.$queryRaw`SELECT 1`, queue.getWaitingCount()]);
        return response.writeHead(200).end();
      } catch {
        return response.writeHead(503).end();
      }
    }
    if (!state || request.method !== 'GET' || request.url !== '/metrics' || !telemetry.authorized(request.headers.authorization)) {
      response.writeHead(404).end();
      return;
    }
    try {
      sample();
      state.deps.set({ dependency: 'redis' }, Number(redis.status === 'ready'));
      state.deps.set({ dependency: 'worker' }, Number(worker.isRunning() && lifecycleRunning() && redis.status === 'ready'));
      const payload = await state.registry.metrics();
      response.writeHead(200, { 'Content-Type': state.registry.contentType, 'Cache-Control': 'no-store' }).end(payload);
    } catch {
      response.writeHead(503).end();
    }
  });
  server.on('error', () => telemetry.event('worker.metrics_unavailable', 'warn'));
  server.listen(port, process.env.CLOUDSCALE_METRICS_LISTEN || '127.0.0.1');
  server.unref();
  return server;
}

module.exports = { startWorkerMetrics };
