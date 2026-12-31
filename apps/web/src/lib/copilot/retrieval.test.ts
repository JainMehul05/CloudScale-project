import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  executeRaw: vi.fn(),
  readCandidates: vi.fn(),
  embeddingNamespace: vi.fn(),
  embedTexts: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
    $executeRaw: mocks.executeRaw,
  },
}));
vi.mock("./evidence", () => ({
  readCandidates: mocks.readCandidates,
}));
vi.mock("./provider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./provider")>();
  return {
    ...actual,
    embeddingNamespace: mocks.embeddingNamespace,
    embedTexts: mocks.embedTexts,
  };
});

import { ProviderError } from "./provider";
import { getEvidence } from "./retrieval";

describe("schema-aware Copilot vector retrieval", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.readCandidates.mockResolvedValue([
      {
        id: "E1",
        sourceKey: "state:dep-1",
        kind: "deployment",
        deploymentId: "dep-1",
        logId: null,
        title: "Deployment state",
        text: "FAILED",
      },
    ]);
    mocks.embeddingNamespace.mockResolvedValue("all-minilm:22m@fixture");
    mocks.embedTexts.mockResolvedValue([[0.1, 0.2, 0.3]]);
  });

  it("checks CopilotEmbedding via search_path and resolves vector extension from pg_extension", async () => {
    mocks.queryRaw
      .mockResolvedValueOnce([{ ready: true }])
      .mockResolvedValueOnce([{ schema: "extensions" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ sourceKey: "state:dep-1", similarity: 0.9 }]);
    mocks.executeRaw.mockResolvedValue(1);

    const results = await getEvidence("user-1", "dep-1", "why failed?", undefined, (s) => s);

    expect(results).toHaveLength(1);
    const readyQuery = mocks.queryRaw.mock.calls[0][0].join("");
    expect(readyQuery).toContain(`to_regclass('"CopilotEmbedding"')`);
    expect(readyQuery).not.toContain(`public."CopilotEmbedding"`);
    const searchArgs = mocks.queryRaw.mock.calls[3];
    const searchSerialized = JSON.stringify(searchArgs.slice(1));
    expect(searchSerialized).toContain(`OPERATOR(\\"extensions\\".<=>)`);
    expect(searchSerialized).toContain(`\\"extensions\\".vector`);
    const insertSerialized = JSON.stringify(mocks.executeRaw.mock.calls[0].slice(1));
    expect(insertSerialized).toContain(`\\"extensions\\".vector`);
  });

  it("fails closed when the vector extension schema is missing or invalid", async () => {
    mocks.queryRaw
      .mockResolvedValueOnce([{ ready: true }])
      .mockResolvedValueOnce([{ schema: 'bad"; DROP TABLE "User"; --' }]);

    await expect(
      getEvidence("user-1", "dep-1", "why failed?", undefined, (s) => s)
    ).rejects.toMatchObject({ name: "ProviderError", code: "unavailable" } satisfies Partial<ProviderError>);

    mocks.queryRaw.mockReset();
    mocks.queryRaw
      .mockResolvedValueOnce([{ ready: true }])
      .mockResolvedValueOnce([]);

    await expect(
      getEvidence("user-1", "dep-1", "why failed?", undefined, (s) => s)
    ).rejects.toMatchObject({ name: "ProviderError", code: "unavailable" } satisfies Partial<ProviderError>);
  });

  it("falls back to non-vector ranking when CopilotEmbedding is absent", async () => {
    mocks.queryRaw.mockResolvedValueOnce([{ ready: false }]);

    const results = await getEvidence("user-1", "dep-1", "why failed?", undefined, (s) => s);

    expect(results).toHaveLength(1);
    expect(mocks.embedTexts).not.toHaveBeenCalled();
  });
});
