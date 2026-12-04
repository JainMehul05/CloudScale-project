import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  inspect: vi.fn(),
  stop: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: async () => ({ user: { id: "owner" } }) }));
vi.mock("@/lib/prisma", () => ({ prisma: { deployment: { findUnique: mocks.findUnique, updateMany: mocks.updateMany } } }));
vi.mock("dockerode", () => ({
  default: class {
    getContainer() {
      return { inspect: mocks.inspect, stop: mocks.stop, remove: mocks.remove };
    }
  },
}));

const request = () => POST(new NextRequest("http://localhost/api/deployments/deployment/stop"), {
  params: Promise.resolve({ id: "deployment" }),
});

describe("stop deployment ownership", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.findUnique.mockResolvedValue({
      status: "RUNNING", containerId: "container", projectId: "project", project: { userId: "owner" },
    });
  });

  it("waits for an overlapping removal and accepts the other request's STOPPED state", async () => {
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    mocks.findUnique.mockResolvedValueOnce({
      status: "RUNNING", containerId: "container", projectId: "project", project: { userId: "owner" },
    }).mockResolvedValueOnce({ status: "STOPPED", project: { userId: "owner" } });
    mocks.inspect.mockResolvedValueOnce({
      Config: { Labels: { "cloudscale.deploymentId": "deployment", "cloudscale.projectId": "project" } },
      State: { Running: false },
    }).mockRejectedValueOnce({ statusCode: 404 });
    mocks.remove.mockRejectedValueOnce({ statusCode: 409 });

    expect((await request()).status).toBe(200);
    expect(mocks.inspect).toHaveBeenCalledTimes(2);
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "deployment", status: "RUNNING", containerId: "container", retirementReason: null },
      data: expect.objectContaining({ status: "STOPPED", containerId: null }),
    }));
  });

  it("returns success for a repeated stop without touching Docker", async () => {
    mocks.findUnique.mockResolvedValue({ status: "STOPPED", project: { userId: "owner" } });
    expect((await request()).status).toBe(200);
    expect(mocks.inspect).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("leaves a retiring preview to the worker", async () => {
    mocks.findUnique.mockResolvedValue({
      status: "RUNNING", retirementReason: "superseded", project: { userId: "owner" },
    });
    expect((await request()).status).toBe(409);
    expect(mocks.inspect).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a late stop when the deployment now points to a replacement container", async () => {
    mocks.inspect.mockRejectedValueOnce({ statusCode: 404 });
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    mocks.findUnique.mockResolvedValueOnce({
      status: "RUNNING", containerId: "container", projectId: "project", project: { userId: "owner" },
    }).mockResolvedValueOnce({ status: "RUNNING", containerId: "replacement", project: { userId: "owner" } });
    expect((await request()).status).toBe(409);
    expect(mocks.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("rejects a container belonging to another deployment without changing state", async () => {
    mocks.inspect.mockResolvedValue({
      Config: { Labels: { "cloudscale.deploymentId": "other", "cloudscale.projectId": "project" } },
      State: { Running: true },
    });

    expect((await request()).status).toBe(409);
    expect(mocks.stop).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("stops and removes the container when both ownership labels match", async () => {
    mocks.inspect.mockResolvedValue({
      Config: { Labels: { "cloudscale.deploymentId": "deployment", "cloudscale.projectId": "project" } },
      State: { Running: true },
    });

    expect((await request()).status).toBe(200);
    expect(mocks.stop).toHaveBeenCalledOnce();
    expect(mocks.remove).toHaveBeenCalledOnce();
    expect(mocks.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "STOPPED", liveUrl: null, deploymentUrl: null, containerPort: null }),
    }));
  });
});
