import { observeRoute, redactText } from "@/lib/telemetry";
import { ActivityAction, createActivityLog } from "@/lib/activity";
import { limitUserMutation } from "@/lib/ratelimit";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { workloadUrl } from "@/lib/workload-url";
import { prisma } from "@/lib/prisma";

async function checkProjectOwnership(projectId: string, userId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { userId: true, name: true },
  });
  return project?.userId === userId ? project : null;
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

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        deployments: {
          orderBy: { createdAt: "desc" },
          take: 10,
        },
      },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    if (project.userId !== session.user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const production = { projectId, environment: "PRODUCTION", retirementReason: null } as const;
    const [latestDeployment, healthyProduction] = await Promise.all([
      prisma.deployment.findFirst({ where: production, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, status: true } }),
      prisma.deployment.findFirst({
        where: { ...production, status: "RUNNING" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, liveUrl: true },
      }),
    ]);

    return NextResponse.json({
      id: project.id,
      name: project.name,
      repository: project.githubRepo,
      branch: project.branch,
      framework: "Next.js",
      status: latestDeployment?.status ?? "QUEUED",
      url: healthyProduction ? workloadUrl(healthyProduction) : null,
      createdAt: project.createdAt,
      updatedAt: project.createdAt,
      lastDeploymentId: latestDeployment?.id ?? null,
      deployments: project.deployments.map((d) => ({
        id: d.id,
        status: d.retirementReason ? "STOPPED" : d.status,
        trigger: d.trigger,
        commitSha: d.commitSha,
        gitRef: d.gitRef,
        pullRequest: d.pullRequest,
        deploymentUrl: d.retirementReason ? null : d.deploymentUrl,
        createdAt: d.createdAt,
        liveUrl: workloadUrl(d),
        containerId: d.containerId,
        containerName: d.containerName,
        containerPort: d.containerPort,
        imageName: d.imageName,
        logs: d.logs ? redactText(d.logs) : d.logs,
      })),
    });
  } catch (error: unknown) {
    console.error("Error fetching project:", error);
    return NextResponse.json(
      { error: "Failed to fetch project" },
      { status: 500 }
    );
  }
}

async function handlePATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const limited = await limitUserMutation(session.user.id, "projects-mutate", 30);
    if (limited) return limited;

    const { id: projectId } = await params;
    const project = await checkProjectOwnership(projectId, session.user.id);

    if (!project) {
      return NextResponse.json({ error: "Project not found or access denied" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";

    if (!name) {
      return NextResponse.json({ error: "Project name is required" }, { status: 400 });
    }

    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(name)) {
      return NextResponse.json(
        { error: "Use up to 80 letters, numbers, hyphens, and underscores" },
        { status: 400 }
      );
    }

    const updatedProject = await prisma.project.update({
      where: { id: projectId, userId: session.user.id },
      data: { name },
      select: {
        id: true,
        name: true,
        githubRepo: true,
        branch: true,
        createdAt: true,
      },
    });

    await createActivityLog({ userId: session.user.id, action: ActivityAction.PROJECT_UPDATED, metadata: { projectId: projectId } });
    return NextResponse.json(updatedProject);
  } catch (error: unknown) {
    const code = (error as { code?: string } | null)?.code;
    if (code === "P2002") {
      return NextResponse.json({ error: "This project name is unavailable" }, { status: 409 });
    }
    if (code === "P2025") {
      return NextResponse.json({ error: "Project not found or access denied" }, { status: 404 });
    }
    console.error("Error updating project:", error);
    return NextResponse.json(
      { error: "Failed to update project" },
      { status: 500 }
    );
  }
}

async function handleDELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const limited = await limitUserMutation(session.user.id, "projects-mutate", 30);
    if (limited) return limited;

    const { id: projectId } = await params;
    const project = await checkProjectOwnership(projectId, session.user.id);

    if (!project) {
      return NextResponse.json({ error: "Project not found or access denied" }, { status: 404 });
    }

    const userId = session.user.id;
    const deleted = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "Project" WHERE "id" = ${projectId} AND "userId" = ${userId} FOR UPDATE
      `;
      if (!locked.length || await tx.deployment.count({ where: { projectId } })) return false;
      await tx.project.delete({ where: { id: projectId } });
      return true;
    });
    if (!deleted) {
      return NextResponse.json({ error: "Delete the project's deployments before deleting this project." }, { status: 409 });
    }
    await createActivityLog({ userId, action: ActivityAction.PROJECT_DELETED, metadata: { projectId } });

    return NextResponse.json({ success: true, message: "Project deleted successfully" });
  } catch (error: unknown) {
    console.error("Error deleting project:", error);
    return NextResponse.json(
      { error: "Failed to delete project" },
      { status: 500 }
    );
  }
}

export const GET = observeRoute("/api/projects/:id", "GET", handleGET);
export const PATCH = observeRoute("/api/projects/:id", "PATCH", handlePATCH);
export const DELETE = observeRoute("/api/projects/:id", "DELETE", handleDELETE);
