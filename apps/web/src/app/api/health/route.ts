import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

async function handleGET() {
  try {
    // Check database connectivity
    await prisma.$queryRaw`SELECT 1`;
    
    return NextResponse.json(
      { 
        status: "healthy", 
        timestamp: new Date().toISOString(),
        checks: {
          database: "ok",
          web: "ok"
        }
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Health check failed:", error);
    return NextResponse.json(
      { 
        status: "unhealthy", 
        timestamp: new Date().toISOString(),
        checks: {
          database: "failed",
          web: "ok"
        }
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export const GET = observeRoute("/api/health", "GET", handleGET);
