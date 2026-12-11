import { describe, expect, it } from 'vitest';
import samples from '../workload-samples';

describe('workload resource sampling', () => {
  const data = {
    cpu_stats: { cpu_usage: { total_usage: 30 }, system_cpu_usage: 100, online_cpus: 2 },
    precpu_stats: { cpu_usage: { total_usage: 10 }, system_cpu_usage: 50 },
    memory_stats: { usage: 100, limit: 250 },
  };
  it('reports Docker CPU deltas and memory bytes', () => {
    expect(samples.summarize(data)).toMatchObject({ cpuPercent: 80, memoryBytes: 100, limitBytes: 250 });
  });
  it('omits invalid or incomplete samples', () => {
    expect(samples.summarize({ ...data, precpu_stats: data.cpu_stats })).toBeNull();
    expect(samples.summarize({})).toBeNull();
  });
});
