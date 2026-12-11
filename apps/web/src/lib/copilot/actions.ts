import { Prisma } from "@prisma/client";
import { commitPattern, github, GitHubError, grantedInstallations, installationToken, repositoryPath } from "../../../../../packages/github.cjs";
import { prisma } from "@/lib/prisma";
import { event } from "@/lib/telemetry";
import { ActionError, actionFingerprint, assertConfirmation, confirmationToken, describeAction, isActionKind, type ActionKind } from "./actions-policy";

type Db = Prisma.TransactionClient;
const deploymentFields = {
  id: true, projectId: true, createdAt: true, status: true, environment: true, trigger: true,
  commitSha: true, gitRef: true, githubSource: true, retirementReason: true, completedAt: true, failedAt: true,
} as const;
type Deployment = Prisma.DeploymentGetPayload<{ select: typeof deploymentFields }>;
type Option = { action: ActionKind; sourceDeploymentId: string; revision: string; label: string; consequence: string };
type Selection = { deploymentId: string; sourceDeploymentId: string; action: ActionKind };

const changed = () => new ActionError(409, "The deployment or its configuration changed. Review the available actions again.");
const missing = () => new ActionError(404, "Resource unavailable.");

function matchesConnection(d: Deployment, connection: { id: string; repository: string; repositoryId: string; installationId: string }) {
  const source = d.githubSource;
  return source && typeof source === "object" && !Array.isArray(source) &&
    source.connectionId === connection.id && source.installationId === connection.installationId &&
    source.repository === connection.repository && source.repositoryId === connection.repositoryId &&
    commitPattern.test(d.commitSha ?? "");
}

async function context(db: Db, userId: string, deploymentId: string) {
  const current = await db.deployment.findFirst({
    where: { id: deploymentId, project: { userId } },
    select: { ...deploymentFields, project: { select: {
      githubConnection: true, user: { select: { sessionVersion: true } },
    } } },
  });
  if (!current) throw missing();
  const connection = current.project.githubConnection;
  if (!connection || current.trigger !== "GITHUB_PUSH" || current.environment !== "PRODUCTION" ||
      current.retirementReason || !["RUNNING", "STOPPED", "FAILED"].includes(current.status) ||
      !grantedInstallations(userId).includes(connection.installationId) ||
      current.gitRef !== `refs/heads/${connection.productionBranch}` || !matchesConnection(current, connection)) return null;
  const scope = { projectId: current.projectId, trigger: "GITHUB_PUSH", environment: "PRODUCTION", pullRequest: null } as const;
  const latest = await db.deployment.findFirst({
    where: { ...scope, retirementReason: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true },
  });
  if (latest?.id !== deploymentId) return null;
  const history = await db.deployment.findMany({
    where: {
      ...scope, id: { not: deploymentId }, createdAt: { lt: current.createdAt },
      gitRef: current.gitRef, commitSha: { not: current.commitSha }, completedAt: { not: null }, failedAt: null,
      status: { in: ["RUNNING", "STOPPED"] }, OR: [{ retirementReason: "superseded" }, { retirementReason: null }],
      githubSource: { path: ["connectionId"], equals: connection.id },
    },
    select: deploymentFields, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 12,
  });
  const candidates = [current, ...history.filter(d => matchesConnection(d, connection))];
  const options: Option[] = candidates.map((d, i) => {
    const action = i === 0 ? "redeploy" : "rollback";
    return { action, sourceDeploymentId: d.id, revision: d.commitSha!, ...describeAction(action) };
  });
  return { current, connection, candidates, options };
}

export async function availableActions(userId: string, deploymentId: string) {
  return (await context(prisma, userId, deploymentId))?.options ?? [];
}

async function selected(db: Db, userId: string, input: Selection) {
  const state = await context(db, userId, input.deploymentId);
  const option = state?.options.find(o => o.action === input.action && o.sourceDeploymentId === input.sourceDeploymentId);
  const source = state?.candidates.find(d => d.id === input.sourceDeploymentId);
  if (!state || !option || !source) throw changed();
  const { current, connection } = state;
  // Version the environment without reading encrypted or decrypted secret values.
  const environment = await db.environmentVariable.findMany({
    where: { projectId: current.projectId, environment: "PRODUCTION" },
    select: { id: true, updatedAt: true }, orderBy: { id: "asc" },
  });
  const fingerprint = actionFingerprint([
    current.id, current.status, current.commitSha, current.project.user.sessionVersion, connection.id, connection.updatedAt,
    source.id, source.status, source.retirementReason, source.commitSha, source.githubSource, source.gitRef,
    source.completedAt, environment,
  ]);
  return { userId, projectId: current.projectId, option, source, connection, fingerprint };
}

