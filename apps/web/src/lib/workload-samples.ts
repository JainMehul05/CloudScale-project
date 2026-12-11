import { redis } from "./redis";

export type WorkloadSample = { at: number; cpuPercent: number; memoryBytes: number; limitBytes: number };
// Only pass identifiers from an ownership-filtered deployment query.
export async function workloadSamples(ownedId: string): Promise<WorkloadSample[]> {
  if (process.env.CLOUDSCALE_OBSERVABILITY !== "1" && process.env.CLOUDSCALE_WORKLOAD_SAMPLES !== "1") return [];
  try {
    const rows = await redis.lrange("workload:samples:" + ownedId, 0, 59);
    return rows.map(row => JSON.parse(row)).filter(s => s && [s.at, s.cpuPercent, s.memoryBytes, s.limitBytes].every(Number.isFinite) &&
      s.at >= Date.now() - 3600000 && s.at <= Date.now() && s.cpuPercent >= 0 && s.memoryBytes >= 0 && s.limitBytes > 0);
  } catch { return []; }
}
