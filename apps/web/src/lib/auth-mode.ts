import { NextResponse } from "next/server";

export type AuthProviderMode = "clerk" | "legacy-authjs";

/**
 * Single source of truth for CloudScale's authentication mode.
 *
 * Clerk is the primary and default authentication provider. Legacy Auth.js
 * rollback is never used implicitly and never serves as a fallback when Clerk
 * is active or misconfigured; it requires both explicit flags pending final
 * cutover approval and removal of legacy dependencies.
 */
export function getAuthProvider(): AuthProviderMode {
  const configured = process.env.CLOUDSCALE_AUTH_PROVIDER?.trim().toLowerCase();
  if (
    configured === "legacy-authjs" &&
    process.env.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK === "1"
  ) {
    return "legacy-authjs";
  }
  return "clerk";
}

export function isClerkMode(): boolean {
  return getAuthProvider() === "clerk";
}

export function isLegacyRollbackEnabled(): boolean {
  return getAuthProvider() === "legacy-authjs";
}

export function getClerkPublishableKey(): string | null {
  const key = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim();
  return key && /^pk_(test|live)_/.test(key) ? key : null;
}

export function getClerkSecretKey(): string | null {
  const key = process.env.CLERK_SECRET_KEY?.trim();
  return key && /^sk_(test|live)_/.test(key) ? key : null;
}

export function getClerkWebhookSecret(): string | null {
  const key = process.env.CLERK_WEBHOOK_SIGNING_SECRET?.trim();
  return key && key.startsWith("whsec_") ? key : null;
}

export function isClerkConfigured(): boolean {
  return Boolean(getClerkPublishableKey() && getClerkSecretKey());
}

export function legacyEndpointGoneResponse() {
  return NextResponse.json(
    {
      error: "This legacy authentication endpoint is retired. Use Clerk sign-in at /auth/clerk/sign-in.",
      provider: "clerk",
    },
    { status: 410, headers: { "Cache-Control": "no-store" } }
  );
}

export function clerkUnconfiguredResponse() {
  return NextResponse.json(
    {
      error: "Clerk authentication is not configured on this host. Set NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY.",
      provider: "clerk",
      configured: false,
    },
    { status: 503, headers: { "Cache-Control": "no-store" } }
  );
}
