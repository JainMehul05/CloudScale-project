import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  consumeOtpChallenge,
  createOtpChallenge,
  generateOtpCode,
  generatePasswordResetToken,
  hashOtpCode,
  hashPasswordResetToken,
  OTP_MAX_ATTEMPTS,
  verifyOtpHash,
} from "../auth-otp";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  updateMany: vi.fn(),
  create: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        emailOtpChallenge: {
          findFirst: mocks.findFirst,
          updateMany: mocks.updateMany,
          create: mocks.create,
        },
      }),
  },
}));

describe("auth-otp security helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXTAUTH_SECRET = "test-secret-pepper-32-chars-minimum";
  });

  it("generates cryptographically valid 6-digit OTPs and stores only HMAC hashes", async () => {
    const code = generateOtpCode();
    expect(code).toMatch(/^\d{6}$/);

    const challenge = await createOtpChallenge({
      email: "  Alice@Example.com ",
      purpose: "SIGNUP",
      name: "Alice",
      ipAddress: "127.0.0.1",
    });

    expect(challenge.code).toMatch(/^\d{6}$/);
    expect(mocks.updateMany).toHaveBeenCalledOnce();
    const saved = mocks.create.mock.calls[0][0].data;
    expect(saved.email).toBe("alice@example.com");
    expect(saved.codeHash).not.toBe(challenge.code);
    expect(saved.codeHash).toBe(hashOtpCode(challenge.id, "SIGNUP", "alice@example.com", challenge.code));
  });

  it("uses timing-safe equality and rejects mismatched lengths", () => {
    const h = hashOtpCode("cid", "LOGIN", "a@example.com", "123456");
    expect(verifyOtpHash(h, h)).toBe(true);
    expect(verifyOtpHash(h, "0".repeat(h.length))).toBe(false);
    expect(verifyOtpHash(h, "abcd")).toBe(false);
  });

  it("consumes a valid OTP atomically once and blocks replay", async () => {
    const code = "654321";
    const hash = hashOtpCode("cid-1", "LOGIN", "a@example.com", code);
    mocks.findFirst
      .mockResolvedValueOnce({
        id: "cid-1",
        codeHash: hash,
        attempts: 0,
        maxAttempts: OTP_MAX_ATTEMPTS,
        expiresAt: new Date(Date.now() + 60_000),
        name: null,
      })
      .mockResolvedValueOnce(null);
    mocks.updateMany.mockResolvedValueOnce({ count: 1 });

    expect(await consumeOtpChallenge({ email: "a@example.com", purpose: "LOGIN", code })).toEqual({
      ok: true,
      name: null,
      challengeId: "cid-1",
    });
    expect(await consumeOtpChallenge({ email: "a@example.com", purpose: "LOGIN", code })).toEqual({
      ok: false,
      reason: "missing",
    });
  });

  it("rejects expired OTP challenges", async () => {
    mocks.findFirst.mockResolvedValueOnce({
      id: "cid-exp",
      codeHash: hashOtpCode("cid-exp", "LOGIN", "a@example.com", "111111"),
      attempts: 0,
      maxAttempts: OTP_MAX_ATTEMPTS,
      expiresAt: new Date(Date.now() - 1000),
      name: null,
    });
    mocks.updateMany.mockResolvedValueOnce({ count: 1 });

    expect(await consumeOtpChallenge({ email: "a@example.com", purpose: "LOGIN", code: "111111" })).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("increments attempts and locks out the challenge on max failed tries", async () => {
    const hash = hashOtpCode("cid-2", "SIGNUP", "a@example.com", "999999");
    mocks.findFirst.mockResolvedValueOnce({
      id: "cid-2",
      codeHash: hash,
      attempts: OTP_MAX_ATTEMPTS - 1,
      maxAttempts: OTP_MAX_ATTEMPTS,
      expiresAt: new Date(Date.now() + 60_000),
      name: "Alice",
    });
    mocks.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 1 });

    const res = await consumeOtpChallenge({ email: "a@example.com", purpose: "SIGNUP", code: "000000" });
    expect(res).toEqual({ ok: false, reason: "max_attempts" });
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { attempts: { increment: 1 } },
      })
    );
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ attempts: { gte: OTP_MAX_ATTEMPTS } }),
      data: { consumedAt: expect.any(Date) },
    }));
  });

  it("hashes password reset tokens deterministically with SHA-256", () => {
    const { token, tokenHash, expiresAt } = generatePasswordResetToken();
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(tokenHash).not.toBe(token);
    expect(tokenHash).toBe(hashPasswordResetToken(token));
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
  });
});
