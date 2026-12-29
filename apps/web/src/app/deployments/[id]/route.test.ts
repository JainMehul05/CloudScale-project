import { gzipSync } from "node:zlib";
import { createServer } from "node:http";
import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/auth-session", () => ({ auth: async () => ({ user: { id: "owner" } }) }));
vi.mock("@/lib/prisma", () => ({ prisma: { deployment: { findUnique } } }));

afterEach(() => vi.unstubAllEnvs());

it("streams decoded workload content and removes upstream credential headers", async () => {
  vi.stubEnv("CLOUDSCALE_WORKLOAD_NETWORK", "");
  vi.stubEnv("CLOUDSCALE_WORKLOAD_PROXY_HOST", "127.0.0.1");
  const body = gzipSync("workload response");
  const workload = createServer((request, response) => {
    response.writeHead(200, {
      "content-encoding": "gzip",
      "content-length": body.length,
      "set-cookie": "workload=test",
      "x-fixture-received-credentials": String(Boolean(request.headers.cookie || request.headers.authorization)),
    });
    response.end(body);
  });
  await new Promise<void>((resolve, reject) => {
    workload.once("error", reject);
    workload.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = workload.address();
    if (!address || typeof address === "string") throw new Error("Fixture address unavailable");
    findUnique.mockResolvedValue({
      id: "fixture",
      status: "RUNNING",
      liveUrl: `http://fixture.localhost:${address.port}`,
      project: { userId: "owner" },
    });
    const request = new NextRequest("http://localhost/deployments/fixture", {
      headers: { cookie: "session=test", authorization: "Bearer fixture" },
    });
    const response = await GET(request, { params: Promise.resolve({ id: "fixture" }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("content-length")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("x-fixture-received-credentials")).toBe("false");
    expect(await response.text()).toBe("workload response");
  } finally {
    workload.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      workload.close(error => error ? reject(error) : resolve());
    });
  }
});
