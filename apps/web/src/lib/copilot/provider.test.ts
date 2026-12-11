import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHAT_MODEL, EMBEDDING_MODEL, embedTexts, generateDiagnosis, getProviderHealth } from "./provider";

const digest = "a".repeat(64);
const tags = () => Response.json({ models: [
  { name: CHAT_MODEL, digest }, { name: EMBEDDING_MODEL, digest },
] });
const transport = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("CLOUDSCALE_COPILOT_ENABLED", "1");
  vi.stubEnv("CLOUDSCALE_OLLAMA_URL", "http://127.0.0.1:11434");
  vi.stubEnv("CLOUDSCALE_OLLAMA_TIMEOUT_MS", undefined);
  vi.stubGlobal("fetch", transport);
  transport.mockReset();
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("local model transport", () => {
  it("does not contact an unapproved destination or a disabled provider", async () => {
    vi.stubEnv("CLOUDSCALE_OLLAMA_URL", "http://127.0.0.1.example.test:11434");
    expect((await getProviderHealth()).reason).toBe("configuration");
    vi.stubEnv("CLOUDSCALE_COPILOT_ENABLED", "0");
    expect((await getProviderHealth()).reason).toBe("disabled");
    expect(transport).not.toHaveBeenCalled();
  });

  it("requires locally installed, non-remote tags before sending text", async () => {
    transport.mockResolvedValueOnce(Response.json({ models: [{ name: CHAT_MODEL, digest, remote_host: "remote" }] }));
    await expect(generateDiagnosis("fixture question")).rejects.toMatchObject({ code: "missing_model" });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("validates 384-dimensional local embedding responses and model timeout", async () => {
    transport.mockResolvedValueOnce(tags()).mockResolvedValueOnce(Response.json({ embeddings: [[1, 0]] }));
    await expect(embedTexts(["fixture"])).rejects.toMatchObject({ code: "invalid_response" });
    vi.stubEnv("CLOUDSCALE_OLLAMA_TIMEOUT_MS", "50");
    transport.mockResolvedValueOnce(tags()).mockImplementationOnce((_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })));
    await expect(generateDiagnosis("fixture")).rejects.toMatchObject({ code: "timeout" });
  });

  it("never sends a cancelled request", async () => {
    await expect(generateDiagnosis("fixture", AbortSignal.abort())).rejects.toMatchObject({ code: "cancelled" });
    expect(transport).not.toHaveBeenCalled();
  });
});
