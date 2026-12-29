import { NextResponse } from "next/server";
import { getAuthProviderStatus } from "@/lib/auth-config";
import { getAuthProvider, getClerkWebhookSecret, isClerkConfigured } from "@/lib/auth-mode";

export const dynamic = "force-dynamic";

export async function GET() {
  const provider = getAuthProvider();
  if (provider === "clerk") {
    const clerkConfigured = isClerkConfigured();
    return NextResponse.json(
      {
        provider: "clerk",
        clerkConfigured,
        clerkWebhookConfigured: Boolean(getClerkWebhookSecret()),
        github: clerkConfigured,
        google: clerkConfigured,
        emailDelivery: clerkConfigured,
        emailOtp: clerkConfigured,
        passwordReset: clerkConfigured,
        mailProvider: clerkConfigured ? "clerk" : "unconfigured",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
  return NextResponse.json(
    { provider: "legacy-authjs", ...getAuthProviderStatus() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
