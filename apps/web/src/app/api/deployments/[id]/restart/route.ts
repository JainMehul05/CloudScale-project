import { observeRoute } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { enqueueDeployment } from "@/lib/deployment-queue";
import { requeueGitHubDeployment } from "@/lib/requeue-github-deployment";
import { limitUserMutation } from "@/lib/ratelimit";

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
    const limited = await limitUserMutation(userId, "deploy-lifecycle", 30);
    if (limited) return limited;
    const { id: deploymentId } = await params;

    const deployment = await checkDeploymentOwnership(deploymentId, userId);
    if (!deployment) {
      return NextResponse.json({ error: "Deployment not found or access denied" }, { status: 404 });
    }

    if (deployment.retirementReason) {
      return NextResponse.json({ error: "Deployment cleanup is already scheduled." }, { status: 409 });
    }
    if (!["RUNNING", "FAILED", "STOPPED"].includes(deployment.status)) {
      return NextResponse.json({ error: "Only running, failed or stopped deployments can be restarted." }, { status: 409 });
    }

    if (deployment.commitSha) {
      const next = await requeueGitHubDeployment(deployment);
      return next
        ? NextResponse.json({ success: true, newDeploymentId: next.id }, { status: 202 })
        : NextResponse.json({ error: "This GitHub revision is no longer eligible to restart." }, { status: 409 });
    }

    // Resolve the owned project before creating another queued deployment.
    const project = await prisma.project.findUnique({
      where: { id: deployment.projectId, userId },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    const newDeployment = await prisma.deployment.create({
      data: {
        projectId: deployment.projectId,
        status: "QUEUED",
        environment: deployment.environment,
      },
    });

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
