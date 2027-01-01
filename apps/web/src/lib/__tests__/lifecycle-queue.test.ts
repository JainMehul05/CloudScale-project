import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIFECYCLE_QUEUE, requestContainerLifecycle } from "../lifecycle-queue";

const mocks = vi.hoisted(() => ({
  queueConstructor: vi.fn(),
  eventsConstructor: vi.fn(),
  waitUntilReady: vi.fn(),
  getJob: vi.fn(),
  add: vi.fn(),
  close: vi.fn(),
}));

vi.mock("bullmq", () => ({
  Queue: class {
    constructor(name: string, options: unknown) {
      mocks.queueConstructor(name, options);
    }
    on = vi.fn();
    waitUntilReady = mocks.waitUntilReady;
    getJob = mocks.getJob;
    add = mocks.add;
    close = mocks.close;
  },
  QueueEvents: class {
    constructor(name: string, options: unknown) {
      mocks.eventsConstructor(name, options);
    }
    on = vi.fn();
    waitUntilReady = mocks.waitUntilReady;
    close = mocks.close;
  },
}));

describe("lifecycle-queue prefix forwarding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.waitUntilReady.mockResolvedValue(undefined);
    mocks.getJob.mockResolvedValue(undefined);
    mocks.add.mockResolvedValue({
      waitUntilFinished: vi.fn().mockResolvedValue({ ok: true, status: 200, message: "stopped" }),
    });
    mocks.close.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("forwards default bull and configured CLOUDSCALE_QUEUE_PREFIX to both Queue and QueueEvents", async () => {
    vi.stubEnv("CLOUDSCALE_QUEUE_PREFIX", "");
    await requestContainerLifecycle({ action: "stop", deploymentId: "dep-1", projectId: "proj-1", containerId: "cid-1" });
    expect(mocks.queueConstructor).toHaveBeenLastCalledWith(LIFECYCLE_QUEUE, expect.objectContaining({ prefix: "bull" }));
    expect(mocks.eventsConstructor).toHaveBeenLastCalledWith(LIFECYCLE_QUEUE, expect.objectContaining({ prefix: "bull" }));

    vi.stubEnv("CLOUDSCALE_QUEUE_PREFIX", "cs-test-12345678");
    await requestContainerLifecycle({ action: "stop", deploymentId: "dep-1", projectId: "proj-1", containerId: "cid-1" });
    expect(mocks.queueConstructor).toHaveBeenLastCalledWith(LIFECYCLE_QUEUE, expect.objectContaining({ prefix: "cs-test-12345678" }));
    expect(mocks.eventsConstructor).toHaveBeenLastCalledWith(LIFECYCLE_QUEUE, expect.objectContaining({ prefix: "cs-test-12345678" }));
  });

  it("uses a 5000ms connectTimeout when TLS Redis is configured", async () => {
    vi.stubEnv("REDIS_HOST", "");
    vi.stubEnv("REDIS_PORT", "");
    vi.stubEnv("REDIS_PASSWORD", "");
    vi.stubEnv("REDIS_PASSWORD_FILE", "");
    vi.stubEnv("REDIS_URL", "rediss://default:fixture-pass@example.upstash.io:6379");
    await requestContainerLifecycle({ action: "stop", deploymentId: "dep-1", projectId: "proj-1", containerId: "cid-1" });
    expect(mocks.queueConstructor).toHaveBeenLastCalledWith(
      LIFECYCLE_QUEUE,
      expect.objectContaining({ connection: expect.objectContaining({ connectTimeout: 5000 }) }),
    );
    expect(mocks.eventsConstructor).toHaveBeenLastCalledWith(
      LIFECYCLE_QUEUE,
      expect.objectContaining({ connection: expect.objectContaining({ connectTimeout: 5000 }) }),
    );
  });
});
