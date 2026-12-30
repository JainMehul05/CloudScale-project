import { observeRoute } from "@/lib/telemetry";
import { ActivityAction, createActivityLog } from "@/lib/activity";
import { Environment } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { enqueueDeployment } from "@/lib/deployment-queue";
import { limitUserMutation } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

async function checkProjectOwnership(projectId: string, userId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { userId: true, id: true, name: true, githubRepo: true, branch: true, port: true },
  });
  return project?.userId === userId ? project : null;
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

    const userId = session.user.id;
    const limited = await limitUserMutation(userId, "project-deploy", 30);
    if (limited) return limited;
    const { id: projectId } = await params;

    const project = await checkProjectOwnership(projectId, userId);
    if (!project) {
      return NextResponse.json({ error: "Project not found or access denied" }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const environment = body?.environment ?? Environment.PRODUCTION;
    if (!Object.values(Environment).includes(environment)) {
      return NextResponse.json({ error: "Invalid deployment environment" }, { status: 400 });
    }
    const deployment = await prisma.deployment.create({
      data: {
        projectId: project.id,
        status: "QUEUED",
        environment,
      },
    });

    await enqueueDeployment({
      deploymentId: deployment.id,
      projectId: project.id,
      projectName: project.name,
      repoUrl: project.githubRepo,
      branch: project.branch,
      assignedPort: project.port,

    });

    await createActivityLog({ userId: userId, action: ActivityAction.DEPLOYMENT_STARTED, metadata: { projectId: project.id } });
    return NextResponse.json(
      {
        id: deployment.id,
        projectId: project.id,
        status: deployment.status,
        createdAt: deployment.createdAt,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const queueError = "Deployment could not be submitted to the queue.";
    console.error("Could not create deployment.");
    return NextResponse.json(
      { error: error instanceof Error && error.message === queueError ? queueError : "Failed to create deployment" },
      { status: 500 }
    );
  }
}

export const POST = observeRoute("/api/projects/:id/deploy", "POST", handlePOST);
