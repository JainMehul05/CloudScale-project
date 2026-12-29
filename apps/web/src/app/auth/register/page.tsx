"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, Mail } from "lucide-react";
import { OAuthButtons, useAuthProviderFlags } from "@/components/auth/OAuthButtons";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import { useAuthMode } from "@/components/auth/AuthModeContext";
import { ClerkSetupNotice } from "@/components/auth/ClerkSetupNotice";
import { safeCallbackUrl } from "@/components/auth/auth-utils";
import { PASSWORD_REQUIREMENTS, validatePassword } from "@/lib/password";

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const callbackUrl = safeCallbackUrl(params.get("callbackUrl"));
  const flags = useAuthProviderFlags();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const validation = validatePassword(password);
  const mismatch = confirmation.length > 0 && password !== confirmation;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    if (!validation.valid) {
      setError(validation.errors[0] || "Password does not meet requirements.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detailText = Array.isArray(result.details) && result.details.length ? ` ${result.details[0]}` : "";
        setError((result.error || "Registration failed.") + detailText);
        return;
      }
      const mailFlag = result.verificationEmailConfigured === false ? "pending-mail" : "true";
      router.push(`/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}&registered=${mailFlag}`);
      router.refresh();
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const cbQuery = callbackUrl !== "/dashboard" ? `&callbackUrl=${encodeURIComponent(callbackUrl)}` : "";

  return (
    <div className="auth-card-content">
      <div className="auth-card-heading">
        <p className="auth-card-eyebrow">New workspace</p>
        <h1>Create account</h1>
        <p>Start building and deploying on CloudScale.</p>
      </div>

      <OAuthButtons callbackUrl={callbackUrl} flags={flags} />

      <div className="auth-divider">or sign up with email</div>

      <nav className="auth-mode-switch" data-active-index="0" aria-label="Sign-up method">
        <span className="auth-mode-thumb" aria-hidden="true" />
        <span className="auth-mode-tab" data-active="true" aria-current="page">
          <KeyRound size={14} aria-hidden="true" />
          Password
        </span>
        <Link className="auth-mode-tab" href={`/auth/otp?mode=signup${cbQuery}`}>
          <Mail size={14} aria-hidden="true" />
          Email code
        </Link>
      </nav>

      {(error || params.get("error")) && (
        <p className="auth-notice auth-error" role="alert">
          {error || "Registration failed. Please try again."}
        </p>
      )}

      <form className="auth-form" onSubmit={submit}>
        <div className="auth-field">
          <label htmlFor="name">
            Full name <span>(optional)</span>
          </label>
          <input
            id="name"
            name="name"
            autoComplete="name"
            maxLength={100}
            placeholder="Alex Morgan"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>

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
          <label htmlFor="password">Password</label>
          <div className="auth-password-wrap">
            <input
              id="password"
              name="password"
              type={shown ? "text" : "password"}
              autoComplete="new-password"
              aria-describedby="password-guidance"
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
          <PasswordStrengthMeter id="password-guidance" password={password} score={validation.score} />
        </div>

        <div className="auth-field">
          <label htmlFor="confirmPassword">Confirm password</label>
          <input
            id="confirmPassword"
            name="confirmPassword"
            type={shown ? "text" : "password"}
            autoComplete="new-password"
            aria-invalid={mismatch || undefined}
            required
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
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
              <span>Creating account…</span>
            </>
          ) : (
            <>
              <span>Create account</span>
              <ArrowRight size={16} aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <div className="auth-footer">
        <p>
          Already have an account?{" "}
          <Link
            className="auth-link"
            href={callbackUrl !== "/dashboard" ? `/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/auth/signin"}
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  const { managedIdentity, clerkConfigured } = useAuthMode();
  const router = useRouter();
  useEffect(() => {
    if (managedIdentity && clerkConfigured) router.replace("/auth/clerk/sign-up");
  }, [managedIdentity, clerkConfigured, router]);
  if (managedIdentity && !clerkConfigured) return <ClerkSetupNotice mode="sign-up" />;
  if (managedIdentity) return <p className="auth-loading" role="status">Redirecting to Clerk sign-up…</p>;
  return (
    <Suspense fallback={<p className="auth-loading" role="status">Loading registration…</p>}>
      <RegisterForm />
    </Suspense>
  );
}
