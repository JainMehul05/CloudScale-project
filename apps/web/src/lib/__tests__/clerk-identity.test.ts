import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import type { WebhookEvent } from "@clerk/nextjs/webhooks";
import { processClerkWebhookEvent, resolveCloudScaleUser } from "@/lib/clerk-identity";

const mocks = vi.hoisted(() => ({
  findState: vi.fn(),
  upsertState: vi.fn(),
  findUser: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  updateManyUser: vi.fn(),
  createDelivery: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    clerkIdentityState: { findUnique: mocks.findState, upsert: mocks.upsertState },
    user: {
      findUnique: mocks.findUser,
      create: mocks.createUser,
      update: mocks.updateUser,
      updateMany: mocks.updateManyUser,
    },
    auditLog: { create: mocks.audit },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        clerkWebhookDelivery: { createMany: mocks.createDelivery },
        clerkIdentityState: { findUnique: mocks.findState, upsert: mocks.upsertState },
        user: { findUnique: mocks.findUser, update: mocks.updateUser, updateMany: mocks.updateManyUser },
        auditLog: { create: mocks.audit },
      }),
  },
}));

vi.mock("@/lib/audit", () => ({
  createAuditLog: mocks.audit,
  AuditAction: {
    CLERK_USER_PROVISIONED: "CLERK_USER_PROVISIONED",
    CLERK_IDENTITY_CONFLICT: "CLERK_IDENTITY_CONFLICT",
    CLERK_WEBHOOK_DISABLED: "CLERK_WEBHOOK_DISABLED",
    CLERK_WEBHOOK_DELETED: "CLERK_WEBHOOK_DELETED",
    OAUTH_ACCOUNT_LINKED: "OAUTH_ACCOUNT_LINKED",
  },
}));

const remoteBase = {
  id: "user_abc123",
  externalId: null,
  firstName: "Alex",
  lastName: "Morgan",
  imageUrl: "https://img.clerk.com/avatar.png",
  banned: false,
  locked: false,
  primaryEmailAddressId: "idn_1",
  emailAddresses: [{ id: "idn_1", emailAddress: "Alex@Example.com", verification: { status: "verified" } }],
  privateMetadata: {},
};

