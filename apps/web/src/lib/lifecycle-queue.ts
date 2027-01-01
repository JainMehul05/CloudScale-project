import { Queue, QueueEvents, type Job } from "bullmq";
import { redisConnectionOptions, redisQueuePrefix } from "../../../../packages/redis.cjs";

export const LIFECYCLE_QUEUE = "lifecycle-queue";

export type LifecycleJobPayload =
  | {
      action: "stop";
      deploymentId: string;
      projectId: string;
      containerId: string | null;
    }
  | {
      action: "delete";
      deploymentId: string;
      projectId: string;
      containerId: string | null;
      imageName: string | null;
    };

export type LifecycleJobResult =
  | { ok: true; status: number; message: string }
  | { ok: false; status: number; error: string };

export class LifecycleQueueError extends Error {
  constructor(
    public readonly code: "unavailable" | "timeout" | "failed",
    message: string
  ) {
    super(message);
    this.name = "LifecycleQueueError";
  }
}

function redisBaseOptions() {
  const connection = redisConnectionOptions();
  return {
    ...connection,
    enableOfflineQueue: false,
    connectTimeout: connection.tls ? 5000 : 3000,
    retryStrategy: () => null,
  };
}

async function waitForResult(
  job: Job<LifecycleJobPayload, LifecycleJobResult>,
  queueEvents: QueueEvents,
  timeoutMs: number
): Promise<LifecycleJobResult> {
  try {
    return (await job.waitUntilFinished(queueEvents, timeoutMs)) as LifecycleJobResult;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/timed out/i.test(message)) {
      throw new LifecycleQueueError(
        "timeout",
        "Timed out waiting for the deployment worker to complete this operation."
      );
    }
    throw new LifecycleQueueError("failed", "Deployment worker failed to complete this operation.");
  }
}

export async function requestContainerLifecycle(
  payload: LifecycleJobPayload,
  timeoutMs = 35000
): Promise<LifecycleJobResult> {
  const prefix = redisQueuePrefix();
  const queue = new Queue<LifecycleJobPayload, LifecycleJobResult>(LIFECYCLE_QUEUE, {
    prefix,
    connection: {
      ...redisBaseOptions(),
      maxRetriesPerRequest: 1,
    },
  });
  const queueEvents = new QueueEvents(LIFECYCLE_QUEUE, {
    prefix,
    connection: {
      ...redisBaseOptions(),
      maxRetriesPerRequest: null,
    },
  });
  queue.on("error", () => undefined);
  queueEvents.on("error", () => undefined);

  const jobId =
    payload.action === "stop"
      ? `stop-${payload.deploymentId}-${payload.containerId ?? "none"}`
      : `delete-${payload.deploymentId}`;

  try {
    try {
      await Promise.all([queue.waitUntilReady(), queueEvents.waitUntilReady()]);
    } catch {
      throw new LifecycleQueueError(
        "unavailable",
        "Deployment lifecycle queue is unavailable. Please try again shortly."
      );
    }

    // Never return a cached non-ok result (e.g. transient 409) from a retained completed job.
    const existing = await queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === "completed" || state === "failed") {
        const value = existing.returnvalue as LifecycleJobResult | undefined;
        if (state === "completed" && value?.ok === true) {
          return value;
        }
        await existing.remove().catch(() => undefined);
      } else {
        return await waitForResult(existing, queueEvents, timeoutMs);
      }
    }

    const job = await queue.add(payload.action, payload, {
      jobId,
      attempts: 2,
      backoff: { type: "fixed", delay: 1000 },
      removeOnComplete: { age: 15, count: 200 },
      removeOnFail: true,
    });

    return await waitForResult(job, queueEvents, timeoutMs);
  } finally {
    await Promise.allSettled([queueEvents.close(), queue.close()]);
  }
}
