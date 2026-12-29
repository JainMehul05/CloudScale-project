import { afterEach, expect, it, vi } from "vitest";
import { redact } from "./redact";

afterEach(() => vi.unstubAllEnvs());

it("masks newly supported authentication and email provider secrets without key labels", () => {
  vi.stubEnv("AUTH_SECRET", "fixture-auth-session-value");
  vi.stubEnv("AUTH_OTP_SECRET", "fixture-otp-hmac-value");
  vi.stubEnv("GITHUB_OAUTH_CLIENT_SECRET", "fixture-github-oauth-value");
  vi.stubEnv("AUTH_GOOGLE_SECRET", "fixture-google-oauth-value");
  vi.stubEnv("RESEND_API_KEY", "fixture-mail-provider-value");
  vi.stubEnv("CLERK_SECRET_KEY", "fixture-clerk-secret-value");
  vi.stubEnv("CLERK_WEBHOOK_SIGNING_SECRET", "fixture-clerk-whsec-value");
  const result = redact("fixture-auth-session-value fixture-otp-hmac-value fixture-github-oauth-value fixture-google-oauth-value fixture-mail-provider-value fixture-clerk-secret-value fixture-clerk-whsec-value");
  expect(result).toBe("[redacted] [redacted] [redacted] [redacted] [redacted] [redacted] [redacted]");
});

it("masks Clerk, Resend, Slack, and JWT token formats", () => {
  const result = redact("sk_test_abcdef123456 whsec_abcdef123456 re_abcdefghijklmnopqr xoxb-123456-abcdef eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig12345");
  expect(result).not.toContain("sk_test_abcdef");
  expect(result).not.toContain("whsec_abcdef");
  expect(result).not.toContain("re_abcdef");
  expect(result).not.toContain("xoxb-123456");
  expect(result).not.toContain("eyJhbGciOiJIUzI1NiJ9");
});
