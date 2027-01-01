import { beforeEach, expect, it, vi } from "vitest";
import { enqueueDeployment } from "../deployment-queue";

const mocks = vi.hoisted(() => ({
  queueConstructor: vi.fn(),
  waitUntilReady: vi.fn(),
  add: vi.fn(),
  getJob: vi.fn(),
  close: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("bullmq", () => ({
  Queue: class {
    constructor(name: string, options: unknown) {
      mocks.queueConstructor(name, options);
    }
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

it("uses configured CLOUDSCALE_QUEUE_PREFIX and defaults to bull", async () => {
  const previous = process.env.CLOUDSCALE_QUEUE_PREFIX;
  mocks.add.mockResolvedValue({ id: "deployment" });
  try {
    delete process.env.CLOUDSCALE_QUEUE_PREFIX;
    await enqueueDeployment(deployment);
    expect(mocks.queueConstructor).toHaveBeenLastCalledWith("deployment-queue", expect.objectContaining({ prefix: "bull" }));

    process.env.CLOUDSCALE_QUEUE_PREFIX = "cs_preview";
    await enqueueDeployment(deployment);
    expect(mocks.queueConstructor).toHaveBeenLastCalledWith("deployment-queue", expect.objectContaining({ prefix: "cs_preview" }));
  } finally {
    if (previous === undefined) delete process.env.CLOUDSCALE_QUEUE_PREFIX;
    else process.env.CLOUDSCALE_QUEUE_PREFIX = previous;
  }
});

it("marks the queued record failed when queue configuration is invalid", async () => {
  const previous = process.env.CLOUDSCALE_QUEUE_PREFIX;
  try {
    process.env.CLOUDSCALE_QUEUE_PREFIX = "bad prefix!";
    await expect(enqueueDeployment(deployment)).rejects.toThrow("Deployment could not be submitted to the queue.");
    expect(mocks.queueConstructor).not.toHaveBeenCalled();
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "deployment", status: "QUEUED" },
      data: expect.objectContaining({ status: "FAILED", failedAt: expect.any(Date) }),
    });
  } finally {
    if (previous === undefined) delete process.env.CLOUDSCALE_QUEUE_PREFIX;
    else process.env.CLOUDSCALE_QUEUE_PREFIX = previous;
  }
});

it("uses a longer connectTimeout for TLS Redis URLs", async () => {
  const prevUrl = process.env.REDIS_URL;
  const prevHost = process.env.REDIS_HOST;
  const prevPort = process.env.REDIS_PORT;
  const prevPass = process.env.REDIS_PASSWORD;
  const prevFile = process.env.REDIS_PASSWORD_FILE;
  mocks.add.mockResolvedValue({ id: "deployment" });
  try {
    delete process.env.REDIS_HOST;
    delete process.env.REDIS_PORT;
    delete process.env.REDIS_PASSWORD;
    delete process.env.REDIS_PASSWORD_FILE;
    process.env.REDIS_URL = "rediss://default:fixture-pass@example.upstash.io:6379";
    await enqueueDeployment(deployment);
    expect(mocks.queueConstructor).toHaveBeenLastCalledWith(
      "deployment-queue",
      expect.objectContaining({ connection: expect.objectContaining({ connectTimeout: 5000 }) }),
    );
  } finally {
    if (prevUrl === undefined) delete process.env.REDIS_URL; else process.env.REDIS_URL = prevUrl;
    if (prevHost === undefined) delete process.env.REDIS_HOST; else process.env.REDIS_HOST = prevHost;
    if (prevPort === undefined) delete process.env.REDIS_PORT; else process.env.REDIS_PORT = prevPort;
    if (prevPass === undefined) delete process.env.REDIS_PASSWORD; else process.env.REDIS_PASSWORD = prevPass;
    if (prevFile === undefined) delete process.env.REDIS_PASSWORD_FILE; else process.env.REDIS_PASSWORD_FILE = prevFile;
  }
});
