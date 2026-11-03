/**
 * Dual test-runner API.
 *
 * The repo's suites run on the Node test runner (`node --import tsx --test`),
 * while a few phase Automated Checks invoke `vitest run <file>`. Re-exporting
 * `describe`/`it` from the runner that is actually active keeps both paths
 * executing the same assertions (vitest sets `VITEST`; node:test does not).
 */
type TestApi = {
  describe: (name: string, fn: () => unknown) => unknown;
  it: (name: string, fn: () => unknown) => unknown;
};

export const { describe, it }: TestApi = process.env.VITEST
  ? ((await import("vitest")) as unknown as TestApi)
  : ((await import("node:test")) as unknown as TestApi);