export async function proposeAction(userId: string, input: Selection) {
  const result = await prisma.$transaction(async tx => {
    const { projectId, option, fingerprint } = await selected(tx, userId, input);
    await tx.copilotActionProposal.deleteMany({
      where: { userId, expiresAt: { lt: new Date(Date.now() - 7 * 86400000) } },
    });
    const proposal = await tx.copilotActionProposal.create({
      data: { userId, projectId, ...input, revision: option.revision, fingerprint, expiresAt: new Date(Date.now() + 5 * 60_000) },
    });
    await tx.auditLog.create({ data: { userId, action: "COPILOT_ACTION_PROPOSED", metadata: { id: proposal.id, projectId, ...input } } });
    return { ...option, id: proposal.id, deploymentId: input.deploymentId, expiresAt: proposal.expiresAt, confirmationToken: confirmationToken(proposal) };
  });
  event("copilot.proposed");
  return result;
}

async function ownedProposal(db: Db, userId: string, id: string) {
  const p = await db.copilotActionProposal.findFirst({ where: { id, userId, deployment: { project: { userId } } } });
  if (!p) throw missing();
  return p;
}

async function checkRevision(s: Awaited<ReturnType<typeof selected>>) {
  const { installationId, repositoryId, repository } = s.connection;
  try {
    const token = await installationToken(installationId, repositoryId, { contents: "read" });
    const commit = await github<{ sha: string }>(`${repositoryPath(repository)}/git/commits/${s.option.revision}`, token);
    if (commit.sha !== s.option.revision) throw changed();
  } catch (err) {
    if (err instanceof GitHubError && err.retryable) throw new ActionError(503, "Repository verification is temporarily unavailable.");
    throw new ActionError(409, "Repository access or the selected revision is no longer available.");
  }
}

export async function decideAction(userId: string, id: string, decision: "approve" | "reject", token: string) {
  const initial = await ownedProposal(prisma, userId, id);
  assertConfirmation(initial, token);
  if (!isActionKind(initial.action)) throw changed();
  const input: Selection = { action: initial.action, deploymentId: initial.deploymentId, sourceDeploymentId: initial.sourceDeploymentId };
  if (decision === "approve") {
    const s = await selected(prisma, userId, input);
    if (s.fingerprint !== initial.fingerprint || s.option.revision !== initial.revision) throw changed();
    await checkRevision(s);
  }
  const result = await prisma.$transaction(async tx => {
    // Share the GitHub webhook and worker promotion lock. A concurrent rebuild
    // changes the latest deployment before another proposal can pass validation.
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${initial.projectId} AND "userId" = ${userId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Deployment" WHERE id IN (${initial.deploymentId}, ${initial.sourceDeploymentId}) ORDER BY id FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR SHARE`;
    await tx.$queryRaw`SELECT id FROM "EnvironmentVariable" WHERE "projectId" = ${initial.projectId} AND environment = 'PRODUCTION' FOR SHARE`;
    const p = await ownedProposal(tx, userId, id);
    assertConfirmation(p, token);
    let resultDeploymentId: string | null = null;
    if (decision === "approve") {
      const { fingerprint, source, option } = await selected(tx, userId, input);
      if (p.fingerprint !== fingerprint || p.revision !== option.revision) throw changed();
      const next = await tx.deployment.create({
        data: {
          projectId: source.projectId, trigger: "GITHUB_PUSH", environment: "PRODUCTION",
          gitRef: source.gitRef, commitSha: p.revision, githubSource: source.githubSource as Prisma.InputJsonValue,
        }, select: { id: true },
      });
      // The existing worker recovers committed QUEUED rows by stable job ID.
      resultDeploymentId = next.id;
    }
    const state = decision === "approve" ? "APPROVED" : "REJECTED";
    const claimed = await tx.copilotActionProposal.updateMany({
      where: { id, state: "PENDING", expiresAt: { gt: new Date() } }, data: { state, decidedAt: new Date(), resultDeploymentId },
    });
    if (claimed.count !== 1) throw changed(); // rolls back any replacement row
    await tx.auditLog.create({
      data: { userId, action: `COPILOT_ACTION_${state}`, metadata: { id, deploymentId: p.deploymentId, sourceDeploymentId: p.sourceDeploymentId, revision: p.revision, resultDeploymentId } },
    });
    return { state: resultDeploymentId ? "QUEUED" : "REJECTED", resultDeploymentId };
  });
  event(decision === "approve" ? "copilot.approved" : "copilot.rejected");
  return result;
}

export async function actionStatus(userId: string, id: string) {
  const p = await ownedProposal(prisma, userId, id);
  if (p.state === "PENDING" && p.expiresAt <= new Date()) return { state: "EXPIRED" };
  if (p.state !== "APPROVED" || !p.resultDeploymentId) return { state: p.state };
  const d = await prisma.deployment.findFirst({
    where: { id: p.resultDeploymentId, projectId: p.projectId, project: { userId }, commitSha: p.revision },
    select: { status: true, retirementReason: true, completedAt: true, containerId: true },
  });
  if (!d) return { state: "REMOVED" };
  const completed = d.status === "RUNNING" && !!d.containerId && !!d.completedAt;
  const state = d.retirementReason ? "SUPERSEDED" : completed ? "RUNNING" :
    ["QUEUED", "FAILED", "STOPPED"].includes(d.status) ? d.status : "IN_PROGRESS";
  return { state, resultDeploymentId: p.resultDeploymentId, deploymentStatus: d.status, revision: p.revision };
}
