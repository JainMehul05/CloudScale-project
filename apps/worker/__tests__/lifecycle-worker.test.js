import { describe, expect, it, vi } from 'vitest';
import { handleDeleteJob, handleLifecycleJob, handleStopJob } from '../lifecycle-worker.js';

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
});
