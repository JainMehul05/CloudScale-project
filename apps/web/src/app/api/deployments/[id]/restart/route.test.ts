import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as start } from "../start/route";
import { POST as restart } from "./route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  deployment: { findUnique: vi.fn(), create: vi.fn() },
  project: { findUnique: vi.fn() },
  enqueueDeployment: vi.fn(),
  requeueGitHubDeployment: vi.fn(),
}));

vi.mock("@/lib/auth-session", () => ({ auth: mocks.auth }));
vi.mock("@/lib/ratelimit", () => ({ limitUserMutation: async () => null }));
vi.mock("@/lib/prisma", () => ({ prisma: { deployment: mocks.deployment, project: mocks.project } }));
vi.mock("@/lib/deployment-queue", () => ({ enqueueDeployment: mocks.enqueueDeployment }));
vi.mock("@/lib/requeue-github-deployment", () => ({ requeueGitHubDeployment: mocks.requeueGitHubDeployment }));

const source = {
  id: "deployment",
  projectId: "project",
  status: "STOPPED",
  environment: "PRODUCTION",
  retirementReason: null,
  commitSha: null,
  project: { userId: "owner" },
};

function request(handler: typeof start) {
  return handler(new NextRequest("http://localhost/api/deployments/deployment", { method: "POST" }), {
    params: Promise.resolve({ id: "deployment" }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "owner" } });
  mocks.deployment.findUnique.mockResolvedValue(source);
  mocks.deployment.create.mockResolvedValue({ id: "new" });
  mocks.project.findUnique.mockResolvedValue({ id: "project", name: "demo", githubRepo: "https://github.com/example/demo", branch: "main", port: 3001 });
});

describe.each([["start", start], ["restart", restart]] as const)("%s deployment", (_name, handler) => {
  it("rejects unauthenticated and foreign deployments", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect((await request(handler)).status).toBe(401);
    mocks.deployment.findUnique.mockResolvedValueOnce({ ...source, project: { userId: "other" } });
    expect((await request(handler)).status).toBe(404);
    expect(mocks.deployment.create).not.toHaveBeenCalled();
  });

  it("rejects retired deployments before submitting a job", async () => {
    mocks.deployment.findUnique.mockResolvedValue({ ...source, retirementReason: "superseded" });
    expect((await request(handler)).status).toBe(409);
    expect(mocks.deployment.create).not.toHaveBeenCalled();
    expect(mocks.enqueueDeployment).not.toHaveBeenCalled();
  });

  it("checks the project still belongs to the caller before creating a queued deployment", async () => {
    mocks.project.findUnique.mockResolvedValueOnce(null);
    expect((await request(handler)).status).toBe(404);
    expect(mocks.project.findUnique).toHaveBeenCalledWith({ where: { id: "project", userId: "owner" } });
    expect(mocks.deployment.create).not.toHaveBeenCalled();
  });

  it("queues an eligible manual deployment", async () => {
    expect((await request(handler)).status).toBe(200);
    expect(mocks.enqueueDeployment).toHaveBeenCalledWith(expect.objectContaining({ deploymentId: "new", projectId: "project" }));
  });
});

it.each(["QUEUED", "VALIDATING", "CLONING", "DETECTING", "BUILDING", "STARTING", "HEALTH_CHECK"])("rejects restarting an active %s deployment", async (status) => {
  mocks.deployment.findUnique.mockResolvedValue({ ...source, status });
  expect((await request(restart)).status).toBe(409);
  expect(mocks.deployment.create).not.toHaveBeenCalled();
});

it("preserves restart while stopping a running deployment", async () => {
  mocks.deployment.findUnique.mockResolvedValue({ ...source, status: "RUNNING" });
  expect((await request(restart)).status).toBe(200);
});

it("preserves exact-revision GitHub restart behavior", async () => {
  mocks.deployment.findUnique.mockResolvedValue({ ...source, commitSha: "a".repeat(40) });
  mocks.requeueGitHubDeployment.mockResolvedValue({ id: "new-github" });
  expect((await request(restart)).status).toBe(202);
  expect(mocks.deployment.create).not.toHaveBeenCalled();
  expect(mocks.enqueueDeployment).not.toHaveBeenCalled();
});
