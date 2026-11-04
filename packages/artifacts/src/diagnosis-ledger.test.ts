import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { mergePlanningIssueLedger, normalizeGap } from "./diagnosis.js";
import {
  decideDraftRetryGate,
  DRAFT_RETRY_FINGERPRINT_LIMIT,
  draftIssuesFingerprint,
  readDiagnosis,
  readLatestDiagnosisForPhase,
  recordPhaseDraftRetryAttempt,
  sha256Hex,
  writeDiagnosisWithLedger,
  type PersistedDiagnosis,
} from "./index.js";

describe("normalizeGap", () => {
  it("collapses code fences, quotes and punctuation variants to one key", () => {
    assert.equal(normalizeGap("Check 7 uses bare `npm test` without a path."), normalizeGap("check 7 uses bare npm test without a path"));
    assert.equal(normalizeGap('grep "version": 2'), normalizeGap("grep version 2!"));
    // Distinct content is NOT collapsed.
    assert.notEqual(normalizeGap("npm test"), normalizeGap("pnpm test"));
  });
});

describe("writeDiagnosisWithLedger", () => {
  const planningDiag = (over: Partial<PersistedDiagnosis>): PersistedDiagnosis => ({
    audience: "coding",
    operatorActions: [],
    class: "process",
    confidence: "high",
    title: "Draft rejected",
    rootCause: "x",
    evidence: "x",
    nextActions: "Retry draft.",
    fingerprint: "planning-draft-failed-abc",
    codingAgentShouldFix: true,
    tags: ["planning", "draft", "draft-failed"],
    updatedAt: new Date().toISOString(),
    ...over,
  });

  it("treats a ledger-aware planning writer's arrays as authoritative", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-ledger-write-"));
    writeDiagnosisWithLedger(
      root,
      "run-1",
      planningDiag({
        phaseId: "p1",
        openIssues: ["bare npm test"],
        draftIssues: ["bare npm test"],
        researchReruns: 1,
        researchHash: sha256Hex("research v1"),
      }),
      "p1",
    );
    // recoverableDraftFail already merged against prior and subtracted
    // resolvedGaps — the incoming arrays are the post-subtraction ledger. The
    // funnel must NOT re-union with prior disk state (that would resurrect
    // what the verdict just dropped).
    writeDiagnosisWithLedger(
      root,
      "run-2",
      planningDiag({
        phaseId: "p1",
        openIssues: ["missing verdict token"],
        draftIssues: ["missing verdict token"],
      }),
      "p1",
    );
    const persisted = readLatestDiagnosisForPhase(root, "p1")!;
    assert.deepEqual(persisted.openIssues, ["missing verdict token"]);
    assert.deepEqual(persisted.draftIssues, ["missing verdict token"]);
    // researchReruns / researchHash carry forward when the new write omits them.
    assert.equal(persisted.researchReruns, 1);
    assert.equal(persisted.researchHash, sha256Hex("research v1"));
  });

  it("carries the latest verdict split forward like the ledger", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-ledger-latest-"));
    writeDiagnosisWithLedger(
      root,
      "run-1",
      planningDiag({
        phaseId: "p1",
        openIssues: ["iframe wiring unverified", "live playwright run"],
        researchIssues: ["iframe wiring unverified"],
        draftIssues: ["live playwright run"],
        latestResearchIssues: ["iframe wiring unverified"],
        latestDraftIssues: ["live playwright run"],
      }),
      "p1",
    );
    // A planning write that knows nothing of the latest split (e.g. a
    // structural shell-validator failure) must not wipe the last verdict's
    // actionable feedback.
    writeDiagnosisWithLedger(
      root,
      "run-2",
      planningDiag({ phaseId: "p1" }),
      "p1",
    );
    const carried = readLatestDiagnosisForPhase(root, "p1")!;
    assert.deepEqual(carried.latestResearchIssues, ["iframe wiring unverified"]);
    assert.deepEqual(carried.latestDraftIssues, ["live playwright run"]);
    // A verdict with an attribution split writes it authoritatively — an
    // empty latestDraftIssues means the judge blamed research alone.
    writeDiagnosisWithLedger(
      root,
      "run-3",
      planningDiag({
        phaseId: "p1",
        latestResearchIssues: ["iframe wiring unverified"],
        latestDraftIssues: [],
      }),
      "p1",
    );
    const overwritten = readLatestDiagnosisForPhase(root, "p1")!;
    assert.deepEqual(overwritten.latestDraftIssues, []);
  });

  it("does not resurrect a fully-resolved ledger (empty arrays are authoritative)", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-ledger-resolved-"));
    writeDiagnosisWithLedger(
      root,
      "run-1",
      planningDiag({
        phaseId: "p1",
        openIssues: ["gap G", "gap H"],
        draftIssues: ["gap G", "gap H"],
      }),
      "p1",
    );
    // The judge resolved every gap — recoverableDraftFail persisted EMPTY
    // arrays. Absence means "carry forward"; [] means "the ledger is empty".
    writeDiagnosisWithLedger(
      root,
      "run-2",
      planningDiag({
        phaseId: "p1",
        openIssues: [],
        draftIssues: [],
      }),
      "p1",
    );
    const persisted = readLatestDiagnosisForPhase(root, "p1")!;
    assert.deepEqual(persisted.openIssues, []);
    assert.deepEqual(persisted.draftIssues, []);
  });

  it("re-stamps the prior ledger on a verify (non-planning) diagnosis", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-ledger-verify-"));
    writeDiagnosisWithLedger(
      root,
      "run-1",
      planningDiag({
        phaseId: "p1",
        openIssues: ["bare npm test"],
        draftIssues: ["bare npm test"],
        researchReruns: 2,
      }),
      "p1",
    );
    // A verify-flavored failure (no planning tag, no planning fingerprint).
    writeDiagnosisWithLedger(
      root,
      "run-2",
      {
        ...planningDiag({}),
        phaseId: "p1",
        title: "Verify failed: tests",
        fingerprint: "verify-abc123",
        tags: ["verify"],
      },
      "p1",
    );
    const persisted = readLatestDiagnosisForPhase(root, "p1")!;
    assert.equal(persisted.title, "Verify failed: tests");
    assert.deepEqual(persisted.openIssues, ["bare npm test"]);
    assert.equal(persisted.researchReruns, 2);
  });

  it("merges a planning diagnosis even when surfaced to the operator audience", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-ledger-operator-"));
    writeDiagnosisWithLedger(
      root,
      "run-1",
      planningDiag({
        phaseId: "p1",
        openIssues: ["bare npm test"],
        draftIssues: ["bare npm test"],
      }),
      "p1",
    );
    // Operator-audience planning failure (e.g. "Research budget exhausted")
    // must still take the authoritative-writer path, not the re-stamp path.
    writeDiagnosisWithLedger(
      root,
      "run-2",
      planningDiag({
        phaseId: "p1",
        audience: "operator",
        title: "Research budget exhausted",
        openIssues: ["fresh budget gap"],
        draftIssues: ["fresh budget gap"],
      }),
      "p1",
    );
    const persisted = readLatestDiagnosisForPhase(root, "p1")!;
    assert.deepEqual(persisted.openIssues, ["fresh budget gap"]);
  });

  it("drops the ledger on a complete stub (phase finished)", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-ledger-complete-"));
    writeDiagnosisWithLedger(
      root,
      "run-1",
      planningDiag({
        phaseId: "p1",
        openIssues: ["bare npm test"],
        draftIssues: ["bare npm test"],
      }),
      "p1",
    );
    writeDiagnosisWithLedger(
      root,
      "run-2",
      {
        ...planningDiag({}),
        phaseId: "p1",
        title: "Phase complete",
        fingerprint: "complete",
        tags: [],
      },
      "p1",
    );
    const persisted = readLatestDiagnosisForPhase(root, "p1")!;
    assert.equal(persisted.openIssues, undefined);
    assert.equal(persisted.draftIssues, undefined);
  });
});

