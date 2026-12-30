import { beforeEach, expect, it, vi } from "vitest";
import { enqueueDeployment } from "../deployment-queue";

const mocks = vi.hoisted(() => ({
  waitUntilReady: vi.fn(),
  add: vi.fn(),
  getJob: vi.fn(),
  close: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("bullmq", () => ({
  Queue: class {
    on = vi.fn();
    waitUntilReady = mocks.waitUntilReady;
    add = mocks.add;
    getJob = mocks.getJob;
    close = mocks.close;
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: { deployment: { updateMany: mocks.updateMany } } }));

const deployment = {
  deploymentId: "deployment",
  projectId: "project",
  projectName: "demo",
  repoUrl: "https://github.com/example/demo",
  branch: "main",
  assignedPort: 3001,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.waitUntilReady.mockResolvedValue({});
  mocks.close.mockResolvedValue(undefined);
  mocks.updateMany.mockResolvedValue({ count: 1 });
});

it("marks the still-queued record failed when Redis is unavailable", async () => {
  mocks.waitUntilReady.mockRejectedValue(new Error("Redis unavailable"));
  mocks.getJob.mockRejectedValue(new Error("Redis unavailable"));
  await expect(enqueueDeployment(deployment)).rejects.toThrow("Deployment could not be submitted to the queue.");
  expect(mocks.updateMany).toHaveBeenCalledWith({
    where: { id: "deployment", status: "QUEUED" },
    data: expect.objectContaining({ status: "FAILED", failedAt: expect.any(Date) }),
  });
  expect(mocks.close).toHaveBeenCalledOnce();
});

it("retains a job when the queue accepted it despite a lost acknowledgement", async () => {
  mocks.add.mockRejectedValue(new Error("Connection lost after writing"));
  mocks.getJob.mockResolvedValue({ id: "deployment" });
  await expect(enqueueDeployment(deployment)).resolves.toBeUndefined();
  expect(mocks.add).toHaveBeenCalledWith("build-job", expect.objectContaining(deployment), { jobId: "deployment" });
  expect(mocks.updateMany).not.toHaveBeenCalled();
  expect(mocks.close).toHaveBeenCalledOnce();
});
