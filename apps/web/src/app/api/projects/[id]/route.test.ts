import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { PATCH } from "./route";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), findUnique: vi.fn(), update: vi.fn(), activity: vi.fn() }));
vi.mock("@/lib/auth-session", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: { project: { findUnique: mocks.findUnique, update: mocks.update } } }));
vi.mock("@/lib/activity", () => ({ ActivityAction: { PROJECT_UPDATED: "project_updated" }, createActivityLog: mocks.activity }));

function patch(body: string) {
  return PATCH(new NextRequest("http://localhost/api/projects/project", { method: "PATCH", body }), {
    params: Promise.resolve({ id: "project" }),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "owner" } });
  mocks.findUnique.mockResolvedValue({ userId: "owner", name: "old" });
  mocks.update.mockResolvedValue({ id: "project", name: "new" });
});

it.each(["{", "null", "{}", '{"name":123}', '{"name":[]}', '{"name":"   "}', '{"name":"bad/name"}', JSON.stringify({ name: "x".repeat(81) })])("handles invalid input %s", async body => {
  expect((await patch(body)).status).toBe(400);
  expect(mocks.update).not.toHaveBeenCalled();
});

it("normalizes valid names and atomically scopes updates to the owner", async () => {
  expect((await patch('{"name":" new "}')).status).toBe(200);
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "project", userId: "owner" }, data: { name: "new" } }));
});

it("does not let a different tenant rename the project", async () => {
  mocks.findUnique.mockResolvedValue({ userId: "other" });
  expect((await patch('{"name":"new"}')).status).toBe(404);
  expect(mocks.update).not.toHaveBeenCalled();
});

it("returns a generic conflict when the globally unique name is unavailable", async () => {
  mocks.update.mockRejectedValue({ code: "P2002" });
  const response = await patch('{"name":"new"}');
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({ error: "This project name is unavailable" });
});
