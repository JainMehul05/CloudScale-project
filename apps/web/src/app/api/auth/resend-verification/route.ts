import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateVerificationToken, sendVerificationEmail } from "@/lib/email";
import { checkRateLimit, getClientIp } from "@/lib/ratelimit";

async function handlePOST(request: Request) {
  const ip = getClientIp(request);
  const limit = await checkRateLimit({ key: `verify:resend:${ip}`, limit: 5, windowMs: 3600000 });
  if (!limit.success) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254) return NextResponse.json({ error: "Invalid email." }, { status: 400 });
  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { emailVerified: true } });
    if (user && !user.emailVerified) {
      const { token } = await generateVerificationToken(email);
      await sendVerificationEmail(email, token);
    }
  } catch {
    console.error("[Verification] Resend failed");
  }
  return NextResponse.json({ message: "If verification is pending, check your email for a link." });
}

export const POST = observeRoute("/api/auth/resend-verification", "POST", handlePOST);
