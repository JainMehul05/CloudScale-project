import { afterEach, describe, expect, it } from "vitest";
import { getAuthProvider, isClerkConfigured, isClerkMode } from "@/lib/auth-mode";

const savedEnv = { ...process.env };

afterEach(() => {
  process.env = { ...savedEnv };
});

describe("auth-mode", () => {
  it("defaults to Clerk mode without implicit fallback", () => {
    delete process.env.CLOUDSCALE_AUTH_PROVIDER;
    delete process.env.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK;
    expect(getAuthProvider()).toBe("clerk");
    expect(isClerkMode()).toBe(true);
  });

  it("refuses legacy rollback unless BOTH explicit flags are set", () => {
    process.env.CLOUDSCALE_AUTH_PROVIDER = "legacy-authjs";
    process.env.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK = "0";
    expect(getAuthProvider()).toBe("clerk");

    process.env.CLOUDSCALE_ALLOW_LEGACY_AUTH_ROLLBACK = "1";
    expect(getAuthProvider()).toBe("legacy-authjs");
    expect(isClerkMode()).toBe(false);
  });

  it("reports Clerk unconfigured for empty or malformed keys", () => {
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = "invalid";
    process.env.CLERK_SECRET_KEY = "invalid";
    expect(isClerkConfigured()).toBe(false);

    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = "pk_test_example";
    process.env.CLERK_SECRET_KEY = "sk_test_example";
    expect(isClerkConfigured()).toBe(true);
  });
});
