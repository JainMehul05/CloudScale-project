import { observeRoute } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { LifecycleQueueError, requestContainerLifecycle } from "@/lib/lifecycle-queue";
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
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const limited = await limitUserMutation(session.user.id, "deploy-lifecycle", 30);
    if (limited) return limited;

    const { id: deploymentId } = await params;

    const deployment = await checkDeploymentOwnership(deploymentId, session.user.id);
    if (!deployment) {
      return NextResponse.json({ error: "Deployment not found or access denied" }, { status: 404 });
    }

    const success = () => NextResponse.json({ success: true, message: "Deployment stopped successfully" });
    if (deployment.status === "STOPPED") return success();
    if (deployment.retirementReason) {
      return NextResponse.json({ error: "Deployment cleanup is already scheduled." }, { status: 409 });
    }
    if (deployment.status !== "RUNNING") {
      return NextResponse.json(
        { error: "Deployment is not running or has no container" },
        { status: 400 }
      );
    }

    if (!deployment.containerId) {
      const result = await prisma.deployment.updateMany({
        where: { id: deploymentId, status: "RUNNING", containerId: null, retirementReason: null },
        data: {
          status: "STOPPED",
          completedAt: new Date(),
          containerId: null,
          containerName: null,
          containerPort: null,
          liveUrl: null,
          deploymentUrl: null,
        },
      });
      if (result.count || (await checkDeploymentOwnership(deploymentId, session.user.id))?.status === "STOPPED") {
        return success();
      }
      return NextResponse.json({ error: "Deployment changed while stopping." }, { status: 409 });
    }

    const outcome = await requestContainerLifecycle({
      action: "stop",
      deploymentId,
      projectId: deployment.projectId,
      containerId: deployment.containerId,
    });

    if (outcome.ok) {
      return success();
    }
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  } catch (error: unknown) {
    if (error instanceof LifecycleQueueError) {
      if (error.code === "timeout") {
        const { id: deploymentId } = await params;
        const latest = await prisma.deployment.findUnique({
          where: { id: deploymentId },
          select: { status: true },
        }).catch(() => null);
        if (latest?.status === "STOPPED") {
          return NextResponse.json({ success: true, message: "Deployment stopped successfully" });
        }
      }
      return NextResponse.json(
        { error: error.message },
        { status: error.code === "unavailable" || error.code === "timeout" ? 503 : 500 }
      );
    }
    console.error("Error stopping deployment:", error);
    return NextResponse.json(
      { error: "Failed to stop deployment" },
      { status: 500 }
    );
  }
}

export const POST = observeRoute("/api/deployments/:id/stop", "POST", handlePOST);
