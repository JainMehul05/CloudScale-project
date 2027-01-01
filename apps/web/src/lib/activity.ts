import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";

import { ActivityAction } from "./activity-presentation";
export { ActivityAction } from "./activity-presentation";

export interface ActivityLogData {
  userId: string;
  action: ActivityAction;
  metadata?: Prisma.InputJsonValue;
}

export async function createActivityLog(data: ActivityLogData): Promise<void> {
  try {
    await prisma.activityLog.create({
      data: {
        userId: data.userId,
        action: data.action,
        metadata: data.metadata as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    console.error("[Activity] Failed to create activity log:", error);
  }
}

export async function getActivityLogs(
  userId: string,
  options?: { limit?: number; offset?: number; action?: ActivityAction }
) {
  const { limit = 20, offset = 0, action } = options || {};
  return prisma.activityLog.findMany({
    where: {
      userId,
      ...(action ? { action } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    skip: offset,
  });
}
