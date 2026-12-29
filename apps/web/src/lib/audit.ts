import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";

export enum AuditAction {
  REGISTER_SUCCESS = "REGISTER_SUCCESS",
  REGISTER_FAILED = "REGISTER_FAILED",
  LOGIN_SUCCESS = "LOGIN_SUCCESS",
  LOGIN_FAILED = "LOGIN_FAILED",
  ACCOUNT_LOCKED = "ACCOUNT_LOCKED",
  PASSWORD_CHANGED = "PASSWORD_CHANGED",
  SESSIONS_REVOKED = "SESSIONS_REVOKED",
  LOGOUT = "LOGOUT",
  EMAIL_VERIFIED = "EMAIL_VERIFIED",
  EMAIL_VERIFICATION_FAILED = "EMAIL_VERIFICATION_FAILED",
  OTP_REQUESTED = "OTP_REQUESTED",
  OTP_FAILED = "OTP_FAILED",
  OTP_VERIFIED = "OTP_VERIFIED",
  OAUTH_ACCOUNT_LINKED = "OAUTH_ACCOUNT_LINKED",
  PASSWORD_RESET_REQUESTED = "PASSWORD_RESET_REQUESTED",
  PASSWORD_RESET_COMPLETED = "PASSWORD_RESET_COMPLETED",
  CLERK_USER_PROVISIONED = "CLERK_USER_PROVISIONED",
  CLERK_IDENTITY_CONFLICT = "CLERK_IDENTITY_CONFLICT",
  CLERK_WEBHOOK_DISABLED = "CLERK_WEBHOOK_DISABLED",
  CLERK_WEBHOOK_DELETED = "CLERK_WEBHOOK_DELETED",
}

export interface AuditLogData {
  userId?: string;
  action: AuditAction;
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string;
}

export async function createAuditLog(data: AuditLogData): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: data.userId,
        action: data.action,
        metadata: data.metadata as Prisma.InputJsonValue,
        ipAddress: data.ipAddress,
      },
    });
  } catch (error) {
    console.error("[Audit] Failed to create audit log:", error);
  }
}

export async function getAuditLogs(
  userId: string,
  options?: { limit?: number; offset?: number; action?: AuditAction }
) {
  const { limit = 50, offset = 0, action } = options || {};
  return prisma.auditLog.findMany({
    where: {
      userId,
      ...(action ? { action } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    skip: offset,
  });
}
