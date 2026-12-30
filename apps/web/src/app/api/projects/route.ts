import { observeRoute, operation } from "@/lib/telemetry";
import { ActivityAction, createActivityLog } from "@/lib/activity";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-session";
import { workloadUrl } from "@/lib/workload-url";
import { prisma } from "@/lib/prisma";
import { enqueueDeployment } from "@/lib/deployment-queue";
import { limitUserMutation } from "@/lib/ratelimit";
import { createQueuedProject } from "@/lib/create-queued-project";

export const dynamic = "force-dynamic";

async function handleGET() {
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
  } catch {
    console.error("Could not list projects.");
    return NextResponse.json(
      { error: "Could not list projects." },
      { status: 500 }
    );
  }
}

async function handlePOST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;
    const limited = await limitUserMutation(userId, "projects-create", 20);
    if (limited) return limited;

    const body = await request.json().catch(() => null);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const githubRepo = typeof body?.githubRepo === "string" ? body.githubRepo.trim() : "";
    const branch = typeof body?.branch === "string" ? body.branch.trim() : "main";
    const resolvedBranch = branch || "main";
    const validBranch =
      resolvedBranch.length <= 240 &&
      /^[a-z\d_][a-z\d_./-]*$/i.test(resolvedBranch) &&
      !resolvedBranch.includes("..") &&
      resolvedBranch.split("/").every((part: string) => Boolean(part) && !part.startsWith(".") && !part.endsWith(".") && !part.endsWith(".lock"));

    if (!/^[A-Za-z0-9_-]{1,80}$/.test(name) || !/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/.test(githubRepo) || !validBranch) {
      return NextResponse.json(
        { error: "Enter a valid project name, branch, and HTTPS GitHub repository URL." },
        { status: 400 }
      );
    }

    const project = await operation("database.project_create", () => createQueuedProject({ name, githubRepo, branch: resolvedBranch, userId }));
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
    const message = error instanceof Error ? error.message : "";
    const available = ["No project ports are available.", "Deployment could not be submitted to the queue."];
    console.error("Could not create project.");
    return NextResponse.json(
      { error: available.includes(message) ? message : "Could not create project." },
      { status: 400 }
    );
  }
}

export const GET = observeRoute("/api/projects", "GET", handleGET);
export const POST = observeRoute("/api/projects", "POST", handlePOST);
