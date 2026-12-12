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

  it("preserves the exact Docker parser observation independently of model uncertainty", () => {
    const evidence = assembleEvidence([{ id: "worker", title: "FAILED · 2026-12-11T18:58:52Z", kind: "log",
      text: "Job failed: BUILDING failed: (HTTP code 400) unexpected - dockerfile parse error on line 2: unknown instruction: INVALID_FIXTURE_INSTRUCTION \nBuild logs:" }]);
    const uncertain = { summary: "The intended replacement is unknown", certainty: "insufficient", findings: [],
      nextSteps: [], missing: ["Surrounding Dockerfile"] };
    const answer = validateAnswer(uncertain, evidence, redact);
    expect(answer.confirmedDockerError).toEqual({ line: 2, instruction: "INVALID_FIXTURE_INSTRUCTION", citation: "E1" });
    expect(answer.diagnosis.certainty).toBe("insufficient");
    expect(answer.sources).toEqual(evidence);
    expect(validateAnswer(uncertain, [{ ...evidence[0], title: "RUNNING" }], redact).confirmedDockerError).toBeUndefined();
    expect(validateAnswer(uncertain, [{ ...evidence[0], kind: "runbook" }], redact).confirmedDockerError).toBeUndefined();
    expect(() => validateAnswer({ ...uncertain, confirmedDockerError: answer.confirmedDockerError }, evidence, redact)).toThrow();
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
