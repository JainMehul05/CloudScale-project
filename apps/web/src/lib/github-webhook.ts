import { createHmac, timingSafeEqual } from "node:crypto";
import { commitPattern, idPattern } from "../../../../packages/github.cjs";

export type GitHubEvent =
  | { kind: "push"; repositoryId: string; ref: string; sha: string }
  | { kind: "pull"; repositoryId: string; number: number }
  | { kind: "revoked"; repositoryIds: string[] | null };

export class WebhookError extends Error {
  constructor(readonly status: number) {
    super("Webhook request rejected");
  }
}

const maxBytes = 1024 * 1024;
const deliveryPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new WebhookError(400);
  return value as Record<string, unknown>;
}

function id(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || !idPattern.test(String(value))) {
    throw new WebhookError(400);
  }
  return String(value);
}

async function boundedBody(request: Request) {
  if (Number(request.headers.get("content-length")) > maxBytes) throw new WebhookError(413);
  const reader = request.body?.getReader();
  if (!reader) throw new WebhookError(400);
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(parts, bytes);
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new WebhookError(413);
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function readGitHubDelivery(request: Request, secret: string) {
  const signature = request.headers.get("x-hub-signature-256") || "";
  if (!/^sha256=[0-9a-f]{64}$/i.test(signature)) throw new WebhookError(401);
  const body = await boundedBody(request);
  const expected = createHmac("sha256", secret).update(body).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"))) throw new WebhookError(401);
  const deliveryId = request.headers.get("x-github-delivery") || "";
  if (!deliveryPattern.test(deliveryId)) throw new WebhookError(400);
  let payload: Record<string, unknown>;
  try {
    payload = object(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)));
  } catch {
    throw new WebhookError(400);
  }

  const name = request.headers.get("x-github-event");
  if (name === "ping") return null;
  if (!["push", "pull_request", "installation", "installation_repositories"].includes(name || "")) return null;
  const installationId = id(object(payload.installation).id);
  let event: GitHubEvent;
  switch (name) {
    case "push": {
      const { ref, after, deleted } = payload;
      if (typeof ref !== "string" || ref.length > 255 || typeof after !== "string" || !commitPattern.test(after)) {
        throw new WebhookError(400);
      }
      if (deleted === true || /^0+$/.test(after) || !ref.startsWith("refs/heads/")) return null;
      event = { kind: "push", ref, sha: after, repositoryId: id(object(payload.repository).id) };
      break;
    }
    case "pull_request": {
      if (!["opened", "synchronize", "reopened", "closed"].includes(String(payload.action))) return null;
      const number = Number(id(payload.number));
      if (number > 2147483647 || object(payload.pull_request).number !== number) throw new WebhookError(400);
      event = { kind: "pull", number, repositoryId: id(object(payload.repository).id) };
      break;
    }
    case "installation":
      if (payload.action !== "deleted" && payload.action !== "suspend") return null;
      event = { kind: "revoked", repositoryIds: null };
      break;
    default:
      if (payload.action !== "removed") return null;
      if (!Array.isArray(payload.repositories_removed)) throw new WebhookError(400);
      event = { kind: "revoked", repositoryIds: payload.repositories_removed.map((repo) => id(object(repo).id)) };
      break;
  }
  return { id: deliveryId.toLowerCase(), installationId, event };
}
