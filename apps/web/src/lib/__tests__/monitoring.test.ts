import { describe, expect, it, vi } from "vitest";
import { monitoringLogs, parseFilters } from "../monitoring";

const db = vi.hoisted(() => ({ deployment: { findFirst: vi.fn() }, deploymentLog: { findMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));

describe("tenant monitoring filters", () => {
  it("rejects unbounded time windows, oversized search and invalid cursors", () => {
    for (const query of ["range=90d", "range=__proto__", "cursor=nope", "level=critical", "q=" + "x".repeat(97)]) {
      expect(parseFilters(new URLSearchParams(query))).toBeNull();
    }
  });

  it("queries through the owner scope and denies cross-tenant deployment access", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    db.deployment.findFirst.mockResolvedValue(null);
    expect(await monitoringLogs("fixture-owner", parseFilters(new URLSearchParams({ deploymentId: id }))!)).toBeNull();
    expect(db.deployment.findFirst).toHaveBeenCalledWith({ where: { project: { userId: "fixture-owner" }, id }, select: { id: true } });
    expect(db.deploymentLog.findMany).not.toHaveBeenCalled();
  });

  it("searches sanitized data and caps database page size", async () => {
    db.deploymentLog.findMany.mockResolvedValue([
      { message: "token=hidden-project-fixture", stage: "FAILED", deployment: { project: { name: "Owned project" } } },
    ]);
    const result = await monitoringLogs("fixture-owner", parseFilters(new URLSearchParams({ q: "hidden-project-fixture" }))!);
    expect(result?.logs).toEqual([]);
    expect(db.deploymentLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 101, where: expect.objectContaining({ deployment: { project: { userId: "fixture-owner" } } }),
    }));
  });
});
