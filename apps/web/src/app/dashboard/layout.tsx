import { auth as clerkAuth } from "@clerk/nextjs/server";
import { DashboardAccessRecovery, type DashboardAccessReason } from "@/components/auth/DashboardAccessRecovery";
import { ToastProvider } from "@/components/cloudscale/ToastProvider";
import { isClerkConfigured, isClerkMode } from "@/lib/auth-mode";
import { resolveCloudScaleUser } from "@/lib/clerk-identity";
import type { ReactNode } from "react";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  if (isClerkMode() && isClerkConfigured()) {
    let blockedReason: DashboardAccessReason | null = null;
    try {
      const { userId: clerkUserId } = await clerkAuth();
      if (clerkUserId) {
        const resolved = await resolveCloudScaleUser(clerkUserId);
        if (!resolved.ok) {
          blockedReason = resolved.reason;
        }
      }
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "UnknownError";
      console.error("Dashboard identity guard failed:", errorName);
      blockedReason = "database_error";
    }

    if (blockedReason) {
      return <DashboardAccessRecovery reason={blockedReason} />;
    }
  }

  return <ToastProvider>{children}</ToastProvider>;
}
