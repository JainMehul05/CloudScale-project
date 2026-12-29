import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  findUser: vi.fn(),
  checkRateLimit: vi.fn(),
  configured: vi.fn(),
  createOtp: vi.fn(),
  sendOtp: vi.fn(),
  sendNotice: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: mocks.findUser } } }));
vi.mock("@/lib/ratelimit", () => ({
  checkRateLimit: mocks.checkRateLimit,
  getClientIp: () => "127.0.0.1",
  createRateLimitHeaders: () => ({}),
}));
vi.mock("@/lib/auth-otp", () => ({
  OTP_RESEND_COOLDOWN_MS: 60_000,
  OTP_TTL_MS: 300_000,
  createOtpChallenge: mocks.createOtp,
}));
vi.mock("@/lib/email", () => ({
  isEmailDeliveryConfigured: mocks.configured,
  sendOtpEmail: mocks.sendOtp,
  sendExistingAccountNotice: mocks.sendNotice,
}));
vi.mock("@/lib/audit", () => ({
  createAuditLog: mocks.audit,
  AuditAction: { OTP_REQUESTED: "OTP_REQUESTED" },
}));

const req = (body: object) =>
  new Request("http://localhost/api/auth/otp/request", {
    method: "POST",
    body: JSON.stringify(body),
  });

describe("POST /api/auth/otp/request", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CLOUDSCALE_AUTH_PROVIDER = "legacy-authjs";
    process.env.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK = "1";
    mocks.configured.mockReturnValue(true);
    mocks.checkRateLimit.mockResolvedValue({ success: true, limit: 5, remaining: 4, resetMs: 60000 });
    mocks.createOtp.mockResolvedValue({ id: "cid", code: "123456" });
  });

  it("returns 410 Gone when Clerk is active", async () => {
    process.env.CLOUDSCALE_AUTH_PROVIDER = "clerk";
    process.env.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK = "0";
    expect((await POST(req({ email: "a@example.com", purpose: "LOGIN" }))).status).toBe(410);
    expect(mocks.createOtp).not.toHaveBeenCalled();
  });

  it("returns 503 when email delivery is not configured", async () => {
    mocks.configured.mockReturnValue(false);
    expect((await POST(req({ email: "a@example.com", purpose: "LOGIN" }))).status).toBe(503);
  });

  it("returns 429 on resend cooldown or rate limit", async () => {
    mocks.checkRateLimit
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ success: false, retryAfterMs: 30000, limit: 1, remaining: 0, resetMs: 30000 });
    expect((await POST(req({ email: "a@example.com", purpose: "LOGIN" }))).status).toBe(429);
    expect(mocks.sendOtp).not.toHaveBeenCalled();
  });

  it("returns identical generic 200 responses for existing vs missing LOGIN users", async () => {
    mocks.findUser.mockResolvedValueOnce(null);
    const missingRes = await POST(req({ email: "nobody@example.com", purpose: "LOGIN" }));
    expect(missingRes.status).toBe(200);
    expect(mocks.sendOtp).not.toHaveBeenCalled();

    mocks.findUser.mockResolvedValueOnce({ id: "u-1", emailVerified: new Date(), lockedUntil: null });
    const existsRes = await POST(req({ email: "real@example.com", purpose: "LOGIN" }));
    expect(existsRes.status).toBe(200);
    expect(mocks.sendOtp).toHaveBeenCalledWith("real@example.com", "123456", "LOGIN", 5);
    expect((await missingRes.json()).message).toBe((await existsRes.json()).message);
  });

  it("never creates a duplicate SIGNUP OTP challenge for an existing user", async () => {
    mocks.findUser.mockResolvedValueOnce({ id: "u-1", emailVerified: null, password: "hash", lockedUntil: null });
    const res = await POST(req({ email: "taken@example.com", purpose: "SIGNUP" }));
    expect(res.status).toBe(200);
    expect(mocks.createOtp).not.toHaveBeenCalled();
    expect(mocks.sendNotice).toHaveBeenCalledOnce();
  });
});
