import { observeRoute } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { getActivityLogs, ActivityAction } from "@/lib/activity";

async function handleGET(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;
    const searchParams = request.nextUrl.searchParams;
    const rawLimit = Number.parseInt(searchParams.get("limit") || "20", 10);
    const rawOffset = Number.parseInt(searchParams.get("offset") || "0", 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 20;
    const offset = Number.isFinite(rawOffset) ? Math.min(Math.max(rawOffset, 0), 10000) : 0;
    const rawAction = searchParams.get("action");
    let action: ActivityAction | undefined;
    if (rawAction) {
      if (!Object.values(ActivityAction).includes(rawAction as ActivityAction)) {
        return NextResponse.json({ error: "Invalid activity action filter" }, { status: 400 });
      }
      action = rawAction as ActivityAction;
    }

    const logs = await getActivityLogs(userId, { limit, offset, action });

    return NextResponse.json({ logs });
  } catch (error: unknown) {
    console.error("Error fetching activity logs:", error);
    return NextResponse.json(
      { error: "Failed to fetch activity logs" },
      { status: 500 }
    );
  }
}

export const GET = observeRoute("/api/activity", "GET", handleGET);
