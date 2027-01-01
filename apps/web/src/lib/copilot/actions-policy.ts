import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export type ActionKind = "redeploy" | "rollback";
export const isActionKind = (value: unknown): value is ActionKind => value === "redeploy" || value === "rollback";
export const isResourceId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

export class ActionError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function describeAction(action: ActionKind) {
  return {
    label: action === "rollback" ? "Rebuild a previous production revision" : "Rebuild this production revision",
    consequence: "Build a new GitHub production workload at the displayed commit using the source deployment’s build settings and the current production environment variables. Once healthy, it replaces the running GitHub production workload. Database contents and external services keep their current state.",
  };
}

export function actionFingerprint(parts: unknown[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

type BoundProposal = {
  id: string; userId: string; projectId: string; deploymentId: string; sourceDeploymentId: string;
  action: string; revision: string; fingerprint: string; expiresAt: Date;
};

export function confirmationToken(p: BoundProposal): string {
  const dedicated = process.env.CLOUDSCALE_ACTION_SIGNING_SECRET;
  const key = dedicated || process.env.NEXTAUTH_SECRET;
  // The legacy fallback still requires a real signing secret. The documented
  // example and common placeholders are public, even when they are long.
  if (!key || key.trim().length < 32 || /^(?:your[-_ ]|change[-_ ]?(?:me|this)|replace[-_ ]?(?:me|this)|example[-_ ]|placeholder)/i.test(key.trim())) {
    throw new ActionError(503, "Action approvals are unavailable.");
  }
  return createHmac("sha256", key).update(JSON.stringify([
    "cloudscale/copilot/action/v1", p.id, p.userId, p.projectId, p.deploymentId,
    p.sourceDeploymentId, p.action, p.revision, p.fingerprint, p.expiresAt.getTime(),
  ])).digest("hex");
}

export function assertConfirmation(p: BoundProposal & { state: string }, token: string, now = new Date()) {
  if (!/^[a-f0-9]{64}$/.test(token) ||
      !timingSafeEqual(Buffer.from(token, "hex"), Buffer.from(confirmationToken(p), "hex"))) {
    throw new ActionError(403, "Confirmation does not match this proposal.");
  }
  if (p.state !== "PENDING") throw new ActionError(409, "This proposal has already been decided.");
  if (p.expiresAt <= now) throw new ActionError(410, "This proposal has expired.");
}
