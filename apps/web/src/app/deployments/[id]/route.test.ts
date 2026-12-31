import { gzipSync } from "node:zlib";
import { createServer } from "node:http";
import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/auth-session", () => ({ auth: async () => ({ user: { id: "owner" } }) }));
vi.mock("@/lib/prisma", () => ({ prisma: { deployment: { findUnique } } }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("streams decoded workload content and removes upstream credential headers", async () => {
  vi.stubEnv("CLOUDSCALE_WORKLOAD_NETWORK", "");
  vi.stubEnv("CLOUDSCALE_WORKLOAD_PROXY_HOST", "127.0.0.1");
  const body = gzipSync("workload response");
  const workload = createServer((request, response) => {
    response.writeHead(200, {
      "x-fixture-url": request.url,
      "content-encoding": "gzip",
      "content-length": body.length,
      "set-cookie": "workload=test",
      "x-fixture-received-credentials": String(Boolean(
        request.headers.cookie || request.headers.authorization ||
        request.headers["x-vercel-protection-bypass"] || request.headers["x-vercel-set-bypass-cookie"] ||
        request.headers["x-vercel-oidc-token"]
      )),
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
    const request = new NextRequest("http://localhost/deployments/fixture?view=logs&X-Vercel-Protection-Bypass=fixture&x-vercel-set-bypass-cookie=true", {
      headers: {
        cookie: "session=test", authorization: "Bearer fixture",
        "X-Vercel-Protection-Bypass": "fixture",
        "x-vercel-set-bypass-cookie": "true",
        "x-vercel-oidc-token": "fixture",
      },
    });
    const response = await GET(request, { params: Promise.resolve({ id: "fixture" }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("content-length")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("x-fixture-received-credentials")).toBe("false");
    expect(response.headers.get("x-fixture-url")).toBe("/?view=logs");
    expect(await response.text()).toBe("workload response");
  } finally {
    workload.closeAllConnections();
    await new Promise<void>((resolve, reject) => {
      workload.close(error => error ? reject(error) : resolve());
    });
  }
});

function upload(body: ReadableStream<Uint8Array>, headers: HeadersInit = {}) {
  findUnique.mockResolvedValue({
    id: "fixture", status: "RUNNING", liveUrl: "http://fixture.localhost:3000",
    project: { userId: "owner" },
  });
  const request = new NextRequest("http://localhost/deployments/fixture", {
    method: "POST", body, headers,
  });
  return POST(request, { params: Promise.resolve({ id: "fixture" }) });
}

const limit = 10 * 1024 * 1024;

it("rejects an excessive declared length without reading the stream", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const cancel = vi.fn();
  const pull = vi.fn();
  const stream = new ReadableStream<Uint8Array>({ cancel, pull }, { highWaterMark: 0 });
  const result = await upload(stream, { "content-length": String(limit + 1) });
  expect(result.status).toBe(413);
  expect(pull).not.toHaveBeenCalled();
  expect(cancel).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
});

it.each([undefined, "1"])("cancels oversized uploads with content-length %s before forwarding", async length => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(limit));
      controller.enqueue(new Uint8Array(1));
      controller.enqueue(new Uint8Array(1));
      controller.close();
    },
    cancel,
  });
  const result = await upload(stream, length ? { "content-length": length } : {});
  expect(result.status).toBe(413);
  expect(cancel).toHaveBeenCalledOnce();
  expect(fetch).not.toHaveBeenCalled();
});

it("forwards the exact limit intact without stale transfer framing", async () => {
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const bytes = new Uint8Array(await new Response(init.body).arrayBuffer());
    expect(bytes.length).toBe(limit);
    expect(bytes[limit - 1]).toBe(255);
    expect(new Headers(init.headers).has("transfer-encoding")).toBe(false);
    return new Response("ok");
  });
  vi.stubGlobal("fetch", fetch);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(limit - 1));
      controller.enqueue(Uint8Array.of(255));
      controller.close();
    },
  });
  const result = await upload(stream, { "transfer-encoding": "chunked" });
  expect(result.status).toBe(200);
  expect(fetch).toHaveBeenCalledOnce();
});
