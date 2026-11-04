/**
 * Dual test-runner API.
 *
 * The repo's server suites run on the Node test runner (`node --import tsx
 * --test src/**\/*.test.ts`), while some phase Automated Checks invoke
 * `vitest run <file>`. Re-exporting `describe`/`it`/`after` from the runner
 * that is actually active keeps both paths executing the same assertions
 * (vitest sets `VITEST`; node:test does not).
 *
 * Assertions use `node:assert/strict`, which both runners report correctly.
 */
type TestFn = (name: string, fn: () => unknown) => unknown;
type HookFn = (fn: () => unknown) => unknown;

type TestApi = { describe: TestFn; it: TestFn; after: HookFn };

const vitest = process.env.VITEST
  ? await import("vitest")
  : undefined;
const nodeTest = vitest ? undefined : await import("node:test");

export const describe = (vitest?.describe ?? nodeTest?.describe) as TestFn;
export const it = (vitest?.it ?? nodeTest?.it) as TestFn;
// node:test exposes `after`; vitest's equivalent is `afterAll`.
export const after = (vitest?.afterAll ?? nodeTest?.after) as HookFn;
