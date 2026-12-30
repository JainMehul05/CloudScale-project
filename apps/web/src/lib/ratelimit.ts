import { isIP } from "node:net";
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { redisConnectionOptions } from "../../../../packages/redis.cjs";

// A Redis script admits each request atomically within its sliding window.

const redis = new Redis({
  ...redisConnectionOptions(),
  lazyConnect: true,
  maxRetriesPerRequest: 1,
});
redis.on("error", () => console.warn("[RateLimit] Redis connection error."));

export interface RateLimitConfig {
  key: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetMs: number;
  retryAfterMs?: number;
}

async function ensureConnected() {
  if (redis.status === "wait") {
    await redis.connect().catch(() => {});
  }
}

export async function checkRateLimit(config: RateLimitConfig): Promise<RateLimitResult> {
  await ensureConnected();

  const now = Date.now();
  const key = `ratelimit:${config.key}`;

  try {
    const [count, oldest, admitted] = await redis.eval(
      `
      local now = tonumber(ARGV[1])
      local window = tonumber(ARGV[2])
      redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
      local count = redis.call('ZCARD', KEYS[1])
      local admitted = 0
      if count < tonumber(ARGV[3]) then
        redis.call('ZADD', KEYS[1], now, ARGV[4])
        redis.call('PEXPIRE', KEYS[1], window)
        count = count + 1
        admitted = 1
      end
      local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
      return {count, tonumber(oldest[2]) or now, admitted}
      `,
      1, key, now, config.windowMs, config.limit, randomUUID(),
    ) as [number, number, number];
    const resetMs = Math.max(0, oldest + config.windowMs - now);
    return {
      success: admitted === 1,
      limit: config.limit,
      remaining: Math.max(0, config.limit - count),
      resetMs,
      ...(!admitted && { retryAfterMs: resetMs }),
    };
  } catch {
    console.error("[RateLimit] Redis error, rejecting request.");
    return {
      success: false,
      limit: config.limit,
      remaining: 0,
      resetMs: config.windowMs,
    };
  }
}

export function getClientIp(request: Request): string {
  const trustedHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
  const ip = trustedHeader ? request.headers.get(trustedHeader)?.trim() : undefined;
  return ip && isIP(ip) ? ip : "unknown";
}

export function createRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil((Date.now() + result.resetMs) / 1000)),
    ...(result.retryAfterMs ? { "Retry-After": String(Math.ceil(result.retryAfterMs / 1000)) } : {}),
  };
}

export async function limitUserMutation(
  userId: string,
  bucket: string,
  limit: number,
  windowMs = 60_000,
): Promise<Response | null> {
  const result = await checkRateLimit({ key: `${bucket}:${userId}`, limit, windowMs });
  if (result.success) return null;
  return Response.json(
    { error: "Too many requests. Please wait a moment and try again." },
    { status: 429, headers: createRateLimitHeaders(result) },
  );
}
