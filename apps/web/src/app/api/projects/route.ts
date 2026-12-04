import { ActivityAction, createActivityLog } from "@/lib/activity";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { workloadUrl } from "@/lib/workload-url";
import { prisma } from "@/lib/prisma";
import { enqueueDeployment } from "@/lib/deployment-queue";
import { createQueuedProject } from "@/lib/create-queued-project";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;

    const [projects, running] = await Promise.all([
      prisma.project.findMany({
        where: { userId },
        include: {
          deployments: {
            where: { environment: "PRODUCTION", retirementReason: null },
            select: { id: true, status: true, liveUrl: true, createdAt: true },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 1,
          },
        },
        orderBy: {
          createdAt: "desc",
        },
      }),
      prisma.deployment.findMany({
        where: { project: { userId }, environment: "PRODUCTION", status: "RUNNING", retirementReason: null },
        distinct: ["projectId"],
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, projectId: true, liveUrl: true },
      }),
    ]);
    const urls = new Map(running.map((deployment) => [deployment.projectId, workloadUrl(deployment)]));

    const formattedProjects = projects.map((project) => {
      const latestDeployment = project.deployments[0];

      return {
        id: project.id,
        name: project.name,
        repository: project.githubRepo,
        githubRepo: project.githubRepo,
        latestDeployment: latestDeployment ? { ...latestDeployment, liveUrl: workloadUrl(latestDeployment) } : null,
        branch: project.branch,
        framework: null,
        status: latestDeployment?.status ?? "QUEUED",
        url: urls.get(project.id) ?? null,
        createdAt: project.createdAt,
        updatedAt: project.createdAt,
        lastDeploymentId: latestDeployment?.id ?? null,
      };
    });

    return NextResponse.json(formattedProjects);
  } catch (error: unknown) {
    console.error(error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;

    const body = await request.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const githubRepo = typeof body?.githubRepo === "string" ? body.githubRepo.trim() : "";
    const branch = typeof body?.branch === "string" ? body.branch.trim() : "main";

    if (!/^[A-Za-z0-9_-]{1,80}$/.test(name) || !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(githubRepo)) {
      return NextResponse.json(
        { error: "Enter a valid project name and HTTPS GitHub repository URL." },
        { status: 400 }
      );
    }

    const project = await createQueuedProject({ name, githubRepo, branch: branch || "main", userId });
    const [deployment] = project.deployments;

    await enqueueDeployment({
      deploymentId: deployment.id,
      projectId: project.id,
      projectName: project.name,
      repoUrl: project.githubRepo,
      branch: project.branch,
      assignedPort: project.port,

    });

    await createActivityLog({ userId: userId, action: ActivityAction.PROJECT_CREATED, metadata: { projectId: project.id } });
    return NextResponse.json(
      {
        id: project.id,
        name: project.name,
        repository: project.githubRepo,
        branch: project.branch,
        framework: null,
        status: "QUEUED",
        url: deployment.liveUrl ?? null,
        createdAt: project.createdAt,
        updatedAt: project.createdAt,
        lastDeploymentId: deployment.id,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    console.error(error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 400 }
    );
  }
}
