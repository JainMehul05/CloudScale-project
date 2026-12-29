import { auth as clerkAuth } from "@clerk/nextjs/server";
import { isClerkConfigured, isClerkMode } from "@/lib/auth-mode";
import { resolveCloudScaleUser } from "@/lib/clerk-identity";

export interface CloudScaleSession {
  user: {
    id: string;
    email: string;
    name: string | null;
    image: string | null;
    clerkUserId?: string | null;
  };
}

/**
 * Centralized server-side authentication adapter.
 *
 * - In Clerk mode (default): verifies the Clerk session token and resolves the
 *   authoritative internal CloudScale User UUID via ClerkIdentityState + User.clerkUserId.
 *   Never falls back to Auth.js and fails closed when Clerk is unconfigured or unavailable.
 * - In explicit legacy-authjs rollback mode: delegates to the legacy Auth.js handler
 *   pending approved final cutover and dependency removal.
 */
export async function auth(): Promise<CloudScaleSession | null> {
  if (isClerkMode()) {
    if (!isClerkConfigured()) return null;
    try {
      const { userId: clerkUserId } = await clerkAuth();
      if (!clerkUserId) return null;
      const resolved = await resolveCloudScaleUser(clerkUserId);
      if (!resolved.ok) {
        console.warn("CloudScale identity resolution denied:", resolved.reason);
        return null;
      }
      return {
        user: {
          id: resolved.user.id,
          email: resolved.user.email,
          name: resolved.user.name,
          image: resolved.user.image,
          clerkUserId: resolved.user.clerkUserId,
        },
      };
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "UnknownError";
      console.error("CloudScale identity resolution failed:", errorName);
      return null;
    }
  }

  const { auth: legacyAuth } = await import("@/lib/auth");
  const session = await legacyAuth();
  if (!session?.user?.id) return null;
  return {
    user: {
      id: session.user.id,
      email: session.user.email ?? "",
      name: session.user.name ?? null,
      image: session.user.image ?? null,
    },
  };
}
