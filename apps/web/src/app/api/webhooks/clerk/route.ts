import { NextResponse, type NextRequest } from "next/server";
import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { getClerkWebhookSecret } from "@/lib/auth-mode";
import { processClerkWebhookEvent } from "@/lib/clerk-identity";
import { observeRoute } from "@/lib/telemetry";

async function handlePost(request: Request) {
  const signingSecret = getClerkWebhookSecret();
  if (!signingSecret) {
    return NextResponse.json(
      { error: "Clerk webhook signing secret is not configured." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const deliveryId = request.headers.get("svix-id")?.trim() ?? "";
  if (!deliveryId) {
    return NextResponse.json({ error: "Missing webhook delivery ID." }, { status: 400 });
  }

  let event;
  try {
    event = await verifyWebhook(request as unknown as NextRequest, { signingSecret });
  } catch {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
  }

  try {
    const result = await processClerkWebhookEvent(event, deliveryId);
    if (!result.ok) {
      return NextResponse.json({ error: "Webhook payload rejected." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, status: result.status }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Unable to process webhook event." }, { status: 500 });
  }
}

export const POST = observeRoute("/api/webhooks/clerk", "POST", handlePost);
