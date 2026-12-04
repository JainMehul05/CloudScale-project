import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseGitHubSettings } from "@/lib/github-settings";
import { readGitHubDelivery } from "@/lib/github-webhook";

const secret = "local GitHub test fixture signing key";
const sha = "a".repeat(40);
const payload = { installation: { id: 12 }, repository: { id: 34 }, ref: "refs/heads/main", after: sha };

function request(event: string, data: string, signed = data) {
  const hmac = createHmac("sha256", secret).update(signed).digest("hex");
  return new Request("http://localhost/api/github/webhook", {
    method: "POST", body: data, headers: {
      "x-github-event": event,
      "x-github-delivery": "11111111-2222-3333-4444-555555555555",
      "x-hub-signature-256": `sha256=${hmac}`,
    },
  });
}

describe("GitHub webhook", () => {
  it("preserves the signed commit and repository identity", async () => {
    const raw = JSON.stringify(payload, null, 2);
    await expect(readGitHubDelivery(request("push", raw), secret)).resolves.toMatchObject({
      installationId: "12", event: { kind: "push", sha, repositoryId: "34", ref: "refs/heads/main" },
    });
  });

  it("rejects missing signatures and signatures for different bytes", async () => {
    const raw = JSON.stringify(payload);
    const missing = request("push", raw);
    missing.headers.delete("x-hub-signature-256");
    await expect(readGitHubDelivery(missing, secret)).rejects.toMatchObject({ status: 401 });
    await expect(readGitHubDelivery(request("push", raw, raw + " "), secret)).rejects.toMatchObject({ status: 401 });
  });

  it("rejects invalid payloads and oversized bodies", async () => {
    const malformed = request("push", JSON.stringify({ ...payload, after: "not a commit" }));
    await expect(readGitHubDelivery(malformed, secret)).rejects.toMatchObject({ status: 400 });
    await expect(readGitHubDelivery(request("push", " ".repeat(1024 * 1024 + 1)), secret))
      .rejects.toMatchObject({ status: 413 });
  });

  it("ignores tag and branch-deletion events", async () => {
    for (const data of [{ ...payload, ref: "refs/tags/v1" }, { ...payload, deleted: true }]) {
      await expect(readGitHubDelivery(request("push", JSON.stringify(data)), secret)).resolves.toBeNull();
    }
  });

  it("accepts closed PRs and repository revocations without retaining arbitrary payload data", async () => {
    const close = JSON.stringify({ ...payload, action: "closed", number: 7, pull_request: { number: 7 } });
    const revoked = JSON.stringify({ ...payload, action: "removed", repositories_removed: [{ id: 34 }] });
    await expect(readGitHubDelivery(request("pull_request", close), secret)).resolves.toMatchObject({
      event: { kind: "pull", number: 7, repositoryId: "34" },
    });
    await expect(readGitHubDelivery(request("installation_repositories", revoked), secret)).resolves.toMatchObject({
      event: { kind: "revoked", repositoryIds: ["34"] },
    });
  });
});

describe("GitHub deployment settings", () => {
  const baseline = { productionBranch: "release/main", autoDeploy: true, previews: false };
  it("defaults to the existing deployment limits", () => {
    expect(parseGitHubSettings(baseline)).toMatchObject({ settings: { port: 3000, memoryMb: 512, cpuPercent: 50 } });
  });
  it("rejects traversal, invalid refs and out-of-range resources", () => {
    for (const invalid of [{ context: "../other" }, { dockerfile: "C:/Dockerfile" }, {
      productionBranch: "foo/.bar", healthPath: "//example.test", port: 80,
    }, { memoryMb: 1024 }, { cpuPercent: 95 }]) {
      expect(parseGitHubSettings({ ...baseline, ...invalid })).toBeNull();
    }
  });
});
