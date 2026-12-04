import { observeRoute } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { enqueueDeployment } from "@/lib/deployment-queue";
import { requeueGitHubDeployment } from "@/lib/requeue-github-deployment";

export const dynamic = "force-dynamic";

async function checkDeploymentOwnership(deploymentId: string, userId: string) {
  const deployment = await prisma.deployment.findUnique({
    where: { id: deploymentId },
    include: { project: { select: { userId: true } } },
  });
  return deployment?.project.userId === userId ? deployment : null;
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
    const { id: deploymentId } = await params;

    const deployment = await checkDeploymentOwnership(deploymentId, userId);
    if (!deployment) {
      return NextResponse.json({ error: "Deployment not found or access denied" }, { status: 404 });
    }

    if (deployment.commitSha) {
      const next = ["RUNNING", "FAILED", "STOPPED"].includes(deployment.status)
        ? await requeueGitHubDeployment(deployment)
        : null;
      return next
        ? NextResponse.json({ success: true, newDeploymentId: next.id }, { status: 202 })
        : NextResponse.json({ error: "This GitHub revision is no longer eligible to restart." }, { status: 409 });
    }

    // Create a new deployment for the restart
    const newDeployment = await prisma.deployment.create({
      data: {
        projectId: deployment.projectId,
        status: "QUEUED",
        environment: deployment.environment,
      },
    });

    // Get project details
    const project = await prisma.project.findUnique({
      where: { id: deployment.projectId },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    // Queue new deployment job
    await enqueueDeployment({
      deploymentId: newDeployment.id,
      projectId: project.id,
      projectName: project.name,
      repoUrl: project.githubRepo,
      branch: project.branch,
      assignedPort: project.port,

    });

    return NextResponse.json({ 
      success: true, 
      message: "Deployment restart queued",
      newDeploymentId: newDeployment.id,
    });
  } catch (error: unknown) {
    console.error("Error restarting deployment:", error);
    return NextResponse.json(
      { error: "Failed to restart deployment" },
      { status: 500 }
    );
  }
}

export const POST = observeRoute("/api/deployments/:id/restart", "POST", handlePOST);
