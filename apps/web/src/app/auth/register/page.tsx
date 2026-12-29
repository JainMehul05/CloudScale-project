"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Check, Circle, Eye, EyeOff } from "lucide-react";
import { AccountLayout, accountCallback } from "@/components/ui/AccountLayout";
import { validatePassword, getPasswordStrengthLabel, PASSWORD_REQUIREMENTS } from "@/lib/password";

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const callbackUrl = accountCallback(params.get("callbackUrl"));
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const validation = validatePassword(password);
  const mismatch = confirmation.length > 0 && password !== confirmation;
  const checks = [
    { label: `${PASSWORD_REQUIREMENTS.minLength}+ characters`, met: password.length >= PASSWORD_REQUIREMENTS.minLength },
    { label: "Uppercase letter", met: /[A-Z]/.test(password) },
    { label: "Lowercase letter", met: /[a-z]/.test(password) },
    { label: "Number", met: /[0-9]/.test(password) },
    { label: "Special character", met: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password) },
  ];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirmation) { setError("Passwords do not match."); return; }
    if (!validation.valid) { setError(validation.errors.join(", ")); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password }),
      });
      const result = await response.json();
      if (!response.ok) { setError(result.error || "Registration failed."); return; }
      router.push(`/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}&registered=true`);
      router.refresh();
    } catch { setError("Something went wrong. Please try again."); }
    finally { setBusy(false); }
  }

  return (
    <>
      {(error || params.get("error")) && <p className="account-notice account-error" role="alert">{error || "Registration failed. Please try again."}</p>}
      <form className="account-form" onSubmit={submit}>
        <div className="account-field"><label htmlFor="name">Name <span>(optional)</span></label><input id="name" name="name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></div>
        <div className="account-field"><label htmlFor="email">Email</label><input id="email" name="email" type="email" autoComplete="email" spellCheck={false} required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div>
        <div className="account-field"><label htmlFor="password">Password</label>
          <div className="account-password"><input id="password" name="password" type={shown ? "text" : "password"} autoComplete="new-password" aria-describedby="password-guidance" required minLength={PASSWORD_REQUIREMENTS.minLength} value={password} onChange={(event) => setPassword(event.target.value)} />
            <button type="button" aria-label={shown ? "Hide passwords" : "Show passwords"} onClick={() => setShown(!shown)}>{shown ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}</button>
          </div>
          <div className="account-password-help" id="password-guidance">
            <p>{password ? `${getPasswordStrengthLabel(validation.score)} password` : `Use at least ${PASSWORD_REQUIREMENTS.minLength} characters with mixed case, a number, and a symbol.`}</p>
            <ul className="account-password-checks" aria-label="Password requirements">
              {checks.map(({ label, met }) => (
                <li key={label} data-met={met}>
                  {met ? <Check size={12} aria-hidden="true" /> : <Circle size={10} aria-hidden="true" />}
                  <span>{label}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="account-field"><label htmlFor="confirmPassword">Confirm password</label><input id="confirmPassword" name="confirmPassword" type={shown ? "text" : "password"} autoComplete="new-password" aria-invalid={mismatch || undefined} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          {mismatch && <p className="account-inline-error" role="status">Passwords do not match.</p>}
        </div>
        <button type="submit" className="release-button account-submit" disabled={busy}>{busy ? "Creating account…" : "Create account"}<ArrowRight size={18} aria-hidden="true" /></button>
      </form>
      <div className="account-other"><p>Already have an account? <Link href={callbackUrl !== "/dashboard" ? `/auth/signin?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/auth/signin"}>Sign in</Link></p></div>
    </>
  );
}

export default function RegisterPage() {
  return <AccountLayout title="Create an account" description="Set up access to your CloudScale workspace."><Suspense fallback={<p role="status">Loading registration form…</p>}><RegisterForm /></Suspense></AccountLayout>;
}
