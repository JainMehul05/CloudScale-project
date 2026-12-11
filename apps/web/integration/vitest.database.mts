import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  test: {
    include: ["integration/phase8-database.test.ts"],
    testTimeout: 180_000,
    env: { ENV_ENCRYPTION_KEY: "fixture-only-phase-eight-encryption-key" },
  },
  resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
});
