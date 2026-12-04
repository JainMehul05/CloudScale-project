import { afterEach, expect, it, vi } from "vitest";
import { createQueuedProject } from "../create-queued-project";

const project = vi.hoisted(() => ({ findMany: vi.fn(), create: vi.fn() }));
vi.mock("../prisma", () => ({ prisma: { project } }));
afterEach(() => { vi.resetAllMocks(); vi.restoreAllMocks(); });
const input = { name: "fixture", githubRepo: "fixture", branch: "main", userId: "owner" };

it("skips used ports and retries a concurrent collision without creating an orphan project", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  project.findMany.mockResolvedValue([{ port: 3001 }]);
  project.create.mockRejectedValueOnce({ code: "P2002", meta: { target: ["port"] } }).mockResolvedValueOnce({ id: "created" });
  await expect(createQueuedProject(input)).resolves.toEqual({ id: "created" });
  expect(project.create.mock.calls.map(([args]) => args.data.port)).toEqual([3002, 3003]);
  expect(project.create.mock.calls[1][0].data.deployments).toEqual({ create: { status: "QUEUED" } });
});

it("preserves an unrelated unique constraint error", async () => {
  project.findMany.mockResolvedValue([]);
  const error = { code: "P2002", meta: { target: ["name"] } };
  project.create.mockRejectedValue(error);
  await expect(createQueuedProject(input)).rejects.toEqual(error);
  expect(project.create).toHaveBeenCalledOnce();
});
