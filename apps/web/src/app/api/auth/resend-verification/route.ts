import { isClerkMode, legacyEndpointGoneResponse } from "@/lib/auth-mode";
import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateVerificationToken, sendVerificationEmail, isEmailDeliveryConfigured } from "@/lib/email";
import { checkRateLimit, getClientIp } from "@/lib/ratelimit";

async function handlePOST(request: Request) {
  if (isClerkMode()) return legacyEndpointGoneResponse();
  const ip = getClientIp(request);
  const limit = await checkRateLimit({ key: `verify:resend:${ip}`, limit: 5, windowMs: 3600000 });
  if (!limit.success) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Invalid email." }, { status: 400 });
  if (!isEmailDeliveryConfigured()) return NextResponse.json({ error: "Email delivery is not configured on this host." }, { status: 503 });
  const cooldown = await checkRateLimit({ key: `verify:resend:email:${email}`, limit: 1, windowMs: 60000 });
  if (!cooldown.success) return NextResponse.json({ error: "Please wait before requesting another email." }, { status: 429 });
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
