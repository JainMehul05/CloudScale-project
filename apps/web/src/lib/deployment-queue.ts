import { Queue } from "bullmq";
import { prisma } from "@/lib/prisma";

interface DeploymentJob {
  deploymentId: string;
  projectId: string;
  projectName: string;
  repoUrl: string;
  branch: string;
  assignedPort: number;
}



export async function enqueueDeployment(job: DeploymentJob): Promise<void> {
  const queue = new Queue<DeploymentJob>("deployment-queue", {
    connection: {
      host: process.env.REDIS_HOST || "localhost",
      port: Number(process.env.REDIS_PORT || 6379),
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 3000,
      retryStrategy: () => null,
    },
  });
  try {
    await queue.waitUntilReady();
    await queue.add("build-job", job, { jobId: job.deploymentId });
  } catch {
    const existing = await queue.getJob(job.deploymentId).catch(() => undefined);
    if (existing) return;
    await prisma.deployment.updateMany({
      where: { id: job.deploymentId, status: "QUEUED" },
      data: { status: "FAILED", failedAt: new Date(), logs: "Deployment could not be submitted to the queue." },
    });
    throw new Error("Deployment could not be submitted to the queue.");
  } finally {
    await queue.close().catch(() => undefined);
  }
}
