import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
export const OTP_MAX_ATTEMPTS = 5;
export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes

export type OtpPurpose = "SIGNUP" | "LOGIN";

function getOtpPepper(): string {
  const secret = process.env.AUTH_OTP_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("AUTH_OTP_SECRET or NEXTAUTH_SECRET must be configured.");
  }
  return secret;
}

export function generateOtpCode(): string {
  return randomInt(100000, 1000000).toString();
}

export function hashOtpCode(challengeId: string, purpose: OtpPurpose, email: string, code: string): string {
  const normalizedEmail = email.trim().toLowerCase();
  return createHmac("sha256", getOtpPepper())
    .update(`${challengeId}:${purpose}:${normalizedEmail}:${code}`)
    .digest("hex");
}

export function verifyOtpHash(expectedHex: string, candidateHex: string): boolean {
  const a = Buffer.from(expectedHex, "hex");
  const b = Buffer.from(candidateHex, "hex");
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function generatePasswordResetToken(): { token: string; tokenHash: string; expiresAt: Date } {
  const token = randomBytes(32).toString("hex");
  return {
    token,
    tokenHash: hashPasswordResetToken(token),
    expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
  };
}

export function hashPasswordResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createOtpChallenge(input: {
  email: string;
  purpose: OtpPurpose;
  name?: string | null;
  ipAddress?: string;
}): Promise<{ id: string; code: string; expiresAt: Date; resendAfter: Date }> {
  const email = input.email.trim().toLowerCase();
  const id = randomUUID();
  const code = generateOtpCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);
  const resendAfter = new Date(now.getTime() + OTP_RESEND_COOLDOWN_MS);
  const codeHash = hashOtpCode(id, input.purpose, email, code);

  await prisma.$transaction(async (tx) => {
    // Invalidate prior active challenges for this email+purpose so old codes cannot be replayed.
    await tx.emailOtpChallenge.updateMany({
      where: { email, purpose: input.purpose, consumedAt: null },
      data: { consumedAt: now },
    });
    await tx.emailOtpChallenge.create({
      data: {
        id,
        email,
        purpose: input.purpose,
        name: input.name ? input.name.trim().slice(0, 100) : null,
        codeHash,
        attempts: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        expiresAt,
        resendAfter,
        ipAddress: input.ipAddress ?? null,
      },
    });
  });

  return { id, code, expiresAt, resendAfter };
}

export type ConsumeOtpResult =
  | { ok: true; name: string | null; challengeId: string }
  | { ok: false; reason: "missing" | "expired" | "max_attempts" | "invalid" };

export async function consumeOtpChallenge(input: {
  email: string;
  purpose: OtpPurpose;
  code: string;
}): Promise<ConsumeOtpResult> {
  const email = input.email.trim().toLowerCase();
  if (!/^\d{6}$/.test(input.code)) {
    return { ok: false, reason: "invalid" };
  }

  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const challenge = await tx.emailOtpChallenge.findFirst({
      where: { email, purpose: input.purpose, consumedAt: null },
      orderBy: { createdAt: "desc" },
    });

    if (!challenge) {
      return { ok: false, reason: "missing" };
    }
    if (challenge.expiresAt <= now) {
      await tx.emailOtpChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: now },
      });
      return { ok: false, reason: "expired" };
    }
    if (challenge.attempts >= challenge.maxAttempts) {
      await tx.emailOtpChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: now },
      });
      return { ok: false, reason: "max_attempts" };
    }

    const candidateHash = hashOtpCode(challenge.id, input.purpose, email, input.code);
    const match = verifyOtpHash(challenge.codeHash, candidateHash);

    if (!match) {
      const incremented = await tx.emailOtpChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null, expiresAt: { gt: now }, attempts: { lt: challenge.maxAttempts } },
        data: { attempts: { increment: 1 } },
      });
      if (!incremented.count) return { ok: false, reason: "max_attempts" };
      const exhausted = await tx.emailOtpChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null, attempts: { gte: challenge.maxAttempts } },
        data: { consumedAt: now },
      });
      return { ok: false, reason: exhausted.count ? "max_attempts" : "invalid" };
    }

    const consumed = await tx.emailOtpChallenge.updateMany({
      where: {
        id: challenge.id,
        consumedAt: null,
        expiresAt: { gt: now },
        attempts: { lt: challenge.maxAttempts },
      },
      data: { consumedAt: now },
    });

    if (consumed.count !== 1) {
      return { ok: false, reason: "expired" };
    }

    return { ok: true, name: challenge.name, challengeId: challenge.id };
  });
}
