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
      new Request("http://localhost/api/webhooks/clerk", { method: "POST", headers: { "svix-id": "msg_1" } })
    );
    expect(res.status).toBe(400);
    expect(mocks.process).not.toHaveBeenCalled();
  });

  it("processes verified webhook events cleanly", async () => {
    mocks.verify.mockResolvedValueOnce({ type: "user.updated", data: { id: "user_1" } });
    mocks.process.mockResolvedValueOnce({ ok: true, status: "processed" });
    const res = await POST(
      new Request("http://localhost/api/webhooks/clerk", { method: "POST", headers: { "svix-id": "msg_2" } })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, status: "processed" });
  });
});
