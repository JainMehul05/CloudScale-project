import { observeRoute } from "@/lib/telemetry";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { limitUserMutation } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

const CANCELLABLE_STATUSES = [
  "QUEUED",
  "VALIDATING",
  "CLONING",
  "DETECTING",
  "BUILDING",
  "STARTING",
  "HEALTH_CHECK",
] as const;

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
    const deployment = await prisma.deployment.findUnique({
      where: { id: deploymentId },
      include: { project: { select: { userId: true } } },
    });
    if (!deployment || deployment.project.userId !== session.user.id) {
      return NextResponse.json({ error: "Deployment not found or access denied" }, { status: 404 });
    }

    if (deployment.retirementReason === "cancelled") {
      return NextResponse.json({ success: true, message: "Deployment cancellation requested." });
    }
    if (deployment.retirementReason) {
      return NextResponse.json({ error: "Deployment cleanup is already scheduled." }, { status: 409 });
    }
    if (!CANCELLABLE_STATUSES.includes(deployment.status as (typeof CANCELLABLE_STATUSES)[number])) {
      return NextResponse.json(
        { error: "Only queued or in-progress deployments can be cancelled." },
        { status: 400 }
      );
    }

    const updated = await prisma.deployment.updateMany({
      where: {
        id: deploymentId,
        projectId: deployment.projectId,
        retirementReason: null,
        status: { in: [...CANCELLABLE_STATUSES] },
      },
      data: {
        retirementReason: "cancelled",
        githubStatusAttempts: 0,
        githubStatusRetryAt: new Date(),
      },
    });

    if (!updated.count) {
      const latest = await prisma.deployment.findUnique({
        where: { id: deploymentId },
        select: { retirementReason: true, status: true },
      });
      if (latest?.retirementReason === "cancelled") {
        return NextResponse.json({ success: true, message: "Deployment cancellation requested." });
      }
      return NextResponse.json(
        { error: "Deployment changed state before cancellation could be scheduled." },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { success: true, message: "Deployment cancellation requested. The worker will stop and clean up resources." },
      { status: 202 }
    );
  } catch (error: unknown) {
    console.error("Error cancelling deployment:", error);
    return NextResponse.json({ error: "Failed to cancel deployment" }, { status: 500 });
  }
}

export const POST = observeRoute("/api/deployments/:id/cancel", "POST", handlePOST);
