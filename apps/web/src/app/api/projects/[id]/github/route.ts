import { observeRoute } from "@/lib/telemetry";
import { auth } from "@/lib/auth-session";
import { prisma } from "@/lib/prisma";
import { parseGitHubSettings } from "@/lib/github-settings";
import { limitUserMutation } from "@/lib/ratelimit";
import { GitHubError, github, grantedInstallations, idPattern, installationToken, repositoryPath } from "../../../../../../../../packages/github.cjs";

type Context = { params: Promise<{ id: string }> };
type Repository = { id: number; full_name: string; default_branch: string };
const active = ["QUEUED", "VALIDATING", "CLONING", "DETECTING", "BUILDING", "STARTING", "HEALTH_CHECK"] as const;
const contents = { contents: "read" } as const;

async function ownedProject(context: Context) {
  const userId = (await auth())?.user?.id;
  if (!userId) return { error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  const { id } = await context.params;
  const project = await prisma.project.findFirst({ where: { id, userId }, include: { githubConnection: true } });
  if (!project) return { error: Response.json({ error: "Project not found" }, { status: 404 }) };
  return { project };
}

function githubFailure(error: unknown) {
  if (error instanceof GitHubError && !error.retryable) {
    return Response.json({ error: "GitHub denied access or the repository or branch does not exist." }, { status: 422 });
  }
  console.error("Could not complete GitHub connection operation.");
  return Response.json({ error: "GitHub connection is temporarily unavailable." }, { status: 503 });
}

async function handleGET(request: Request, context: Context) {
  const result = await ownedProject(context);
  if (result.error) return result.error;
  const installations = grantedInstallations(result.project.userId);
  const params = new URL(request.url).searchParams;
  const installation = params.get("installation");
  if (!installation) return Response.json({ connection: result.project.githubConnection, installations });
  if (!installations.includes(installation)) return Response.json({ error: "Installation not found" }, { status: 404 });
  const page = Number(params.get("page") ?? 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000) return Response.json({ error: "Invalid page" }, { status: 400 });
  try {
    const token = await installationToken(installation, undefined, { metadata: "read" });
    const data = await github<{ repositories: Repository[]; total_count: number }>(
      `/installation/repositories?per_page=50&page=${page}`, token,
    );
    return Response.json({
      repositories: data.repositories.map(({ id, full_name, default_branch }) => ({ id: String(id), name: full_name, branch: default_branch })),
      more: page * 50 < data.total_count,
    });
  } catch (error) {
    return githubFailure(error);
  }
}

async function handlePUT(request: Request, context: Context) {
  const result = await ownedProject(context);
  if (result.error) return result.error;
  const project = result.project;
  const limited = await limitUserMutation(project.userId, "github-connect", 30);
  if (limited) return limited;
  const data = await request.json().catch(() => null);
  const config = parseGitHubSettings(data);
  if (!config || typeof data.installationId !== "string" || typeof data.repositoryId !== "string" ||
      !idPattern.test(data.repositoryId)) {
    return Response.json({ error: "Invalid GitHub or deployment configuration" }, { status: 400 });
  }
  if (!grantedInstallations(project.userId).includes(data.installationId)) {
    return Response.json({ error: "Installation not found" }, { status: 404 });
  }
  try {
    const permissions = { ...contents, ...(config.previews && { pull_requests: "read" as const }) };
    const token = await installationToken(data.installationId, data.repositoryId, permissions);
    const repository = await github<Repository>(`/repositories/${data.repositoryId}`, token);
    if (String(repository.id) !== data.repositoryId) return Response.json({ error: "Repository not found" }, { status: 404 });
    await github(`${repositoryPath(repository.full_name)}/branches/${encodeURIComponent(config.productionBranch)}`, token);
    const connection = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${project.id} FOR UPDATE`;
      const previous = await tx.gitHubConnection.findUnique({ where: { projectId: project.id } });
      const replaced = previous && (previous.repositoryId !== data.repositoryId || previous.installationId !== data.installationId);
      if (replaced) await tx.gitHubConnection.delete({ where: { projectId: project.id } });
      if (previous && (replaced || !config.previews)) {
        await tx.deployment.updateMany({
          where: { projectId: project.id, retirementReason: null, trigger: "GITHUB_PULL_REQUEST" },
          data: { retirementReason: "cancelled" },
        });
      }
      if (previous && (replaced || !config.autoDeploy || previous.productionBranch !== config.productionBranch)) {
        await tx.deployment.updateMany({
          where: { projectId: project.id, retirementReason: null, trigger: "GITHUB_PUSH", status: { in: [...active] } },
          data: { retirementReason: "cancelled" },
        });
      }
      const values = { ...config, installationId: data.installationId, repositoryId: data.repositoryId, repository: repository.full_name };
      return tx.gitHubConnection.upsert({
        where: { projectId: project.id },
        create: { ...values, projectId: project.id },
        update: values,
      });
    });
    return Response.json(connection);
  } catch (error) {
    return githubFailure(error);
  }
}

async function handleDELETE(request: Request, context: Context) {
  const origin = request.headers.get("origin");
  const base = process.env.CLOUDSCALE_PUBLIC_URL || process.env.NEXTAUTH_URL || request.url;
  if (origin && (!URL.canParse(base) || origin !== new URL(base).origin)) {
    return Response.json({ error: "Invalid request origin" }, { status: 403 });
  }
  const result = await ownedProject(context);
  if (result.error) return result.error;
  const limited = await limitUserMutation(result.project.userId, "github-connect", 30);
  if (limited) return limited;
  const projectId = result.project.id;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR UPDATE`;
    await tx.gitHubConnection.deleteMany({ where: { projectId } });
    await tx.deployment.updateMany({
      where: {
        projectId,
        retirementReason: null,
        OR: [{ trigger: "GITHUB_PULL_REQUEST" }, { trigger: "GITHUB_PUSH", status: { in: [...active] } }],
      },
      data: { retirementReason: "cancelled" },
    });
  });
  return new Response(null, { status: 204 });
}

export const GET = observeRoute("/api/projects/:id/github", "GET", handleGET);
export const PUT = observeRoute("/api/projects/:id/github", "PUT", handlePUT);
export const DELETE = observeRoute("/api/projects/:id/github", "DELETE", handleDELETE);
