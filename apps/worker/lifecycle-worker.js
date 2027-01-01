const { Worker } = require('bullmq');
const fs = require('fs-extra');
const path = require('node:path');
const { redisQueuePrefix } = require('../../packages/redis.cjs');

const LIFECYCLE_QUEUE = 'lifecycle-queue';

function isDockerStatus(error, statusCode) {
  return Boolean(error && typeof error === 'object' && 'statusCode' in error && error.statusCode === statusCode);
}

function hasValidLabels(labels, deploymentId, projectId, testRun) {
  return Boolean(
    labels &&
    labels['cloudscale.deploymentId'] === deploymentId &&
    labels['cloudscale.projectId'] === projectId &&
    (!testRun || labels['cloudscale.testRun'] === testRun)
  );
}

async function waitForContainerRemoval(container, deadlineMs = 5000) {
  const deadline = Date.now() + deadlineMs;
  while (Date.now() < deadline) {
    await container.inspect(); // Throws 404 once removal completes.
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function handleStopJob({ prisma, docker, testRun, telemetry }, data) {
  const { deploymentId, projectId, containerId } = data;
  if (!deploymentId || !projectId) {
    return { ok: false, status: 400, error: 'Invalid stop request payload.' };
  }

  const deployment = await prisma.deployment.findUnique({
    where: { id: deploymentId },
    select: {
      id: true,
      projectId: true,
      status: true,
      containerId: true,
      retirementReason: true,
    },
  });
  if (!deployment || deployment.projectId !== projectId) {
    return { ok: false, status: 404, error: 'Deployment not found or access denied' };
  }
  if (deployment.status === 'STOPPED') {
    return { ok: true, status: 200, message: 'Deployment stopped successfully' };
  }
  if (deployment.retirementReason) {
    return { ok: false, status: 409, error: 'Deployment cleanup is already scheduled.' };
  }
  if (deployment.status !== 'RUNNING') {
    return { ok: false, status: 400, error: 'Deployment is not running or has no container' };
  }
  if (containerId && deployment.containerId !== containerId) {
    return { ok: false, status: 409, error: 'Deployment changed while stopping.' };
  }

  const targetContainerId = deployment.containerId;
  if (targetContainerId) {
    try {
      const container = docker.getContainer(targetContainerId);
      const inspected = await container.inspect();
      if (!hasValidLabels(inspected.Config?.Labels, deploymentId, projectId, testRun)) {
        return { ok: false, status: 409, error: 'Container ownership could not be verified.' };
      }
      if (inspected.State?.Running) {
        try {
          await container.stop({ t: 10 });
        } catch (error) {
          if (!isDockerStatus(error, 304)) throw error;
        }
      }
      try {
        await container.remove({ force: true });
      } catch (error) {
        if (!isDockerStatus(error, 409)) throw error;
        await waitForContainerRemoval(container);
        throw error;
      }
    } catch (dockerError) {
      if (!isDockerStatus(dockerError, 404)) throw dockerError;
    }
  }

  const updated = await prisma.deployment.updateMany({
    where: {
      id: deploymentId,
      projectId,
      status: 'RUNNING',
      containerId: targetContainerId,
      retirementReason: null,
    },
    data: {
      status: 'STOPPED',
      completedAt: new Date(),
      containerId: null,
      containerName: null,
      containerPort: null,
      liveUrl: null,
      deploymentUrl: null,
    },
  });

  if (updated.count) {
    telemetry?.transition?.('STOPPED', deploymentId);
    return { ok: true, status: 200, message: 'Deployment stopped successfully' };
  }
  const latest = await prisma.deployment.findUnique({
    where: { id: deploymentId },
    select: { status: true, projectId: true },
  });
  if (latest?.projectId === projectId && latest.status === 'STOPPED') {
    return { ok: true, status: 200, message: 'Deployment stopped successfully' };
  }
  return { ok: false, status: 409, error: 'Deployment changed while stopping.' };
}

async function handleDeleteJob({ prisma, docker, deploymentsDir, testRun }, data) {
  const { deploymentId, projectId } = data;
  if (!deploymentId || !projectId) {
    return { ok: false, status: 400, error: 'Invalid delete request payload.' };
  }

  const deployment = await prisma.deployment.findUnique({
    where: { id: deploymentId },
    select: {
      id: true,
      projectId: true,
      status: true,
      containerId: true,
      imageName: true,
      retirementReason: true,
      resourcesRemovedAt: true,
    },
  });
  if (!deployment || deployment.projectId !== projectId) {
    return { ok: false, status: 404, error: 'Deployment not found or access denied' };
  }

  if (
    (deployment.retirementReason && !deployment.resourcesRemovedAt) ||
    !['RUNNING', 'FAILED', 'STOPPED'].includes(deployment.status)
  ) {
    return { ok: false, status: 409, error: 'Wait for deployment processing to finish.' };
  }

  if (deployment.containerId) {
    const container = docker.getContainer(deployment.containerId);
    try {
      const inspected = await container.inspect();
      if (!hasValidLabels(inspected.Config?.Labels, deploymentId, projectId, testRun)) {
        return { ok: false, status: 409, error: 'Container ownership could not be verified.' };
      }
      try {
        await container.remove({ force: true });
      } catch (error) {
        if (!isDockerStatus(error, 409)) throw error;
        await waitForContainerRemoval(container);
        throw error;
      }
    } catch (error) {
      if (!isDockerStatus(error, 404)) throw error;
    }
  }

  const ownedImage = `cloudscale/${deployment.projectId}:${deployment.id}`;
  if (deployment.imageName === ownedImage) {
    try {
      await docker.getImage(ownedImage).remove();
    } catch (error) {
      if (!isDockerStatus(error, 404)) throw error;
    }
  }

  if (deploymentsDir) {
    const resolvedRoot = path.resolve(deploymentsDir);
    const targetDir = path.resolve(resolvedRoot, deploymentId);
    const rel = path.relative(resolvedRoot, targetDir);
    if (rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)) {
      await fs.remove(targetDir).catch(() => {});
    }
  }

  await prisma.deployment.deleteMany({
    where: { id: deploymentId, projectId },
  });

  return { ok: true, status: 200, message: 'Deployment deleted successfully' };
}

async function handleLifecycleJob(deps, job) {
  if (job.data?.action === 'stop') {
    return handleStopJob(deps, job.data);
  }
  if (job.data?.action === 'delete') {
    return handleDeleteJob(deps, job.data);
  }
  return { ok: false, status: 400, error: 'Unsupported lifecycle operation.' };
}

function startLifecycleWorker({ prisma, docker, redisConnection, deploymentsDir, testRun, telemetry, queuePrefix = redisQueuePrefix() }) {
  const lifecycleWorker = new Worker(
    LIFECYCLE_QUEUE,
    (job) => handleLifecycleJob({ prisma, docker, deploymentsDir, testRun, telemetry }, job),
    {
      prefix: queuePrefix,
      connection: redisConnection,
      concurrency: 4,
      removeOnComplete: { age: 15, count: 200 },
      removeOnFail: true,
    }
  );
  lifecycleWorker.on('error', () => {
    telemetry?.event?.('lifecycle_worker.error', 'error');
  });
  return lifecycleWorker;
}

module.exports = {
  LIFECYCLE_QUEUE,
  handleLifecycleJob,
  handleStopJob,
  handleDeleteJob,
  startLifecycleWorker,
};
