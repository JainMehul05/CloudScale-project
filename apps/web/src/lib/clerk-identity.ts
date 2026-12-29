import { Prisma } from "@prisma/client";
import { clerkClient } from "@clerk/nextjs/server";
import type { WebhookEvent } from "@clerk/nextjs/webhooks";

type ClerkUserWebhookData = {
  id?: string;
  first_name?: string | null;
  last_name?: string | null;
  image_url?: string | null;
  primary_email_address_id?: string | null;
  email_addresses?: Array<{
    id?: string;
    email_address?: string;
    verification?: { status?: string } | null;
  }>;
  banned?: boolean;
  locked?: boolean;
  created_at?: number;
  updated_at?: number;
};
import { prisma } from "@/lib/prisma";
import { AuditAction, createAuditLog } from "@/lib/audit";

const CLERK_USER_ID = /^user_[A-Za-z0-9]+$/;
const APPROVED_MIGRATION_MARKERS = new Set(["verified-v1", "synthetic-fixture-v1"]);

export interface ResolvedCloudScaleUser {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  clerkUserId: string;
}

export type ResolveUserResult =
  | { ok: true; user: ResolvedCloudScaleUser }
  | {
      ok: false;
      reason:
        | "invalid_clerk_id"
        | "identity_deleted"
        | "identity_disabled"
        | "account_locked"
        | "email_not_verified"
        | "account_claim_required"
        | "provider_unavailable";
    };

interface MinimalClerkUser {
  id: string;
  externalId: string | null;
  firstName: string | null;
  lastName: string | null;
  imageUrl: string | null;
  banned: boolean;
  locked: boolean;
  primaryEmailAddressId: string | null;
  emailAddresses: Array<{
    id: string;
    emailAddress: string;
    verification: { status: string } | null;
  }>;
  privateMetadata?: Record<string, unknown>;
}

function getVerifiedPrimaryEmail(user: MinimalClerkUser): string | null {
  const primary = user.emailAddresses.find((entry) => entry.id === user.primaryEmailAddressId);
  if (primary && primary.verification?.status === "verified" && primary.emailAddress) {
    return primary.emailAddress.trim().toLowerCase();
  }
  return null;
}

function buildDisplayName(firstName: string | null | undefined, lastName: string | null | undefined): string | null {
  const combined = [firstName, lastName].filter(Boolean).join(" ").trim();
  return combined ? combined.slice(0, 100) : null;
}

/**
 * Resolve a verified Clerk userId to an authoritative internal CloudScale User.id.
 *
 * Security invariants:
 * - Never replaces CloudScale's internal UUID primary key.
 * - Denies disabled/deleted/conflicted ClerkIdentityState tombstones immediately.
 * - Never silently auto-links an existing CloudScale User solely by email address.
 * - Only links an existing unmapped User when externalId matches AND privateMetadata
 *   carries an explicit server-controlled migration marker AND emails match.
 * - Never reads roles or tenant ownership from Clerk publicMetadata or unsafeMetadata.
 */
