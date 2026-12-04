import { observeRoute } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import Docker from "dockerode";

const docker = new Docker();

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

    if (deployment.containerId) try {
      const container = docker.getContainer(deployment.containerId);
      const inspected = await container.inspect();
      if (inspected.Config.Labels?.["cloudscale.deploymentId"] !== deploymentId ||
          inspected.Config.Labels?.["cloudscale.projectId"] !== deployment.projectId) {
        return NextResponse.json({ error: "Container ownership could not be verified." }, { status: 409 });
      }
      if (inspected.State.Running) {
        try {
          await container.stop({ t: 10 });
        } catch (error) {
          // Another stop can finish between inspection and the Docker request.
          if (!(error && typeof error === "object" && "statusCode" in error && error.statusCode === 304)) throw error;
        }
      }
      try {
        await container.remove({ force: true });
      } catch (error) {
        if (!(error && typeof error === "object" && "statusCode" in error && error.statusCode === 409)) throw error;
        // A concurrent request may already be removing this exact container.
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          await container.inspect(); // A 404 is handled by the outer catch.
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        throw error;
      }
    } catch (dockerError) {
      if (!(dockerError && typeof dockerError === "object" && "statusCode" in dockerError && dockerError.statusCode === 404)) {
        throw dockerError;
      }
    }

    const result = await prisma.deployment.updateMany({
      where: { id: deploymentId, status: "RUNNING", containerId: deployment.containerId, retirementReason: null },
      data: { 
        status: "STOPPED",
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
  } catch (error: unknown) {
    console.error("Error stopping deployment:", error);
    return NextResponse.json(
      { error: "Failed to stop deployment" },
      { status: 500 }
    );
  }
}

export const POST = observeRoute("/api/deployments/:id/stop", "POST", handlePOST);
