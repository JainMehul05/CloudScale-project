import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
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
    // Never log raw database exceptions, URLs, credentials, or query payloads.
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code
      : error instanceof Prisma.PrismaClientInitializationError ? error.errorCode : undefined;
    console.error("Health check failed", {
      failure: code && /^P\d{4}$/.test(code) ? code
        : error instanceof Prisma.PrismaClientInitializationError ? "initialization" : "unknown",
    });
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
