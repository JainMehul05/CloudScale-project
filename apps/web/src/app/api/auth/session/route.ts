import { observeRoute } from "@/lib/telemetry";
import { auth } from "@/lib/auth-session";
import { NextResponse } from "next/server";

async function handleGET() {
  const session = await auth();
  return NextResponse.json(session, { headers: { "Cache-Control": "no-store" } });
}

export const GET = observeRoute("/api/auth/session", "GET", handleGET);
