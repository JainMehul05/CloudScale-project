import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { EvidenceScopeError, type Redactor } from "./redact";

export interface Evidence {
  id: string;
  title: string;
  text: string;
  kind: string;
  href?: string;
}

export interface Candidate extends Evidence {
  sourceKey: string;
  deploymentId: string | null;
  logId: string | null;
}

const guides = [
  ["build", "Docker build", "A BUILDING error precedes container startup. Inspect the first failing command, its exit code, dependency lockfile, Dockerfile COPY paths and build context. Restarting cannot correct a failed image build."],
  ["health", "Container startup and health", "After Docker starts a container, the worker checks its application port. An ECONNREFUSED, timeout or health-check failure may indicate startup delay, a crash or the wrong listening port. Check the application's bind address, PORT and startup output before changing anything."],
  ["source", "Git source and revision", "CLONING failures can occur when the repository, revision or installation is unavailable. Verify the configured repository, access and exact commit. For a GitHub App deployment review its installation and repository settings."],
  ["queue", "Deployment queue", "A QUEUED deployment has not started running on a worker. Check timestamps, project activity and listener availability. Tenant records do not establish the health of the global queue or reveal other tenants' jobs."],
  ["configuration", "Environment configuration", "For a missing environment variable, compare the variable name and deployment environment in project settings with what the application requires. Never paste its value in chat or logs."],
  ["rollback", "Revision recovery", "A rollback deploys a prior known revision through the normal deployment pipeline. Verify the selected project, environment and commit first. An application rollback does not reverse database migrations or restore old secret values."],
];

function sharedGuides(): Candidate[] {
  return guides.map(([key, title, text]) => ({
    id: `guide:${key}`, sourceKey: `guide:${key}`, title, text, kind: "runbook",
    deploymentId: null, logId: null,
  }));
}

interface LogRow { id: string; stage: string; message: string; timestamp: Date; traceId: string | null }

export async function readCandidates(userId: string, deploymentId: string, clean: Redactor): Promise<Candidate[]> {
  const deployment = await prisma.deployment.findFirst({
    where: { id: deploymentId, project: { userId } },
    select: {
      id: true, projectId: true, createdAt: true, updatedAt: true, startedAt: true, completedAt: true, failedAt: true,
      status: true, environment: true, commitSha: true, trigger: true, pullRequest: true,
      gitRef: true, resourcesRemovedAt: true,
    },
  });
  if (!deployment) throw new EvidenceScopeError();
  const previous = await prisma.deployment.findFirst({
    where: {
      id: { not: deploymentId }, project: { userId }, projectId: deployment.projectId, environment: deployment.environment,
      pullRequest: deployment.pullRequest, createdAt: { lt: deployment.createdAt },
    },
    select: { id: true, createdAt: true, status: true, commitSha: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  // Prefer events near the failure, even if cleanup or retries append newer records.
  // Preserve one event as a unit. Oversized records are omitted before transport.
  const since = new Date(Date.now() - 30 * 86400_000);
  const logs = await prisma.$queryRaw<LogRow[]>(Prisma.sql`
    SELECT l.id, l.stage, l.timestamp, l."traceId",
      CASE WHEN octet_length(l.message) <= 8192 THEN l.message ELSE '[oversized log record omitted]' END AS message
    FROM "DeploymentLog" l JOIN "Deployment" d ON d.id = l."deploymentId"
    JOIN "Project" p ON p.id = d."projectId"
    WHERE d.id = ${deploymentId} AND p."userId" = ${userId} AND l.timestamp >= ${since}
    ORDER BY l.timestamp DESC, l.id DESC LIMIT 24
  `);
  const href = `/dashboard/deployments/${encodeURIComponent(deploymentId)}`;
  const detail = [
    `Status ${deployment.status} in ${deployment.environment}, triggered by ${deployment.trigger}.`,
    `Created ${deployment.createdAt.toISOString()}. Last updated ${deployment.updatedAt.toISOString()}.`,
    deployment.startedAt && `Started ${deployment.startedAt.toISOString()}.`,
    deployment.completedAt && `Completed ${deployment.completedAt.toISOString()}.`,
    deployment.failedAt && `Failed ${deployment.failedAt.toISOString()}.`,
    deployment.commitSha && `Revision ${deployment.commitSha}.`,
    deployment.gitRef && `Ref ${deployment.gitRef}.`,
    deployment.resourcesRemovedAt && `Resources removed ${deployment.resourcesRemovedAt.toISOString()}.`,
  ].filter(Boolean).join(" ");
  const facts: Candidate[] = [{
    id: "state", sourceKey: `state:${deploymentId}`, title: "Deployment record", kind: "deployment",
    text: clean(detail), deploymentId, logId: null, href,
  }];
  if (previous) facts.push({
    id: "previous", sourceKey: `state:${previous.id}:comparison`, title: "Previous deployment in this environment",
    text: clean(`Status ${previous.status} at ${previous.createdAt.toISOString()}. Revision ${previous.commitSha ?? "unrecorded"}.`),
    kind: "comparison", deploymentId: previous.id, logId: null, href: `/dashboard/deployments/${encodeURIComponent(previous.id)}`,
  });
  const unique = new Set<string>();
  for (const row of logs) {
    const text = clean(row.message).trim();
    if (!text || unique.has(text)) continue;
    unique.add(text);
    const title = clean(`${row.stage} · ${row.timestamp.toISOString()}`);
    const trace = row.traceId && /^[a-f0-9]{32}$/.test(row.traceId) ? ` Correlation ID ${row.traceId}.` : "";
    // Keep the end of a long multi-line record, which normally holds its terminating error.
    const excerpt = text.length > 800 ? `${text.slice(0, 350)} […] ${text.slice(-435)}` : text;
    facts.push({
      id: `log:${row.id}`, sourceKey: `log:${row.id}`, title, text: excerpt + trace, kind: "log",
      deploymentId, logId: row.id, href,
    });
    if (unique.size === 12) break;
  }
  return [...facts, ...sharedGuides()];
}