describe("mergePlanningIssueLedger", () => {
  it("accumulates gaps across verdicts and subtracts resolvedGaps", () => {
    const first = mergePlanningIssueLedger(null, {
      gaps: ["bare npm test", "brittle grep"],
      resolvedGaps: [],
      researchFaults: ["brittle grep"],
      draftFaults: ["bare npm test"],
    });
    assert.deepEqual(first.researchIssues, ["brittle grep"]);
    assert.deepEqual(first.draftIssues, ["bare npm test"]);
    // openIssues is the union of the attribution buckets.
    assert.deepEqual([...first.openIssues].sort(), ["bare npm test", "brittle grep"]);

    const second = mergePlanningIssueLedger(first, {
      gaps: ["bare npm test", "new gap"],
      resolvedGaps: ["brittle grep"],
      researchFaults: ["new gap"],
      draftFaults: ["bare npm test"],
    });
    assert.deepEqual(second.researchIssues, ["new gap"]);
    assert.deepEqual(second.draftIssues, ["bare npm test"]);
    assert.deepEqual([...second.openIssues].sort(), ["bare npm test", "new gap"]);
  });

  it("derives openIssues from the attribution split (not the raw gaps)", () => {
    // The judge may word `gaps` differently than its attribution. The ledger
    // must key off the attribution so research-regen subtraction lines up.
    const ledger = mergePlanningIssueLedger(null, {
      gaps: ["RESEARCH does not quote docs/llms-full.txt wording, so the doc check is ungrounded"],
      resolvedGaps: [],
      researchFaults: ["RESEARCH does not quote docs/llms-full.txt wording"],
      draftFaults: [],
    });
    assert.deepEqual(ledger.researchIssues, [
      "RESEARCH does not quote docs/llms-full.txt wording",
    ]);
    assert.deepEqual(ledger.draftIssues, []);
    assert.deepEqual(ledger.openIssues, [
      "RESEARCH does not quote docs/llms-full.txt wording",
    ]);
  });

  it("resolves gaps case/whitespace-insensitively", () => {
    const ledger = mergePlanningIssueLedger(
      {
        openIssues: ["Bare npm test", "Brittle grep"],
        researchIssues: ["Brittle grep"],
        draftIssues: ["Bare npm test"],
      },
      {
        gaps: [],
        resolvedGaps: ["  bare   npm test "],
        researchFaults: [],
        draftFaults: [],
      },
    );
    assert.deepEqual(ledger.draftIssues, []);
    assert.deepEqual(ledger.researchIssues, ["Brittle grep"]);
    assert.deepEqual(ledger.openIssues, ["Brittle grep"]);
  });

  it("defaults un-attributed gaps to draftIssues (mirroring faultLeg)", () => {
    const ledger = mergePlanningIssueLedger(null, {
      gaps: ["un-attributed rejection gap"],
      resolvedGaps: [],
      researchFaults: [],
      draftFaults: [],
    });
    assert.deepEqual(ledger.researchIssues, []);
    assert.deepEqual(ledger.draftIssues, ["un-attributed rejection gap"]);
    assert.deepEqual(ledger.openIssues, ["un-attributed rejection gap"]);
  });
});

