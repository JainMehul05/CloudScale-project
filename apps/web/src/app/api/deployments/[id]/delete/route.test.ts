import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE } from "./route";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  deleteMany: vi.fn(),
  requestContainerLifecycle: vi.fn(),
}));

vi.mock("@/lib/auth-session", () => ({ auth: async () => ({ user: { id: "owner" } }) }));
vi.mock("@/lib/ratelimit", () => ({ limitUserMutation: async () => null }));
vi.mock("@/lib/prisma", () => ({
  prisma: { deployment: { findUnique: mocks.findUnique, deleteMany: mocks.deleteMany } },
}));
vi.mock("@/lib/lifecycle-queue", async () => {
  const actual = await vi.importActual<typeof import("@/lib/lifecycle-queue")>("@/lib/lifecycle-queue");
  return {
    ...actual,
    requestContainerLifecycle: mocks.requestContainerLifecycle,
  };
});

const request = () =>
  DELETE(new NextRequest("http://localhost/api/deployments/deployment/delete", { method: "DELETE" }), {
    params: Promise.resolve({ id: "deployment" }),
  });

describe("delete deployment via lifecycle queue", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.deleteMany.mockResolvedValue({ count: 1 });
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      projectId: "project",
      status: "STOPPED",
      containerId: "container",
      imageName: "cloudscale/project:deployment",
      retirementReason: null,
      resourcesRemovedAt: null,
      project: { userId: "owner" },
    });
    mocks.requestContainerLifecycle.mockResolvedValue({
      ok: true,
      status: 200,
      message: "Deployment deleted successfully",
    });
  });

  it("delegates container and owned-image removal to the worker lifecycle queue", async () => {
    expect((await request()).status).toBe(200);
    expect(mocks.requestContainerLifecycle).toHaveBeenCalledWith({
      action: "delete",
      deploymentId: "deployment",
      projectId: "project",
      containerId: "container",
      imageName: "cloudscale/project:deployment",
    });
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("deletes directly in the database when no container or owned image exists", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      projectId: "project",
      status: "FAILED",
      containerId: null,
      imageName: null,
      retirementReason: null,
      resourcesRemovedAt: null,
      project: { userId: "owner" },
    });
    expect((await request()).status).toBe(200);
    expect(mocks.requestContainerLifecycle).not.toHaveBeenCalled();
    expect(mocks.deleteMany).toHaveBeenCalledOnce();
  });

  it("returns 409 for active or unretired deployments", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      projectId: "project",
      status: "BUILDING",
      retirementReason: null,
      project: { userId: "owner" },
    });
    expect((await request()).status).toBe(409);
    expect(mocks.requestContainerLifecycle).not.toHaveBeenCalled();
  });

  it("returns 404 when the deployment belongs to another user", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      projectId: "project",
      status: "STOPPED",
      project: { userId: "other" },
    });
    expect((await request()).status).toBe(404);
    expect(mocks.requestContainerLifecycle).not.toHaveBeenCalled();
  });

  it("returns 200 on timeout when the worker already deleted the deployment row", async () => {
    const { LifecycleQueueError } = await import("@/lib/lifecycle-queue");
    mocks.requestContainerLifecycle.mockRejectedValueOnce(
      new LifecycleQueueError("timeout", "Timed out waiting for worker.")
    );
    mocks.findUnique
      .mockResolvedValueOnce({
        id: "deployment",
        projectId: "project",
        status: "STOPPED",
        containerId: "container",
        imageName: null,
        retirementReason: null,
        resourcesRemovedAt: null,
        project: { userId: "owner" },
      })
      .mockResolvedValueOnce(null);
    expect((await request()).status).toBe(200);
  });
});
