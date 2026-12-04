import { observeRoute } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import Docker from "dockerode";

const dockerHost = process.env.DOCKER_HOST || 'unix:///var/run/docker.sock';
const docker = new Docker({ socketPath: dockerHost.replace('unix://', '') });

export const dynamic = "force-dynamic";

async function checkDeploymentOwnership(deploymentId: string, userId: string) {
  const deployment = await prisma.deployment.findUnique({
    where: { id: deploymentId },
    include: { project: { select: { userId: true } } },
  });
  return deployment?.project.userId === userId ? deployment : null;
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

    const { id: deploymentId } = await params;

    const deployment = await checkDeploymentOwnership(deploymentId, session.user.id);
    if (!deployment) {
      return NextResponse.json({ error: "Deployment not found or access denied" }, { status: 404 });
    }

    if ((deployment.retirementReason && !deployment.resourcesRemovedAt) ||
        !["RUNNING", "FAILED", "STOPPED"].includes(deployment.status)) {
      return NextResponse.json({ error: "Wait for deployment processing to finish." }, { status: 409 });
    }

    if (deployment.containerId) {
      const container = docker.getContainer(deployment.containerId);
      try {
        const inspected = await container.inspect();
        if (inspected.Config.Labels?.["cloudscale.deploymentId"] !== deploymentId ||
            inspected.Config.Labels?.["cloudscale.projectId"] !== deployment.projectId) {
          return NextResponse.json({ error: "Container ownership could not be verified." }, { status: 409 });
        }
        await container.remove({ force: true });
      } catch (error) {
        if (!(error && typeof error === "object" && "statusCode" in error && error.statusCode === 404)) throw error;
      }
    }

    const ownedImage = `cloudscale/${deployment.projectId}:${deploymentId}`;
    if (deployment.imageName === ownedImage) {
      try {
        await docker.getImage(ownedImage).remove();
      } catch (error) {
        if (!(error && typeof error === "object" && "statusCode" in error && error.statusCode === 404)) throw error;
      }
    }

    // Delete the deployment record (cascade will delete DeploymentLogs)
    await prisma.deployment.delete({
      where: { id: deploymentId },
    });

    return NextResponse.json({ success: true, message: "Deployment deleted successfully" });
  } catch (error: unknown) {
    console.error("Error deleting deployment:", error);
    return NextResponse.json(
      { error: "Failed to delete deployment" },
      { status: 500 }
    );
  }
}

export const DELETE = observeRoute("/api/deployments/:id/delete", "DELETE", handleDELETE);
