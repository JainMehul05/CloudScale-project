import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";
import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp, createRateLimitHeaders } from "@/lib/ratelimit";
import { validatePassword } from "@/lib/password";
import { createAuditLog, AuditAction } from "@/lib/audit";
import { generateVerificationToken, isEmailDeliveryConfigured, sendVerificationEmail } from "@/lib/email";

const registrationMessage = "If further verification is required, check your email for a verification link.";

async function handlePOST(request: Request) {
  if (isClerkMode()) return legacyEndpointGoneResponse();
  const ip = getClientIp(request);
  const limit = await checkRateLimit({ key: `register:${ip}`, limit: 5, windowMs: 3600000 });
  const headers = createRateLimitHeaders(limit);
  if (!limit.success) {
    return NextResponse.json({ error: "Too many registration attempts. Please try again later." }, { status: 429, headers });
  }

  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = body?.password;
  const rawName = typeof body?.name === "string" ? body.name.trim() : "";
  const name = rawName.length ? rawName : null;

  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email address." }, { status: 400, headers });
  }
  if (rawName.length > 100) {
    return NextResponse.json({ error: "Name must be 100 characters or fewer." }, { status: 400, headers });
  }
  if (typeof password !== "string" || Buffer.byteLength(password) > 72) {
    return NextResponse.json({ error: "Enter a password of 72 bytes or fewer." }, { status: 400, headers });
  }
  const validation = validatePassword(password);
  if (!validation.valid) {
    return NextResponse.json({ error: "Password does not meet requirements", details: validation.errors }, { status: 400, headers });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({ data: { email, name, password: hashedPassword }, select: { id: true } });
    await createAuditLog({ userId: user.id, action: AuditAction.REGISTER_SUCCESS, ipAddress: ip });
    if (isEmailDeliveryConfigured()) {
      try {
        const { token } = await generateVerificationToken(email);
        await sendVerificationEmail(email, token);
      } catch {
        console.error("[Registration] Verification delivery failed");
      }
    }
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      console.error("[Registration] Account creation failed:", error instanceof Error ? error.message : "unknown error");
      return NextResponse.json({ error: "Registration unavailable." }, { status: 503, headers });
    }
  }
  return NextResponse.json(
    {
      message: registrationMessage,
      verificationEmailConfigured: isEmailDeliveryConfigured(),
    },
    { status: 200, headers }
  );
}

export const POST = observeRoute("/api/auth/register", "POST", handlePOST);
