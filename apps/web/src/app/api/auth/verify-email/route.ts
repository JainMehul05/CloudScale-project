import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";
import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashVerificationToken } from "@/lib/email";
import { AuditAction } from "@/lib/audit";

async function handleGET(request: Request) {
  if (isClerkMode()) return legacyEndpointGoneResponse();
  const token = new URL(request.url).searchParams.get("token");
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    return NextResponse.json({ error: "Invalid or expired verification token" }, { status: 400 });
  }

  try {
    const verified = await prisma.$transaction(async (tx) => {
      const digest = hashVerificationToken(token);
      const now = new Date();
      const stored = await tx.verificationToken.findUnique({ where: { token: digest } });
      if (!stored) return false;
      const consumed = await tx.verificationToken.deleteMany({ where: { token: digest, expires: { gt: now } } });
      if (!consumed.count) return false;
      const user = await tx.user.findUnique({ where: { email: stored.identifier }, select: { id: true } });
      if (!user) return false;
      const updated = await tx.user.updateMany({ where: { id: user.id, emailVerified: null }, data: { emailVerified: now } });
      if (!updated.count) return false;
      await tx.auditLog.create({ data: { userId: user.id, action: AuditAction.EMAIL_VERIFIED } });
      return true;
    });
    return verified
      ? NextResponse.json({ message: "Email verified successfully. You can now sign in." })
      : NextResponse.json({ error: "Invalid, expired, or already used verification token" }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Verification unavailable. Please retry." }, { status: 503 });
  }
}

export const GET = observeRoute("/api/auth/verify-email", "GET", handleGET);
