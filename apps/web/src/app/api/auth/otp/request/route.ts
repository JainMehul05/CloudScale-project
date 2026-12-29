import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";
import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, createRateLimitHeaders, getClientIp } from "@/lib/ratelimit";
import { createAuditLog, AuditAction } from "@/lib/audit";
import { createOtpChallenge, OTP_RESEND_COOLDOWN_MS, OTP_TTL_MS, type OtpPurpose } from "@/lib/auth-otp";
import { isEmailDeliveryConfigured, sendExistingAccountNotice, sendOtpEmail } from "@/lib/email";

const GENERIC_MESSAGE = "If this email is eligible, a 6-digit verification code has been sent.";

async function handlePOST(request: Request) {
  if (isClerkMode()) return legacyEndpointGoneResponse();
  const ip = getClientIp(request);
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const purposeRaw = typeof body?.purpose === "string" ? body.purpose.trim().toUpperCase() : "";
  const rawName = typeof body?.name === "string" ? body.name.trim() : "";

  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (purposeRaw !== "SIGNUP" && purposeRaw !== "LOGIN") {
    return NextResponse.json({ error: "Invalid OTP request purpose." }, { status: 400 });
  }
  if (rawName.length > 100) {
    return NextResponse.json({ error: "Name must be 100 characters or fewer." }, { status: 400 });
  }
  if (!isEmailDeliveryConfigured()) {
    return NextResponse.json(
      { error: "Email delivery is not configured on this host. Configure Resend or VERIFICATION_MAIL_ENDPOINT to enable email codes." },
      { status: 503 }
    );
  }

  const purpose = purposeRaw as OtpPurpose;
  const ipLimit = await checkRateLimit({ key: `otp:req:ip:${ip}`, limit: 10, windowMs: 15 * 60 * 1000 });
  if (!ipLimit.success) {
    return NextResponse.json(
      { error: "Too many code requests. Please try again later." },
      { status: 429, headers: createRateLimitHeaders(ipLimit) }
    );
  }
  const emailLimit = await checkRateLimit({ key: `otp:req:email:${email}`, limit: 5, windowMs: 15 * 60 * 1000 });
  if (!emailLimit.success) {
    return NextResponse.json(
      { error: "Too many code requests for this email. Please wait before trying again." },
      { status: 429, headers: createRateLimitHeaders(emailLimit) }
    );
  }
  const cooldown = await checkRateLimit({
    key: `otp:cooldown:${purpose}:${email}`,
    limit: 1,
    windowMs: OTP_RESEND_COOLDOWN_MS,
  });
  if (!cooldown.success) {
    return NextResponse.json(
      { error: "Please wait before requesting another code." },
      { status: 429, headers: createRateLimitHeaders(cooldown) }
    );
  }

  try {
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true, emailVerified: true, password: true, lockedUntil: true },
    });

    if (purpose === "SIGNUP") {
      if (existingUser) {
        // Avoid duplicate accounts and pre-hijacking unverified password registrations.
        try {
          await sendExistingAccountNotice(email, existingUser.emailVerified ? "signup" : "verify");
        } catch {
          console.error("[OTP] Existing account notice delivery failed");
        }
        return NextResponse.json({
          message: GENERIC_MESSAGE,
          expiresInSeconds: OTP_TTL_MS / 1000,
          cooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
        });
      }
      const challenge = await createOtpChallenge({
        email,
        purpose,
        name: rawName || null,
        ipAddress: ip,
      });
      await sendOtpEmail(email, challenge.code, purpose, Math.round(OTP_TTL_MS / 60000));
      await createAuditLog({
        action: AuditAction.OTP_REQUESTED,
        metadata: { purpose, challengeId: challenge.id },
        ipAddress: ip,
      });
    } else {
      if (existingUser?.emailVerified && !(existingUser.lockedUntil && existingUser.lockedUntil > new Date())) {
        const challenge = await createOtpChallenge({
          email,
          purpose,
          ipAddress: ip,
        });
        await sendOtpEmail(email, challenge.code, purpose, Math.round(OTP_TTL_MS / 60000));
        await createAuditLog({
          userId: existingUser.id,
          action: AuditAction.OTP_REQUESTED,
          metadata: { purpose, challengeId: challenge.id },
          ipAddress: ip,
        });
      }
    }

    return NextResponse.json(
      {
        message: GENERIC_MESSAGE,
        expiresInSeconds: OTP_TTL_MS / 1000,
        cooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
      },
      { headers: createRateLimitHeaders(emailLimit) }
    );
  } catch (error) {
    console.error("[OTP] Failed to issue code:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Unable to send verification code right now." }, { status: 503 });
  }
}

export const POST = observeRoute("/api/auth/otp/request", "POST", handlePOST);
