"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccountLayout } from "@/components/ui/AccountLayout";

const messages: Record<string, string> = {
  Configuration: "There is a problem with the server configuration.",
  AccessDenied: "Access was denied. Check your permission to sign in.",
  Verification: "The verification link has expired or has already been used.",
  CredentialsSignin: "Invalid email or password. Please try again.",
  SessionRequired: "Sign in to access this page.",
};

function ErrorContent() {
  const error = useSearchParams().get("error");
  return <><p className="account-notice account-error" role="alert">{(error && messages[error]) || "Try signing in again."}</p><Link className="release-button" href="/auth/signin"><ArrowLeft size={16} aria-hidden="true" /> Back to sign in</Link></>;
}

export default function AuthErrorPage() {
  return <AccountLayout title="Sign-in issue" description="CloudScale could not complete the request."><Suspense fallback={<p role="status">Loading…</p>}><ErrorContent /></Suspense></AccountLayout>;
}
