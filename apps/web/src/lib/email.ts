import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";

export interface EmailVerificationToken {
  token: string;
  expires: Date;
  email: string;
}

export async function generateVerificationToken(email: string): Promise<EmailVerificationToken> {
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

  await prisma.verificationToken.create({
    data: {
      identifier: email.toLowerCase(),
      token: hashVerificationToken(token),
      expires,
    },
  });

  return { token, expires, email: email.toLowerCase() };
}

export function hashVerificationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function consumeVerificationToken(token: string): Promise<EmailVerificationToken | null> {
  const stored = await prisma.verificationToken.findUnique({
    where: { token: hashVerificationToken(token) },
  });

  if (!stored) {
    return null;
  }

  if (stored.expires < new Date()) {
    await prisma.verificationToken.delete({ where: { token: hashVerificationToken(token) } });
    return null;
  }

  await prisma.verificationToken.delete({ where: { token: hashVerificationToken(token) } });
  return { token: stored.token, expires: stored.expires, email: stored.identifier };
}

export async function sendVerificationEmail(email: string, token: string): Promise<void> {
  const endpoint = process.env.VERIFICATION_MAIL_ENDPOINT;
  if (!endpoint) throw new Error("Verification email delivery is not configured");
  const url = new URL("/auth/verify-email", process.env.NEXTAUTH_URL || "http://localhost:3000");
  url.searchParams.set("token", token);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.VERIFICATION_MAIL_API_KEY) {
    headers.Authorization = `Bearer ${process.env.VERIFICATION_MAIL_API_KEY}`;
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(10000),
    redirect: "error",
    body: JSON.stringify({ from: process.env.VERIFICATION_MAIL_FROM, to: [email], subject: "Verify your CloudScale account", text: `Verify your email: ${url}` }),
  });
  if (!response.ok) throw new Error("Verification email delivery failed");
}