describe("draftIssuesFingerprint", () => {
  it("hashes the NORMALIZED SET (order/whitespace/case insensitive)", () => {
    const a = draftIssuesFingerprint([
      "Check 2 greps an ungrounded token",
      "Verdict line undeclared",
    ]);
    const b = draftIssuesFingerprint([
      "  verdict   LINE undeclared ",
      "check 2 greps an ungrounded token",
    ]);
    assert.equal(a, b);
    assert.equal(a.length, 16);
  });

  it("distinguishes a genuinely different rejection set", () => {
    const a = draftIssuesFingerprint(["Check 2 greps an ungrounded token"]);
    const b = draftIssuesFingerprint(["Check 3 greps an ungrounded token"]);
    assert.notEqual(a, b);
  });

  it("returns an empty fingerprint for an empty set (breaker stays off)", () => {
    assert.equal(draftIssuesFingerprint([]), "");
    assert.equal(draftIssuesFingerprint(["   ", ""]), "");
  });
});

describe("draft-gate retry circuit breaker (phase-durable)", () => {
  const rejectionDiagnosis = (
    over: Partial<PersistedDiagnosis>,
  ): PersistedDiagnosis => ({
    audience: "coding",
    operatorActions: [],
    class: "process",
    confidence: "high",
    title: "Draft rejected",
    rootCause: "x",
    evidence: "x",
    nextActions: "Retry draft.",
    fingerprint: "planning-draft-failed-abc",
    codingAgentShouldFix: true,
    tags: ["planning", "draft", "draft-failed"],
    updatedAt: new Date().toISOString(),
    ...over,
  });

  it("persists the fingerprint + count on the PHASE copy, never the run copy", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-retry-phase-"));
    const fingerprint = draftIssuesFingerprint(["bare npm test", "brittle grep"]);
    writeDiagnosisWithLedger(
      root,
      "run-1",
      rejectionDiagnosis({
        phaseId: "p1",
        draftIssues: ["bare npm test", "brittle grep"],
        latestDraftIssues: ["bare npm test", "brittle grep"],
        retryFingerprint: fingerprint,
      }),
      "p1",
    );
    // Authoritative state: the phase ledger.
    const phase = readLatestDiagnosisForPhase(root, "p1")!;
    assert.equal(phase.retryFingerprint, fingerprint);
    assert.equal(phase.retryCount, 0);
    // The run copy is rewritten by every diagnosis on that run — the breaker
    // must not live there (a fresh run for the same phase would reset it).
    const runCopy = readDiagnosis(root, "run-1")!;
    assert.equal(runCopy.retryFingerprint, undefined);
    assert.equal(runCopy.retryCount, undefined);
  });

  it("increments on an identical rejection and resets on a distinct one", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-retry-count-"));
    const first = draftIssuesFingerprint(["gap A"]);
    writeDiagnosisWithLedger(
      root,
      "run-1",
      rejectionDiagnosis({
        phaseId: "p1",
        latestDraftIssues: ["gap A"],
        retryFingerprint: first,
      }),
      "p1",
    );

    assert.equal(
      recordPhaseDraftRetryAttempt(root, "p1", first)?.retryCount,
      1,
    );
    assert.equal(
      recordPhaseDraftRetryAttempt(root, "p1", first)?.retryCount,
      2,
    );
    // Same fingerprint, reworded/whitespace/case → still the same rejection.
    assert.equal(
      recordPhaseDraftRetryAttempt(
        root,
        "p1",
        draftIssuesFingerprint(["  GAP   a "]),
      )?.retryCount,
      3,
    );

    // A genuinely different rejection set starts a fresh budget.
    const second = draftIssuesFingerprint(["gap B"]);
    const reset = recordPhaseDraftRetryAttempt(root, "p1", second)!;
    assert.equal(reset.retryCount, 1);
    assert.equal(reset.retryFingerprint, second);
    assert.equal(
      readLatestDiagnosisForPhase(root, "p1")!.retryFingerprint,
      second,
    );
  });

  it("resets the counter when a new draft failure writes a different set", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-retry-write-"));
    const first = draftIssuesFingerprint(["gap A"]);
    writeDiagnosisWithLedger(
      root,
      "run-1",
      rejectionDiagnosis({
        phaseId: "p1",
        latestDraftIssues: ["gap A"],
        retryFingerprint: first,
      }),
      "p1",
    );
    recordPhaseDraftRetryAttempt(root, "p1", first);
    recordPhaseDraftRetryAttempt(root, "p1", first);
    assert.equal(readLatestDiagnosisForPhase(root, "p1")!.retryCount, 2);

    // The next verdict rejects a DIFFERENT set — the stale count must not
    // block its first retry.
    const second = draftIssuesFingerprint(["gap B"]);
    writeDiagnosisWithLedger(
      root,
      "run-2",
      rejectionDiagnosis({
        phaseId: "p1",
        latestDraftIssues: ["gap B"],
        retryFingerprint: second,
      }),
      "p1",
    );
    const persisted = readLatestDiagnosisForPhase(root, "p1")!;
    assert.equal(persisted.retryFingerprint, second);
    assert.equal(persisted.retryCount, 0);
  });

  it("carries the breaker forward through unrelated (non-planning) diagnoses", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-retry-carry-"));
    const fingerprint = draftIssuesFingerprint(["gap A"]);
    writeDiagnosisWithLedger(
      root,
      "run-1",
      rejectionDiagnosis({
        phaseId: "p1",
        latestDraftIssues: ["gap A"],
        retryFingerprint: fingerprint,
      }),
      "p1",
    );
    recordPhaseDraftRetryAttempt(root, "p1", fingerprint);
    recordPhaseDraftRetryAttempt(root, "p1", fingerprint);

    // A verify-flavoured failure re-stamps the ledger; it must not zero the
    // breaker (the draft-gate fault is still the open one).
    writeDiagnosisWithLedger(
      root,
      "run-2",
      {
        ...rejectionDiagnosis({ phaseId: "p1" }),
        title: "Verify failed: tests",
        fingerprint: "verify-abc123",
        tags: ["verify"],
      },
      "p1",
    );
    const persisted = readLatestDiagnosisForPhase(root, "p1")!;
    assert.equal(persisted.retryFingerprint, fingerprint);
    assert.equal(persisted.retryCount, 2);
  });

  it("operator-informed retry clears the breaker (never permanently disabled)", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-retry-operator-"));
    const fingerprint = draftIssuesFingerprint(["gap A"]);
    writeDiagnosisWithLedger(
      root,
      "run-1",
      rejectionDiagnosis({
        phaseId: "p1",
        latestDraftIssues: ["gap A"],
        retryFingerprint: fingerprint,
      }),
      "p1",
    );
    recordPhaseDraftRetryAttempt(root, "p1", fingerprint);
    recordPhaseDraftRetryAttempt(root, "p1", fingerprint);
    assert.equal(readLatestDiagnosisForPhase(root, "p1")!.retryCount, 2);

    const informed = recordPhaseDraftRetryAttempt(root, "p1", fingerprint, {
      resetBreaker: true,
    })!;
    assert.equal(informed.retryCount, 1);
    assert.equal(informed.retryFingerprint, fingerprint);
  });

  it("returns null (no breaker) when there is no phase diagnosis or set", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-retry-none-"));
    assert.equal(
      recordPhaseDraftRetryAttempt(root, "p1", draftIssuesFingerprint(["gap"])),
      null,
    );
    writeDiagnosisWithLedger(
      root,
      "run-1",
      rejectionDiagnosis({ phaseId: "p1" }),
      "p1",
    );
    assert.equal(recordPhaseDraftRetryAttempt(root, "p1", ""), null);
  });
});

