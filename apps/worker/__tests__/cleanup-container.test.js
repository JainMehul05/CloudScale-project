import { expect, it, vi } from 'vitest';
import cleanup from '../cleanup-container.js';

const deployment = { id: 'deployment', projectId: 'project' };
const labels = { 'cloudscale.deploymentId': 'deployment', 'cloudscale.projectId': 'project', 'cloudscale.testRun': 'run' };

it.each(Object.keys(labels))('preserves the container when %s differs', async key => {
  const container = { inspect: async () => ({ Config: { Labels: { ...labels, [key]: 'other' } } }), remove: vi.fn() };
  await expect(cleanup.removeExpiredContainer(container, deployment, 'run')).rejects.toThrow('ownership');
  expect(container.remove).not.toHaveBeenCalled();
});

it('removes the owned container and propagates a daemon failure for retry', async () => {
  const container = { inspect: async () => ({ Config: { Labels: labels } }), remove: vi.fn().mockRejectedValueOnce(new Error('daemon unavailable')) };
  await expect(cleanup.removeExpiredContainer(container, deployment, 'run')).rejects.toThrow('daemon unavailable');
  await cleanup.removeExpiredContainer(container, deployment, 'run');
  expect(container.remove).toHaveBeenCalledTimes(2);
});

it('allows cleanup to continue when the container is already gone', async () => {
  const container = { inspect: vi.fn().mockRejectedValue({ statusCode: 404 }), remove: vi.fn() };
  await cleanup.removeExpiredContainer(container, deployment, 'run');
  expect(container.remove).not.toHaveBeenCalled();
});
