import { observeRoute } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { encrypt, serializeEncrypted } from "@/lib/encryption";
import { limitUserMutation } from "@/lib/ratelimit";

async function checkProjectOwnership(projectId: string, userId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { userId: true },
  });
  return project?.userId === userId;
}

async function handlePATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; envId: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const limited = await limitUserMutation(session.user.id, "env-mutate", 60);
    if (limited) return limited;

    const { id: projectId, envId } = await params;

    if (!(await checkProjectOwnership(projectId, session.user.id))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const envVar = await prisma.environmentVariable.findUnique({
      where: { id: envId },
    });

    if (!envVar || envVar.projectId !== projectId) {
      return NextResponse.json(
        { error: "Environment variable not found" },
        { status: 404 }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { key, value } = body as { key?: unknown; value?: unknown };

    const updateData: { key?: string; valueEncrypted?: string } = {};

    if (key !== undefined) {
      if (typeof key !== "string" || !key || key.length > 100) {
        return NextResponse.json(
          { error: "Key must be a non-empty string up to 100 characters" },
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

      if (key !== envVar.key) {
        const existing = await prisma.environmentVariable.findUnique({
          where: {
            projectId_key_environment: {
              projectId,
              key,
              environment: envVar.environment,
            },
          },
        });

        if (existing) {
          return NextResponse.json(
            { error: "Environment variable with this key already exists" },
            { status: 409 }
          );
        }
        updateData.key = key;
      }
    }

    if (value !== undefined) {
      if (typeof value !== "string" || !value || value.length > 5000) {
        return NextResponse.json(
          { error: "Value must be a non-empty string up to 5000 characters" },
          { status: 400 }
        );
      }
      const encrypted = await encrypt(value);
      updateData.valueEncrypted = serializeEncrypted(encrypted);
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { error: "No changes provided" },
        { status: 400 }
      );
    }

    const updated = await prisma.environmentVariable.update({
      where: { id: envId },
      data: updateData,
      select: {
        id: true,
        key: true,
        environment: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json(updated);
  } catch (error: unknown) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "P2002") {
      return NextResponse.json(
        { error: "Environment variable with this key already exists" },
        { status: 409 }
      );
    }
    console.error("Error updating environment variable:", error);
    if (error instanceof Error && error.message.includes("ENV_ENCRYPTION_KEY")) {
      return NextResponse.json(
        { error: "Encryption configuration error" },
        { status: 500 }
      );
    }
    return NextResponse.json(
      { error: "Failed to update environment variable" },
      { status: 500 }
    );
  }
}

async function handleDELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; envId: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const limited = await limitUserMutation(session.user.id, "env-mutate", 60);
    if (limited) return limited;

    const { id: projectId, envId } = await params;

    if (!(await checkProjectOwnership(projectId, session.user.id))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const project = await prisma.project.findUnique({
      where: { id: projectId },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const envVar = await prisma.environmentVariable.findUnique({
      where: { id: envId },
    });

    if (!envVar || envVar.projectId !== projectId) {
      return NextResponse.json(
        { error: "Environment variable not found" },
        { status: 404 }
      );
    }

    await prisma.environmentVariable.delete({
      where: { id: envId },
    });

    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error("Error deleting environment variable:", error);
    return NextResponse.json(
      { error: "Failed to delete environment variable" },
      { status: 500 }
    );
  }
}

export const PATCH = observeRoute("/api/projects/:id/env/:envId", "PATCH", handlePATCH);
export const DELETE = observeRoute("/api/projects/:id/env/:envId", "DELETE", handleDELETE);