describe("decideDraftRetryGate (retry_draft escalation decision)", () => {
  const set = ["Check 2 greps `ungrounded-token`", "Verdict line undeclared"];

  it("retries while the same rejection is under the budget", () => {
    const fingerprint = draftIssuesFingerprint(set);
    const decision = decideDraftRetryGate({
      draftIssues: set,
      priorFingerprint: fingerprint,
      priorRetryCount: DRAFT_RETRY_FINGERPRINT_LIMIT - 1,
    });
    assert.equal(decision.action, "retry");
    assert.equal(decision.retryCount, DRAFT_RETRY_FINGERPRINT_LIMIT);
  });

  it("escalates once the same rejection reached the budget", () => {
    const fingerprint = draftIssuesFingerprint(set);
    const decision = decideDraftRetryGate({
      draftIssues: set,
      priorFingerprint: fingerprint,
      priorRetryCount: DRAFT_RETRY_FINGERPRINT_LIMIT,
    });
    assert.equal(decision.action, "escalate");
    assert.equal(decision.retryCount, DRAFT_RETRY_FINGERPRINT_LIMIT);
    assert.equal(decision.fingerprint, fingerprint);
  });

  it("retries a DIFFERENT rejection set even at the budget", () => {
    const decision = decideDraftRetryGate({
      draftIssues: ["Scope still missing the migration bullet"],
      priorFingerprint: draftIssuesFingerprint(set),
      priorRetryCount: DRAFT_RETRY_FINGERPRINT_LIMIT,
    });
    assert.equal(decision.action, "retry");
    assert.equal(decision.retryCount, 1);
  });

  it("operator-informed retry after `blocked` clears the breaker", () => {
    const fingerprint = draftIssuesFingerprint(set);
    const decision = decideDraftRetryGate({
      draftIssues: set,
      priorFingerprint: fingerprint,
      priorRetryCount: DRAFT_RETRY_FINGERPRINT_LIMIT,
      operatorInformed: true,
    });
    assert.equal(decision.action, "retry");
    assert.equal(decision.retryCount, 1);
  });

  it("never escalates on an empty rejection set (breaker stays off)", () => {
    const decision = decideDraftRetryGate({
      draftIssues: [],
      priorFingerprint: "",
      priorRetryCount: DRAFT_RETRY_FINGERPRINT_LIMIT,
    });
    assert.equal(decision.action, "retry");
    assert.equal(decision.fingerprint, "");
  });
});
