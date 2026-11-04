import { defineConfig } from "vitest/config";

/**
 * Package suites are authored against `node:test` (`pnpm test` runs
 * `node --import tsx --test`), while individual suites are also driven through
 * vitest. Aliasing the test module to vitest lets one suite run under both
 * runners without duplicating its body.
 */
export default defineConfig({
  resolve: {
    alias: [{ find: /^node:test$/, replacement: "vitest" }],
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
