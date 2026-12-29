"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { useAuthMode } from "@/components/auth/AuthModeContext";
import { ClerkSetupNotice } from "@/components/auth/ClerkSetupNotice";
import { PASSWORD_REQUIREMENTS, validatePassword } from "@/lib/password";

function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const validation = validatePassword(password);
  const mismatch = confirm.length > 0 && password !== confirm;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (!validation.valid) {
      setError(validation.errors[0] || "Password does not meet requirements.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error || "Unable to reset password.");
        return;
      }
      router.push("/auth/signin?reset=true");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <div className="auth-stack">
        <p className="auth-notice auth-error" role="alert">
          This password reset link is missing a token. Request a new link to continue.
        </p>
        <Link className="auth-btn-primary" href="/auth/forgot-password">
          Request new reset link
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    );
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      {error && (
        <p className="auth-notice auth-error" role="alert">
          {error}
        </p>
      )}
      <div className="auth-field">
        <label htmlFor="new-password">New password</label>
        <div className="auth-password-wrap">
          <input
            id="new-password"
            name="password"
            type={shown ? "text" : "password"}
            autoComplete="new-password"
            required
            minLength={PASSWORD_REQUIREMENTS.minLength}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <button
            type="button"
            className="auth-eye-btn"
            aria-label={shown ? "Hide passwords" : "Show passwords"}
            onClick={() => setShown(!shown)}
          >
            {shown ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
          </button>
        </div>
        <PasswordStrengthMeter password={password} score={validation.score} />
      </div>

      <div className="auth-field">
        <label htmlFor="confirm-new-password">Confirm new password</label>
        <input
          id="confirm-new-password"
          name="confirmPassword"
          type={shown ? "text" : "password"}
          autoComplete="new-password"
          aria-invalid={mismatch || undefined}
          required
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
        />
        {mismatch && (
          <p className="auth-inline-error" role="status">
            Passwords do not match.
          </p>
        )}
      </div>

      <button type="submit" className="auth-btn-primary" disabled={busy}>
        {busy ? (
          <>
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            <span>Updating password…</span>
          </>
        ) : (
          <>
            <span>Update password</span>
            <ArrowRight size={16} aria-hidden="true" />
          </>
        )}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  const { managedIdentity, clerkConfigured } = useAuthMode();
  const router = useRouter();
  useEffect(() => {
    if (managedIdentity && clerkConfigured) router.replace("/auth/clerk/sign-in");
  }, [managedIdentity, clerkConfigured, router]);
  if (managedIdentity && !clerkConfigured) return <ClerkSetupNotice mode="sign-in" />;
  if (managedIdentity) return <p className="auth-loading" role="status">Redirecting to Clerk sign-in…</p>;
  return (
    <div className="auth-card-content">
      <div className="auth-card-heading">
        <p className="auth-card-eyebrow">Account recovery</p>
        <h1>Choose a new password</h1>
        <p>Updating your password signs out all existing sessions for security.</p>
      </div>
      <Suspense fallback={<p className="auth-loading" role="status">Loading…</p>}>
        <ResetPasswordForm />
      </Suspense>
      <div className="auth-footer">
        <Link className="auth-link" href="/auth/signin" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <ArrowLeft size={14} aria-hidden="true" />
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
