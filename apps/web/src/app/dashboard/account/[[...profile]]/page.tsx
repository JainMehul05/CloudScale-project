import { UserProfile } from "@clerk/nextjs";
import { Suspense } from "react";
import { clerkAppearance } from "@/components/auth/clerk-appearance";
import { ClerkSetupNotice } from "@/components/auth/ClerkSetupNotice";
import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { isClerkConfigured, isClerkMode } from "@/lib/auth-mode";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default function ManagedAccountPage() {
  if (!isClerkMode()) notFound();
  if (!isClerkConfigured()) {
    return (
      <DashboardLayout title="Account identity" description="Manage your sign-in methods, profile and sessions.">
        <div className="max-w-lg rounded-xl border border-[#414539] bg-[#1b1d17] p-6">
          <ClerkSetupNotice mode="account" />
        </div>
      </DashboardLayout>
    );
  }
  return (
    <DashboardLayout title="Account identity" description="Manage your sign-in methods, profile and sessions.">
      <Suspense fallback={<p role="status">Loading account management…</p>}>
        <UserProfile routing="path" path="/dashboard/account" appearance={clerkAppearance} />
      </Suspense>
    </DashboardLayout>
  );
}
