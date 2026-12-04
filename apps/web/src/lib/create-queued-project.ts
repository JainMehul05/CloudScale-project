import { prisma } from "./prisma";

export async function createQueuedProject(data: { name: string; githubRepo: string; branch: string; userId: string }) {
  const first = 3001;
  const count = 900;
  const used = await prisma.project.findMany({ select: { port: true } });
  const occupied = new Set(used.map(project => project.port));
  const start = Math.floor(Math.random() * count);
  for (let offset = 0; offset < count; offset++) {
    const port = first + (start + offset) % count;
    if (occupied.has(port)) continue;
    try {
      return await prisma.project.create({
        data: { ...data, port, deployments: { create: { status: "QUEUED" } } },
        include: { deployments: true },
      });
    } catch (error) {
      const conflict = error as { code?: string; meta?: { target?: string[] } };
      if (conflict.code !== "P2002" || !conflict.meta?.target?.includes("port")) throw error;
      // A concurrent project claimed this port after the initial query.
    }
  }
  throw new Error("No project ports are available.");
}
