import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { redactText } from "@/lib/telemetry";
import { workloadSamples } from "@/lib/workload-samples";

export const windows = { "15m": 15, "1h": 60, "6h": 360, "24h": 1440 } as const;
export type MonitoringWindow = keyof typeof windows;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const failureStages = ["FAILED", "ERROR"];
const warningStages = ["WARNING", "WARN", "STALLED"];

export function parseFilters(params: URLSearchParams) {
  const range = params.get("range") ?? "1h";
  const level = params.get("level") ?? "all";
  const query = (params.get("q") ?? "").trim();
  const deploymentId = params.get("deploymentId") ?? "";
  const cursor = params.get("cursor") ?? "";
  const [timestamp, id, extra] = cursor.split("_");
  const cursorDate = new Date(timestamp);
  if (!Object.hasOwn(windows, range) || !["all", "info", "warn", "error"].includes(level) ||
      query.length > 96 || (deploymentId && !uuid.test(deploymentId)) ||
      (cursor && (extra || !Number.isFinite(cursorDate.getTime()) || !uuid.test(id ?? "")))) return null;
  return {
    range: range as MonitoringWindow,
    level,
    query,
    deploymentId,
    before: cursor ? { timestamp: cursorDate, id } : null,
  };
}

export async function monitoringOverview(userId: string, range: MonitoringWindow, now = new Date()) {
  const start = new Date(now.getTime() - windows[range] * 60_000);
  const project = { userId };
  const [counts, retiredRunning, samples] = await Promise.all([
    prisma.deployment.groupBy({ where: { project, retirementReason: null }, by: ["status"], _count: { _all: true } }),
    prisma.deployment.count({ where: { project, retirementReason: { not: null } } }),
    prisma.deployment.findMany({
      where: { project, createdAt: { gte: start } }, take: 501,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true, status: true, startedAt: true, completedAt: true, failedAt: true, createdAt: true,
        environment: true, retirementReason: true, project: { select: { name: true } },
      },
    }),
  ]);
  const results = samples.slice(0, 500);
  const running = results.filter(row => row.status === "RUNNING" && !row.retirementReason).slice(0, 6);
  const resources = (await Promise.all(running.map(async row => ({
    id: row.id, projectName: row.project.name, samples: await workloadSamples(row.id),
  })))).filter(row => row.samples.length);
  const bucketCount = 12;
  const bucketSize = (now.getTime() - start.getTime()) / bucketCount;
  const timeline = Array.from({ length: bucketCount }, (_, i) => ({
    from: new Date(start.getTime() + bucketSize * i).toISOString(), succeeded: 0, failed: 0, other: 0,
  }));
  const durations = [];
  for (const deployment of results) {
    const index = Math.max(0, Math.min(bucketCount - 1, Math.floor((deployment.createdAt.getTime() - start.getTime()) / bucketSize)));
    if (deployment.failedAt || deployment.status === "FAILED") timeline[index].failed++;
    else if (deployment.status === "RUNNING" || (deployment.status === "STOPPED" && deployment.completedAt)) timeline[index].succeeded++;
    else timeline[index].other++;
    const finished = deployment.failedAt ?? deployment.completedAt;
    if (deployment.startedAt && finished && finished >= deployment.startedAt) {
      durations.push(finished.getTime() - deployment.startedAt.getTime());
    }
  }
  durations.sort((a, b) => a - b);
  const statusCounts = Object.fromEntries(counts.map((group) => [group.status, group._count._all])) as Record<string, number>;
  if (retiredRunning > 0) statusCounts.STOPPED = (statusCounts.STOPPED ?? 0) + retiredRunning;
  return {
    generatedAt: now.toISOString(),
    counts: statusCounts,
    timeline,
    durationP95: durations.length ? durations[Math.ceil(durations.length * 0.95) - 1] : null,
    truncated: samples.length > results.length,
    resources,
    deployments: results.slice(0, 12),
    failures: results.filter((deployment) => deployment.status === "FAILED").slice(0, 12),
  };
}

export async function monitoringLogs(userId: string, filters: NonNullable<ReturnType<typeof parseFilters>>) {
  const deployment = { project: { userId }, ...(filters.deploymentId ? { id: filters.deploymentId } : {}) };
  if (filters.deploymentId && !await prisma.deployment.findFirst({ where: deployment, select: { id: true } })) {
    return null;
  }
  const where: Prisma.DeploymentLogWhereInput = {
    deployment,
    timestamp: { gte: new Date(Date.now() - windows[filters.range] * 60_000) },
    ...(filters.level === "error" && { stage: { in: failureStages } }),
    ...(filters.level === "warn" && { stage: { in: warningStages } }),
    ...(filters.level === "info" && { stage: { notIn: [...failureStages, ...warningStages] } }),
    ...(filters.before && { OR: [
      { timestamp: { lt: filters.before.timestamp } },
      { timestamp: filters.before.timestamp, id: { lt: filters.before.id } },
    ] }),
  };
  const rows = await prisma.deploymentLog.findMany({
    where, take: 101, orderBy: [{ timestamp: "desc" }, { id: "desc" }],
    select: {
      id: true, timestamp: true, stage: true, message: true, deploymentId: true, traceId: true,
      deployment: { select: { project: { select: { name: true } } } },
    },
  });
  const last = rows[99];
  const query = filters.query.toLowerCase();
  return {
    nextCursor: rows.length > 100 && last ? `${last.timestamp.toISOString()}_${last.id}` : null,
    logs: rows.slice(0, 100).map(({ deployment, ...row }) => ({
      ...row, projectName: deployment.project.name, message: redactText(row.message),
      level: failureStages.includes(row.stage) ? "error" : warningStages.includes(row.stage) ? "warn" : "info",
    })).filter((row) => !query || row.message.toLowerCase().includes(query)),
  };
}
