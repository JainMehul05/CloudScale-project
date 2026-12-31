import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pgConnect: vi.fn(),
  pgQuery: vi.fn(),
  pgEnd: vi.fn(),
  redisConnect: vi.fn(),
  redisPing: vi.fn(),
  redisDisconnect: vi.fn(),
}));

vi.mock("pg", () => ({
  Client: vi.fn(function () {
    return {
      on: vi.fn(),
      connect: mocks.pgConnect,
      query: mocks.pgQuery,
      end: mocks.pgEnd,
    };
  }),
}));

vi.mock("ioredis", () => ({
  default: vi.fn(function () {
    return {
      on: vi.fn(),
      connect: mocks.redisConnect,
      ping: mocks.redisPing,
      disconnect: mocks.redisDisconnect,
    };
  }),
}));

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/telemetry", () => ({ metrics: () => undefined }));

describe("probeDependencies sanitized failure diagnostics", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    mocks.pgEnd.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("logs allowlisted reason codes without leaking connection strings or raw error messages", async () => {
    const secret = "super-secret-fixture-pass";
    vi.stubEnv("DATABASE_URL", `postgresql://user:${secret}@db.example.invalid:5432/app`);
    vi.stubEnv("REDIS_URL", `rediss://default:${secret}@cache.example.invalid:6379?tls=false`);
    mocks.pgConnect.mockRejectedValueOnce(Object.assign(new Error(`failed ${secret}`), { code: "SELF_SIGNED_CERT_IN_CHAIN" }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { probeDependencies } = await import("../dependency-health");
    const result = await probeDependencies();

    expect(result).toEqual({ database: false, redis: false });
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("SELF_SIGNED_CERT_IN_CHAIN");
    expect(logged).toContain("redis_url_query");
    expect(logged).not.toContain(secret);
    expect(logged).not.toContain("db.example.invalid");
    expect(logged).not.toContain("cache.example.invalid");
  });

  it("returns healthy when both database and Redis respond", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@localhost:5432/app");
    vi.stubEnv("REDIS_URL", "rediss://default:pass@cache.example.invalid:6379");
    mocks.pgConnect.mockResolvedValueOnce(undefined);
    mocks.pgQuery.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });
    mocks.redisConnect.mockResolvedValueOnce(undefined);
    mocks.redisPing.mockResolvedValueOnce("PONG");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { probeDependencies } = await import("../dependency-health");
    expect(await probeDependencies()).toEqual({ database: true, redis: true });
    expect(warn).not.toHaveBeenCalled();
  });
});
