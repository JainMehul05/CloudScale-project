import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ClerkSetupNotice } from "@/components/auth/ClerkSetupNotice";
import { isClerkConfigured, isClerkMode } from "@/lib/auth-mode";
import VerifyEmailContent from "./VerifyEmailContent";

export const dynamic = "force-dynamic";

export default function VerifyEmailPage() {
  if (isClerkMode()) {
    if (isClerkConfigured()) redirect("/auth/clerk/sign-in");
    return <ClerkSetupNotice mode="sign-in" />;
  }

  return (
    <div className="auth-card-content">
      <div className="auth-card-heading">
        <h1>Verify your email</h1>
        <p>Confirm your address to finish activating your CloudScale account.</p>
      </div>
      <Suspense fallback={<p className="auth-loading" role="status">Verifying email…</p>}>
        <VerifyEmailContent />
      </Suspense>
    </div>
  );
}
