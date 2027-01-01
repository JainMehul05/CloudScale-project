import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { statfs } from "node:fs/promises";
import { isIP } from "node:net";
import Redis from "ioredis";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { metrics } from "@/lib/telemetry";
import { redisConnectionOptions } from "../../../../packages/redis.cjs";

const SAFE_ERROR_CODES = new Set([
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH",
  "EPIPE", "SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT", "ERR_TLS_CERT_ALTNAME_INVALID", "28P01", "28000", "3D000", "42501",
  "53300", "57P03",
]);

function readDatabaseCa(): string | undefined {
  const inline = process.env.DATABASE_SSL_CA?.trim();
  const file = process.env.DATABASE_SSL_CA_FILE?.trim();
  if (inline && file) throw new Error("Configure either DATABASE_SSL_CA or DATABASE_SSL_CA_FILE, not both.");
  let pem: string | undefined;
  if (file) {
    try {
      pem = readFileSync(file, "utf8").trim();
    } catch {
      throw new Error("Invalid DATABASE_SSL_CA_FILE certificate file.");
    }
  } else {
    pem = inline?.replace(/\\n/g, "\n");
  }
  if (!pem) return undefined;
  if (!pem.includes("-----BEGIN CERTIFICATE-----") || !pem.includes("-----END CERTIFICATE-----")) {
    throw new Error("Invalid DATABASE_SSL_CA certificate.");
  }
  return pem;
}

function buildDatabaseClientConfig(connectionString: string): ConstructorParameters<typeof Client>[0] {
  const ca = readDatabaseCa();
  if (!ca) {
    return { connectionString, connectionTimeoutMillis: 1200, query_timeout: 1000 };
  }
  // Pass discrete fields because pg-connection-string overwrites config.ssl when connectionString is set.
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new Error("Invalid DATABASE_URL format.");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("Invalid DATABASE_URL protocol.");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (!host) throw new Error("Invalid DATABASE_URL host.");
  const port = parsed.port ? Number(parsed.port) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid DATABASE_URL port.");
  const database = parsed.pathname.length > 1 ? decodeURIComponent(parsed.pathname.slice(1)) : undefined;
  return {
    host,
    port,
    ...(parsed.username ? { user: decodeURIComponent(parsed.username) } : {}),
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(database ? { database } : {}),
    ssl: {
      rejectUnauthorized: true,
      ca,
      ...(isIP(host) ? {} : { servername: host }),
    },
    connectionTimeoutMillis: 2500,
    query_timeout: 1500,
  };
}

function classifyProbeFailure(error: unknown, stage: string): string {
  if (!error || typeof error !== "object") return stage;
  const code = "code" in error && typeof error.code === "string" ? error.code : "";
  if (SAFE_ERROR_CODES.has(code)) return code;
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  if (/NOAUTH/i.test(message)) return "NOAUTH";
  if (/WRONGPASS/i.test(message)) return "WRONGPASS";
  if (/NOPERM|READONLY/i.test(message)) return "redis_write_denied";
  if (/timeout|timed out/i.test(message)) return "timeout";
  if (/DATABASE_SSL_CA/i.test(message)) return "database_ca_invalid";
  if (/Invalid DATABASE_URL/i.test(message)) return "database_url_invalid";
  if (/query parameters or fragments/i.test(message)) return "redis_url_query";
  if (/either REDIS_URL/i.test(message)) return "redis_env_conflict";
  if (/protocol/i.test(message)) return "redis_url_protocol";
  if (/valid redis/i.test(message)) return "redis_url_invalid";
  if (/URL-encoded/i.test(message)) return "redis_url_encoding";
  if (/single line/i.test(message)) return "redis_credential_newline";
  if (/TCP port/i.test(message)) return "redis_port_invalid";
  if (/database index/i.test(message)) return "redis_db_invalid";
  if (/Configure a Redis password/i.test(message)) return "redis_auth_required";
  if (/certificate|ssl|tls/i.test(message)) return "tls_error";
  if (/stream isn't writeable/i.test(message)) return "stream_not_writeable";
  if (/connection is closed/i.test(message)) return "connection_closed";
  return stage;
}

async function pingDatabase() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.warn("[Ready] Probe failed", { dependency: "database", reason: "missing_config", elapsedMs: 0 });
    return false;
  }
  const started = Date.now();
  let stage = "config";
  let client: Client | undefined;
  try {
    // A short-lived probe can reconnect after a restart without waiting for Prisma's pooled clients.
    const config = buildDatabaseClientConfig(connectionString);
    stage = "connect";
    client = new Client(config);
    client.on("error", () => {});
    await client.connect();
    stage = "query";
    await client.query("SELECT 1");
    return true;
  } catch (error) {
    console.warn("[Ready] Probe failed", {
      dependency: "database",
      stage,
      reason: classifyProbeFailure(error, stage),
      elapsedMs: Date.now() - started,
    });
    return false;
  } finally {
    await client?.end().catch(() => {});
  }
}

