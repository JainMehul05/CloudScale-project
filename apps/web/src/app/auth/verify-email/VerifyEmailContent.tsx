"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";

export default function VerifyEmailContent() {
  const token = useSearchParams().get("token");
  const [result, setResult] = useState<{ token: string; success: boolean; message: string }>();
  const request = useRef<{ token: string; promise: Promise<{ success: boolean; message: string }> } | null>(null);

  useEffect(() => {
    if (!token) return;
    let mounted = true;
    if (request.current?.token !== token) {
      const promise = fetch(`/api/auth/verify-email?${new URLSearchParams({ token })}`)
        .then(async (response) => {
          const data = await response.json().catch(() => ({}));
          return {
            success: response.ok,
            message: response.ok ? data.message || "Email verified." : data.error || "Verification failed.",
          };
        })
        .catch(() => ({ success: false, message: "Something went wrong. Please try again." }));
      request.current = { token, promise };
    }
    void request.current.promise.then((state) => {
      if (mounted) setResult({ token, ...state });
    });
    return () => {
      mounted = false;
    };
  }, [token]);

  if (token && (!result || result.token !== token)) {
    return (
      <p className="auth-notice auth-info" role="status">
        Verifying your email address…
      </p>
    );
  }
  if (result?.success && token) {
    return (
      <div className="auth-stack">
        <p className="auth-notice auth-success" role="status">
          {result.message}
        </p>
        <Link className="auth-btn-primary" href="/auth/signin?verified=true">
          <span>Continue to sign in</span>
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    );
  }

  return (
    <div className="auth-stack">
      <p className="auth-notice auth-error" role="alert">
        {token ? result?.message : "This link is missing a verification token."}
      </p>
      <Link className="auth-btn-primary" href="/auth/signin">
        <span>Go to sign in</span>
        <ArrowRight size={16} aria-hidden="true" />
      </Link>
      <Link className="auth-btn-secondary" href="/auth/register">
        Create an account
      </Link>
    </div>
  );
}
