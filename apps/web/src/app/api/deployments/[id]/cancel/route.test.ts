import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findUnique: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@/lib/auth-session", () => ({ auth: mocks.auth }));
vi.mock("@/lib/ratelimit", () => ({ limitUserMutation: async () => null }));
vi.mock("@/lib/prisma", () => ({
  prisma: { deployment: { findUnique: mocks.findUnique, updateMany: mocks.updateMany } },
}));

const request = () =>
  POST(new NextRequest("http://localhost/api/deployments/deployment/cancel", { method: "POST" }), {
    params: Promise.resolve({ id: "deployment" }),
  });

describe("cancel deployment route", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "owner" } });
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      projectId: "project",
      status: "BUILDING",
      retirementReason: null,
      project: { userId: "owner" },
    });
  });

  it("rejects unauthenticated requests", async () => {
    mocks.auth.mockResolvedValue(null);
    expect((await request()).status).toBe(401);
  });

  it("rejects non-owners", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      projectId: "project",
      status: "BUILDING",
      retirementReason: null,
      project: { userId: "other" },
    });
    expect((await request()).status).toBe(404);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("schedules cancellation for an active deployment", async () => {
    expect((await request()).status).toBe(202);
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "deployment", projectId: "project", retirementReason: null }),
        data: expect.objectContaining({ retirementReason: "cancelled" }),
      })
    );
  });

  it("treats repeat cancellation idempotently", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      projectId: "project",
      status: "BUILDING",
      retirementReason: "cancelled",
      project: { userId: "owner" },
    });
    expect((await request()).status).toBe(200);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("rejects cancelling terminal deployments", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      projectId: "project",
      status: "RUNNING",
      retirementReason: null,
      project: { userId: "owner" },
    });
    expect((await request()).status).toBe(400);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("returns 409 if the deployment was superseded", async () => {
    mocks.findUnique.mockResolvedValue({
      id: "deployment",
      projectId: "project",
      status: "BUILDING",
      retirementReason: "superseded",
      project: { userId: "owner" },
    });
    expect((await request()).status).toBe(409);
  });
});
