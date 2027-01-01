import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { LIFECYCLE_QUEUE, handleDeleteJob, handleLifecycleJob, handleStopJob } from '../lifecycle-worker.js';

const require = createRequire(import.meta.url);

function createMocks() {
  const container = {
    inspect: vi.fn(),
    stop: vi.fn(),
    remove: vi.fn(),
  };
  const image = { remove: vi.fn() };
  const docker = {
    getContainer: vi.fn(() => container),
    getImage: vi.fn(() => image),
  };
  const prisma = {
    deployment: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  };
  return { prisma, docker, container, image };
}

describe('lifecycle-worker', () => {
  it('stops and removes a running container when labels match', async () => {
    const { prisma, docker, container } = createMocks();
    prisma.deployment.findUnique.mockResolvedValue({
      id: 'dep-1',
      projectId: 'proj-1',
      status: 'RUNNING',
      containerId: 'cid-1',
      retirementReason: null,
    });
    prisma.deployment.updateMany.mockResolvedValue({ count: 1 });
    container.inspect.mockResolvedValue({
      Config: { Labels: { 'cloudscale.deploymentId': 'dep-1', 'cloudscale.projectId': 'proj-1' } },
      State: { Running: true },
    });

    const result = await handleStopJob({ prisma, docker }, { deploymentId: 'dep-1', projectId: 'proj-1', containerId: 'cid-1' });
    expect(result).toEqual({ ok: true, status: 200, message: 'Deployment stopped successfully' });
    expect(container.stop).toHaveBeenCalledWith({ t: 10 });
    expect(container.remove).toHaveBeenCalledWith({ force: true });
    expect(prisma.deployment.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'dep-1', projectId: 'proj-1', status: 'RUNNING', containerId: 'cid-1', retirementReason: null },
      })
    );
  });

  it('rejects stop when container ownership labels do not match', async () => {
    const { prisma, docker, container } = createMocks();
    prisma.deployment.findUnique.mockResolvedValue({
      id: 'dep-1',
      projectId: 'proj-1',
      status: 'RUNNING',
      containerId: 'cid-1',
      retirementReason: null,
    });
    container.inspect.mockResolvedValue({
      Config: { Labels: { 'cloudscale.deploymentId': 'other', 'cloudscale.projectId': 'proj-1' } },
      State: { Running: true },
    });

    const result = await handleStopJob({ prisma, docker }, { deploymentId: 'dep-1', projectId: 'proj-1', containerId: 'cid-1' });
    expect(result.status).toBe(409);
    expect(container.stop).not.toHaveBeenCalled();
    expect(container.remove).not.toHaveBeenCalled();
    expect(prisma.deployment.updateMany).not.toHaveBeenCalled();
  });

  it('rejects stop when deployment switched to a replacement container', async () => {
    const { prisma, docker, container } = createMocks();
    prisma.deployment.findUnique.mockResolvedValue({
      id: 'dep-1',
      projectId: 'proj-1',
      status: 'RUNNING',
      containerId: 'cid-new',
      retirementReason: null,
    });

    const result = await handleStopJob({ prisma, docker }, { deploymentId: 'dep-1', projectId: 'proj-1', containerId: 'cid-old' });
    expect(result.status).toBe(409);
    expect(container.inspect).not.toHaveBeenCalled();
  });

  it('deletes owned container, owned image, and deployment record', async () => {
    const { prisma, docker, container, image } = createMocks();
    prisma.deployment.findUnique.mockResolvedValue({
      id: 'dep-1',
      projectId: 'proj-1',
      status: 'STOPPED',
      containerId: 'cid-1',
      imageName: 'cloudscale/proj-1:dep-1',
      retirementReason: null,
      resourcesRemovedAt: null,
    });
    container.inspect.mockResolvedValue({
      Config: { Labels: { 'cloudscale.deploymentId': 'dep-1', 'cloudscale.projectId': 'proj-1' } },
    });
    prisma.deployment.deleteMany.mockResolvedValue({ count: 1 });

    const result = await handleDeleteJob({ prisma, docker }, { deploymentId: 'dep-1', projectId: 'proj-1' });
    expect(result).toEqual({ ok: true, status: 200, message: 'Deployment deleted successfully' });
    expect(container.remove).toHaveBeenCalledWith({ force: true });
    expect(image.remove).toHaveBeenCalledOnce();
    expect(prisma.deployment.deleteMany).toHaveBeenCalledWith({ where: { id: 'dep-1', projectId: 'proj-1' } });
  });

  it('never removes an image that does not match the owned deployment tag', async () => {
    const { prisma, docker, image } = createMocks();
    prisma.deployment.findUnique.mockResolvedValue({
      id: 'dep-1',
      projectId: 'proj-1',
      status: 'FAILED',
      containerId: null,
      imageName: 'postgres:16',
      retirementReason: null,
      resourcesRemovedAt: null,
    });
    prisma.deployment.deleteMany.mockResolvedValue({ count: 1 });

    const result = await handleDeleteJob({ prisma, docker }, { deploymentId: 'dep-1', projectId: 'proj-1' });
    expect(result.status).toBe(200);
    expect(image.remove).not.toHaveBeenCalled();
  });

  it('returns 400 for unsupported lifecycle actions', async () => {
    const { prisma, docker } = createMocks();
    const result = await handleLifecycleJob({ prisma, docker }, { data: { action: 'exec' } });
    expect(result.status).toBe(400);
  });

  it('forwards explicit and env-configured queuePrefix to the BullMQ Worker', () => {
    const { prisma, docker } = createMocks();
    const constructorArgs = [];
    const bullmqPath = require.resolve('bullmq');
    const workerModulePath = require.resolve('../lifecycle-worker.js');
    const prevBullmq = require.cache[bullmqPath];
    const prevWorkerModule = require.cache[workerModulePath];
    const prevPrefix = process.env.CLOUDSCALE_QUEUE_PREFIX;

    try {
      require.cache[bullmqPath] = {
        id: bullmqPath,
        filename: bullmqPath,
        loaded: true,
        exports: {
          Worker: class {
            constructor(name, processor, options) {
              constructorArgs.push({ name, processor, options });
            }
            on() {}
          },
        },
      };
      delete require.cache[workerModulePath];
      const { startLifecycleWorker } = require('../lifecycle-worker.js');

      delete process.env.CLOUDSCALE_QUEUE_PREFIX;
      startLifecycleWorker({ prisma, docker, redisConnection: { host: 'localhost', port: 6379 } });
      expect(constructorArgs.at(-1)).toMatchObject({
        name: LIFECYCLE_QUEUE,
        options: expect.objectContaining({ prefix: 'bull' }),
      });

      startLifecycleWorker({ prisma, docker, redisConnection: { host: 'localhost', port: 6379 }, queuePrefix: 'cs-test-12345678' });
      expect(constructorArgs.at(-1)).toMatchObject({
        name: LIFECYCLE_QUEUE,
        options: expect.objectContaining({ prefix: 'cs-test-12345678' }),
      });

      process.env.CLOUDSCALE_QUEUE_PREFIX = 'cs_preview';
      startLifecycleWorker({ prisma, docker, redisConnection: { host: 'localhost', port: 6379 } });
      expect(constructorArgs.at(-1)).toMatchObject({
        name: LIFECYCLE_QUEUE,
        options: expect.objectContaining({ prefix: 'cs_preview' }),
      });
    } finally {
      if (prevBullmq) require.cache[bullmqPath] = prevBullmq;
      else delete require.cache[bullmqPath];
      if (prevWorkerModule) require.cache[workerModulePath] = prevWorkerModule;
      else delete require.cache[workerModulePath];
      if (prevPrefix === undefined) delete process.env.CLOUDSCALE_QUEUE_PREFIX;
      else process.env.CLOUDSCALE_QUEUE_PREFIX = prevPrefix;
    }
  });
});
