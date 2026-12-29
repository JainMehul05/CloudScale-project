import { getMailProviderName, isEmailDeliveryConfigured } from "@/lib/email";

export function getGitHubOAuthCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env.GITHUB_OAUTH_CLIENT_ID || process.env.AUTH_GITHUB_ID || "").trim();
  const clientSecret = (process.env.GITHUB_OAUTH_CLIENT_SECRET || process.env.AUTH_GITHUB_SECRET || "").trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function getGoogleOAuthCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env.GOOGLE_CLIENT_ID || process.env.AUTH_GOOGLE_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || process.env.AUTH_GOOGLE_SECRET || "").trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export interface AuthProviderStatus {
  github: boolean;
  google: boolean;
  emailDelivery: boolean;
  emailOtp: boolean;
  passwordReset: boolean;
  mailProvider: "resend" | "http-endpoint" | "unconfigured";
}

export function getAuthProviderStatus(): AuthProviderStatus {
  const emailDelivery = isEmailDeliveryConfigured();
  return {
    github: Boolean(getGitHubOAuthCredentials()),
    google: Boolean(getGoogleOAuthCredentials()),
    emailDelivery,
    emailOtp: emailDelivery,
    passwordReset: emailDelivery,
    mailProvider: getMailProviderName(),
  };
}
