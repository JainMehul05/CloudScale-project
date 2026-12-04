import { observeRoute } from "@/lib/telemetry";
async function handleGET() {
  return Response.json({ status: "alive" });
}

export const GET = observeRoute("/api/live", "GET", handleGET);