export async function resolveCloudScaleUser(
  clerkUserId: string,
  fetchRemoteUser?: (id: string) => Promise<MinimalClerkUser | null>
): Promise<ResolveUserResult> {
  if (!CLERK_USER_ID.test(clerkUserId)) {
    return { ok: false, reason: "invalid_clerk_id" };
  }

  const now = new Date();
  const tombstone = await prisma.clerkIdentityState.findUnique({
    where: { clerkUserId },
    select: { deletedAt: true, providerDisabledAt: true, profileConflictAt: true },
  });
  if (tombstone?.deletedAt) return { ok: false, reason: "identity_deleted" };
  if (tombstone?.providerDisabledAt) return { ok: false, reason: "identity_disabled" };
  if (tombstone?.profileConflictAt) return { ok: false, reason: "account_claim_required" };

  const mapped = await prisma.user.findUnique({
    where: { clerkUserId },
    select: {
      id: true,
      email: true,
      name: true,
      image: true,
      clerkUserId: true,
      identityDisabledAt: true,
      lockedUntil: true,
    },
  });
  if (mapped) {
    if (mapped.identityDisabledAt) return { ok: false, reason: "identity_disabled" };
    if (mapped.lockedUntil && mapped.lockedUntil > now) return { ok: false, reason: "account_locked" };
    return {
      ok: true,
      user: {
        id: mapped.id,
        email: mapped.email,
        name: mapped.name,
        image: mapped.image,
        clerkUserId: mapped.clerkUserId!,
      },
    };
  }

  let remote: MinimalClerkUser | null;
  try {
    if (fetchRemoteUser) {
      remote = await fetchRemoteUser(clerkUserId);
    } else {
      const client = await clerkClient();
      const fetched = await client.users.getUser(clerkUserId);
      remote = {
        id: fetched.id,
        externalId: fetched.externalId ?? null,
        firstName: fetched.firstName ?? null,
        lastName: fetched.lastName ?? null,
        imageUrl: fetched.imageUrl ?? null,
        banned: Boolean(fetched.banned),
        locked: Boolean(fetched.locked),
        primaryEmailAddressId: fetched.primaryEmailAddressId ?? null,
        emailAddresses: fetched.emailAddresses.map((entry) => ({
          id: entry.id,
          emailAddress: entry.emailAddress,
          verification: entry.verification ? { status: entry.verification.status } : null,
        })),
        privateMetadata: (fetched.privateMetadata ?? {}) as Record<string, unknown>,
      };
    }
  } catch {
    return { ok: false, reason: "provider_unavailable" };
  }

  if (!remote) return { ok: false, reason: "identity_deleted" };
  if (remote.banned || remote.locked) return { ok: false, reason: "identity_disabled" };

  const verifiedEmail = getVerifiedPrimaryEmail(remote);
  if (!verifiedEmail) return { ok: false, reason: "email_not_verified" };

  const displayName = buildDisplayName(remote.firstName, remote.lastName);
  const existingByEmail = await prisma.user.findUnique({
    where: { email: verifiedEmail },
    select: { id: true, email: true, clerkUserId: true, identityDisabledAt: true, lockedUntil: true },
  });

  if (existingByEmail) {
    if (existingByEmail.clerkUserId === clerkUserId) {
      if (existingByEmail.identityDisabledAt) return { ok: false, reason: "identity_disabled" };
      if (existingByEmail.lockedUntil && existingByEmail.lockedUntil > now) return { ok: false, reason: "account_locked" };
      return {
        ok: true,
        user: {
          id: existingByEmail.id,
          email: existingByEmail.email,
          name: displayName,
          image: remote.imageUrl,
          clerkUserId,
        },
      };
    }

    const marker = remote.privateMetadata?.cloudscaleMigration;
    const isApprovedMigration =
      existingByEmail.clerkUserId === null &&
      !existingByEmail.identityDisabledAt &&
      (!existingByEmail.lockedUntil || existingByEmail.lockedUntil <= now) &&
      remote.externalId === existingByEmail.id &&
      typeof marker === "string" &&
      APPROVED_MIGRATION_MARKERS.has(marker);

    if (!isApprovedMigration) {
      await prisma.clerkIdentityState.upsert({
        where: { clerkUserId },
        create: { clerkUserId, lastEventAt: BigInt(0), profileConflictAt: now },
        update: { profileConflictAt: now },
      });
      await createAuditLog({
        action: AuditAction.CLERK_IDENTITY_CONFLICT,
        metadata: { reason: "unmapped_email_collision" },
      });
      return { ok: false, reason: "account_claim_required" };
    }

    const linked = await prisma.user.updateMany({
      where: {
        id: existingByEmail.id,
        clerkUserId: null,
        identityDisabledAt: null,
        OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
      },
      data: { clerkUserId, emailVerified: now },
    });
    if (!linked.count) {
      return { ok: false, reason: "account_claim_required" };
    }
    const fresh = await prisma.user.findUnique({
      where: { id: existingByEmail.id },
      select: { id: true, email: true, name: true, image: true, clerkUserId: true },
    });
    if (!fresh?.clerkUserId) return { ok: false, reason: "account_claim_required" };
    await createAuditLog({
      userId: fresh.id,
      action: AuditAction.OAUTH_ACCOUNT_LINKED,
      metadata: { provider: "clerk", migration: true },
    });
    return { ok: true, user: { ...fresh, clerkUserId: fresh.clerkUserId } };
  }

  try {
    const created = await prisma.user.create({
      data: {
        clerkUserId,
        email: verifiedEmail,
        emailVerified: now,
        name: displayName,
        image: remote.imageUrl,
        password: null,
      },
      select: { id: true, email: true, name: true, image: true, clerkUserId: true },
    });
    await createAuditLog({
      userId: created.id,
      action: AuditAction.CLERK_USER_PROVISIONED,
      metadata: { method: "jit" },
    });
    return { ok: true, user: { ...created, clerkUserId: created.clerkUserId! } };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // Safe concurrent provisioning: re-read if the exact clerkUserId won the race.
      const raced = await prisma.user.findUnique({
        where: { clerkUserId },
        select: { id: true, email: true, name: true, image: true, clerkUserId: true, identityDisabledAt: true, lockedUntil: true },
      });
      if (raced) {
        if (raced.identityDisabledAt) return { ok: false, reason: "identity_disabled" };
        if (raced.lockedUntil && raced.lockedUntil > now) return { ok: false, reason: "account_locked" };
        return {
          ok: true,
          user: { id: raced.id, email: raced.email, name: raced.name, image: raced.image, clerkUserId: raced.clerkUserId! },
        };
      }
      return { ok: false, reason: "account_claim_required" };
    }
    throw error;
  }
}

export type WebhookProcessResult =
  | { ok: true; status: "processed" | "duplicate" | "stale" | "ignored" }
  | { ok: false; reason: string };

function extractEventTimestamp(event: WebhookEvent): bigint {
  const data = event.data as Partial<ClerkUserWebhookData> & { updated_at?: number; created_at?: number };
  const raw =
    typeof data.updated_at === "number"
      ? data.updated_at
      : typeof data.created_at === "number"
        ? data.created_at
        : typeof event.timestamp === "number"
          ? event.timestamp
          : 0;
  return BigInt(Math.max(0, Math.trunc(raw)));
}

