export type DeploymentLogEntry = { id?: string; stage?: string; message: string; timestamp?: string; traceId?: string };
export const pipeline = [
  ["QUEUED", "Queue"], ["VALIDATING", "Validate"], ["CLONING", "Clone"], ["DETECTING", "Detect"],
  ["BUILDING", "Build"], ["STARTING", "Start"], ["HEALTH_CHECK", "Health check"], ["RUNNING", "Run"],
] as const;

export function inferFailedStage(logs: DeploymentLogEntry[]) {
  const reported = [...logs].reverse().find(log => log.stage === "FAILED" &&
    /\b(QUEUED|VALIDATING|CLONING|DETECTING|BUILDING|STARTING|HEALTH_CHECK|RUNNING) failed\b/.test(log.message));
  const stage = reported?.message.match(/\b(QUEUED|VALIDATING|CLONING|DETECTING|BUILDING|STARTING|HEALTH_CHECK|RUNNING) failed\b/)?.[1];
  const entry = reported ?? [...logs].reverse().find(log => log.stage === "FAILED");
  return { stage, message: entry?.message, entry };
}

export function normalizeLog(input: unknown): DeploymentLogEntry | null {
  if (!input || typeof input !== "object" || !("message" in input) || typeof input.message !== "string") return null;
  const { message } = input;
  const record = input as Partial<DeploymentLogEntry>;
  return { message: message.slice(0,8192),
    ...(typeof record.id === "string" && { id: record.id }),
    ...(typeof record.stage === "string" && { stage: record.stage }),
    ...(typeof record.timestamp === "string" && { timestamp: record.timestamp }),
    ...(typeof record.traceId === "string" && { traceId: record.traceId }),
  };
}

export function mergeLogs(current: DeploymentLogEntry[], incoming: DeploymentLogEntry[], limit = 400) {
  const keys = new Set(current.map(item => item.id).filter(Boolean));
  const next = [...current];
  for (const entry of incoming) {
    if (entry.id && keys.has(entry.id)) continue;
    if (entry.id) keys.add(entry.id);
    next.push(entry);
  }
  return next.slice(-limit);
}

// Close SSE streams cleanly before Vercel's 300s serverless task limit so clients
// reconnect smoothly instead of triggering runtime timeout errors.
export function resolveLogStreamMaxMs(env: NodeJS.ProcessEnv = process.env): number {
  return env.VERCEL ? 240_000 : 15 * 60_000;
}
