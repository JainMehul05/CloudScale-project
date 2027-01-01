import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dependencies = vi.hoisted(() => ({ auth: vi.fn(), limit: vi.fn(), deployment: vi.fn(), history: vi.fn(), subscribe: vi.fn() }));
vi.mock("@/lib/auth-session", () => ({ auth: dependencies.auth }));
vi.mock("@/lib/ratelimit", () => ({ limitUserMutation: dependencies.limit }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  deployment: { findUnique: dependencies.deployment }, deploymentLog: { findMany: dependencies.history },
} }));
vi.mock("@/lib/redis", () => ({ createRedisSubscriber: dependencies.subscribe }));

import { GET } from "./route";
import { resolveLogStreamMaxMs } from "@/lib/deployment-log";

const request = (query = "?view=history") => new NextRequest(`http://localhost/api/deployments/fixture/logs${query}`);
const context = { params: Promise.resolve({ id: "fixture" }) };

beforeEach(() => {
  vi.resetAllMocks();
  dependencies.auth.mockResolvedValue({ user: { id: "owner" } });
  dependencies.limit.mockResolvedValue(null);
  dependencies.deployment.mockResolvedValue({ id: "fixture", logs: "", project: { userId: "owner" } });
});

describe("saved deployment logs", () => {
  it("returns redacted owner-only history without opening Redis", async () => {
    dependencies.history.mockResolvedValue([{ id: "one", stage: "FAILED", message: "Token=example-secret" }]);
    const response = await GET(request(), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const result = await response.json();
    expect(result.logs[0]).toMatchObject({ id: "one", stage: "FAILED" });
    expect(result.logs[0].message).not.toContain("example-secret");
    expect(dependencies.history).toHaveBeenCalledWith(expect.objectContaining({ where: { deploymentId: "fixture" }, take: 250 }));
    expect(dependencies.subscribe).not.toHaveBeenCalled();
  });

  it("denies unauthorized and cross-tenant snapshots", async () => {
    dependencies.auth.mockResolvedValueOnce(null);
    expect((await GET(request(), context)).status).toBe(401);
    dependencies.deployment.mockResolvedValue({ id: "fixture", logs: "", project: { userId: "another-user" } });
    expect((await GET(request(), context)).status).toBe(403);
    expect(dependencies.history).not.toHaveBeenCalled();
  });

  it("rate limits history and SSE streams before querying DB or opening Redis", async () => {
    dependencies.limit.mockResolvedValueOnce(Response.json({ error: "Too many requests." }, { status: 429, headers: { "Retry-After": "60" } }));
    const historyRes = await GET(request("?view=history"), context);
    expect(historyRes.status).toBe(429);
    expect(dependencies.limit).toHaveBeenCalledWith("owner", "logs-history", 60);
    expect(dependencies.deployment).not.toHaveBeenCalled();
    expect(dependencies.subscribe).not.toHaveBeenCalled();

    dependencies.limit.mockResolvedValueOnce(Response.json({ error: "Too many requests." }, { status: 429, headers: { "Retry-After": "60" } }));
    const sseRes = await GET(request(""), context);
    expect(sseRes.status).toBe(429);
    expect(dependencies.limit).toHaveBeenCalledWith("owner", "logs-stream", 30);
    expect(dependencies.deployment).not.toHaveBeenCalled();
    expect(dependencies.subscribe).not.toHaveBeenCalled();
  });

  it("bounds SSE stream lifetime below Vercel's 300s limit on Vercel only", () => {
    expect(resolveLogStreamMaxMs({ NODE_ENV: "production", VERCEL: "1" })).toBe(240_000);
    expect(resolveLogStreamMaxMs({ NODE_ENV: "production" })).toBe(15 * 60_000);
  });
});
