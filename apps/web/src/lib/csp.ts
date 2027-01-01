const SAFE_HOSTNAME = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;

export const API_CONTENT_SECURITY_POLICY = "default-src 'none'; frame-ancestors 'none'";

export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Extracts the exact Clerk Frontend API HTTPS origin from a valid publishable key
 * (pk_test_... / pk_live_...) without relying on broad https: wildcards.
 */
export function extractClerkFrontendApiOrigin(publishableKey?: string | null): string | null {
  if (typeof publishableKey !== "string") return null;
  const trimmed = publishableKey.trim();
  const match = trimmed.match(/^pk_(?:test|live)_([A-Za-z0-9+/=_-]+)$/);
  if (!match) return null;
  try {
    const normalized = match[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
    const decoded = atob(padded).replace(/\$$/, "");
    if (!SAFE_HOSTNAME.test(decoded) || !decoded.includes(".")) return null;
    return `https://${decoded.toLowerCase()}`;
  } catch {
    return null;
  }
}

export interface CspOptions {
  nonce: string;
  publishableKey?: string | null;
  isDev?: boolean;
}

/**
 * Builds a strict per-request nonce-based Content-Security-Policy compatible with
 * Next.js 16 streaming SSR and Clerk authentication (no unsafe-eval in production,
 * no unsafe-inline in script-src, no broad http:/https: script wildcards).
 */
export function buildContentSecurityPolicy({ nonce, publishableKey, isDev = false }: CspOptions): string {
  if (!/^[A-Za-z0-9+/=]+$/.test(nonce)) {
    throw new Error("CSP nonce must be a valid base64 string");
  }

  const clerkOrigin = extractClerkFrontendApiOrigin(publishableKey);
  const scriptSrc = [
    "'self'",
    `'nonce-${nonce}'`,
    "'strict-dynamic'",
    ...(isDev ? ["'unsafe-eval'"] : []),
  ];
  const connectSrc = [
    "'self'",
    ...(clerkOrigin ? [clerkOrigin] : []),
    "https://clerk-telemetry.com",
    "https://*.clerk-telemetry.com",
    "https://*.protect.clerk.com",
  ];
  const formAction = ["'self'", ...(clerkOrigin ? [clerkOrigin] : [])];

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc.join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://img.clerk.com",
    "font-src 'self' data:",
    `connect-src ${connectSrc.join(" ")}`,
    "frame-src 'self' https://challenges.cloudflare.com https://*.protect.clerk.com",
    "worker-src 'self' blob:",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action ${formAction.join(" ")}`,
    "frame-ancestors 'none'",
  ];

  return directives.join("; ");
}
