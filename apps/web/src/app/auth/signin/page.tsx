"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, Mail } from "lucide-react";
import { OAuthButtons, useAuthProviderFlags } from "@/components/auth/OAuthButtons";
import { useAuthMode } from "@/components/auth/AuthModeContext";
import { ClerkSetupNotice } from "@/components/auth/ClerkSetupNotice";
import { safeCallbackUrl } from "@/components/auth/auth-utils";

function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const callbackUrl = safeCallbackUrl(params.get("callbackUrl"));
  const flags = useAuthProviderFlags();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [verification, setVerification] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await signIn("credentials", { email: email.trim(), password, redirect: false, callbackUrl });
      if (result?.error) setError("Invalid email or password. Make sure your email is verified.");
      else {
        router.push(callbackUrl);
        router.refresh();
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (!email.trim()) {
      setVerification("Enter your email address above to request a new verification link.");
      document.getElementById("email")?.focus();
      return;
    }
    setSending(true);
    setVerification("");
    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const result = await response.json().catch(() => ({}));
      setVerification(result.message ?? result.error ?? "Unable to resend right now.");
    } catch {
      setVerification("Unable to resend right now.");
    } finally {
      setSending(false);
    }
  }

  const cbQuery = callbackUrl !== "/dashboard" ? `&callbackUrl=${encodeURIComponent(callbackUrl)}` : "";

  return (
    <div className="auth-card-content">
      <div className="auth-card-heading">
        <p className="auth-card-eyebrow">Workspace access</p>
        <h1>Sign in</h1>
        <p>Access your CloudScale projects, deployments, and logs.</p>
      </div>

      <OAuthButtons callbackUrl={callbackUrl} flags={flags} />

      <div className="auth-divider">or continue with email</div>

      <nav className="auth-mode-switch" data-active-index="0" aria-label="Sign-in method">
        <span className="auth-mode-thumb" aria-hidden="true" />
        <span className="auth-mode-tab" data-active="true" aria-current="page">
          <KeyRound size={14} aria-hidden="true" />
          Password
        </span>
        <Link className="auth-mode-tab" href={`/auth/otp?mode=login${cbQuery}`}>
          <Mail size={14} aria-hidden="true" />
          Email code
        </Link>
      </nav>

      {(error || params.get("error")) && (
        <p className="auth-notice auth-error" role="alert">
          {error || "Sign-in failed. Check your account details and try again."}
        </p>
      )}
      {params.get("registered") === "true" && (
        <p className="auth-notice auth-success" role="status">
          Check your inbox for the verification link before signing in.
        </p>
      )}
      {params.get("registered") === "pending-mail" && (
        <p className="auth-notice auth-info" role="status">
          Account saved, but email delivery is not configured on this host yet. Configure Resend or VERIFICATION_MAIL_ENDPOINT to send verification links.
        </p>
      )}
      {params.get("verified") === "true" && (
        <p className="auth-notice auth-success" role="status">
          Email verified. You can now sign in.
        </p>
      )}
      {params.get("reset") === "true" && (
        <p className="auth-notice auth-success" role="status">
          Password updated. Sign in with your new password.
        </p>
      )}

      <form className="auth-form" onSubmit={submit}>
        <div className="auth-field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            spellCheck={false}
            required
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>

        <div className="auth-field">
          <div className="auth-label-row">
            <label htmlFor="password">Password</label>
            <Link className="auth-link" href="/auth/forgot-password">
              Forgot password?
            </Link>
          </div>
          <div className="auth-password-wrap">
            <input
              id="password"
              name="password"
              type={shown ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              className="auth-eye-btn"
              aria-label={shown ? "Hide password" : "Show password"}
              onClick={() => setShown(!shown)}
            >
              {shown ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <button type="submit" className="auth-btn-primary" disabled={busy}>
          {busy ? (
            <>
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              <span>Signing in…</span>
            </>
          ) : (
            <>
              <span>Sign in</span>
              <ArrowRight size={16} aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      {verification && (
        <p className="auth-notice auth-info" role="status">
          {verification}
        </p>
      )}

      <div className="auth-footer">
        <div className="auth-footer-links">
          <p>
            New here?{" "}
            <Link
              className="auth-link"
              href={callbackUrl !== "/dashboard" ? `/auth/register?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/auth/register"}
            >
              Create account
            </Link>
          </p>
          <button type="button" className="auth-text-btn" disabled={sending} onClick={() => void resend()}>
            {sending ? "Sending…" : "Resend verification"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SignInPage() {
  const { managedIdentity, clerkConfigured } = useAuthMode();
  const router = useRouter();
  useEffect(() => {
    if (managedIdentity && clerkConfigured) router.replace("/auth/clerk/sign-in");
  }, [managedIdentity, clerkConfigured, router]);
  if (managedIdentity && !clerkConfigured) return <ClerkSetupNotice mode="sign-in" />;
  if (managedIdentity) return <p className="auth-loading" role="status">Redirecting to Clerk sign-in…</p>;
  return (
    <Suspense fallback={<p className="auth-loading" role="status">Loading sign-in…</p>}>
      <SignInForm />
    </Suspense>
  );
}
