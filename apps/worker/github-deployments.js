const { commitPattern, GitHubError, github, grantedInstallations, installationToken, repositoryPath } = require('../../packages/github.cjs');

const active = ['QUEUED', 'VALIDATING', 'CLONING', 'DETECTING', 'BUILDING', 'STARTING', 'HEALTH_CHECK'];
const contents = { contents: 'read' };

async function repositoryTip(connection, event) {
  const token = await installationToken(connection.installationId, connection.repositoryId,
    event.kind === 'pull' ? { ...contents, pull_requests: 'read' } : contents);
  const path = repositoryPath(connection.repository);
  if (event.kind === 'push') {
    const ref = event.ref.slice('refs/heads/'.length).split('/').map(encodeURIComponent).join('/');
    try {
      const result = await github(`${path}/git/ref/heads/${ref}`, token);
      if (result.ref === event.ref && result.object?.sha === event.sha) {
        return { sha: event.sha, ref: event.ref };
      }
    } catch (error) {
      if (!(error instanceof GitHubError) || error.status !== 404) throw error;
    }
    return null;
  }
  const pull = await github(`${path}/pulls/${event.number}`, token);
  if (pull.state === 'closed') return { closed: true };
  if (pull.state !== 'open' || pull.number !== event.number ||
      String(pull.head?.repo?.id) !== connection.repositoryId ||
      String(pull.base?.repo?.id) !== connection.repositoryId ||
      !commitPattern.test(pull.head?.sha || '') || typeof pull.head.ref !== 'string' ||
      pull.head.ref.length > 240) return null;
  return { sha: pull.head.sha, ref: `refs/heads/${pull.head.ref}` };
}

async function revokeConnection(tx, connection) {
  await tx.gitHubConnection.delete({ where: { id: connection.id } });
  await tx.deployment.updateMany({
    where: {
      projectId: connection.projectId,
      retirementReason: null,
      OR: [{ trigger: 'GITHUB_PULL_REQUEST' }, { trigger: 'GITHUB_PUSH', status: { in: active } }],
    },
    data: { retirementReason: 'cancelled' },
  });
}

