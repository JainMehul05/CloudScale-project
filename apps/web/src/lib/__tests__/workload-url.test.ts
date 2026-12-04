import { describe, expect, it } from "vitest";
import { workloadUrl } from "../workload-url";

describe("workload URLs", () => {
  const id = "4f767a12-3212-4311-9345-920834c8e050";
  it("hides previously persisted URLs for stopped workloads", () => {
    expect(workloadUrl({ id, liveUrl: "http://localhost:49152", status: "STOPPED" })).toBeNull();
  });
  it("gives legacy localhost deployments a separate browser hostname", () => {
    expect(workloadUrl({ id, liveUrl: "http://localhost:49152" })).toBe(
      `http://${id}.localhost:49152`,
    );
  });
  it("preserves already isolated URLs and unpublished deployments", () => {
    const liveUrl = `http://${id}.localhost:49152`;
    expect(workloadUrl({ id, liveUrl })).toBe(liveUrl);
    expect(workloadUrl({ id, liveUrl: null })).toBeNull();
  });
});
