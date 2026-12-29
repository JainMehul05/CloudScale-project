import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  projectCount: vi.fn(),
  deploymentCount: vi.fn(),
}));

vi.mock("@/lib/auth-session", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: { count: mocks.projectCount },
    deployment: { count: mocks.deploymentCount },
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: "owner" } });
  mocks.projectCount.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
  mocks.deploymentCount
    .mockResolvedValueOnce(1) // running
    .mockResolvedValueOnce(1) // successful (excludes FAILED/retired)
    .mockResolvedValueOnce(3) // failed
    .mockResolvedValueOnce(4); // total
});

it("excludes failed and retired deployments from successfulDeployments and successRate", async () => {
  const response = await GET();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    totalProjects: 2,
    activeProjects: 1,
    runningDeployments: 1,
    totalDeployments: 4,
    successfulDeployments: 1,
    failedDeployments: 3,
    successRate: 25,
  });
  expect(mocks.deploymentCount).toHaveBeenNthCalledWith(2, {
    where: {
      project: { userId: "owner" },
      status: { in: ["RUNNING", "STOPPED"] },
      failedAt: null,
      retirementReason: null,
    },
  });
  expect(mocks.deploymentCount).toHaveBeenNthCalledWith(1, {
    where: { project: { userId: "owner" }, status: "RUNNING", retirementReason: null },
  });
});