async function pingRedis() {
  const started = Date.now();
  let stage = "config";
  let client: Redis | undefined;
  try {
    const connection = redisConnectionOptions();
    const timeoutMs = connection.tls ? 2500 : 1000;
    stage = "connect";
    client = new Redis({
      ...connection,
      connectTimeout: timeoutMs,
      commandTimeout: timeoutMs,
      enableOfflineQueue: false,
      retryStrategy: () => null,
      lazyConnect: true,
    });
    client.on("error", () => {});
    await client.connect();
    stage = "ping";
    const pong = await client.ping();
    if (pong === "PONG") {
      // Queue producers and rate limiting require Lua and write permissions.
      // The unique key is deleted atomically, with a TTL as a safety net.
      stage = "write";
      const result = await client.eval(
        "if redis.call('SET', KEYS[1], '1', 'NX', 'EX', 10) then return redis.call('DEL', KEYS[1]) end return 0",
        1,
        `cloudscale:readiness:${randomUUID()}`,
      );
      if (result === 1) return true;
    }
    console.warn("[Ready] Probe failed", {
      dependency: "redis",
      stage,
      reason: "unexpected_reply",
      elapsedMs: Date.now() - started,
    });
    return false;
  } catch (error) {
    console.warn("[Ready] Probe failed", {
      dependency: "redis",
      stage,
      reason: classifyProbeFailure(error, stage),
      elapsedMs: Date.now() - started,
    });
    return false;
  } finally {
    client?.disconnect();
  }
}

type DependencyHealth = { database: boolean; redis: boolean };
let lastProbe: { health: DependencyHealth; checkedAt: number } | undefined;
let probeInProgress: Promise<DependencyHealth> | undefined;

export function probeDependencies(): Promise<DependencyHealth> {
  if (probeInProgress) return probeInProgress;
  if (lastProbe && Date.now() - lastProbe.checkedAt < 1500) return Promise.resolve(lastProbe.health);
  probeInProgress = Promise.all([pingDatabase(), pingRedis()]).then(([database, redis]) => {
    const data = metrics();
    data?.deps.set({ dependency: "postgresql" }, Number(database));
    data?.deps.set({ dependency: "redis" }, Number(redis));
    const health = { database, redis };
    lastProbe = { health, checkedAt: Date.now() };
    return health;
  }).finally(() => { probeInProgress = undefined; });
  return probeInProgress;
}

let lastScrape = 0;
let pending: Promise<void> | undefined;

export function refreshWebMetrics() {
  if (pending) return pending;
  if (!metrics() || Date.now() - lastScrape < 10_000) return Promise.resolve();
  const data = metrics()!;
  pending = (async () => {
    const [health, filesystem] = await Promise.all([probeDependencies(), statfs(process.cwd()).catch(() => null)]);
    if (filesystem) data.disk.set(filesystem.bavail * filesystem.bsize);
    if (!health.database) return;
    const counts = await prisma.$transaction((tx) => tx.deployment.groupBy({
      by: ["status"], _count: { _all: true },
    }), { maxWait: 1000, timeout: 1000 }).catch(() => null);
    if (!counts) return;
    data.deployments.reset();
    for (const count of counts) data.deployments.set({ stage: count.status }, count._count._all);
  })().finally(() => {
    lastScrape = Date.now();
    pending = undefined;
  });
  return pending;
}
