import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "../test-api.js";
import {
  phaseStatusPath,
  readPhaseStatus,
  resolveTerminalPhaseStatus,
  writePhaseStatus,
} from "@slopcontrol/artifacts";

describe("resolveTerminalPhaseStatus", () => {
  it("maps every terminal run stage to itself", () => {
    assert.equal(resolveTerminalPhaseStatus("complete"), "complete");
    assert.equal(resolveTerminalPhaseStatus("blocked"), "blocked");
    assert.equal(resolveTerminalPhaseStatus("interrupted"), "interrupted");
    assert.equal(resolveTerminalPhaseStatus("failed"), "failed");
  });

  it("leaves developing and unrecognized stages at developing", () => {
    assert.equal(resolveTerminalPhaseStatus("developing"), "developing");
    // Non-terminal / in-flight stages never claim a terminal phase status.
    assert.equal(resolveTerminalPhaseStatus("researching"), "developing");
    assert.equal(resolveTerminalPhaseStatus("design_complete"), "developing");
    assert.equal(resolveTerminalPhaseStatus(undefined), "developing");
  });

  it("keeps a green retryVerify (interrupted) out of the complete/blocked/failed set", () => {
    // Intentional: a green retryVerify does not merge/complete the phase —
    // retry_development is still required to merge and stamp "complete".
    const green = resolveTerminalPhaseStatus("interrupted");
    assert.equal(green, "interrupted");
    assert.notEqual(green, "complete");
    assert.notEqual(green, "developing");
  });
});

describe("operator recovery stamp from interrupted", () => {
  it("re-stamps an interrupted phase to developing without routing it to complete", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-phase-recovery-"));
    try {
      const phaseId = "07-recovered";
      // A stranded phase is persisted as interrupted; resolution alone keeps it.
      writePhaseStatus(root, phaseId, resolveTerminalPhaseStatus("interrupted"));
      assert.equal(readPhaseStatus(root, phaseId), "interrupted");
      assert.notEqual(readPhaseStatus(root, phaseId), "complete");

      // The operator recovery verb (retry_development handler) explicitly
      // re-stamps developing — it never short-circuits to complete.
      writePhaseStatus(root, phaseId, "developing");
      assert.equal(readPhaseStatus(root, phaseId), "developing");
      assert.notEqual(readPhaseStatus(root, phaseId), "complete");

      // Only the subsequent develop loop's finishDevelop("complete") stamps it.
      writePhaseStatus(root, phaseId, resolveTerminalPhaseStatus("complete"));
      assert.equal(readPhaseStatus(root, phaseId), "complete");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("status.json round-trip (finishDevelop choke point mapping)", () => {
  it("persists the terminal stage instead of leaving status.json at developing", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-phase-status-"));
    try {
      const phaseId = "05-worktree-seam";
      const terminalStages = ["complete", "blocked", "interrupted"] as const;

      for (const stage of terminalStages) {
        writePhaseStatus(
          root,
          phaseId,
          resolveTerminalPhaseStatus(stage),
        );
        assert.equal(readPhaseStatus(root, phaseId), stage);
        assert.notEqual(readPhaseStatus(root, phaseId), "developing");
      }

      // A non-terminal stage is the only way status.json legitimately says
      // "developing" — terminal stages must never round-trip to it.
      writePhaseStatus(root, phaseId, resolveTerminalPhaseStatus("developing"));
      assert.equal(readPhaseStatus(root, phaseId), "developing");
      assert.ok(phaseStatusPath(root, phaseId).endsWith("status.json"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
