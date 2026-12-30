import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { PATCH } from "./route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  projectFind: vi.fn(),
  envFind: vi.fn(),
  envUpdate: vi.fn(),
  encrypt: vi.fn(),
}));

vi.mock("@/lib/auth-session", () => ({ auth: mocks.auth }));
vi.mock("@/lib/ratelimit", () => ({ limitUserMutation: async () => null }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { findUnique: mocks.projectFind },
    environmentVariable: { findUnique: mocks.envFind, update: mocks.envUpdate },
  },
}));
vi.mock("@/lib/encryption", () => ({
  encrypt: mocks.encrypt,
  serializeEncrypted: () => "enc",
}));

const context = { params: Promise.resolve({ id: "proj-1", envId: "env-1" }) };
const req = (body: string) =>
  new NextRequest("http://localhost/api/projects/proj-1/env/env-1", { method: "PATCH", body });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "owner" } });
  mocks.projectFind.mockResolvedValue({ id: "proj-1", userId: "owner" });
  mocks.envFind.mockResolvedValue({ id: "env-1", projectId: "proj-1", key: "API_MODE", environment: "PRODUCTION" });
  mocks.encrypt.mockResolvedValue({});
  mocks.envUpdate.mockResolvedValue({ id: "env-1", key: "API_MODE", environment: "PRODUCTION" });
});

it.each([
  "{bad-json",
  "null",
  "[]",
  '{"key":123}',
  '{"key":""}',
  JSON.stringify({ key: "A".repeat(101) }),
  '{"value":42}',
  '{"value":""}',
  JSON.stringify({ value: "x".repeat(5001) }),
  "{}",
])("rejects invalid PATCH body %s with 400", async (body) => {
  const res = await PATCH(req(body), context);
  expect(res.status).toBe(400);
  expect(mocks.envUpdate).not.toHaveBeenCalled();
});

it("updates a valid value and returns environment field", async () => {
  const res = await PATCH(req('{"value":"staging"}'), context);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ id: "env-1", key: "API_MODE", environment: "PRODUCTION" });
  expect(mocks.encrypt).toHaveBeenCalledWith("staging");
});
