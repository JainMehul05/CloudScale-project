import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rootCertificates } from "node:tls";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  pgConfigs: [] as Record<string, unknown>[],
  pgConnect: vi.fn(),
  pgQuery: vi.fn(),
  pgEnd: vi.fn(),
  redisConnect: vi.fn(),
  redisPing: vi.fn(),
  redisEval: vi.fn(),
  redisDisconnect: vi.fn(),
}));

vi.mock("pg", () => ({
  Client: vi.fn(function (config: Record<string, unknown>) {
    mocks.pgConfigs.push(config);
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
      eval: mocks.redisEval,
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
    mocks.pgConfigs.length = 0;
    mocks.pgEnd.mockResolvedValue(undefined);
    mocks.redisEval.mockResolvedValue(1);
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

  it("rejects a read-only Redis connection even when PING succeeds", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@localhost:5432/app");
    vi.stubEnv("REDIS_URL", "rediss://default_ro:fixture@cache.example.invalid:6379");
    mocks.pgConnect.mockResolvedValueOnce(undefined);
    mocks.pgQuery.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });
    mocks.redisConnect.mockResolvedValueOnce(undefined);
    mocks.redisPing.mockResolvedValueOnce("PONG");
    mocks.redisEval.mockRejectedValueOnce(new Error("NOPERM private fixture"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { probeDependencies } = await import("../dependency-health");
    expect(await probeDependencies()).toEqual({ database: true, redis: false });
    expect(warn).toHaveBeenCalledWith("[Ready] Probe failed", expect.objectContaining({ dependency: "redis", stage: "write", reason: "redis_write_denied" }));
  });

  it("passes discrete pg fields with strict CA verification when DATABASE_SSL_CA is set", async () => {
    const pem = rootCertificates[0].replace(/\n/g, "\\n");
    vi.stubEnv("DATABASE_URL", "postgresql://cs_preview.ref:secret%231@aws-0-us-east-1.pooler.supabase.com:5432/postgres?schema=cs_preview&sslmode=require");
    vi.stubEnv("DATABASE_SSL_CA", pem);
    vi.stubEnv("REDIS_URL", "rediss://default:pass@cache.example.invalid:6379");
    mocks.pgConnect.mockResolvedValueOnce(undefined);
    mocks.pgQuery.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });
    mocks.redisConnect.mockResolvedValueOnce(undefined);
    mocks.redisPing.mockResolvedValueOnce("PONG");

    const { probeDependencies } = await import("../dependency-health");
    expect(await probeDependencies()).toEqual({ database: true, redis: true });
    expect(mocks.pgConfigs[0]).toEqual({
      host: "aws-0-us-east-1.pooler.supabase.com",
      port: 5432,
      user: "cs_preview.ref",
      password: "secret#1",
      database: "postgres",
      ssl: {
        rejectUnauthorized: true,
        ca: rootCertificates[0].trim(),
        servername: "aws-0-us-east-1.pooler.supabase.com",
      },
      connectionTimeoutMillis: 2500,
      query_timeout: 1500,
    });
    expect(mocks.pgConfigs[0]).not.toHaveProperty("connectionString");
  });

  it("fails closed with database_ca_invalid for malformed or conflicting CA settings", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@db.example.invalid:5432/postgres");
    vi.stubEnv("DATABASE_SSL_CA", "not-a-pem-secret");
    vi.stubEnv("REDIS_URL", "rediss://default:pass@cache.example.invalid:6379");
    mocks.redisConnect.mockResolvedValueOnce(undefined);
    mocks.redisPing.mockResolvedValueOnce("PONG");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { probeDependencies } = await import("../dependency-health");
    expect(await probeDependencies()).toEqual({ database: false, redis: true });
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("database_ca_invalid");
    expect(logged).not.toContain("not-a-pem-secret");
  });

  it("rejects conflicting DATABASE_SSL_CA and DATABASE_SSL_CA_FILE and unreadable CA files", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@db.example.invalid:5432/postgres");
    vi.stubEnv("DATABASE_SSL_CA", "-----BEGIN CERTIFICATE-----\nFIXTURE\n-----END CERTIFICATE-----");
    vi.stubEnv("DATABASE_SSL_CA_FILE", "missing-ca-secret-path.crt");
    vi.stubEnv("REDIS_URL", "rediss://default:pass@cache.example.invalid:6379");
    mocks.redisConnect.mockResolvedValueOnce(undefined);
    mocks.redisPing.mockResolvedValueOnce("PONG");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { probeDependencies } = await import("../dependency-health");
    expect(await probeDependencies()).toEqual({ database: false, redis: true });
    let logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("database_ca_invalid");
    expect(logged).not.toContain("missing-ca-secret-path.crt");

    vi.resetModules();
    warn.mockClear();
    vi.stubEnv("DATABASE_SSL_CA", "");
    vi.stubEnv("DATABASE_SSL_CA_FILE", "missing-ca-secret-path.crt");
    mocks.redisConnect.mockResolvedValueOnce(undefined);
    mocks.redisPing.mockResolvedValueOnce("PONG");
    const mod2 = await import("../dependency-health");
    expect(await mod2.probeDependencies()).toEqual({ database: false, redis: true });
    logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("database_ca_invalid");
    expect(logged).not.toContain("missing-ca-secret-path.crt");
  });

  it("loads CA from DATABASE_SSL_CA_FILE and surfaces hostname mismatch without leaking details", async () => {
    const dir = mkdtempSync(join(tmpdir(), "cs-ca-test-"));
    const caPath = join(dir, "ca.crt");
    const pem = rootCertificates[0];
    writeFileSync(caPath, pem);
    try {
      vi.stubEnv("DATABASE_URL", "postgresql://user:secret@db.example.invalid:5432/postgres");
      vi.stubEnv("DATABASE_SSL_CA_FILE", caPath);
      vi.stubEnv("REDIS_URL", "rediss://default:pass@cache.example.invalid:6379");
      mocks.pgConnect.mockRejectedValueOnce(
        Object.assign(new Error("Hostname/IP mismatch secret"), { code: "ERR_TLS_CERT_ALTNAME_INVALID" })
      );
      mocks.redisConnect.mockResolvedValueOnce(undefined);
      mocks.redisPing.mockResolvedValueOnce("PONG");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

      const { probeDependencies } = await import("../dependency-health");
      expect(await probeDependencies()).toEqual({ database: false, redis: true });
      expect(mocks.pgConfigs[0]).toMatchObject({
        host: "db.example.invalid",
        ssl: { rejectUnauthorized: true, ca: pem, servername: "db.example.invalid" },
      });
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).toContain("ERR_TLS_CERT_ALTNAME_INVALID");
      expect(logged).not.toContain("secret");
      expect(logged).not.toContain(caPath);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("classifies malformed DATABASE_URL as database_url_invalid without leaking input when CA is absent", async () => {
    const secret = "malformed-secret-value";
    vi.stubEnv("DATABASE_URL", `not-a-valid-url-${secret}`);
    vi.stubEnv("REDIS_URL", "rediss://default:pass@cache.example.invalid:6379");
    mocks.redisConnect.mockResolvedValueOnce(undefined);
    mocks.redisPing.mockResolvedValueOnce("PONG");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { probeDependencies } = await import("../dependency-health");
    expect(await probeDependencies()).toEqual({ database: false, redis: true });
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain("database_url_invalid");
    expect(logged).not.toContain(secret);
  });

  it("rejects duplicate sslmode parameters and invalid protocols fail-closed without CA", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://user:secret@db.example.invalid:5432/postgres?sslmode=disable&sslmode=require");
    vi.stubEnv("REDIS_URL", "rediss://default:pass@cache.example.invalid:6379");
    mocks.redisConnect.mockResolvedValueOnce(undefined);
    mocks.redisPing.mockResolvedValueOnce("PONG");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const { probeDependencies } = await import("../dependency-health");
    expect(await probeDependencies()).toEqual({ database: false, redis: true });
    expect(JSON.stringify(warn.mock.calls)).toContain("database_url_invalid");

    vi.resetModules();
    warn.mockClear();
    vi.stubEnv("DATABASE_URL", "https://user:secret@db.example.invalid:5432/postgres");
    mocks.redisConnect.mockResolvedValueOnce(undefined);
    mocks.redisPing.mockResolvedValueOnce("PONG");
    const mod2 = await import("../dependency-health");
    expect(await mod2.probeDependencies()).toEqual({ database: false, redis: true });
    expect(JSON.stringify(warn.mock.calls)).toContain("database_url_invalid");
    expect(mocks.pgConnect).not.toHaveBeenCalled();
  });
});
