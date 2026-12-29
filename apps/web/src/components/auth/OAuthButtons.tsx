"use client";

import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";
import { Loader2 } from "lucide-react";

export interface ProviderFlags {
  github: boolean;
  google: boolean;
  emailDelivery: boolean;
  emailOtp: boolean;
  passwordReset: boolean;
  mailProvider: "resend" | "http-endpoint" | "unconfigured";
}

function GitHubIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a10.9 10.9 0 0 1 5.76 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.13v3.16c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#EA4335" d="M12 10.2v3.9h5.45c-.24 1.25-.95 2.31-2.02 3.02l3.27 2.54c1.91-1.76 3.01-4.35 3.01-7.43 0-.72-.06-1.4-.18-2.03H12Z" />
      <path fill="#34A853" d="M12 22c2.73 0 5.02-.9 6.7-2.44l-3.27-2.54c-.9.6-2.06.96-3.43.96-2.64 0-4.88-1.78-5.68-4.18H2.94v2.62A10 10 0 0 0 12 22Z" />
      <path fill="#FBBC05" d="M6.32 13.8A6.01 6.01 0 0 1 6 12c0-.62.11-1.23.32-1.8V7.58H2.94A10 10 0 0 0 2 12c0 1.61.39 3.14 1.07 4.42l3.25-2.62Z" />
      <path fill="#4285F4" d="M12 6.02c1.48 0 2.81.51 3.86 1.51l2.9-2.9C17.01 3.02 14.72 2 12 2a10 10 0 0 0-9.06 5.58l3.38 2.62c.8-2.4 3.04-4.18 5.68-4.18Z" />
    </svg>
  );
}

export function useAuthProviderFlags() {
  const [flags, setFlags] = useState<ProviderFlags | null>(null);
  useEffect(() => {
    let active = true;
    fetch("/api/auth/providers-config", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ProviderFlags | null) => {
        if (active && data) setFlags(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  return flags;
}

export function OAuthButtons({
  callbackUrl,
  flags,
}: {
  callbackUrl: string;
  flags: ProviderFlags | null;
}) {
  const [activeProvider, setActiveProvider] = useState<"github" | "google" | null>(null);
  const [notice, setNotice] = useState("");

  async function handleOAuth(provider: "github" | "google") {
    setNotice("");
    const configured = flags ? flags[provider] : false;
    if (!configured) {
      const envHint =
        provider === "github"
          ? "GITHUB_OAUTH_CLIENT_ID and GITHUB_OAUTH_CLIENT_SECRET"
          : "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET";
      setNotice(
        `${provider === "github" ? "GitHub" : "Google"} OAuth is not configured on this host yet. Set ${envHint} in .env and restart CloudScale.`
      );
      return;
    }
    setActiveProvider(provider);
    try {
      await signIn(provider, { callbackUrl });
    } catch {
      setNotice("Could not start sign-in. Please try again.");
      setActiveProvider(null);
    }
  }

  return (
    <div className="auth-oauth-group">
      <div className="auth-oauth-row">
        <button
          type="button"
          className="auth-oauth-btn"
          data-unconfigured={flags ? !flags.github : undefined}
          title={flags && !flags.github ? "GitHub OAuth requires host configuration" : undefined}
          disabled={activeProvider !== null}
          onClick={() => void handleOAuth("github")}
        >
          {activeProvider === "github" ? (
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
          ) : (
            <GitHubIcon />
          )}
          <span>GitHub</span>
          {flags && !flags.github && <span className="auth-oauth-status-dot" aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="auth-oauth-btn"
          data-unconfigured={flags ? !flags.google : undefined}
          title={flags && !flags.google ? "Google OAuth requires host configuration" : undefined}
          disabled={activeProvider !== null}
          onClick={() => void handleOAuth("google")}
        >
          {activeProvider === "google" ? (
            <Loader2 size={15} className="animate-spin" aria-hidden="true" />
          ) : (
            <GoogleIcon />
          )}
          <span>Google</span>
          {flags && !flags.google && <span className="auth-oauth-status-dot" aria-hidden="true" />}
        </button>
      </div>
      {notice && (
        <p className="auth-notice auth-info" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}
