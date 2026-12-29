import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  updateUser: vi.fn(),
  audit: vi.fn(),
  hash: vi.fn(),
}));

vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash } }));
vi.mock("@/lib/ratelimit", () => ({
  checkRateLimit: mocks.checkRateLimit,
  getClientIp: () => "127.0.0.1",
  createRateLimitHeaders: () => ({}),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        passwordResetToken: { findUnique: mocks.findUnique, updateMany: mocks.updateMany },
        user: { update: mocks.updateUser },
        auditLog: { create: mocks.audit },
      }),
  },
}));
vi.mock("@/lib/audit", () => ({
  AuditAction: { PASSWORD_RESET_COMPLETED: "PASSWORD_RESET_COMPLETED" },
}));

const req = (body: object) =>
  new Request("http://localhost/api/auth/reset-password", {
    method: "POST",
    body: JSON.stringify(body),
  });

const validToken = "a".repeat(64);
const validPassword = "NewStrong!Password2026";

describe("POST /api/auth/reset-password", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CLOUDSCALE_AUTH_PROVIDER = "legacy-authjs";
    process.env.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK = "1";
    mocks.checkRateLimit.mockResolvedValue({ success: true });
    mocks.hash.mockResolvedValue("bcrypt-hash");
  });

  it("returns 410 Gone when Clerk is active", async () => {
    process.env.CLOUDSCALE_AUTH_PROVIDER = "clerk";
    process.env.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK = "0";
    expect((await POST(req({ token: validToken, password: validPassword }))).status).toBe(410);
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("rejects invalid tokens and weak passwords", async () => {
    expect((await POST(req({ token: "bad", password: validPassword }))).status).toBe(400);
    expect((await POST(req({ token: validToken, password: "weak" }))).status).toBe(400);
  });

  it("rejects expired or already consumed tokens", async () => {
    mocks.findUnique.mockResolvedValueOnce({
      id: "rt-1",
      userId: "u-1",
      consumedAt: null,
      expiresAt: new Date(Date.now() - 1000),
    });
    expect((await POST(req({ token: validToken, password: validPassword }))).status).toBe(400);
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("atomically resets password, clears lock, and increments sessionVersion", async () => {
    mocks.findUnique.mockResolvedValueOnce({
      id: "rt-2",
      userId: "u-1",
      consumedAt: null,
      expiresAt: new Date(Date.now() + 600_000),
    });
    mocks.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    const res = await POST(req({ token: validToken, password: validPassword }));
    expect(res.status).toBe(200);
    expect(mocks.updateUser).toHaveBeenCalledWith({
      where: { id: "u-1" },
      data: expect.objectContaining({
        password: "bcrypt-hash",
        failedLoginAttempts: 0,
        lockedUntil: null,
        sessionVersion: { increment: 1 },
      }),
    });
    expect(mocks.audit).toHaveBeenCalledOnce();
  });
});
