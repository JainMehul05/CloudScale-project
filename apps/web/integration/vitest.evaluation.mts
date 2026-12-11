import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  test: { include: ["integration/phase8-evaluation.test.ts"] },
  resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
});
