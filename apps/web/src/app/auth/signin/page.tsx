"use client";

import { Suspense, useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { AccountLayout, accountCallback } from "@/components/ui/AccountLayout";

function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const callbackUrl = accountCallback(params.get("callbackUrl"));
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
      const result = await signIn("credentials", { email, password, redirect: false, callbackUrl });
      if (result?.error) setError("Invalid email or password.");
      else { router.push(callbackUrl); router.refresh(); }
    } catch { setError("Something went wrong. Please try again."); }
    finally { setBusy(false); }
  }

  async function resend() {
    setSending(true);
    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }),
      });
      const result = await response.json();
      setVerification(result.message ?? result.error ?? "Unable to resend right now.");
    } catch { setVerification("Unable to resend right now."); }
    finally { setSending(false); }
  }

  return (
    <>
      {(error || params.get("error")) && <p className="account-notice account-error" role="alert">{error || "Sign-in failed. Check your account and try again."}</p>}
      {params.get("registered") && <p className="account-notice" role="status">Check your inbox for the verification email before signing in.</p>}
      {params.get("verified") && <p className="account-notice" role="status">Email verified. You can now sign in.</p>}
      <form className="account-form" onSubmit={submit}>
        <div className="account-field"><label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" spellCheck={false} required placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>
        <div className="account-field"><label htmlFor="password">Password</label>
          <div className="account-password"><input id="password" name="password" type={shown ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
            <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)}>{shown ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}</button>
          </div>
        </div>
        <button type="submit" className="release-button account-submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}<ArrowRight size={18} aria-hidden="true" /></button>
      </form>
      <div className="account-other">
        <p>New to CloudScale? <Link href={callbackUrl !== "/dashboard" ? `/auth/register?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/auth/register"}>Create an account</Link></p>
        <button type="button" className="account-text-button" disabled={sending} onClick={() => {
          if (!email.trim()) { setVerification("Enter your account email above to request a new link."); document.getElementById("email")?.focus(); return; }
          void resend();
        }}>{sending ? "Sending…" : "Resend verification email"}</button>
        {verification && <p className="account-notice" role="status">{verification}</p>}
      </div>
    </>
  );
}

export default function SignInPage() {
  return <AccountLayout title="Sign in" description="Access your projects, deployments, and monitoring."><Suspense fallback={<p role="status">Loading sign-in form…</p>}><SignInForm /></Suspense></AccountLayout>;
}