/**
 * Process a verified Clerk webhook event atomically with replay protection
 * (ClerkWebhookDelivery) and monotonic out-of-order protection (ClerkIdentityState).
 * Never deletes CloudScale projects/deployments on user.deleted.
 */
export async function processClerkWebhookEvent(
  event: WebhookEvent,
  deliveryId: string
): Promise<WebhookProcessResult> {
  if (!deliveryId || deliveryId.length > 200) {
    return { ok: false, reason: "missing_delivery_id" };
  }
  if (event.type !== "user.created" && event.type !== "user.updated" && event.type !== "user.deleted") {
    return { ok: true, status: "ignored" };
  }

  const clerkUserId = event.data?.id;
  if (!clerkUserId || !CLERK_USER_ID.test(clerkUserId)) {
    return { ok: false, reason: "invalid_user_id" };
  }

  const eventTs = extractEventTimestamp(event);
  const now = new Date();

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.clerkWebhookDelivery.create({ data: { id: deliveryId } });

      const existingState = await tx.clerkIdentityState.findUnique({ where: { clerkUserId } });

      // Terminal deletion always wins even if an earlier conflict record or clock skew exists.
      if (event.type === "user.deleted") {
        const nextEventAt = existingState && existingState.lastEventAt > eventTs ? existingState.lastEventAt : eventTs;
        await tx.clerkIdentityState.upsert({
          where: { clerkUserId },
          create: { clerkUserId, lastEventAt: nextEventAt, deletedAt: now },
          update: { lastEventAt: nextEventAt, deletedAt: now },
        });
        const disabled = await tx.user.updateMany({
          where: { clerkUserId, identityDisabledAt: null },
          data: { identityDisabledAt: now },
        });
        if (disabled.count) {
          const affected = await tx.user.findUnique({ where: { clerkUserId }, select: { id: true } });
          if (affected) {
            await tx.auditLog.create({
              data: { userId: affected.id, action: AuditAction.CLERK_WEBHOOK_DELETED, metadata: { deliveryId } },
            });
          }
        }
        return { ok: true, status: "processed" as const };
      }

      if (existingState && existingState.lastEventAt > eventTs) {
        return { ok: true, status: "stale" as const };
      }

      // If already deleted, never resurrect via a delayed create/update event.
      if (existingState?.deletedAt) {
        return { ok: true, status: "stale" as const };
      }

      const payload = event.data as ClerkUserWebhookData;
      const isProviderDisabled = Boolean(payload.banned || payload.locked);
      const nextProviderDisabledAt = isProviderDisabled ? now : null;

      await tx.clerkIdentityState.upsert({
        where: { clerkUserId },
        create: { clerkUserId, lastEventAt: eventTs, providerDisabledAt: nextProviderDisabledAt },
        update: { lastEventAt: eventTs, providerDisabledAt: nextProviderDisabledAt },
      });

      const mapped = await tx.user.findUnique({
        where: { clerkUserId },
        select: { id: true, email: true, identityDisabledAt: true },
      });
      if (mapped) {
        const displayName = buildDisplayName(payload.first_name, payload.last_name);
        const hasImageField = Object.prototype.hasOwnProperty.call(payload, "image_url");
        const image = hasImageField ? (payload.image_url || null) : undefined;
        const shouldClearDisabled = !isProviderDisabled && Boolean(existingState?.providerDisabledAt);

        let syncedEmail: string | undefined;
        if (payload.primary_email_address_id && Array.isArray(payload.email_addresses)) {
          const primary = payload.email_addresses.find((entry) => entry.id === payload.primary_email_address_id);
          if (primary?.verification?.status === "verified" && typeof primary.email_address === "string") {
            const normalized = primary.email_address.trim().toLowerCase();
            if (normalized && normalized !== mapped.email) {
              const conflict = await tx.user.findUnique({ where: { email: normalized }, select: { id: true } });
              if (!conflict) {
                syncedEmail = normalized;
              } else if (conflict.id !== mapped.id) {
                await tx.auditLog.create({
                  data: {
                    userId: mapped.id,
                    action: AuditAction.CLERK_IDENTITY_CONFLICT,
                    metadata: { deliveryId, reason: "email_update_collision" },
                  },
                });
              }
            }
          }
        }

        await tx.user.update({
          where: { id: mapped.id },
          data: {
            ...(displayName !== null ? { name: displayName } : {}),
            ...(syncedEmail !== undefined ? { email: syncedEmail, emailVerified: now } : {}),
            ...(image !== undefined ? { image } : {}),
            ...(isProviderDisabled ? { identityDisabledAt: now } : {}),
            ...(shouldClearDisabled ? { identityDisabledAt: null } : {}),
          },
        });
        if (isProviderDisabled) {
          await tx.auditLog.create({
            data: { userId: mapped.id, action: AuditAction.CLERK_WEBHOOK_DISABLED, metadata: { deliveryId } },
          });
        }
      }
      return { ok: true, status: "processed" as const };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { ok: true, status: "duplicate" };
    }
    throw error;
  }
}
