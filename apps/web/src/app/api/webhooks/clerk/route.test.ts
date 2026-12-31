import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  verify: vi.fn(),
  process: vi.fn(),
}));

vi.mock("@clerk/nextjs/webhooks", () => ({ verifyWebhook: mocks.verify }));
vi.mock("@/lib/clerk-identity", () => ({ processClerkWebhookEvent: mocks.process }));

describe("POST /api/webhooks/clerk", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CLERK_WEBHOOK_SIGNING_SECRET = "whsec_test_fixture_secret";
  });

  it("returns 503 when signing secret is missing", async () => {
    delete process.env.CLERK_WEBHOOK_SIGNING_SECRET;
    const res = await POST(new Request("http://localhost/api/webhooks/clerk", { method: "POST" }));
    expect(res.status).toBe(503);
  });

  it("rejects missing svix-id and invalid signatures", async () => {
    expect((await POST(new Request("http://localhost/api/webhooks/clerk", { method: "POST" }))).status).toBe(400);

    mocks.verify.mockRejectedValueOnce(new Error("bad signature"));
    const res = await POST(
      new Request("http://localhost/api/webhooks/clerk", { method: "POST", body: "{}", headers: { "svix-id": "msg_1" } })
    );
    expect(res.status).toBe(400);
    expect(mocks.process).not.toHaveBeenCalled();
  });

  it("rejects oversized streamed bodies before verification", async () => {
    const res = await POST(new Request("http://localhost/api/webhooks/clerk", {
      method: "POST", headers: { "svix-id": "msg_large" }, body: new Uint8Array(1024 * 1024 + 1),
    }));
    expect(res.status).toBe(413);
    expect(mocks.verify).not.toHaveBeenCalled();
  });

  it("correlates a retryable database failure without logging private data", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      mocks.verify.mockResolvedValueOnce({ type: "user.updated", data: { id: "private" } });
      mocks.process.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("private", {
        code: "P2021", clientVersion: "test", meta: { table: "private" },
      }));
      const res = await POST(new Request("http://localhost/api/webhooks/clerk?private", {
        method: "POST", body: "{}", headers: { "svix-id": "private" },
      }));
      expect(res.status).toBe(500);
      const reference = res.headers.get("x-webhook-reference");
      expect(reference).toBeTruthy();
      expect(log).toHaveBeenCalledWith("Clerk webhook processing failed", {
        reference, failure: "P2021", event: "user.updated", databaseConfigured: expect.any(Boolean),
      });
      expect(JSON.stringify(log.mock.calls)).not.toContain("private");
      expect(await res.json()).toEqual({ error: "Unable to process webhook event." });
    } finally {
      log.mockRestore();
    }
  });

  it("processes verified webhook events cleanly", async () => {
    mocks.verify.mockResolvedValueOnce({ type: "user.updated", data: { id: "user_1" } });
    mocks.process.mockResolvedValueOnce({ ok: true, status: "processed" });
    const res = await POST(
      new Request("http://localhost/api/webhooks/clerk", { method: "POST", body: "{}", headers: { "svix-id": "msg_2" } })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, status: "processed" });
  });
});
