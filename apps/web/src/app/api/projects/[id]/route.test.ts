import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { DELETE, PATCH } from "./route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  limitUserMutation: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
  activity: vi.fn(),
}));
vi.mock("@/lib/auth-session", () => ({ auth: mocks.auth }));
vi.mock("@/lib/ratelimit", () => ({ limitUserMutation: mocks.limitUserMutation }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: mocks.findUnique, update: mocks.update },
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/lib/activity", () => ({
  ActivityAction: { PROJECT_UPDATED: "project_updated", PROJECT_DELETED: "project_deleted" },
  createActivityLog: mocks.activity,
}));

function patch(body: string) {
  return PATCH(new NextRequest("http://localhost/api/projects/project", { method: "PATCH", body }), {
    params: Promise.resolve({ id: "project" }),
  });
}

function remove() {
  return DELETE(new NextRequest("http://localhost/api/projects/project", { method: "DELETE" }), {
    params: Promise.resolve({ id: "project" }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "owner" } });
  mocks.limitUserMutation.mockResolvedValue(null);
  mocks.findUnique.mockResolvedValue({ userId: "owner", name: "old" });
  mocks.update.mockResolvedValue({ id: "project", name: "new" });
  mocks.transaction.mockResolvedValue(true);
});

it.each(["{", "null", "{}", '{"name":123}', '{"name":[]}', '{"name":"   "}', '{"name":"bad/name"}', JSON.stringify({ name: "x".repeat(81) })])("handles invalid input %s", async body => {
  expect((await patch(body)).status).toBe(400);
  expect(mocks.update).not.toHaveBeenCalled();
});

it("normalizes valid names and atomically scopes updates to the owner", async () => {
  expect((await patch('{"name":" new "}')).status).toBe(200);
  expect(mocks.limitUserMutation).toHaveBeenCalledWith("owner", "projects-mutate", 30);
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "project", userId: "owner" }, data: { name: "new" } }));
});

it("rejects unauthenticated PATCH and DELETE without hitting rate limit or database", async () => {
  mocks.auth.mockResolvedValue(null);
  expect((await patch('{"name":"new"}')).status).toBe(401);
  expect((await remove()).status).toBe(401);
  expect(mocks.limitUserMutation).not.toHaveBeenCalled();
  expect(mocks.findUnique).not.toHaveBeenCalled();
  expect(mocks.transaction).not.toHaveBeenCalled();
});

it("returns 429 when PATCH or DELETE exceeds the per-user mutation rate limit", async () => {
  const throttled = () =>
    Response.json(
      { error: "Too many requests. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": "60", "X-RateLimit-Limit": "30", "X-RateLimit-Remaining": "0" } }
    );
  mocks.limitUserMutation.mockImplementationOnce(throttled).mockImplementationOnce(throttled);

  const patchRes = await patch('{"name":"new"}');
  expect(patchRes.status).toBe(429);
  expect(patchRes.headers.get("Retry-After")).toBe("60");
  expect(mocks.findUnique).not.toHaveBeenCalled();
  expect(mocks.update).not.toHaveBeenCalled();

  const deleteRes = await remove();
  expect(deleteRes.status).toBe(429);
  expect(deleteRes.headers.get("Retry-After")).toBe("60");
  expect(mocks.findUnique).not.toHaveBeenCalled();
  expect(mocks.transaction).not.toHaveBeenCalled();
});

it("does not let a different tenant rename the project", async () => {
  mocks.findUnique.mockResolvedValue({ userId: "other" });
  expect((await patch('{"name":"new"}')).status).toBe(404);
  expect(mocks.update).not.toHaveBeenCalled();
});

it("does not let a different tenant delete the project", async () => {
  mocks.findUnique.mockResolvedValue({ userId: "other" });
  expect((await remove()).status).toBe(404);
  expect(mocks.transaction).not.toHaveBeenCalled();
});

it("deletes an empty owned project and returns 409 when deployments remain", async () => {
  expect((await remove()).status).toBe(200);
  expect(mocks.limitUserMutation).toHaveBeenCalledWith("owner", "projects-mutate", 30);
  expect(mocks.activity).toHaveBeenCalledWith(expect.objectContaining({ userId: "owner", action: "project_deleted", metadata: { projectId: "project" } }));

  mocks.transaction.mockResolvedValueOnce(false);
  expect((await remove()).status).toBe(409);
});

it("returns a generic conflict when the globally unique name is unavailable", async () => {
  mocks.update.mockRejectedValue({ code: "P2002" });
  const response = await patch('{"name":"new"}');
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "This project name is unavailable" });
});
