import { statfs } from "node:fs/promises";
import Redis from "ioredis";
import { Client } from "pg";
import { prisma } from "@/lib/prisma";
import { metrics } from "@/lib/telemetry";
import { redisConnectionOptions } from "../../../../packages/redis.cjs";

async function pingDatabase() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return false;
  // A short-lived probe can reconnect after a restart without waiting for Prisma's pooled clients.
  const client = new Client({ connectionString, connectionTimeoutMillis: 1200, query_timeout: 1000 });
  client.on("error", () => {});
  try {
    await client.connect();
    await client.query("SELECT 1");
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

async function pingRedis() {
  let client: Redis | undefined;
  try {
    const connection = redisConnectionOptions();
    const timeoutMs = connection.tls ? 2500 : 1000;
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
    return await client.ping() === "PONG";
  } catch {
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
