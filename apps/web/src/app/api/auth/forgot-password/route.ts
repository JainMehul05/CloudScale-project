import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";
import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, createRateLimitHeaders, getClientIp } from "@/lib/ratelimit";
import { AuditAction, createAuditLog } from "@/lib/audit";
import { generatePasswordResetToken } from "@/lib/auth-otp";
import { isEmailDeliveryConfigured, sendPasswordResetEmail } from "@/lib/email";

const GENERIC_MESSAGE = "If an account exists for that email, a password reset link has been sent.";

async function handlePOST(request: Request) {
  if (isClerkMode()) return legacyEndpointGoneResponse();
  const ip = getClientIp(request);
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";

  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (!isEmailDeliveryConfigured()) {
    return NextResponse.json(
      { error: "Email delivery is not configured on this host. Configure Resend or VERIFICATION_MAIL_ENDPOINT to enable password reset." },
      { status: 503 }
    );
  }

  const ipLimit = await checkRateLimit({ key: `reset:req:ip:${ip}`, limit: 5, windowMs: 15 * 60 * 1000 });
  if (!ipLimit.success) {
    return NextResponse.json(
      { error: "Too many password reset requests. Please try again later." },
      { status: 429, headers: createRateLimitHeaders(ipLimit) }
    );
  }
  const emailLimit = await checkRateLimit({ key: `reset:req:email:${email}`, limit: 3, windowMs: 15 * 60 * 1000 });
  if (!emailLimit.success) {
    return NextResponse.json(
      { error: "Too many password reset requests for this email." },
      { status: 429, headers: createRateLimitHeaders(emailLimit) }
    );
  }
  const cooldown = await checkRateLimit({ key: `reset:cooldown:${email}`, limit: 1, windowMs: 60 * 1000 });
  if (!cooldown.success) {
    return NextResponse.json(
      { error: "Please wait a moment before requesting another reset link." },
      { status: 429, headers: createRateLimitHeaders(cooldown) }
    );
  }

  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (user) {
      const { token, tokenHash, expiresAt } = generatePasswordResetToken();
      const now = new Date();
      await prisma.$transaction(async (tx) => {
        await tx.passwordResetToken.updateMany({
          where: { userId: user.id, consumedAt: null },
          data: { consumedAt: now },
        });
        await tx.passwordResetToken.create({
          data: { userId: user.id, tokenHash, expiresAt },
        });
      });
      await sendPasswordResetEmail(email, token);
      await createAuditLog({
        userId: user.id,
        action: AuditAction.PASSWORD_RESET_REQUESTED,
        ipAddress: ip,
      });
    }
    return NextResponse.json({ message: GENERIC_MESSAGE }, { headers: createRateLimitHeaders(emailLimit) });
  } catch (error) {
    console.error("[PasswordReset] Request failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Unable to send reset link right now." }, { status: 503 });
  }
}

export const POST = observeRoute("/api/auth/forgot-password", "POST", handlePOST);
