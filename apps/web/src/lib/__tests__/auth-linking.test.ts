import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchGitHubPrimaryVerifiedEmail, resolveOAuthSignIn } from "../auth-linking";
import { Prisma } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  findAccount: vi.fn(),
  createAccount: vi.fn(),
  findUser: vi.fn(),
  updateUser: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    account: { findUnique: mocks.findAccount, create: mocks.createAccount },
    user: { findUnique: mocks.findUser, update: mocks.updateUser },
  },
}));
vi.mock("@/lib/audit", () => ({
  createAuditLog: mocks.audit,
  AuditAction: {
    LOGIN_SUCCESS: "LOGIN_SUCCESS",
    OAUTH_ACCOUNT_LINKED: "OAUTH_ACCOUNT_LINKED",
  },
}));

describe("safe OAuth account linking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("denies OAuth sign-in when provider email is unverified", async () => {
    const res = await resolveOAuthSignIn({
      provider: "google",
      providerAccountId: "g-1",
      email: "alice@example.com",
      emailVerified: false,
    });
    expect(res).toEqual({ allowed: false, redirect: "/auth/error?error=EmailNotVerified" });
    expect(mocks.findUser).not.toHaveBeenCalled();
  });

  it("links OAuth onto an existing VERIFIED user without storing raw tokens", async () => {
    mocks.findAccount.mockResolvedValueOnce(null);
    mocks.findUser.mockResolvedValueOnce({ id: "user-1", emailVerified: new Date(), lockedUntil: null });
    mocks.createAccount.mockResolvedValueOnce({ id: "acc-1" });

    const res = await resolveOAuthSignIn({
      provider: "github",
      providerAccountId: "gh-123",
      email: "  Alice@Example.com ",
      emailVerified: true,
      scope: "read:user user:email",
      tokenType: "bearer",
    });

    expect(res).toEqual({ allowed: true, linkedExistingUserId: "user-1" });
    const data = mocks.createAccount.mock.calls[0][0].data;
    expect(data).toMatchObject({ userId: "user-1", provider: "github", providerAccountId: "gh-123" });
    expect("access_token" in data).toBe(false);
    expect("refresh_token" in data).toBe(false);
    expect("id_token" in data).toBe(false);
  });

  it("refuses to auto-link onto an existing UNVERIFIED user (prevents pre-hijack)", async () => {
    mocks.findAccount.mockResolvedValueOnce(null);
    mocks.findUser.mockResolvedValueOnce({ id: "user-2", emailVerified: null, lockedUntil: null });

    const res = await resolveOAuthSignIn({
      provider: "google",
      providerAccountId: "g-456",
      email: "victim@example.com",
      emailVerified: true,
    });

    expect(res).toEqual({ allowed: false, redirect: "/auth/error?error=AccountNotLinked" });
    expect(mocks.createAccount).not.toHaveBeenCalled();
  });

  it("rejects an OAuth identity concurrently linked to a different user", async () => {
    mocks.findAccount.mockResolvedValueOnce(null).mockResolvedValueOnce({
      user: { id: "other-user", lockedUntil: null },
    });
    mocks.findUser.mockResolvedValueOnce({ id: "user-1", emailVerified: new Date(), lockedUntil: null });
    mocks.createAccount.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("duplicate", {
      code: "P2002", clientVersion: "test",
    }));
    const decision = await resolveOAuthSignIn({
      provider: "google", providerAccountId: "identity", email: "alice@example.com", emailVerified: true,
    });
    expect(decision).toEqual({ allowed: false, redirect: "/auth/error?error=AccountNotLinked" });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("blocks sign-in when the matched user is temporarily locked", async () => {
    mocks.findAccount.mockResolvedValueOnce({
      user: { id: "user-3", emailVerified: new Date(), lockedUntil: new Date(Date.now() + 60_000) },
    });

    const res = await resolveOAuthSignIn({
      provider: "github",
      providerAccountId: "gh-999",
      email: "locked@example.com",
      emailVerified: true,
    });

    expect(res).toEqual({ allowed: false, redirect: "/auth/error?error=AccountLocked" });
  });

  it("extracts only the primary verified GitHub email", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => [
          { email: "alt@example.com", primary: false, verified: true },
          { email: "unverified@example.com", primary: true, verified: false },
        ],
      })
    );
    expect(await fetchGitHubPrimaryVerifiedEmail("tok")).toBeNull();

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => [
          { email: "Alice@Example.com", primary: true, verified: true },
        ],
      })
    );
    expect(await fetchGitHubPrimaryVerifiedEmail("tok")).toEqual({
      email: "alice@example.com",
      verified: true,
    });
    vi.unstubAllGlobals();
  });
});
