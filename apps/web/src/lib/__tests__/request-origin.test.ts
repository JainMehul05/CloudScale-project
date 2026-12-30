import { afterEach, describe, expect, it, vi } from "vitest";
import { allowsRequestOrigin } from "../request-origin";

afterEach(() => vi.unstubAllEnvs());
const app = "https://cloudscale.example";

function request(path = "/api/projects", headers: HeadersInit = {}, method = "POST") {
  return new Request(app + path, { method, headers });
}

describe("origin protection for application API mutations", () => {
  it.each(["cross-site", "same-site"])("rejects a %s browser even without Origin", site => {
    expect(allowsRequestOrigin(request(undefined, { "sec-fetch-site": site }))).toBe(false);
  });
  it.each(["https://other.example", "null", "https://cloudscale.example.evil.example"])("rejects mismatched origin %s", origin => {
    expect(allowsRequestOrigin(request(undefined, { origin, "sec-fetch-site": "same-origin" }))).toBe(false);
  });
  it("allows a same-origin browser or authenticated nonbrowser API client", () => {
    expect(allowsRequestOrigin(request(undefined, { origin: app, "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(allowsRequestOrigin(request())).toBe(true);
  });
  it("accepts an explicitly configured external origin for a reverse-proxied app", () => {
    vi.stubEnv("CLOUDSCALE_PUBLIC_URL", "");
    vi.stubEnv("AUTH_URL", "https://public.example");
    expect(allowsRequestOrigin(request(undefined, { origin: "https://public.example" }))).toBe(true);
  });
  it("prefers the provider-neutral public URL", () => {
    vi.stubEnv("CLOUDSCALE_PUBLIC_URL", "https://public.example");
    vi.stubEnv("NEXTAUTH_URL", "https://legacy.example");
    expect(allowsRequestOrigin(request(undefined, { origin: "https://public.example" }))).toBe(true);
    expect(allowsRequestOrigin(request(undefined, { origin: "https://legacy.example" }))).toBe(false);
  });
  it("does not interfere with safe reads", () => {
    expect(allowsRequestOrigin(request(undefined, { "sec-fetch-site": "cross-site" }, "GET"))).toBe(true);
  });
  it.each(["/api/github/webhook", "/api/auth/callback/github", "/api/auth/callback/google"])("allows externally authenticated POST %s", path => {
    expect(allowsRequestOrigin(request(path, { origin: "https://identity.example", "sec-fetch-site": "cross-site" }))).toBe(true);
    expect(allowsRequestOrigin(request(path, { origin: "https://identity.example", "sec-fetch-site": "cross-site" }, "DELETE"))).toBe(false);
  });
  it.each(["/api/auth/callback/credentials", "/api/auth/reset-password", "/api/auth/otp/request", "/api/github/webhook/extra", "/api/copilot"])("rejects cross-site requests to %s", path => {
    expect(allowsRequestOrigin(request(path, { "sec-fetch-site": "cross-site" }))).toBe(false);
  });
});
