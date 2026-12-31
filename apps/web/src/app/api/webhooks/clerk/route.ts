import { NextResponse, NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { boundedBody, WebhookError } from "@/lib/webhook-body";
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
    const body = await boundedBody(request);
    const signedRequest = new NextRequest(request.url, {
      method: "POST", headers: request.headers, body: new Uint8Array(body),
    });
    event = await verifyWebhook(signedRequest, { signingSecret });
  } catch (error) {
    if (error instanceof WebhookError && error.status === 413) {
      return NextResponse.json({ error: "Webhook too large." }, { status: 413 });
    }
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
  }

  try {
    const result = await processClerkWebhookEvent(event, deliveryId);
    if (!result.ok) {
      return NextResponse.json({ error: "Webhook payload rejected." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, status: result.status }, { status: 200 });
  } catch (error) {
    // Never serialize the exception, URL, event payload or request headers.
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code
      : error instanceof Prisma.PrismaClientInitializationError ? error.errorCode : undefined;
    const reference = crypto.randomUUID();
    console.error("Clerk webhook processing failed", {
      reference,
      event: ["user.created", "user.updated", "user.deleted"].includes(event.type) ? event.type : "other",
      databaseConfigured: Boolean(process.env.DATABASE_URL?.trim()),
      failure: code && /^P\d{4}$/.test(code) ? code
        : error instanceof Prisma.PrismaClientInitializationError ? "initialization" : "unknown",
    });
    return NextResponse.json({ error: "Unable to process webhook event." }, {
      status: 500, headers: { "Cache-Control": "no-store", "X-Webhook-Reference": reference },
    });
  }
}

export const POST = observeRoute("/api/webhooks/clerk", "POST", handlePost);
