"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, KeyRound, Loader2, Mail, RotateCcw } from "lucide-react";
import { OAuthButtons, useAuthProviderFlags } from "@/components/auth/OAuthButtons";
import { OtpCodeInput } from "@/components/auth/OtpCodeInput";
import { useAuthMode } from "@/components/auth/AuthModeContext";
import { ClerkSetupNotice } from "@/components/auth/ClerkSetupNotice";
import { safeCallbackUrl } from "@/components/auth/auth-utils";

function OtpAuthForm({ mode, callbackUrl }: { mode: "SIGNUP" | "LOGIN"; callbackUrl: string }) {
  const router = useRouter();
  const flags = useAuthProviderFlags();

  const [step, setStep] = useState<"email" | "code">("email");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => setCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  async function requestCode(event?: FormEvent) {
    event?.preventDefault();
    setError("");
    setMessage("");
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          purpose: mode,
          ...(mode === "SIGNUP" && name.trim() ? { name: name.trim() } : {}),
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(result.error || "Unable to send verification code.");
        return;
      }
      setCode("");
      setStep("code");
      setCooldown(Number(result.cooldownSeconds) || 60);
      setMessage(result.message || "If this email is eligible, a 6-digit verification code has been sent.");
    } catch {
      setError("Network error while requesting code. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the full 6-digit verification code.");
      return;
    }
    setBusy(true);
    try {
      const result = await signIn("email-otp", {
        email: email.trim().toLowerCase(),
        code,
        purpose: mode,
        redirect: false,
        callbackUrl,
      });
      if (result?.error) {
        setError("Invalid, expired, or already used code. Request a new code if needed.");
        return;
      }
      router.push(callbackUrl);
      router.refresh();
    } catch {
      setError("Unable to verify code right now. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const cbQuery = callbackUrl !== "/dashboard" ? `?callbackUrl=${encodeURIComponent(callbackUrl)}` : "";
  const passwordHref = mode === "SIGNUP" ? `/auth/register${cbQuery}` : `/auth/signin${cbQuery}`;

  return (
    <div className="auth-card-content">
      <div className="auth-card-heading">
        <p className="auth-card-eyebrow">{mode === "SIGNUP" ? "New workspace · OTP" : "One-time passcode"}</p>
        <h1>{mode === "SIGNUP" ? "Sign up with email code" : "Sign in with email code"}</h1>
        <p>
          {step === "email"
            ? "We will send a single-use 6-digit verification code valid for 5 minutes."
            : `Enter the 6-digit code sent to ${email.trim().toLowerCase()}.`}
        </p>
      </div>

      {step === "email" && (
        <>
          <OAuthButtons callbackUrl={callbackUrl} flags={flags} />
          <div className="auth-divider">or use a one-time code</div>
          <nav className="auth-mode-switch" data-active-index="1" aria-label="Authentication method">
            <span className="auth-mode-thumb" aria-hidden="true" />
            <Link className="auth-mode-tab" href={passwordHref}>
              <KeyRound size={14} aria-hidden="true" />
              Password
            </Link>
            <span className="auth-mode-tab" data-active="true" aria-current="page">
              <Mail size={14} aria-hidden="true" />
              Email code
            </span>
          </nav>
        </>
      )}

      {flags && !flags.emailOtp && (
        <p className="auth-notice auth-info" role="status">
          Email OTP delivery is not configured on this host yet. Set <code>RESEND_API_KEY</code> (or <code>VERIFICATION_MAIL_ENDPOINT</code>) in <code>.env</code>.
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

      {step === "email" ? (
        <form className="auth-form" onSubmit={requestCode}>
          {mode === "SIGNUP" && (
            <div className="auth-field">
              <label htmlFor="otp-name">
                Full name <span>(optional)</span>
              </label>
              <input
                id="otp-name"
                name="name"
                autoComplete="name"
                maxLength={100}
                placeholder="Alex Morgan"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          )}
          <div className="auth-field">
            <label htmlFor="otp-email">Email</label>
            <input
              id="otp-email"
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
                <span>Sending code…</span>
              </>
            ) : (
              <>
                <span>Send 6-digit code</span>
                <ArrowRight size={16} aria-hidden="true" />
              </>
            )}
          </button>
        </form>
      ) : (
        <form className="auth-form" onSubmit={verifyCode}>
          <OtpCodeInput value={code} onChange={setCode} disabled={busy} />
          <div className="auth-otp-meta">
            <span>Expires in 5 min · single use</span>
            <button
              type="button"
              className="auth-text-btn"
              disabled={busy || cooldown > 0}
              onClick={() => void requestCode()}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                <RotateCcw size={12} aria-hidden="true" />
                {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
              </span>
            </button>
          </div>
          <button type="submit" className="auth-btn-primary" disabled={busy || code.length !== 6}>
            {busy ? (
              <>
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                <span>Verifying…</span>
              </>
            ) : (
              <>
                <span>{mode === "SIGNUP" ? "Verify & create account" : "Verify & sign in"}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </>
            )}
          </button>
          <button
            type="button"
            className="auth-btn-secondary"
            disabled={busy}
            onClick={() => {
              setStep("email");
              setCode("");
              setError("");
              setMessage("");
            }}
          >
            Change email
          </button>
        </form>
      )}

      <div className="auth-footer">
        <div className="auth-footer-links">
          <p>
            {mode === "SIGNUP" ? "Already have an account? " : "New here? "}
            <Link
              className="auth-link"
              href={`/auth/otp?mode=${mode === "SIGNUP" ? "login" : "signup"}${callbackUrl !== "/dashboard" ? `&callbackUrl=${encodeURIComponent(callbackUrl)}` : ""}`}
            >
              {mode === "SIGNUP" ? "Sign in with code" : "Create account with code"}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

function OtpRoute() {
  const params = useSearchParams();
  const mode = params.get("mode") === "signup" ? "SIGNUP" : "LOGIN";
  const callbackUrl = safeCallbackUrl(params.get("callbackUrl"));
  return <OtpAuthForm key={mode} mode={mode} callbackUrl={callbackUrl} />;
}

export default function OtpPage() {
  const { managedIdentity, clerkConfigured } = useAuthMode();
  const router = useRouter();
  useEffect(() => {
    if (managedIdentity && clerkConfigured) router.replace("/auth/clerk/sign-in");
  }, [managedIdentity, clerkConfigured, router]);
  if (managedIdentity && !clerkConfigured) return <ClerkSetupNotice mode="sign-in" />;
  if (managedIdentity) return <p className="auth-loading" role="status">Redirecting to Clerk sign-in…</p>;
  return (
    <Suspense fallback={<p className="auth-loading" role="status">Loading email code sign-in…</p>}>
      <OtpRoute />
    </Suspense>
  );
}
