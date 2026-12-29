import { observeRoute } from "@/lib/telemetry";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";

async function handleGET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;

    const [totalProjects, activeProjects, runningDeployments, successfulDeployments, failedDeployments, totalDeployments] = await Promise.all([
      prisma.project.count({ where: { userId } }),
      prisma.project.count({ where: { userId, deployments: { some: { status: "RUNNING", retirementReason: null } } } }),
      prisma.deployment.count({
        where: { project: { userId }, status: "RUNNING", retirementReason: null },
      }),
      prisma.deployment.count({
        where: {
          project: { userId },
          status: { in: ["RUNNING", "STOPPED"] },
          failedAt: null,
          retirementReason: null,
        },
      }),
      prisma.deployment.count({
        where: { project: { userId }, status: "FAILED" },
      }),
      prisma.deployment.count({ where: { project: { userId } } }),
    ]);

    const successRate = totalDeployments > 0
      ? Math.round((successfulDeployments / totalDeployments) * 100)
      : 0;

    return NextResponse.json({
      totalProjects,
      activeProjects,
      runningDeployments,
      totalDeployments,
      successfulDeployments,
      failedDeployments,
      successRate,
    });
  } catch (error: unknown) {
    console.error("Error fetching project stats:", error);
    return NextResponse.json(
      { error: "Failed to fetch project stats" },
      { status: 500 }
    );
  }
}

export const GET = observeRoute("/api/projects/stats", "GET", handleGET);
