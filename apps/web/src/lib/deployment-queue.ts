import { Queue } from "bullmq";
import { prisma } from "@/lib/prisma";
import { getTraceparent, operation } from "@/lib/telemetry";
import { redisConnectionOptions, redisQueuePrefix } from "../../../../packages/redis.cjs";

interface DeploymentJob {
  deploymentId: string;
  projectId: string;
  projectName: string;
  repoUrl: string;
  branch: string;
  assignedPort: number;
  traceparent?: string;
}



export async function enqueueDeployment(job: DeploymentJob): Promise<void> {
  let queue: Queue<DeploymentJob> | undefined;
  try {
    const prefix = redisQueuePrefix();
    const connection = redisConnectionOptions();
    queue = new Queue<DeploymentJob>("deployment-queue", {
      prefix,
      connection: {
        ...connection,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        connectTimeout: connection.tls ? 5000 : 3000,
        retryStrategy: () => null,
      },
    });
    queue.on("error", () => undefined);
    await queue.waitUntilReady();
    await operation("queue.enqueue", () => queue!.add("build-job", { ...job, traceparent: getTraceparent() }, {
      jobId: job.deploymentId,
    }), { deploymentId: job.deploymentId, kind: "PRODUCER" });
  } catch {
    const existing = queue ? await queue.getJob(job.deploymentId).catch(() => undefined) : undefined;
    if (existing) return;
    await prisma.deployment.updateMany({
      where: { id: job.deploymentId, status: "QUEUED" },
      data: { status: "FAILED", failedAt: new Date(), logs: "Deployment could not be submitted to the queue." },
    });
    throw new Error("Deployment could not be submitted to the queue.");
  } finally {
    await queue?.close().catch(() => undefined);
  }
}
