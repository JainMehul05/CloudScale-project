import { afterAll, expect, it, vi } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@/lib/prisma";
import { encrypt, serializeEncrypted } from "@/lib/encryption";
import { getEvidence } from "@/lib/copilot/retrieval";
import { previousMessages, saveTurn } from "@/lib/copilot/history";
import { EvidenceScopeError } from "@/lib/copilot/redact";

const real = process.env.CLOUDSCALE_TEST_REAL === "1";
const { sent } = vi.hoisted(() => ({ sent: [] as string[] }));
vi.mock("@/lib/copilot/provider", async importOriginal => {
  const provider = await importOriginal<typeof import("@/lib/copilot/provider")>();
  return {
    ...provider,
    embeddingNamespace: process.env.CLOUDSCALE_TEST_REAL === "1" ? provider.embeddingNamespace : async () => "fixture@v1",
    async embedTexts(texts: string[], signal?: AbortSignal) {
      sent.push(...texts);
      if (process.env.CLOUDSCALE_TEST_REAL === "1") return provider.embedTexts(texts, signal);
      return texts.map(text => [/ECONNREFUSED/i.test(text) ? 1 : 0, /build/i.test(text) ? 1 : 0, 0.1]);
    },
  };
});

afterAll(async () => { await prisma.$disconnect(); });

it("scopes vector retrieval, deduplicates, reindexes and preserves a recoverable conversation", async () => {
  if (!/^cs-p8-db-[a-f0-9-]+$/.test(process.env.CLOUDSCALE_TEST_DATABASE || "") ||
      !/^postgresql:\/\/fixture:[a-f0-9]+@127\.0\.0\.1:\d+\/fixture$/.test(process.env.DATABASE_URL || "")) {
    throw new Error("Use the disposable database runner.");
  }
  async function createScope(port: number) {
    const user = await prisma.user.create({ data: { email: "user" + port + "@example.test" } });
    const project = await prisma.project.create({ data: {
      name: "app-" + port, port, githubRepo: "https://github.com/example/fixture", userId: user.id,
    } });
    const deployment = await prisma.deployment.create({ data: { projectId: project.id, status: "FAILED" } });
    return { user, project, deployment };
  }
  const a = await createScope(3001), b = await createScope(3002);
  const canary = "unpublished-private-fixture";
  await prisma.environmentVariable.create({ data: {
    projectId: a.project.id, key: "PRIVATE_SETTING", valueEncrypted: serializeEncrypted(await encrypt(canary)),
  } });
  const error = await prisma.deploymentLog.create({ data: {
    deploymentId: a.deployment.id, stage: "HEALTH_CHECK", message: "ECONNREFUSED 3107 startup failed " + canary,
  } });
  await prisma.deploymentLog.createMany({ data: [
    { deploymentId: b.deployment.id, stage: "FAILED", message: "other-tenant-only marker" },
    { deploymentId: a.deployment.id, stage: "CLONING", message: "Source checked out" },
    { deploymentId: a.deployment.id, stage: "FAILED", message: "expired-log-marker", timestamp: new Date(Date.now() - 31 * 86400000) },
  ] });
  await expect(getEvidence(b.user.id, a.deployment.id, "Inspect logs")).rejects.toBeInstanceOf(EvidenceScopeError);
  expect(sent).toHaveLength(0);
  const question = "Why ECONNREFUSED on 3107? " + canary;
  const search = () => getEvidence(a.user.id, a.deployment.id, question);
  const started = performance.now();
  const results = await search();
  const coldMs = Math.round(performance.now() - started);
  expect(results[0].kind).toBe("deployment");
  expect(results[1].text).toContain("3107");
  expect(results.some(item => item.kind === "runbook")).toBe(true);
  expect(sent.join(" ")).not.toMatch(/unpublished-private-fixture|other-tenant-only|expired-log-marker/);
  expect(JSON.stringify(results)).not.toContain(canary);
  const indexed = await prisma.$queryRaw<{ dimensions: number; model: string }[]>`
    SELECT DISTINCT dimensions, model FROM "CopilotEmbedding"`;
  expect(indexed.length).toBe(1);
  expect(indexed[0].dimensions).toBeGreaterThan(0);
  const before = sent.length;
  const warmStart = performance.now();
  await search();
  const warmMs = Math.round(performance.now() - warmStart);
  expect(sent.length - before).toBe(1);
  const metrics = { real, coldMs, warmMs, ...indexed[0], exactErrorRank: 2, candidateCount: before - 1 };
  if (process.env.CLOUDSCALE_PHASE8_EVIDENCE) {
    const output = process.env.CLOUDSCALE_PHASE8_EVIDENCE;
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, "retrieval-fixture.json"), JSON.stringify(metrics, null, 2));
  }
  await prisma.$executeRaw`UPDATE "CopilotEmbedding" SET model='fixture@obsolete', dimensions=2,
    embedding='[1,0]'::vector WHERE "logId"=${error.id}`;
  await search();
  expect(sent.length - before).toBe(3);
  await prisma.deploymentLog.update({ where: { id: error.id }, data: { message: "ECONNREFUSED 3108 changed" } });
  expect(JSON.stringify(await search())).toContain("3108 changed");
  await prisma.deploymentLog.delete({ where: { id: error.id } });
  expect(await prisma.$queryRaw`SELECT 1 FROM "CopilotEmbedding" WHERE "logId"=${error.id}`).toEqual([]);
  await prisma.$executeRaw`DELETE FROM "CopilotEmbedding"`;
  expect((await search()).some(item => item.kind === "runbook")).toBe(true);
  const thread = await saveTurn(a.user.id, a.deployment.id, undefined, "What happened?", {
    diagnosis: { summary: "Insufficient logs", certainty: "insufficient", findings: [], nextSteps: [], missing: ["Startup output"] },
    sources: [],
  });
  expect(await previousMessages(b.user.id, a.deployment.id, thread)).toBeNull();
  expect(await previousMessages(a.user.id, b.deployment.id, thread)).toBeNull();
  expect((await previousMessages(a.user.id, a.deployment.id, thread))?.messages).toHaveLength(2);
});
