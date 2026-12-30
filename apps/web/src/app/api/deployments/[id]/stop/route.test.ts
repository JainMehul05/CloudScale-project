import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  requestContainerLifecycle: vi.fn(),
}));

vi.mock("@/lib/auth-session", () => ({ auth: async () => ({ user: { id: "owner" } }) }));
vi.mock("@/lib/ratelimit", () => ({ limitUserMutation: async () => null }));
vi.mock("@/lib/prisma", () => ({
  prisma: { deployment: { findUnique: mocks.findUnique, updateMany: mocks.updateMany } },
}));
vi.mock("@/lib/lifecycle-queue", async () => {
  const actual = await vi.importActual<typeof import("@/lib/lifecycle-queue")>("@/lib/lifecycle-queue");
  return {
    ...actual,
    requestContainerLifecycle: mocks.requestContainerLifecycle,
  };
});

const request = () =>
  POST(new NextRequest("http://localhost/api/deployments/deployment/stop"), {
    params: Promise.resolve({ id: "deployment" }),
  });

describe("stop deployment via lifecycle queue", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      status: "RUNNING",
      containerId: "container",
      projectId: "project",
      retirementReason: null,
      project: { userId: "owner" },
    });
    mocks.requestContainerLifecycle.mockResolvedValue({
      ok: true,
      status: 200,
      message: "Deployment stopped successfully",
    });
  });

  it("delegates container stop to the worker lifecycle queue without Docker access", async () => {
    expect((await request()).status).toBe(200);
    expect(mocks.requestContainerLifecycle).toHaveBeenCalledWith({
      action: "stop",
      deploymentId: "deployment",
      projectId: "project",
      containerId: "container",
    });
  });

  it("returns success for a repeated stop without queueing worker work", async () => {
    mocks.findUnique.mockResolvedValue({ status: "STOPPED", project: { userId: "owner" } });
    expect((await request()).status).toBe(200);
    expect(mocks.requestContainerLifecycle).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("leaves a retiring preview to the worker", async () => {
    mocks.findUnique.mockResolvedValue({
      status: "RUNNING",
      retirementReason: "superseded",
      project: { userId: "owner" },
    });
    expect((await request()).status).toBe(409);
    expect(mocks.requestContainerLifecycle).not.toHaveBeenCalled();
  });

  it("stops a RUNNING deployment with no containerId directly in the database", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      status: "RUNNING",
      containerId: null,
      projectId: "project",
      retirementReason: null,
      project: { userId: "owner" },
    });
    expect((await request()).status).toBe(200);
    expect(mocks.requestContainerLifecycle).not.toHaveBeenCalled();
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "deployment", status: "RUNNING", containerId: null, retirementReason: null },
        data: expect.objectContaining({ status: "STOPPED", containerId: null }),
      })
    );
  });

  it("propagates worker 409 ownership/replacement conflict responses", async () => {
    mocks.requestContainerLifecycle.mockResolvedValueOnce({
      ok: false,
      status: 409,
      error: "Container ownership could not be verified.",
    });
    const response = await request();
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Container ownership could not be verified." });
  });

  it("returns 503 when the lifecycle queue is unavailable", async () => {
    const { LifecycleQueueError } = await import("@/lib/lifecycle-queue");
    mocks.requestContainerLifecycle.mockRejectedValueOnce(
      new LifecycleQueueError("unavailable", "Deployment lifecycle queue is unavailable.")
    );
    expect((await request()).status).toBe(503);
  });

  it("returns 200 on wait timeout if the worker already converged the deployment to STOPPED", async () => {
    const { LifecycleQueueError } = await import("@/lib/lifecycle-queue");
    mocks.requestContainerLifecycle.mockRejectedValueOnce(
      new LifecycleQueueError("timeout", "Timed out waiting for worker.")
    );
    mocks.findUnique
      .mockResolvedValueOnce({
        id: "deployment",
        status: "RUNNING",
        containerId: "container",
        projectId: "project",
        retirementReason: null,
        project: { userId: "owner" },
      })
      .mockResolvedValueOnce({ status: "STOPPED" });
    expect((await request()).status).toBe(200);
  });
});
