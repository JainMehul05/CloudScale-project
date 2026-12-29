import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  hash: vi.fn(),
  send: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { user: { create: mocks.create } } }));
vi.mock("bcryptjs", () => ({ default: { hash: mocks.hash } }));
vi.mock("@/lib/ratelimit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ success: true }),
  getClientIp: () => "unknown",
  createRateLimitHeaders: () => ({}),
}));
vi.mock("@/lib/email", () => ({
  generateVerificationToken: vi.fn().mockResolvedValue({ token: "fixture-token" }),
  isEmailDeliveryConfigured: () => true,
  sendVerificationEmail: mocks.send,
}));
vi.mock("@/lib/audit", () => ({
  createAuditLog: mocks.audit,
  AuditAction: { REGISTER_SUCCESS: "REGISTER_SUCCESS" },
}));

const request = (email: string, password = "Fixture@2026Secure") =>
  new Request("http://localhost/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ name: "Fixture", email, password }),
  });

describe("registration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CLOUDSCALE_AUTH_PROVIDER = "legacy-authjs";
    process.env.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK = "1";
    mocks.hash.mockResolvedValue("fixture-hash");
    mocks.create.mockResolvedValue({ id: "fixture-user" });
  });

  it("returns 410 Gone when Clerk is active", async () => {
    process.env.CLOUDSCALE_AUTH_PROVIDER = "clerk";
    process.env.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK = "0";
    expect((await POST(request("fixture@example.com"))).status).toBe(410);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("normalizes email and writes only the password hash", async () => {
    const result = await POST(request("  Fixture@Example.com "));
    expect(result.status).toBe(200);
    expect(mocks.create).toHaveBeenCalledWith({
      data: { name: "Fixture", email: "fixture@example.com", password: "fixture-hash" },
      select: { id: true },
    });
  });

  it("rejects invalid details before writing an account", async () => {
    expect((await POST(request("invalid", "weak"))).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("uses the same public response for a concurrent uniqueness conflict", async () => {
    mocks.create.mockResolvedValueOnce({ id: "fixture-user" }).mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Duplicate", { code: "P2002", clientVersion: "6.19.3" }),
    );
    const [first, second] = await Promise.all([POST(request("f@example.com")), POST(request("f@example.com"))]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await first.json()).toEqual(await second.json());
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });
});
