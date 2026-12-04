import { observeRoute } from "@/lib/telemetry";
import { probeDependencies } from "@/lib/dependency-health";

export const dynamic = "force-dynamic";

async function handleGET() {
  const { database, redis } = await probeDependencies();
  return Response.json({ status: database && redis ? "ready" : "unavailable" }, {
    status: database && redis ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}

export const GET = observeRoute("/api/ready", "GET", handleGET);