describe("clerk-identity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findState.mockResolvedValue(null);
    mocks.findUser.mockResolvedValue(null);
    mocks.upsertState.mockResolvedValue({});
    mocks.createDelivery.mockResolvedValue({ count: 1 });
    mocks.updateManyUser.mockResolvedValue({ count: 1 });
  });

  it("denies deleted, disabled, and conflicted tombstones immediately", async () => {
    mocks.findState.mockResolvedValueOnce({ deletedAt: new Date(), providerDisabledAt: null, profileConflictAt: null });
    expect(await resolveCloudScaleUser("user_abc123")).toEqual({ ok: false, reason: "identity_deleted" });

    mocks.findState.mockResolvedValueOnce({ deletedAt: null, providerDisabledAt: new Date(), profileConflictAt: null });
    expect(await resolveCloudScaleUser("user_abc123")).toEqual({ ok: false, reason: "identity_disabled" });

    mocks.findState.mockResolvedValueOnce({ deletedAt: null, providerDisabledAt: null, profileConflictAt: new Date() });
    expect(await resolveCloudScaleUser("user_abc123")).toEqual({ ok: false, reason: "account_claim_required" });
  });

  it("rejects unverified primary emails", async () => {
    const result = await resolveCloudScaleUser("user_abc123", async () => ({
      ...remoteBase,
      emailAddresses: [{ id: "idn_1", emailAddress: "alex@example.com", verification: { status: "unverified" } }],
    }));
    expect(result).toEqual({ ok: false, reason: "email_not_verified" });
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("blocks silent email-only takeover of an existing unmapped account", async () => {
    mocks.findUser
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "internal-uuid", email: "alex@example.com", clerkUserId: null, identityDisabledAt: null, lockedUntil: null });
    const result = await resolveCloudScaleUser("user_abc123", async () => remoteBase);
    expect(result).toEqual({ ok: false, reason: "account_claim_required" });
    expect(mocks.upsertState).toHaveBeenCalledWith(expect.objectContaining({ where: { clerkUserId: "user_abc123" } }));
    expect(mocks.updateManyUser).not.toHaveBeenCalled();
  });

  it("denies fixture claims against historical accounts", async () => {
    mocks.findUser.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: "internal-uuid", email: "alex@example.com", clerkUserId: null, identityDisabledAt: null,
    });
    const result = await resolveCloudScaleUser("user_abc123", async () => ({
      ...remoteBase, externalId: "internal-uuid", privateMetadata: { cloudscaleMigration: "synthetic-fixture-v1" },
    }));
    expect(result).toEqual({ ok: false, reason: "account_claim_required" });
    expect(mocks.updateManyUser).not.toHaveBeenCalled();
  });

  it("links an existing user only with matching externalId and server migration marker", async () => {
    mocks.findUser
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "internal-uuid", email: "alex@example.com", clerkUserId: null, identityDisabledAt: null, lockedUntil: null })
      .mockResolvedValueOnce({ id: "internal-uuid", email: "alex@example.com", name: "Alex Morgan", image: null, clerkUserId: "user_abc123" });
    const result = await resolveCloudScaleUser("user_abc123", async () => ({
      ...remoteBase,
      externalId: "internal-uuid",
      privateMetadata: { cloudscaleMigration: "verified-v1" },
    }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.user.id).toBe("internal-uuid");
  });

  it("provisions new users idempotently and handles concurrent P2002 races", async () => {
    mocks.createUser.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("Unique", { code: "P2002", clientVersion: "6.19.3" })
    );
    mocks.findUser
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "raced-uuid", email: "alex@example.com", name: "Alex Morgan", image: null, clerkUserId: "user_abc123", identityDisabledAt: null, lockedUntil: null });
    const result = await resolveCloudScaleUser("user_abc123", async () => remoteBase);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.user.id).toBe("raced-uuid");
  });

  it("deduplicates webhook replays and ignores stale out-of-order events", async () => {
    const evt = {
      type: "user.updated",
      timestamp: 2000,
      data: { id: "user_abc123", updated_at: 2000, first_name: "Alex", last_name: "M", image_url: "", banned: false, locked: false },
    } as unknown as WebhookEvent;

    mocks.createDelivery.mockResolvedValueOnce({ count: 0 });
    expect(await processClerkWebhookEvent(evt, "msg_dup")).toEqual({ ok: true, status: "duplicate" });
    expect(mocks.findState).not.toHaveBeenCalled();

    mocks.findState.mockResolvedValueOnce({ clerkUserId: "user_abc123", lastEventAt: BigInt(9999), deletedAt: null });
    expect(await processClerkWebhookEvent(evt, "msg_stale")).toEqual({ ok: true, status: "stale" });
  });

  it("propagates later unique conflicts so rolled-back deliveries can be retried", async () => {
    const event = { type: "user.updated", timestamp: 2000, data: { id: "user_abc123" } } as WebhookEvent;
    const conflict = new Prisma.PrismaClientKnownRequestError("Unique", { code: "P2002", clientVersion: "6.19.3" });
    mocks.upsertState.mockRejectedValueOnce(conflict);
    await expect(processClerkWebhookEvent(event, "msg_retry")).rejects.toBe(conflict);
    expect(await processClerkWebhookEvent(event, "msg_retry")).toEqual({ ok: true, status: "processed" });
  });

  it("disables user on user.deleted without deleting projects or deployments", async () => {
    mocks.findUser.mockResolvedValueOnce({ id: "internal-uuid" });
    const delEvent = { type: "user.deleted", timestamp: 5000, data: { id: "user_abc123" } } as unknown as WebhookEvent;
    expect(await processClerkWebhookEvent(delEvent, "msg_del")).toEqual({ ok: true, status: "processed" });
    expect(mocks.updateManyUser).toHaveBeenCalledWith(
      expect.objectContaining({ where: { clerkUserId: "user_abc123", identityDisabledAt: null } })
    );
    expect(mocks.upsertState).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ deletedAt: expect.any(Date) }) })
    );
  });

  it("syncs verified primary email changes on user.updated without wiping omitted image_url", async () => {
    mocks.findUser
      .mockResolvedValueOnce({ id: "internal-uuid", email: "old@example.com", identityDisabledAt: null })
      .mockResolvedValueOnce(null);
    const updEvent = {
      type: "user.updated",
      timestamp: 6000,
      data: {
        id: "user_abc123",
        updated_at: 6000,
        first_name: "Alex",
        last_name: "Updated",
        primary_email_address_id: "idn_new",
        email_addresses: [{ id: "idn_new", email_address: "New@Example.com", verification: { status: "verified" } }],
        banned: false,
        locked: false,
      },
    } as unknown as WebhookEvent;
    expect(await processClerkWebhookEvent(updEvent, "msg_email_sync")).toEqual({ ok: true, status: "processed" });
    expect(mocks.updateUser).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "internal-uuid" },
        data: expect.objectContaining({ name: "Alex Updated", email: "new@example.com" }),
      })
    );
    const callData = mocks.updateUser.mock.calls[0][0].data;
    expect("image" in callData).toBe(false);
  });
});
