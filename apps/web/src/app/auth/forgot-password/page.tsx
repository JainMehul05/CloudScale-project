"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";
import { useAuthProviderFlags } from "@/components/auth/OAuthButtons";
import { useAuthMode } from "@/components/auth/AuthModeContext";
import { ClerkSetupNotice } from "@/components/auth/ClerkSetupNotice";

export default function ForgotPasswordPage() {
  const { managedIdentity, clerkConfigured } = useAuthMode();
  const router = useRouter();
  const flags = useAuthProviderFlags();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (managedIdentity && clerkConfigured) router.replace("/auth/clerk/sign-in");
  }, [managedIdentity, clerkConfigured, router]);

  if (managedIdentity && !clerkConfigured) return <ClerkSetupNotice mode="sign-in" />;
  if (managedIdentity) return <p className="auth-loading" role="status">Redirecting to Clerk sign-in…</p>;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error || "Unable to process password reset request.");
        return;
      }
      setMessage(result.message || "If an account exists for that email, a reset link has been sent.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-card-content">
      <div className="auth-card-heading">
        <p className="auth-card-eyebrow">Account recovery</p>
        <h1>Reset password</h1>
        <p>Enter your account email to receive a single-use reset link valid for 30 minutes.</p>
      </div>

      {flags && !flags.passwordReset && (
        <p className="auth-notice auth-info" role="status">
          Password reset emails are not configured on this host yet. Set <code>RESEND_API_KEY</code> (or <code>VERIFICATION_MAIL_ENDPOINT</code>) in <code>.env</code>.
        </p>
      )}
      {error && (
        <p className="auth-notice auth-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="auth-notice auth-success" role="status">
          {message}
        </p>
      )}

      <form className="auth-form" onSubmit={submit}>
        <div className="auth-field">
          <label htmlFor="reset-email">Email</label>
          <input
            id="reset-email"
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
        <button type="submit" className="auth-btn-primary" disabled={busy}>
          {busy ? (
            <>
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              <span>Sending reset link…</span>
            </>
          ) : (
            <>
              <span>Send reset link</span>
              <ArrowRight size={16} aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <div className="auth-footer">
        <Link className="auth-link" href="/auth/signin" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <ArrowLeft size={14} aria-hidden="true" />
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
