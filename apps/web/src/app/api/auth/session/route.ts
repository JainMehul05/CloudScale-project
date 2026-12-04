import { observeRoute } from "@/lib/telemetry";
import { auth } from "@/lib/auth";
import { NextResponse } from "next/server";

async function handleGET() {
  const session = await auth();
  return NextResponse.json(session);
}

export const GET = observeRoute("/api/auth/session", "GET", handleGET);
