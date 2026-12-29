import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";
import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, createRateLimitHeaders, getClientIp } from "@/lib/ratelimit";
import { validatePassword } from "@/lib/password";
import { hashPasswordResetToken } from "@/lib/auth-otp";
import { AuditAction } from "@/lib/audit";

async function handlePOST(request: Request) {
  if (isClerkMode()) return legacyEndpointGoneResponse();
  const ip = getClientIp(request);
  const ipLimit = await checkRateLimit({ key: `reset:submit:ip:${ip}`, limit: 10, windowMs: 15 * 60 * 1000 });
  if (!ipLimit.success) {
    return NextResponse.json(
      { error: "Too many attempts. Please try again later." },
      { status: 429, headers: createRateLimitHeaders(ipLimit) }
    );
  }

  const body = await request.json().catch(() => null);
  const token = typeof body?.token === "string" ? body.token.trim() : "";
  const password = body?.password;

  if (!/^[a-f0-9]{64}$/.test(token)) {
    return NextResponse.json({ error: "Invalid or expired password reset link." }, { status: 400 });
  }
  if (typeof password !== "string" || Buffer.byteLength(password) > 72) {
    return NextResponse.json({ error: "Enter a password of 72 bytes or fewer." }, { status: 400 });
  }
  const check = validatePassword(password);
  if (!check.valid) {
    return NextResponse.json(
      { error: check.errors[0] || "Password does not meet requirements.", details: check.errors },
      { status: 400 }
    );
  }

  try {
    const tokenHash = hashPasswordResetToken(token);
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const record = await tx.passwordResetToken.findUnique({ where: { tokenHash } });
      if (!record || record.consumedAt || record.expiresAt <= now) return null;
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) return null;
      await tx.user.update({
        where: { id: record.userId },
        data: {
          password: passwordHash,
          emailVerified: now,
          failedLoginAttempts: 0,
          lockedUntil: null,
          sessionVersion: { increment: 1 },
        },
      });
      await tx.passwordResetToken.updateMany({
        where: { userId: record.userId, consumedAt: null },
        data: { consumedAt: now },
      });
      await tx.auditLog.create({
        data: {
          userId: record.userId,
          action: AuditAction.PASSWORD_RESET_COMPLETED,
          ipAddress: ip,
        },
      });
      return record.userId;
    });

    if (!result) {
      return NextResponse.json({ error: "Invalid, expired, or already used reset link." }, { status: 400 });
    }
    return NextResponse.json({ message: "Password updated. You can now sign in with your new password." });
  } catch (error) {
    console.error("[PasswordReset] Completion failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Unable to reset password right now." }, { status: 503 });
  }
}

export const POST = observeRoute("/api/auth/reset-password", "POST", handlePOST);
