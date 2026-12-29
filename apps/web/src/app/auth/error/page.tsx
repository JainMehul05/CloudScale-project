"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";

const messages: Record<string, string> = {
  Configuration: "There is a problem with the server authentication configuration.",
  AccessDenied: "Access was denied or authorization was cancelled. Try again when ready.",
  Verification: "The verification link has expired or has already been used.",
  CredentialsSignin: "Invalid credentials or verification code. Please try again.",
  SessionRequired: "Sign in to access this page.",
  OAuthSignin: "Could not start the OAuth sign-in request. Please try again.",
  OAuthCallback: "The OAuth provider callback failed or was cancelled. Please try again.",
  OAuthCreateAccount: "Could not finish creating your account from the OAuth provider.",
  OAuthAccountNotLinked: "This email is already registered with a different sign-in method. Sign in with your original method first.",
  AccountNotLinked: "An unverified CloudScale account already uses this email. Verify your email or sign in with your password first before linking GitHub or Google.",
  EmailNotVerified: "Your OAuth provider did not return a verified primary email address.",
  AccountLocked: "This account is temporarily locked due to repeated failed attempts. Try again later.",
};

function ErrorContent() {
  const error = useSearchParams().get("error");
  return (
    <div className="auth-stack">
      <p className="auth-notice auth-error" role="alert">
        {(error && messages[error]) || "Authentication could not be completed. Please try again."}
      </p>
      <Link className="auth-btn-primary" href="/auth/signin">
        <ArrowLeft size={16} aria-hidden="true" />
        <span>Back to sign in</span>
      </Link>
    </div>
  );
}

export default function AuthErrorPage() {
  return (
    <div className="auth-card-content">
      <div className="auth-card-heading">
        <p className="auth-card-eyebrow">Authentication</p>
        <h1>Sign-in issue</h1>
        <p>CloudScale could not complete the authentication request.</p>
      </div>
      <Suspense fallback={<p className="auth-loading" role="status">Loading…</p>}>
        <ErrorContent />
      </Suspense>
    </div>
  );
}
