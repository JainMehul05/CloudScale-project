import { describe, expect, it } from "vitest";
import { assembleEvidence, diagnosisPrompt, validateAnswer } from "./diagnosis";
import { readCopilotJson, sameOrigin } from "./http";
import { redact } from "./redact";

const evidence = assembleEvidence([{ id: "log", title: "BUILDING", text: "npm ci exit 1", kind: "log" }]);
const output = { summary: "The build stopped", certainty: "supported", findings: [{ text: "npm ci exit 1", citation: "E1" }], nextSteps: [], missing: [] };

describe("Copilot trust boundaries", () => {
  it("resolves selected evidence and masks secrets in generated output", () => {
    const answer = validateAnswer({ ...output, summary: "A bearer secret-value appeared" }, evidence, redact);
    expect(answer.sources).toEqual(evidence);
    expect(answer.diagnosis.summary).not.toContain("secret-value");
  });

  it("rejects invented citations, injected action fields and model links", () => {
    for (const value of [
      { ...output, findings: [{ text: "Invented", citation: "E9" }] },
      { ...output, findings: [] },
      { ...output, action: "rollback" },
      { ...output, nextSteps: ["https://example.test"] },
    ]) expect(() => validateAnswer(value, evidence, redact)).toThrow();
  });

  it("limits UTF-8 context, omits unsafe links and never passes a destination into the prompt", () => {
    const items = Array.from({ length: 30 }, (_, i) => ({
      id: String(i), title: "①".repeat(96), text: "雪".repeat(3000), kind: "log", href: "https://invalid.example",
    }));
    const selected = assembleEvidence(items);
    expect(selected.length).toBeLessThanOrEqual(10);
    expect(selected.every(item => !item.href)).toBe(true);
    const prompt = diagnosisPrompt("雪".repeat(900), selected, Array(3).fill("雪".repeat(200)));
    expect(Buffer.byteLength(prompt)).toBeLessThan(12000);
  });

  it("rejects a cross-site request and bounds the actual request bytes", async () => {
    const request = new Request("http://localhost/api/copilot", { method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
      body: JSON.stringify({ q: "雪".repeat(900) }) });
    expect(sameOrigin(request)).toBe(false);
    await expect(readCopilotJson(request, 1024)).rejects.toThrow();
  });
});