async function processEvent(tx, delivery) {
  const { installationId, event } = delivery;
  // Use one lock order for setup, delivery processing and promotion.
  // Webhooks for a project read the live GitHub ref while holding this lock.
  const candidates = await tx.gitHubConnection.findMany({
    where: { installationId, ...(event.kind === 'revoked'
      ? event.repositoryIds && { repositoryId: { in: event.repositoryIds } }
      : { repositoryId: event.repositoryId }) },
    orderBy: { projectId: 'asc' },
    select: { projectId: true, id: true },
  });
  for (const candidate of candidates) {
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${candidate.projectId} FOR UPDATE`;
    const connection = await tx.gitHubConnection.findUnique({
      where: { id: candidate.id }, include: { project: { select: { userId: true } } },
    });
    if (!connection || connection.createdAt > delivery.receivedAt) continue;
    if (!grantedInstallations(connection.project.userId).includes(installationId)) {
      await revokeConnection(tx, connection);
      continue;
    }
    if (event.kind === 'revoked') {
      try {
        await installationToken(installationId, connection.repositoryId, contents);
      } catch (error) {
        if (!(error instanceof GitHubError) || error.retryable || ![403, 404, 422].includes(error.status)) throw error;
        await revokeConnection(tx, connection);
      }
      continue;
    }
    const isPreview = event.kind === 'pull';
    if (isPreview ? !connection.previews
      : !connection.autoDeploy || event.ref !== `refs/heads/${connection.productionBranch}`) continue;

    let tip;
    try {
      tip = await repositoryTip(connection, event);
    } catch (error) {
      if (!(error instanceof GitHubError) || error.retryable || ![403, 404, 422].includes(error.status)) throw error;
      // Distinguish a missing PR or feature permission from a revoked repository grant.
      try {
        await installationToken(installationId, connection.repositoryId, contents);
      } catch (accessError) {
        if (!(accessError instanceof GitHubError) || accessError.retryable ||
            ![403, 404, 422].includes(accessError.status)) throw accessError;
        await revokeConnection(tx, connection);
      }
      continue;
    }
    if (!tip) continue;
    const scope = {
      projectId: connection.projectId,
      trigger: isPreview ? 'GITHUB_PULL_REQUEST' : 'GITHUB_PUSH',
      pullRequest: isPreview ? event.number : null,
      retirementReason: null,
    };
    if (tip.closed) {
      await tx.deployment.updateMany({ where: scope, data: { retirementReason: 'cancelled' } });
      continue;
    }
    const latest = await tx.deployment.findFirst({
      where: scope,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { commitSha: true },
    });
    if (latest?.commitSha === tip.sha) continue;
    await tx.deployment.updateMany({
      where: { ...scope, status: { in: active } },
      data: { retirementReason: 'superseded' },
    });
    await tx.deployment.create({
      data: {
        projectId: connection.projectId,
        trigger: scope.trigger,
        environment: isPreview ? 'PREVIEW' : 'PRODUCTION',
        pullRequest: scope.pullRequest,
        gitRef: tip.ref,
        commitSha: tip.sha,
        githubDeliveryId: delivery.id,
        githubSource: {
          connectionId: connection.id,
          installationId,
          repositoryId: connection.repositoryId,
          repository: connection.repository,
          settings: connection.settings,
        },
      },
    });
  }
}

async function processDeliveries(prisma) {
  const work = await prisma.gitHubDelivery.findMany({
    where: { processedAt: null, attempts: { lt: 12 }, nextAttemptAt: { lte: new Date() } },
    orderBy: { nextAttemptAt: 'asc' }, take: 5,
  });
  for (const delivery of work) {
    try {
      await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw`
          SELECT id FROM "GitHubDelivery"
          WHERE id = ${delivery.id} AND "processedAt" IS NULL AND attempts = ${delivery.attempts}
          FOR UPDATE SKIP LOCKED
        `;
        if (!locked.length) return;
        await processEvent(tx, delivery);
        await tx.gitHubDelivery.update({
          where: { id: delivery.id }, data: { processedAt: new Date(), lastError: null },
        });
      }, { timeout: 60_000 });
    } catch (error) {
      await prisma.gitHubDelivery.updateMany({
        where: { id: delivery.id, processedAt: null, attempts: delivery.attempts },
        data: {
          attempts: { increment: 1 },
          nextAttemptAt: nextAttempt(delivery.attempts),
          lastError: error instanceof GitHubError ? error.message : 'Delivery processing failed.',
        },
      });
      console.error('GitHub delivery will require retry:', delivery.id);
    }
  }
}

function nextAttempt(attempts) {
  return new Date(Date.now() + Math.min(3600, 15 * 2 ** attempts) * 1000);
}

async function reportStatuses(prisma) {
  if (process.env.GITHUB_REPORT_STATUSES !== 'true') return;
  const publicUrl = process.env.CLOUDSCALE_PUBLIC_URL || process.env.NEXTAUTH_URL;
  if (!publicUrl || !URL.canParse(publicUrl)) return;
  const base = new URL(publicUrl);
  if (base.protocol !== 'https:' || base.username || base.password) return;
  await prisma.$transaction(async (tx) => {
    const items = await tx.$queryRaw`
      SELECT id, "projectId", "githubSource", "commitSha", "githubStatusAttempts",
        CASE
          WHEN "retirementReason" IS NOT NULL THEN "retirementReason"
          WHEN status = 'QUEUED' THEN 'queued'
          WHEN status = 'RUNNING' THEN 'success'
          WHEN status = 'FAILED' THEN 'failure'
          WHEN status = 'STOPPED' THEN 'cancelled'
          ELSE 'working'
        END AS state
      FROM "Deployment"
      WHERE "commitSha" IS NOT NULL AND "githubStatusAttempts" < 6 AND "githubStatusRetryAt" <= NOW()
        AND "githubReportedState" IS DISTINCT FROM CASE
          WHEN "retirementReason" IS NOT NULL THEN "retirementReason"
          WHEN status = 'QUEUED' THEN 'queued'
          WHEN status = 'RUNNING' THEN 'success'
          WHEN status = 'FAILED' THEN 'failure'
          WHEN status = 'STOPPED' THEN 'cancelled'
          ELSE 'working'
        END
      ORDER BY "githubStatusRetryAt" ASC LIMIT 1 FOR UPDATE SKIP LOCKED
    `;
    for (const item of items) {
      const source = item.githubSource;
      const states = {
        queued: ['pending', 'CloudScale deployment queued'],
        working: ['pending', 'CloudScale deployment in progress'],
        success: ['success', 'CloudScale workload is healthy'],
        failure: ['failure', 'CloudScale deployment failed'],
        cancelled: ['error', 'CloudScale deployment cancelled'],
        superseded: ['error', 'CloudScale deployment superseded'],
      };
      const [state, description] = states[item.state];
      try {
        const token = await installationToken(source.installationId, source.repositoryId, { statuses: 'write' });
        await github(`${repositoryPath(source.repository)}/statuses/${item.commitSha}`, token, {
          context: `CloudScale/${item.projectId}/${item.id}`,
          state, description,
          target_url: new URL(`/dashboard/deployments/${item.id}`, base).href,
        });
        await tx.deployment.update({
          where: { id: item.id }, data: { githubReportedState: item.state, githubStatusAttempts: 0 },
        });
      } catch (error) {
        await tx.deployment.update({
          where: { id: item.id },
          data: {
            githubStatusAttempts: { increment: 1 },
            githubStatusRetryAt: nextAttempt(item.githubStatusAttempts),
          },
        });
        console.error('GitHub deployment status could not be reported:', item.id);
      }
    }
  }, { timeout: 15_000 });
}

module.exports = { processDeliveries, reportStatuses };
