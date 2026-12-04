import { Prisma, type Deployment } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export async function requeueGitHubDeployment(deployment: Deployment) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${deployment.projectId} FOR UPDATE`;
    const current = await tx.deployment.findUnique({ where: { id: deployment.id } });
    const source = current?.githubSource as { connectionId?: string } | null;
    if (!current || current.retirementReason || !source || !current.commitSha || current.status !== deployment.status) return null;
    const connection = await tx.gitHubConnection.findUnique({ where: { projectId: current.projectId } });
    if (!connection || connection.id !== source.connectionId ||
        (current.trigger === "GITHUB_PULL_REQUEST" && !connection.previews)) return null;
    const latest = await tx.deployment.findFirst({
      where: {
        projectId: current.projectId, trigger: current.trigger, pullRequest: current.pullRequest, retirementReason: null,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    if (latest?.id !== current.id) return null;
    return tx.deployment.create({
      data: {
        projectId: current.projectId, environment: current.environment, trigger: current.trigger,
        pullRequest: current.pullRequest, commitSha: current.commitSha, gitRef: current.gitRef,
        githubSource: current.githubSource as Prisma.InputJsonValue,
      },
    });
  });
}
