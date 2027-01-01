import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actionFingerprint, assertConfirmation, confirmationToken, isActionKind } from "./actions-policy";
import { POST as propose } from "@/app/api/copilot/actions/route";
import { POST as decide } from "@/app/api/copilot/actions/[id]/route";

const mock = vi.hoisted(() => ({
  auth: vi.fn(), checkRateLimit: vi.fn(), proposeAction: vi.fn(), decideAction: vi.fn(),
}));
vi.mock("@/lib/auth-session", () => ({ auth: mock.auth }));
vi.mock("@/lib/ratelimit", () => ({ checkRateLimit: mock.checkRateLimit }));
vi.mock("./actions", () => ({ proposeAction: mock.proposeAction, decideAction: mock.decideAction }));

const now = new Date("2026-12-06T10:00:00Z");
const proposal = {
  id: randomUUID(), userId: randomUUID(), projectId: randomUUID(), deploymentId: randomUUID(),
  sourceDeploymentId: randomUUID(), action: "rollback", revision: "a".repeat(40),
  fingerprint: actionFingerprint(["RUNNING", "v1"]), state: "PENDING", expiresAt: new Date(now.getTime() + 300000),
};
const context = { params: Promise.resolve({ id: proposal.id }) };
const selection = {
  deploymentId: proposal.deploymentId, sourceDeploymentId: proposal.sourceDeploymentId, action: proposal.action,
};
function request(body: unknown, origin = "http://localhost:3000") {
  return new Request("http://localhost:3000/api/copilot/actions", {
    method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.stubEnv("CLOUDSCALE_ACTION_SIGNING_SECRET", "");
  vi.stubEnv("NEXTAUTH_SECRET", randomUUID());
  vi.stubEnv("CLOUDSCALE_COPILOT_ENABLED", "1");
  mock.auth.mockResolvedValue({ user: { id: proposal.userId } });
  mock.checkRateLimit.mockResolvedValue({ success: true });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("Bound approvals", () => {
  it("uses an independent action key when configured", () => {
    vi.stubEnv("CLOUDSCALE_ACTION_SIGNING_SECRET", randomUUID());
    const token = confirmationToken(proposal);
    vi.stubEnv("NEXTAUTH_SECRET", "");
    expect(() => assertConfirmation(proposal, token, now)).not.toThrow();
    vi.stubEnv("CLOUDSCALE_ACTION_SIGNING_SECRET", randomUUID());
    expect(() => assertConfirmation(proposal, token, now)).toThrow(/does not match/);
  });

  it("rejects weak or public template approval keys in both configuration paths", () => {
    vi.stubEnv("CLOUDSCALE_ACTION_SIGNING_SECRET", "");
    for (const value of ["short", "your-secret-template-" + "x".repeat(48)]) {
      vi.stubEnv("NEXTAUTH_SECRET", value);
      expect(() => confirmationToken(proposal)).toThrow(/unavailable/);
    }
    vi.stubEnv("NEXTAUTH_SECRET", randomUUID());
    vi.stubEnv("CLOUDSCALE_ACTION_SIGNING_SECRET", "replace-me-" + "x".repeat(48));
    expect(() => confirmationToken(proposal)).toThrow(/unavailable/);
  });
  it("binds every operation parameter to the exact saved proposal", () => {
    const token = confirmationToken(proposal);
    expect(() => assertConfirmation(proposal, token, now)).not.toThrow();
    for (const field of ["id", "userId", "projectId", "deploymentId", "sourceDeploymentId", "action", "revision", "fingerprint"]) {
      expect(() => assertConfirmation({ ...proposal, [field]: randomUUID() }, token, now)).toThrow(/does not match/);
    }
    expect(() => assertConfirmation({ ...proposal, expiresAt: now }, token, now)).toThrow(/does not match/);
    vi.stubEnv("NEXTAUTH_SECRET", randomUUID());
    expect(() => assertConfirmation(proposal, token, now)).toThrow(/does not match/);
  });
  it("rejects replay, expiry at the boundary and malformed tokens", () => {
    const token = confirmationToken(proposal);
    for (const state of ["APPROVED", "REJECTED"]) {
      expect(() => assertConfirmation({ ...proposal, state }, token, now)).toThrow(/already been decided/);
    }
    expect(() => assertConfirmation(proposal, token, proposal.expiresAt)).toThrow(/expired/);
    expect(() => assertConfirmation(proposal, "a", now)).toThrow(/does not match/);
  });
  it("only permits immutable source rebuilds and requires a signing secret", () => {
    expect(["rollback", "redeploy", "restart", "delete", null].filter(isActionKind)).toEqual(["rollback", "redeploy"]);
    vi.stubEnv("CLOUDSCALE_ACTION_SIGNING_SECRET", "too-short");
    expect(() => confirmationToken(proposal)).toThrow(/unavailable/);
    vi.stubEnv("CLOUDSCALE_ACTION_SIGNING_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "");
    expect(() => confirmationToken(proposal)).toThrow(/unavailable/);
  });
});

describe("Action HTTP boundary", () => {
  it("rejects guest, disabled, cross-origin and rate-limited requests before execution", async () => {
    mock.auth.mockResolvedValueOnce(null);
    expect((await decide(request({}), context)).status).toBe(401);
    vi.stubEnv("CLOUDSCALE_COPILOT_ENABLED", "0");
    expect((await decide(request({}), context)).status).toBe(503);
    vi.stubEnv("CLOUDSCALE_COPILOT_ENABLED", "1");
    expect((await decide(request({}, "https://other.example.test"), context)).status).toBe(403);
    mock.checkRateLimit.mockResolvedValueOnce({ success: false });
    expect((await decide(request({}), context)).status).toBe(429);
    expect(mock.decideAction).not.toHaveBeenCalled();
  });
  it("rejects model-owned targets and oversized requests", async () => {
    for (const body of [
      { ...selection, action: "delete" }, { ...selection, revision: "a".repeat(40) },
      { ...selection, deploymentId: "x".repeat(2048) }, { ...selection, sourceDeploymentId: [] },
    ]) expect((await propose(request(body))).status).toBe(400);
    expect(mock.proposeAction).not.toHaveBeenCalled();
    mock.proposeAction.mockResolvedValue({ id: proposal.id });
    expect((await propose(request(selection))).status).toBe(201);
    expect(mock.proposeAction).toHaveBeenCalledWith(proposal.userId, selection);
  });
  it("accepts only the decision and confirmation token and never echoes internal errors", async () => {
    const body = { decision: "approve", confirmationToken: confirmationToken(proposal) };
    for (const invalid of [{ ...body, deploymentId: proposal.deploymentId }, { ...body, decision: "yes" }, { decision: "approve" }]) {
      expect((await decide(request(invalid), context)).status).toBe(400);
    }
    expect(mock.decideAction).not.toHaveBeenCalled();
    mock.decideAction.mockRejectedValueOnce(new Error("fixture database credentials"));
    const response = await decide(request(body), context);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("fixture database credentials");
    expect(mock.decideAction).toHaveBeenCalledWith(proposal.userId, proposal.id, "approve", body.confirmationToken);
  });
});
