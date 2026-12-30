import { observeRoute } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { encrypt, serializeEncrypted } from "@/lib/encryption";
import { limitUserMutation } from "@/lib/ratelimit";

type Environment = "DEVELOPMENT" | "PREVIEW" | "PRODUCTION";
const VALID_ENVIRONMENTS: Environment[] = ["DEVELOPMENT", "PREVIEW", "PRODUCTION"];

async function checkProjectOwnership(projectId: string, userId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { userId: true },
  });
  return project?.userId === userId;
}

async function handleGET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: projectId } = await params;
    const rawEnvironment = request.nextUrl.searchParams.get("environment") || "PRODUCTION";
    if (!VALID_ENVIRONMENTS.includes(rawEnvironment as Environment)) {
      return NextResponse.json({ error: "Invalid environment" }, { status: 400 });
    }
    const environment = rawEnvironment as Environment;

    if (!(await checkProjectOwnership(projectId, session.user.id))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        envVars: {
          where: { environment },
          select: {
            id: true,
            key: true,
            environment: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { key: "asc" },
        },
      },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    return NextResponse.json({ envVars: project.envVars });
  } catch (error: unknown) {
    console.error("Error fetching environment variables:", error);
    return NextResponse.json(
      { error: "Failed to fetch environment variables" },
      { status: 500 }
    );
  }
}

async function handlePOST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const limited = await limitUserMutation(session.user.id, "env-mutate", 60);
    if (limited) return limited;

    const { id: projectId } = await params;

    if (!(await checkProjectOwnership(projectId, session.user.id))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { key, value, environment = "PRODUCTION" } = body;

    if (typeof key !== "string" || typeof value !== "string" || !key || !value) {
      return NextResponse.json(
        { error: "Key and value are required" },
        { status: 400 }
      );
    }

    if (key.length > 100 || value.length > 5000) {
      return NextResponse.json(
        { error: "Key (max 100 chars) or value (max 5000 chars) exceeds length limit" },
        { status: 400 }
      );
    }

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      return NextResponse.json(
        {
          error:
            "Invalid key format. Use only letters, numbers, and underscores, starting with a letter or underscore.",
        },
        { status: 400 }
      );
    }

    if (typeof environment !== "string" || !VALID_ENVIRONMENTS.includes(environment as Environment)) {
      return NextResponse.json({ error: "Invalid environment" }, { status: 400 });
    }
    const env = environment as Environment;

    const existing = await prisma.environmentVariable.findUnique({
      where: {
        projectId_key_environment: {
          projectId,
          key,
          environment: env,
        },
      },
    });

    if (existing) {
      return NextResponse.json(
        { error: "Environment variable with this key already exists in this environment" },
        { status: 409 }
      );
    }

    const encrypted = await encrypt(value);
    const serialized = serializeEncrypted(encrypted);

    const envVar = await prisma.environmentVariable.create({
      data: {
        projectId,
        key,
        valueEncrypted: serialized,
        environment: env,
      },
      select: {
        id: true,
        key: true,
        environment: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json(envVar, { status: 201 });
  } catch (error: unknown) {
    console.error("Error creating environment variable:", error);
    if (error instanceof Error && error.message.includes("ENV_ENCRYPTION_KEY")) {
      return NextResponse.json(
        { error: "Encryption configuration error" },
        { status: 500 }
      );
    }
    return NextResponse.json(
      { error: "Failed to create environment variable" },
      { status: 500 }
    );
  }
}

export const GET = observeRoute("/api/projects/:id/env", "GET", handleGET);
export const POST = observeRoute("/api/projects/:id/env", "POST", handlePOST);
