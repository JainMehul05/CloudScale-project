// BullMQ can recover a stalled job while its Redis entry exists. If that
// entry was lost entirely, never re-execute a historic checkout automatically.
async function reconcileInterrupted(prisma, queue, now = new Date()) {
  const preBuild = {
    status: { in: ['VALIDATING', 'CLONING', 'DETECTING'] },
    retirementReason: null, completedAt: null, containerId: null,
    containerName: null, imageName: null, liveUrl: null, deploymentUrl: null,
  };
  const rows = await prisma.deployment.findMany({
    where: { ...preBuild, updatedAt: { lt: new Date(now.getTime() - 86400000) } },
    select: { id: true, updatedAt: true, status: true },
    orderBy: { updatedAt: 'asc' }, take: 50,
  });
  for (const row of rows) {
    // Connection failures must propagate. Only a confirmed missing job counts.
    if (await queue.getJob(row.id)) continue;
    await prisma.$transaction(async tx => {
      const changed = await tx.deployment.updateMany({
        where: { ...preBuild, id: row.id, updatedAt: row.updatedAt, status: row.status },
        data: { status: 'FAILED', completedAt: now, failedAt: now, githubStatusAttempts: 0, githubStatusRetryAt: now },
      });
      if (changed.count) await tx.deploymentLog.create({ data: {
        deploymentId: row.id, stage: 'FAILED',
        message: 'Deployment interrupted before build. No queue job remains after 24 hours. Start a new deployment to retry.',
      } });
    });
  }
}

module.exports = { reconcileInterrupted };
