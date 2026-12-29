import Link from "next/link";
import { ArrowRight, KeyRound, ShieldCheck } from "lucide-react";

export function ClerkSetupNotice({ mode }: { mode: "sign-in" | "sign-up" | "account" }) {
  const heading =
    mode === "sign-up"
      ? "Create account"
      : mode === "account"
        ? "Account identity"
        : "Sign in";

  return (
    <div className="auth-card-content">
      <div className="auth-card-heading">
        <p className="auth-card-eyebrow">Clerk managed identity</p>
        <h1>{heading}</h1>
        <p>
          CloudScale is configured to use Clerk as its sole authentication provider. Add your free Clerk development keys to activate sign-in, sign-up, Google, GitHub, email OTP, and password recovery.
        </p>
      </div>

      <div className="auth-notice auth-info" role="status">
        <div className="flex min-w-0 items-start gap-2.5">
          <KeyRound size={15} className="mt-0.5 shrink-0 text-[#ebd09d]" aria-hidden="true" />
          <div className="min-w-0 space-y-1.5">
            <p className="font-medium text-[#f7f0e2]">Required environment variables in <code>.env</code></p>
            <ul className="space-y-1 break-all font-mono text-[11px] text-[#e7decb]">
              <li>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...</li>
              <li>CLERK_SECRET_KEY=sk_test_...</li>
              <li>CLERK_WEBHOOK_SIGNING_SECRET=whsec_... <span className="text-[#b8b0a1]">(sync)</span></li>
            </ul>
          </div>
        </div>
      </div>

      <div className="auth-setup-steps" aria-label="Setup steps">
        <p className="auth-setup-title">
          <ShieldCheck size={14} aria-hidden="true" />
          <span>2-minute free setup</span>
        </p>
        <ol>
          <li>Create a free app at <code>dashboard.clerk.com</code> (50,000 MRU free tier).</li>
          <li>Enable Email, Password, Email code, Google, and GitHub inside Clerk.</li>
          <li>Paste the two API keys into <code>D:\CloudScale-project\.env</code> and rebuild <code>web</code>.</li>
        </ol>
      </div>

      <div className="auth-footer">
        <p className="text-[12px] text-[#b8b1a3]">
          Full instructions: <code>docs/CLERK_MANUAL_SETUP_CHECKLIST.md</code>
        </p>
        <Link href="/" className="auth-btn-secondary">
          <span>Return to overview</span>
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
