import { afterEach, expect, it, vi } from "vitest";
import { redact } from "./redact";

afterEach(() => vi.unstubAllEnvs());

it("masks newly supported authentication and email provider secrets without key labels", () => {
  vi.stubEnv("AUTH_SECRET", "fixture-auth-session-value");
  vi.stubEnv("AUTH_OTP_SECRET", "fixture-otp-hmac-value");
  vi.stubEnv("GITHUB_OAUTH_CLIENT_SECRET", "fixture-github-oauth-value");
  vi.stubEnv("AUTH_GOOGLE_SECRET", "fixture-google-oauth-value");
  vi.stubEnv("RESEND_API_KEY", "fixture-mail-provider-value");
  const result = redact("fixture-auth-session-value fixture-otp-hmac-value fixture-github-oauth-value fixture-google-oauth-value fixture-mail-provider-value");
  expect(result).toBe("[redacted] [redacted] [redacted] [redacted] [redacted]");
});
