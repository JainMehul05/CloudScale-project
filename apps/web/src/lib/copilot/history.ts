import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import type { Answer } from "./diagnosis";

const maxTurns = 12;
export function retentionCutoff() {
  const configured = Number(process.env.CLOUDSCALE_COPILOT_RETENTION_DAYS || 14);
  const days = Number.isFinite(configured) ? Math.min(90, Math.max(1, configured)) : 14;
  return new Date(Date.now() - days * 86400000);
}
export function conversationScope(userId: string, deploymentId: string) {
  return { userId, deploymentId, deployment: { project: { userId } }, project: { userId }, updatedAt: { gte: retentionCutoff() } };
}
export async function scopedDeployment(userId: string, deploymentId: string) {
  return prisma.deployment.findFirst({ where: { id: deploymentId, project: { userId } },
    select: { id: true, projectId: true, status: true, project: { select: { name: true } } } });
}

export async function recentConversations(userId: string, deploymentId: string) {
  return prisma.copilotConversation.findMany({ where: conversationScope(userId, deploymentId), orderBy: { updatedAt: "desc" }, take: 16,
    select: { id: true, updatedAt: true, messages: { orderBy: { createdAt: "asc" }, take: 1, select: { content: true } } } });
}
export async function previousMessages(userId: string, deploymentId: string, id: string) {
  return prisma.copilotConversation.findFirst({ where: { id, ...conversationScope(userId, deploymentId) },
    select: { messages: { take: maxTurns * 2, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { role: true, content: true } } } });
}

export async function saveTurn(userId: string, deploymentId: string, id: string | undefined, question: string, answer: Answer) {
  return prisma.$transaction(async tx => {
    const dep = await tx.deployment.findFirstOrThrow({ where: { id: deploymentId, project: { userId } }, select: { projectId: true } });
    const expiration = retentionCutoff();
    await tx.copilotConversation.deleteMany({ where: { userId, updatedAt: { lt: expiration } } });
    let conversationId = id;
    if (conversationId) {
      const updated = await tx.copilotConversation.updateMany({ where: { id: conversationId, ...conversationScope(userId, deploymentId) }, data: { updatedAt: new Date() } });
      if (!updated.count || await tx.copilotMessage.count({ where: { conversationId } }) >= maxTurns * 2) throw new Error("Conversation changed or full.");
    } else {
      const prior = await tx.copilotConversation.findMany({ where: { userId, deploymentId }, orderBy: { updatedAt: "desc" }, skip: 15, select: { id: true } });
      if (prior.length) await tx.copilotConversation.deleteMany({ where: { userId, id: { in: prior.map(row => row.id) } } });
      conversationId = (await tx.copilotConversation.create({ data: { userId, deploymentId, projectId: dep.projectId } })).id;
    }
    const started = new Date();
    await tx.copilotMessage.createMany({ data: [
      { conversationId, role: "user", content: question, createdAt: started },
      { conversationId, role: "assistant", content: answer as unknown as Prisma.InputJsonValue, createdAt: new Date(started.getTime() + 1) },
    ] });
    return conversationId;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
