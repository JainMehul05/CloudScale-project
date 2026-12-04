import { observeRoute } from "@/lib/telemetry";
import { prisma } from "@/lib/prisma";
import { readGitHubDelivery, WebhookError } from "@/lib/github-webhook";

async function handlePOST(request: Request) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret || secret.length < 32) return new Response(null, { status: 503 });
  try {
    const delivery = await readGitHubDelivery(request, secret);
    if (!delivery) return new Response(null, { status: 204 });
    await prisma.gitHubDelivery.createMany({ data: [delivery], skipDuplicates: true });
    return new Response(null, { status: 202 });
  } catch (error) {
    if (error instanceof WebhookError) return new Response(null, { status: error.status });
    console.error("Could not persist GitHub webhook delivery.");
    return new Response(null, { status: 503 });
  }
}

export const POST = observeRoute("/api/github/webhook", "POST", handlePOST);
