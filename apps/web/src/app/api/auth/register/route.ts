import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, getClientIp, createRateLimitHeaders } from "@/lib/ratelimit";
import { validatePassword } from "@/lib/password";
import { createAuditLog, AuditAction } from "@/lib/audit";
import { generateVerificationToken, sendVerificationEmail } from "@/lib/email";

const registrationMessage = "If further verification is required, check your email for a verification link.";

async function handlePOST(request: Request) {
  const ip = getClientIp(request);
  const limit = await checkRateLimit({ key: `register:${ip}`, limit: 5, windowMs: 3600000 });
  const headers = createRateLimitHeaders(limit);
  if (!limit.success) {
    return NextResponse.json({ error: "Too many registration attempts." }, { status: 429, headers });
  }

  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = body?.password;
  const name = typeof body?.name === "string" ? body.name.trim() : null;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== "string" || Buffer.byteLength(password) > 72 || (name && name.length > 100)) {
    return NextResponse.json({ error: "Invalid registration details." }, { status: 400, headers });
  }
  const validation = validatePassword(password);
  if (!validation.valid) {
    return NextResponse.json({ error: "Password does not meet requirements", details: validation.errors }, { status: 400, headers });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({ data: { email, name, password: hashedPassword }, select: { id: true } });
    await createAuditLog({ userId: user.id, action: AuditAction.REGISTER_SUCCESS, ipAddress: ip });
    try {
      const { token } = await generateVerificationToken(email);
      await sendVerificationEmail(email, token);
    } catch {
      console.error("[Registration] Verification delivery failed");
    }
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) {
      return NextResponse.json({ error: "Registration unavailable." }, { status: 503, headers });
    }
  }
  return NextResponse.json({ message: registrationMessage }, { status: 200, headers });
}

export const POST = observeRoute("/api/auth/register", "POST", handlePOST);
