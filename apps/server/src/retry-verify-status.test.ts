import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveTerminalPhaseStatus } from "@slopcontrol/artifacts";

/**
 * The dev-server store writer (`executeRetryVerify` / `executeRetryRootVerify`
 * in ./index.ts) calls
 * `updatePhaseStatus(phase.id, resolveTerminalPhaseStatus(result.stage))`.
 *
 * This test imports only the shared pure mapping — never ./index.ts, which
 * calls `app.listen(...)` at import time and holds module singletons — and pins
 * the store-side mapping for the retry paths.
 */
describe("retry verify phase-status mapping (server store writer)", () => {
  it("maps a green retryVerify (stage: interrupted) to interrupted", () => {
    // Intentional: a green verify proves the suite passes but does NOT merge or
    // complete the phase — retry_development is still required to merge and
    // stamp "complete". Coercing this to "complete" would claim an unmerged
    // phase is done; coercing to "developing" would erase the terminal state.
    const status = resolveTerminalPhaseStatus("interrupted");
    assert.equal(status, "interrupted");
    assert.notEqual(status, "developing");
    assert.notEqual(status, "complete");
  });

  it("maps blocked/failed retry stages to themselves", () => {
    assert.equal(resolveTerminalPhaseStatus("blocked"), "blocked");
    assert.equal(resolveTerminalPhaseStatus("failed"), "failed");
  });

  it("maps a completed retryRootVerify to complete", () => {
    assert.equal(resolveTerminalPhaseStatus("complete"), "complete");
  });

  it("maps non-terminal stages to developing", () => {
    assert.equal(resolveTerminalPhaseStatus("developing"), "developing");
    assert.equal(resolveTerminalPhaseStatus("researching"), "developing");
  });
});
