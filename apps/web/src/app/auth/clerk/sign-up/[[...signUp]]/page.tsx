import { SignUp } from "@clerk/nextjs";
import { Suspense } from "react";
import { clerkAppearance } from "@/components/auth/clerk-appearance";
import { ClerkSetupNotice } from "@/components/auth/ClerkSetupNotice";
import { isClerkConfigured, isClerkMode } from "@/lib/auth-mode";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default function ClerkSignUpPage() {
  if (!isClerkMode()) notFound();
  if (!isClerkConfigured()) return <ClerkSetupNotice mode="sign-up" />;
  return (
    <div className="cloudscale-managed-auth">
      <Suspense fallback={<p className="auth-loading" role="status">Loading account creation…</p>}>
        <SignUp
          routing="path"
          path="/auth/clerk/sign-up"
          signInUrl="/auth/clerk/sign-in"
          fallbackRedirectUrl="/dashboard"
          appearance={clerkAppearance}
        />
      </Suspense>
    </div>
  );
}
