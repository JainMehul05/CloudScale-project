// Sample only containers already recorded as this worker's running deployments.
function summarize(stats) {
  const cpu = stats.cpu_stats;
  const previous = stats.precpu_stats;
  const used = cpu?.cpu_usage?.total_usage - previous?.cpu_usage?.total_usage;
  const elapsed = cpu?.system_cpu_usage - previous?.system_cpu_usage;
  const cores = cpu?.online_cpus || cpu?.cpu_usage?.percpu_usage?.length || 1;
  const memoryBytes = stats.memory_stats?.usage;
  const limitBytes = stats.memory_stats?.limit;
  if (![used, elapsed, cores, memoryBytes, limitBytes].every(Number.isFinite) ||
      elapsed <= 0 || used < 0 || memoryBytes < 0 || limitBytes <= 0) return null;
  return { at: Date.now(), cpuPercent: Math.round(used / elapsed * cores * 10000) / 100, memoryBytes, limitBytes };
}

function startSamples({ prisma, docker, redis, testRun, telemetry }) {
  if (!telemetry.enabled() && process.env.CLOUDSCALE_WORKLOAD_SAMPLES !== '1') return () => {};
  let stopped = false;
  let after = '';
  let timer;
  async function collect() {
    try {
      const rows = await prisma.deployment.findMany({
        where: { status: 'RUNNING', containerId: { not: null }, id: { gt: after } },
        orderBy: { id: 'asc' }, take: 6, select: { id: true, projectId: true, containerId: true },
      });
      after = rows.length === 6 ? rows[5].id : '';
      for (const row of rows) {
        if (stopped) return;
        try {
          const container = docker.getContainer(row.containerId);
          const inspected = await container.inspect();
          const labels = inspected.Config.Labels;
          if (inspected.Id !== row.containerId || !inspected.State.Running ||
              labels['cloudscale.deploymentId'] !== row.id || labels['cloudscale.projectId'] !== row.projectId ||
              (testRun && labels['cloudscale.testRun'] !== testRun)) continue;
          const sample = summarize(await container.stats({ stream: false }));
          if (sample) {
            const key = 'workload:samples:' + row.id;
            await redis.multi().lpush(key, JSON.stringify(sample)).ltrim(key, 0, 59).expire(key, 3600).exec();
          }
        } catch { telemetry.event('workload.sample_unavailable', 'warn'); }
      }
    } catch { telemetry.event('workload.collection_unavailable', 'warn'); }
    if (!stopped) timer = setTimeout(collect, 30000);
  }
  timer = setTimeout(collect, 8000);
  return () => { stopped = true; clearTimeout(timer); };
}

module.exports = { startSamples, summarize };
