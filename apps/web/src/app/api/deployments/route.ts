import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { workloadUrl } from "@/lib/workload-url";
import { prisma } from "@/lib/prisma";

async function handleGET() {
  try {
    const session = await auth();
    if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const deployments = await prisma.deployment.findMany({
      where: { project: { userId: session.user.id } },
      select: {
        id: true, projectId: true, status: true, createdAt: true, startedAt: true,
        completedAt: true, failedAt: true, liveUrl: true, deploymentUrl: true,
        containerId: true, containerName: true, containerPort: true, imageName: true,
        trigger: true, commitSha: true, gitRef: true, pullRequest: true, retirementReason: true,
        project: { select: { name: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return NextResponse.json(
      deployments.map(({ project, ...deployment }) => ({
        ...deployment, status: deployment.retirementReason ? "STOPPED" : deployment.status,
        liveUrl: workloadUrl(deployment), projectName: project.name,
      })),
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    console.error("Error listing deployments:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ error: "Failed to list deployments" }, { status: 500 });
  }
}

export const GET = observeRoute("/api/deployments", "GET", handleGET);
