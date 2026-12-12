import { describe, expect, it } from "vitest";
import { inferFailedStage, mergeLogs, normalizeLog } from "./deployment-log";

describe("deployment log evidence", () => {
  it("uses a recorded terminal diagnostic without treating unrecorded stages as failures", () => {
    expect(inferFailedStage([{ stage: "FAILED", message: "No failure location supplied" }])).toMatchObject({
      stage: undefined, message: "No failure location supplied",
    });
    const terminal = { stage: "FAILED", message: "Deployment failed: HEALTH_CHECK failed: process unavailable" };
    expect(inferFailedStage([
      { stage: "BUILDING", message: "BUILDING failed is plain stdout here" },
      terminal,
    ])).toMatchObject({ stage: "HEALTH_CHECK", entry: terminal });
  });

  it("deduplicates snapshot and reconnect entries by worker identity and caps retained rows", () => {
    const row = (id: string) => ({ id, message: id });
    expect(mergeLogs([row("a"), row("b")], [row("b"), row("c"), row("c")], 2)).toEqual([row("b"), row("c")]);
  });

  it("normalizes and bounds externally received event fields", () => {
    expect(normalizeLog({ stage: "BUILDING", message: "m".repeat(9000), id: 3 })?.message.length).toBe(8192);
    expect(normalizeLog({ stage: "FAILED", message: null })).toBeNull();
  });
});
