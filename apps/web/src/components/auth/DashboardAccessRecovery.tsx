"use client";

import Link from "next/link";
import { SignOutButton } from "@clerk/nextjs";
import { AlertTriangle, ArrowLeft, LogOut, RotateCw } from "lucide-react";

export type DashboardAccessReason =
  | "invalid_clerk_id"
  | "identity_deleted"
  | "identity_disabled"
  | "account_locked"
  | "email_not_verified"
  | "account_claim_required"
  | "provider_unavailable"
  | "database_error";

const COPY: Record<DashboardAccessReason, { title: string; message: string }> = {
  account_claim_required: {
    title: "Account linking required",
    message:
      "An existing CloudScale account already uses this email address, and automatic linking is blocked to protect account ownership. Sign out and use a new email address, or contact the workspace administrator to link your existing account safely.",
  },
  email_not_verified: {
    title: "Verify your email address",
    message:
      "Your primary email address must be verified in Clerk before opening the CloudScale workspace. Sign out, complete verification, and sign back in.",
  },
  identity_disabled: {
    title: "Account disabled",
    message:
      "This CloudScale identity is currently disabled. Your existing projects and deployments remain preserved.",
  },
  identity_deleted: {
    title: "Account removed",
    message:
      "This identity has been deleted in Clerk. CloudScale preserved any previously owned workspace records.",
  },
  account_locked: {
    title: "Account temporarily locked",
    message:
      "This account is temporarily locked. Please wait a few minutes and try again, or sign out.",
  },
  invalid_clerk_id: {
    title: "Invalid session identity",
    message:
      "CloudScale could not validate the identity format returned by your session. Sign out and sign back in.",
  },
  provider_unavailable: {
    title: "Identity service unavailable",
    message:
      "CloudScale could not reach Clerk to verify your account details right now. Wait a moment and retry.",
  },
  database_error: {
    title: "Workspace database unavailable",
    message:
      "You are signed in to Clerk, but CloudScale could not load your workspace profile from PostgreSQL. Ensure database migrations are up to date and retry.",
  },
};

export function DashboardAccessRecovery({ reason }: { reason: DashboardAccessReason }) {
  const { title, message } = COPY[reason] ?? COPY.database_error;

  return (
    <main
      className="min-h-dvh flex items-center justify-center p-6"
      style={{ background: "#0d0c0a", color: "#f6f2eb" }}
    >
      <section
        role="alert"
        className="w-full max-w-md rounded-2xl p-6 space-y-5"
        style={{
          background: "linear-gradient(180deg, rgba(28, 25, 21, 0.92), rgba(16, 15, 13, 0.96))",
          border: "1px solid rgba(255, 250, 240, 0.14)",
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.45)",
        }}
      >
        <div className="flex items-start gap-3">
          <span
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              background: "rgba(235, 208, 157, 0.12)",
              border: "1px solid rgba(235, 208, 157, 0.28)",
              color: "#ebd09d",
            }}
          >
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold tracking-tight" style={{ color: "#faf6ef" }}>
              {title}
            </h1>
            <p className="text-sm leading-relaxed" style={{ color: "#c2bbb0" }}>
              {message}
            </p>
          </div>
        </div>

        <p
          className="text-xs font-mono px-3 py-2 rounded-lg"
          style={{
            background: "rgba(255, 250, 240, 0.04)",
            border: "1px solid rgba(255, 250, 240, 0.08)",
            color: "#d4c7b0",
          }}
        >
          Reason code: {reason}
        </p>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex flex-1 min-w-[130px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer"
            style={{
              background: "linear-gradient(180deg, #fae9cb 0%, #e4c38a 58%, #d4ae6d 100%)",
              color: "#17130d",
            }}
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>

          <SignOutButton redirectUrl="/auth/clerk/sign-in">
            <button
              type="button"
              className="inline-flex flex-1 min-w-[130px] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium cursor-pointer"
              style={{
                background: "rgba(255, 255, 255, 0.06)",
                border: "1px solid rgba(255, 250, 240, 0.16)",
                color: "#f6f2eb",
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign out
            </button>
          </SignOutButton>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs hover:underline"
          style={{ color: "#ebd09d" }}
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to home
        </Link>
      </section>
    </main>
  );
}
