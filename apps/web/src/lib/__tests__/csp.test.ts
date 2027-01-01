import { describe, expect, it } from "vitest";
import {
  API_CONTENT_SECURITY_POLICY,
  buildContentSecurityPolicy,
  extractClerkFrontendApiOrigin,
  generateCspNonce,
} from "../csp";

describe("Content Security Policy helpers", () => {
  it("generates unique 128-bit base64 nonces", () => {
    const first = generateCspNonce();
    const second = generateCspNonce();
    expect(first).not.toBe(second);
    expect(Buffer.from(first, "base64").length).toBe(16);
    expect(Buffer.from(second, "base64").length).toBe(16);
  });

  it("extracts only valid Clerk Frontend API origins from publishable keys", () => {
    const encoded = Buffer.from("sample-app.clerk.accounts.dev$").toString("base64");
    expect(extractClerkFrontendApiOrigin(`pk_test_${encoded}`)).toBe("https://sample-app.clerk.accounts.dev");
    const liveEncoded = Buffer.from("clerk.cloudscale.example$").toString("base64url");
    expect(extractClerkFrontendApiOrigin(`pk_live_${liveEncoded}`)).toBe("https://clerk.cloudscale.example");
    expect(extractClerkFrontendApiOrigin("not-a-key")).toBeNull();
    expect(extractClerkFrontendApiOrigin(`pk_test_${Buffer.from("evil.com; script-src *$").toString("base64")}`)).toBeNull();
    expect(extractClerkFrontendApiOrigin(`pk_test_${Buffer.from("localhost$").toString("base64")}`)).toBeNull();
    expect(extractClerkFrontendApiOrigin(null)).toBeNull();
  });

  it("builds strict nonce-based script-src without unsafe-eval, unsafe-inline, or scheme wildcards", () => {
    const nonce = generateCspNonce();
    const pk = `pk_test_${Buffer.from("sample-app.clerk.accounts.dev$").toString("base64")}`;
    const policy = buildContentSecurityPolicy({ nonce, publishableKey: pk });

    const directives = Object.fromEntries(
      policy.split("; ").map((part) => {
        const idx = part.indexOf(" ");
        return [part.slice(0, idx), part.slice(idx + 1)];
      })
    );

    expect(directives["script-src"]).toBe(`'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(directives["script-src"]).not.toContain("unsafe-eval");
    expect(directives["script-src"]).not.toContain("unsafe-inline");
    expect(directives["script-src"]).not.toMatch(/\bhttps?:|\*/);
    expect(directives["object-src"]).toBe("'none'");
    expect(directives["base-uri"]).toBe("'self'");
    expect(directives["frame-ancestors"]).toBe("'none'");
    expect(directives["connect-src"]).toContain("https://sample-app.clerk.accounts.dev");
    expect(directives["form-action"]).toContain("https://sample-app.clerk.accounts.dev");
    expect(directives["frame-src"]).toContain("https://challenges.cloudflare.com");
    expect(directives["img-src"]).toContain("https://img.clerk.com");
    expect(policy).not.toContain("upgrade-insecure-requests");
  });

  it("allows unsafe-eval only when explicitly requested for local development", () => {
    const nonce = generateCspNonce();
    expect(buildContentSecurityPolicy({ nonce, isDev: false })).not.toContain("unsafe-eval");
    expect(buildContentSecurityPolicy({ nonce, isDev: true })).toContain("'unsafe-eval'");
  });

  it("rejects malformed nonces to prevent CSP header injection", () => {
    expect(() => buildContentSecurityPolicy({ nonce: "bad;script-src *" })).toThrow(/nonce/i);
    expect(() => buildContentSecurityPolicy({ nonce: "" })).toThrow(/nonce/i);
  });

  it("exposes a strict default-src 'none' policy for non-HTML API routes", () => {
    expect(API_CONTENT_SECURITY_POLICY).toBe("default-src 'none'; frame-ancestors 'none'");
  });
});
