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

async function handleDELETE(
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

    if ((deployment.retirementReason && !deployment.resourcesRemovedAt) ||
        !["RUNNING", "FAILED", "STOPPED"].includes(deployment.status)) {
      return NextResponse.json({ error: "Wait for deployment processing to finish." }, { status: 409 });
    }

    const ownedImage = `cloudscale/${deployment.projectId}:${deploymentId}`;
    if (!deployment.containerId && deployment.imageName !== ownedImage) {
      const removed = await prisma.deployment.deleteMany({
        where: {
          id: deploymentId,
          projectId: deployment.projectId,
          containerId: null,
          OR: [{ imageName: null }, { imageName: { not: ownedImage } }],
        },
      });
      if (!removed.count) {
        const exists = await prisma.deployment.findUnique({
          where: { id: deploymentId },
          select: { id: true },
        });
        if (!exists) {
          return NextResponse.json({ error: "Deployment not found or access denied" }, { status: 404 });
        }
        return NextResponse.json({ error: "Deployment changed while deleting." }, { status: 409 });
      }
      return NextResponse.json({ success: true, message: "Deployment deleted successfully" });
    }

    const outcome = await requestContainerLifecycle({
      action: "delete",
      deploymentId,
      projectId: deployment.projectId,
      containerId: deployment.containerId,
      imageName: deployment.imageName,
    });

    if (outcome.ok) {
      return NextResponse.json({ success: true, message: outcome.message });
    }
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  } catch (error: unknown) {
    if (error instanceof LifecycleQueueError) {
      if (error.code === "timeout") {
        const { id: deploymentId } = await params;
        const exists = await prisma.deployment.findUnique({
          where: { id: deploymentId },
          select: { id: true },
        }).catch(() => ({ id: deploymentId }));
        if (!exists) {
          return NextResponse.json({ success: true, message: "Deployment deleted successfully" });
        }
      }
      return NextResponse.json(
        { error: error.message },
        { status: error.code === "unavailable" || error.code === "timeout" ? 503 : 500 }
      );
    }
    console.error("Error deleting deployment:", error);
    return NextResponse.json(
      { error: "Failed to delete deployment" },
      { status: 500 }
    );
  }
}

export const DELETE = observeRoute("/api/deployments/:id/delete", "DELETE", handleDELETE);
