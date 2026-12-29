import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";
import { clerkAppearance } from "@/components/auth/clerk-appearance";
import { ClerkSetupNotice } from "@/components/auth/ClerkSetupNotice";
import { isClerkConfigured, isClerkMode } from "@/lib/auth-mode";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default function ClerkSignInPage() {
  if (!isClerkMode()) notFound();
  if (!isClerkConfigured()) return <ClerkSetupNotice mode="sign-in" />;
  return (
    <div className="cloudscale-managed-auth">
      <Suspense fallback={<p className="auth-loading" role="status">Loading sign-in…</p>}>
        <SignIn
          routing="path"
          path="/auth/clerk/sign-in"
          signUpUrl="/auth/clerk/sign-up"
          fallbackRedirectUrl="/dashboard"
          appearance={clerkAppearance}
        />
      </Suspense>
    </div>
  );
}
