import { authorized, metrics } from "@/lib/telemetry";
import { refreshWebMetrics } from "@/lib/dependency-health";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"))) return new Response(null, { status: 404 });
  const data = metrics();
  if (!data) return new Response(null, { status: 503 });
  await refreshWebMetrics();
  return new Response(await data.registry.metrics(), {
    headers: { "Content-Type": data.registry.contentType, "Cache-Control": "no-store" },
  });
}
