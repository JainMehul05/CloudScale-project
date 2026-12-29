import { auth } from "@/lib/auth-session";
import { monitoringOverview, parseFilters } from "@/lib/monitoring";
import { observeRoute } from "@/lib/telemetry";

export const GET = observeRoute("/api/monitoring", "GET", async (request: Request) => {
  const user = (await auth())?.user?.id;
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const filters = parseFilters(new URL(request.url).searchParams);
  if (!filters) return Response.json({ error: "Invalid monitoring filters" }, { status: 400 });
  return Response.json(await monitoringOverview(user, filters.range), { headers: { "Cache-Control": "private, no-store" } });
});
