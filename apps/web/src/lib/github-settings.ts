function relativePath(value: unknown, allowRoot = false): value is string {
  if (allowRoot && value === ".") return true;
  return typeof value === "string" && value.length <= 240 && value.split("/").every((part) =>
    /^[\w.-]+$/.test(part) && part !== "." && part !== "..");
}

export function parseGitHubSettings(input: unknown) {
  const data = input as Record<string, unknown> | null;
  if (!data) return null;
  const {
    productionBranch, autoDeploy, previews, dockerfile = "Dockerfile", context = ".",
    port = 3000, healthPath = "/health", memoryMb = 512, cpuPercent = 50,
  } = data;
  if (typeof productionBranch !== "string" || productionBranch.length > 240 ||
      !/^[a-z\d_][a-z\d_./-]*$/i.test(productionBranch) ||
      productionBranch.includes("..") || productionBranch.split("/").some(part =>
        !part || part.startsWith(".") || part.endsWith(".") || part.endsWith(".lock"))) return null;
  if (typeof autoDeploy !== "boolean" || typeof previews !== "boolean") return null;
  if (!relativePath(dockerfile) || !relativePath(context, true)) return null;
  if (typeof healthPath !== "string" || !/^\/(?:[\w-]+\/)*[\w-]*$/.test(healthPath) || healthPath.length > 120) return null;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1024 || port > 65535) return null;
  if (typeof memoryMb !== "number" || !Number.isInteger(memoryMb) || memoryMb < 64 || memoryMb > 512) return null;
  if (typeof cpuPercent !== "number" || !Number.isInteger(cpuPercent) || cpuPercent < 10 || cpuPercent > 50) return null;
  return { productionBranch, autoDeploy, previews, settings: { dockerfile, context, port, healthPath, memoryMb, cpuPercent } };
}
