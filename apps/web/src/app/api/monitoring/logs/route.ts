import { auth } from "@/lib/auth-session";
import { monitoringLogs, parseFilters } from "@/lib/monitoring";
import { observeRoute } from "@/lib/telemetry";

export const GET = observeRoute("/api/monitoring/logs", "GET", async (request: Request) => {
  const user = (await auth())?.user?.id;
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const filters = parseFilters(new URL(request.url).searchParams);
  if (!filters) return Response.json({ error: "Invalid log filters" }, { status: 400 });
  const data = await monitoringLogs(user, filters);
  if (!data) return Response.json({ error: "Deployment not found" }, { status: 404 });
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
});
