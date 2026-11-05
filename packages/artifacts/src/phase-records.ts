/** Phase status, diagnosis files, run logs, and check reports. */

import {
  createHash,
} from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import {
  join,
} from "node:path";
import {
  type IterationMemoryEntry,
  type PhaseStatus,
  PhaseStatusSchema,
  type RunStage,
} from "@slopcontrol/types";
import type {
  PersistedDiagnosis,
  PlanningGapContradiction,
} from "./diagnosis.js";
import {
  diagnosisPath,
  ensurePhaseDir,
  ensureRunDir,
  phaseDiagnosisPath,
  phaseDir,
  phaseStatusPath,
  runChecksDir,
  runLogPath,
  runMemoryPath,
  verifyStepsReportPath,
} from "./paths.js";
import {
  redactSecrets,
} from "./redact-secrets.js";

/**
 * Terminal run stages that round-trip verbatim into a persisted `PhaseStatus`.
 *
 * `"failed"` is deliberately excluded: it is a terminal `RunStage`, but it is
 * not a value of `PhaseStatusSchema` (phase `status.json` / store phase status),
 * so it is only surfaced by the wide overload used by the dev-server store.
 */
export type TerminalPhaseStatusStage = Extract<
  PhaseStatus,
  "complete" | "blocked" | "interrupted"
>;
/**
 * Single source of truth for terminal `RunStage` → phase status.
 *
 * Both writers route through this mapping so they cannot drift:
 * - orchestrator `status.json` writer: `finishDevelop` → `writePhaseStatus`
 * - dev-server store writer: `executeRetryVerify` / `executeRetryRootVerify`
 *   → `updatePhaseStatus`
 *
 * `"interrupted"` stays `"interrupted"` on purpose: a green `retryVerify` does
 * not merge or complete the phase (`retry_development` still has to merge and
 * stamp `complete`), so it must never be coerced to `"complete"` (which would
 * claim an unmerged phase is done) or to `"developing"` (which would erase the
 * terminal state).
 *
 * Terminal stages map to themselves; `"developing"` and any unrecognized /
 * undefined stage map to `"developing"`.
 */
export function resolveTerminalPhaseStatus(
  stage: TerminalPhaseStatusStage | "developing" | undefined,
): PhaseStatus;
export function resolveTerminalPhaseStatus(
  stage: RunStage | undefined,
): PhaseStatus | "failed";
export function resolveTerminalPhaseStatus(
  stage: RunStage | undefined,
): PhaseStatus | "failed" {
  switch (stage) {
    case "complete":
    case "blocked":
    case "interrupted":
    case "failed":
      return stage;
    default:
      // "developing" plus any non-terminal / unrecognized / undefined stage.
      return "developing";
  }
}
export function writePhaseStatus(
  projectRoot: string,
  phaseId: string,
  status: PhaseStatus,
): void {
  ensurePhaseDir(projectRoot, phaseId);
  writeFileSync(
    phaseStatusPath(projectRoot, phaseId),
    JSON.stringify({ status: PhaseStatusSchema.parse(status) }, null, 2),
    "utf-8",
  );
  if (status === "complete") {
    clearPhaseDiagnosis(projectRoot, phaseId);
  }
}
/** Replace failure diagnosis with a success stub when the phase completes. */
export function clearPhaseDiagnosis(
  projectRoot: string,
  phaseId: string,
): void {
  ensurePhaseDir(projectRoot, phaseId);
  const payload = completeDiagnosisStub(phaseId);
  writeFileSync(
    phaseDiagnosisPath(projectRoot, phaseId),
    `${JSON.stringify(payload, null, 2)}\n`,
    "utf-8",
  );
}
/** Remove run/phase diagnosis files (planning revision, retry_draft, etc.). */
export function deleteRunDiagnosis(
  projectRoot: string,
  runId: string,
  phaseId?: string,
): void {
  const runPath = diagnosisPath(projectRoot, runId);
  if (existsSync(runPath)) unlinkSync(runPath);
  if (phaseId) {
    const phasePath = phaseDiagnosisPath(projectRoot, phaseId);
    if (existsSync(phasePath)) unlinkSync(phasePath);
  }
}
/** Mark a successful develop completion on run + phase diagnosis. */
export function clearRunDiagnosis(
  projectRoot: string,
  runId: string,
  phaseId?: string,
): void {
  ensureRunDir(projectRoot, runId);
  const payload = completeDiagnosisStub(phaseId, runId);
  writeFileSync(
    diagnosisPath(projectRoot, runId),
    `${JSON.stringify(payload, null, 2)}\n`,
    "utf-8",
  );
  if (phaseId) {
    clearPhaseDiagnosis(projectRoot, phaseId);
  }
}
/** Hide stale "Phase complete" stubs while a run is still at a gate stage. */
export function diagnosisForRunStage(
  diagnosis: PersistedDiagnosis | null | undefined,
  stage: string,
): PersistedDiagnosis | null {
  if (!diagnosis) return null;
  if (diagnosis.fingerprint === "complete" && stage !== "complete") {
    return null;
  }
  return diagnosis;
}
function completeDiagnosisStub(
  phaseId?: string,
  runId?: string,
): PersistedDiagnosis {
  return {
    audience: "coding",
    operatorActions: [],
    class: "product",
    confidence: "high",
    title: "Phase complete",
    rootCause: "Development completed successfully.",
    evidence: "",
    nextActions: "None — phase is complete.",
    fingerprint: "complete",
    codingAgentShouldFix: false,
    phaseId,
    runId,
    updatedAt: new Date().toISOString(),
  };
}
export function readPhaseStatus(
  projectRoot: string,
  phaseId: string,
): PhaseStatus | null {
  const path = phaseStatusPath(projectRoot, phaseId);
  if (!existsSync(path)) return null;
  const parsed = JSON.parse(readFileSync(path, "utf-8")) as { status: PhaseStatus };
  return PhaseStatusSchema.parse(parsed.status);
}
/**
 * Persist full success-check output under `.slopcontrol/runs/<runId>/checks/`.
 * Returns the absolute path written (also updates latest-<name>.txt).
 */
export function writeCheckReport(
  projectRoot: string,
  runId: string,
  name: string,
  content: string,
): string {
  const dir = runChecksDir(projectRoot, runId);
  mkdirSync(dir, { recursive: true });
  const safe = name.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-|-$/g, "") || "check";
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const stamped = join(dir, `${stamp}-${safe}.txt`);
  const latest = join(dir, `latest-${safe}.txt`);
  const redacted = redactSecrets(content);
  writeFileSync(stamped, redacted, "utf-8");
  writeFileSync(latest, redacted, "utf-8");
  return stamped;
}
/** One Automated Checks / verify step for MCP / dashboard. */
export type VerifyStepReport = {
  id: string;
  name: string;
  command?: string;
  exitCode: number;
  ok: boolean;
  outputExcerpt: string;
};
export type VerifyStepsReport = {
  ok: boolean;
  updatedAt: string;
  steps: VerifyStepReport[];
  firstFailure?: VerifyStepReport;
  summary: string;
};
function slugVerifyStepId(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 64) || "step"
  );
}
/** Assign stable unique ids from step names (suffix -2, -3 on collision). */
export function assignVerifyStepIds(
  steps: Array<{ name: string }>,
): string[] {
  const seen = new Map<string, number>();
  return steps.map((s) => {
    const base = slugVerifyStepId(s.name);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}
/**
 * Persist structured SuccessCheck steps under
 * `.slopcontrol/runs/<runId>/checks/verify-steps.json`.
 */
export function writeVerifyStepsReport(
  projectRoot: string,
  runId: string,
  result: {
    ok: boolean;
    summary?: string;
    steps: Array<{
      name: string;
      command?: string;
      exitCode: number;
      output?: string;
    }>;
    firstFailure?: {
      name: string;
      command?: string;
      exitCode: number;
      output?: string;
    } | null;
  },
): VerifyStepsReport {
  const dir = runChecksDir(projectRoot, runId);
  mkdirSync(dir, { recursive: true });
  const ids = assignVerifyStepIds(result.steps);
  const steps: VerifyStepReport[] = result.steps.map((s, i) => ({
    id: ids[i]!,
    name: s.name,
    command: s.command,
    exitCode: s.exitCode,
    ok: s.exitCode === 0,
    outputExcerpt: redactSecrets(lastLinesForExcerpt(s.output ?? "", 40)),
  }));
  let firstFailure: VerifyStepReport | undefined;
  if (result.firstFailure) {
    const idx = result.steps.findIndex(
      (s) =>
        s.name === result.firstFailure!.name &&
        s.exitCode === result.firstFailure!.exitCode &&
        (s.command ?? "") === (result.firstFailure!.command ?? ""),
    );
    firstFailure =
      idx >= 0
        ? steps[idx]
        : {
            id: slugVerifyStepId(result.firstFailure.name),
            name: result.firstFailure.name,
            command: result.firstFailure.command,
            exitCode: result.firstFailure.exitCode,
            ok: false,
            outputExcerpt: redactSecrets(
              lastLinesForExcerpt(result.firstFailure.output ?? "", 40),
            ),
          };
  } else {
    firstFailure = steps.find((s) => !s.ok);
  }
  const report: VerifyStepsReport = {
    ok: result.ok,
    updatedAt: new Date().toISOString(),
    steps,
    firstFailure,
    summary: (result.summary ?? "").trim() || (result.ok ? "Verify OK" : "Verify failed"),
  };
  const latest = verifyStepsReportPath(projectRoot, runId);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const stamped = join(dir, `${stamp}-verify-steps.json`);
  const body = `${JSON.stringify(report, null, 2)}\n`;
  writeFileSync(latest, body, "utf-8");
  writeFileSync(stamped, body, "utf-8");
  return report;
}
function lastLinesForExcerpt(text: string, n: number): string {
  const lines = (text ?? "").replace(/\r\n/g, "\n").split("\n");
  return lines.slice(-n).join("\n").slice(0, 4_000);
}
export function readVerifyStepsReport(
  projectRoot: string,
  runId: string,
): VerifyStepsReport | null {
  const path = verifyStepsReportPath(projectRoot, runId);
  if (!existsSync(path)) return null;
  try {
    const raw = JSON.parse(readFileSync(path, "utf-8")) as VerifyStepsReport;
    if (!raw || !Array.isArray(raw.steps)) return null;
    return raw;
  } catch {
    return null;
  }
}
export function writeDiagnosis(
  projectRoot: string,
  runId: string,
  diagnosis: PersistedDiagnosis,
  phaseId?: string,
): string {
  ensureRunDir(projectRoot, runId);
  const path = diagnosisPath(projectRoot, runId);
  const payload: PersistedDiagnosis = {
    ...diagnosis,
    runId,
    phaseId: phaseId ?? diagnosis.phaseId,
    updatedAt: new Date().toISOString(),
  };
  // The draft-gate retry state (fingerprint + count) is PHASE-durable state:
  // the run copy is rewritten by every diagnosis on that run, so carrying it
  // there would let a new run reset the circuit breaker for the same phase.
  if (!phaseId) {
    writeFileSync(path, `${JSON.stringify(payload, null, 2)}\n`, "utf-8");
    return path;
  }
  const {
    retryFingerprint: _phaseOnlyFingerprint,
    retryCount: _phaseOnlyCount,
    ...runOnly
  } = payload;
  writeFileSync(path, `${JSON.stringify(runOnly, null, 2)}\n`, "utf-8");
  mkdirSync(phaseDir(projectRoot, phaseId), { recursive: true });
  writeFileSync(
    phaseDiagnosisPath(projectRoot, phaseId),
    `${JSON.stringify(payload, null, 2)}\n`,
    "utf-8",
  );
  return path;
}
/**
 * Persist a diagnosis without letting any writer clobber the phase-level
 * planning ledger. Planning-fault diagnoses merge the ledger (dedupe prior +
 * new, keep new researchReruns/researchHash when set); non-planning diagnoses
 * (verify/develop failures) re-stamp the prior ledger verbatim so the budget +
 * open issues survive. A "Phase complete" stub intentionally drops the ledger.
 *
 * The ledger (and the draft-gate retry fingerprint alongside it) is durable on
 * the phase copy, never the run copy — stated verbatim so it cannot drift:
 * "The phase copy is the durable state; the run copy is rewritten by every diagnosis on that run, so the ledger lives on the phase copy."
 */
export function writeDiagnosisWithLedger(
  projectRoot: string,
  runId: string,
  diagnosis: PersistedDiagnosis,
  phaseId?: string,
): string {
  if (!phaseId) return writeDiagnosis(projectRoot, runId, diagnosis);
  const prior = readLatestDiagnosisForPhase(projectRoot, phaseId);
  // Never ride the ledger onto a complete/clear stub.
  const isCompleteStub = diagnosis.fingerprint === "complete";
  // Planning signal: tag OR fingerprint prefix (audience is NOT part of the
  // match — a planning failure surfaced to the operator, e.g. "Research budget
  // exhausted", still merges its ledger instead of taking the re-stamp path).
  const isPlanning =
    (diagnosis.tags ?? []).includes("planning") ||
    /^planning[-:]/.test(diagnosis.fingerprint ?? "");
  let merged = diagnosis;
  if (!isCompleteStub && !prior && diagnosis.retryFingerprint) {
    // First rejection recorded for this phase: the breaker starts at zero
    // retries spent (mirrors buildPlanningFailureDiagnosis).
    merged = { ...diagnosis, retryCount: diagnosis.retryCount ?? 0 };
  }
  if (!isCompleteStub && prior) {
    const ledgerFields = {
      openIssues: prior.openIssues ?? [],
      researchIssues: prior.researchIssues ?? [],
      draftIssues: prior.draftIssues ?? [],
      latestResearchIssues: prior.latestResearchIssues ?? [],
      latestDraftIssues: prior.latestDraftIssues ?? [],
      researchReruns: prior.researchReruns,
      researchHash: prior.researchHash,
      retryFingerprint: prior.retryFingerprint,
      retryCount: prior.retryCount,
      gapIdentities: prior.gapIdentities,
      contradictions: prior.contradictions,
      planningAttempts: prior.planningAttempts,
      planningStartedAt: prior.planningStartedAt,
    };
    if (isPlanning) {
      // Ledger-aware writers (recoverableDraftFail) pass the ALREADY-merged,
      // post-resolution arrays — unioning with prior disk state here would
      // resurrect what the judge just resolved. An absent field means the
      // writer knows nothing of ledgers: carry the prior forward untouched.
      merged = {
        ...diagnosis,
        openIssues: Array.isArray(diagnosis.openIssues)
          ? diagnosis.openIssues
          : ledgerFields.openIssues,
        researchIssues: Array.isArray(diagnosis.researchIssues)
          ? diagnosis.researchIssues
          : ledgerFields.researchIssues,
        draftIssues: Array.isArray(diagnosis.draftIssues)
          ? diagnosis.draftIssues
          : ledgerFields.draftIssues,
        latestResearchIssues: Array.isArray(diagnosis.latestResearchIssues)
          ? diagnosis.latestResearchIssues
          : ledgerFields.latestResearchIssues,
        latestDraftIssues: Array.isArray(diagnosis.latestDraftIssues)
          ? diagnosis.latestDraftIssues
          : ledgerFields.latestDraftIssues,
        researchReruns:
          diagnosis.researchReruns ?? ledgerFields.researchReruns,
        researchHash: diagnosis.researchHash ?? ledgerFields.researchHash,
        // Draft-gate circuit breaker: an absent fingerprint means the writer
        // knows nothing about it (carry forward). A NEW rejection set resets
        // the counter — otherwise the stale count would block a genuinely
        // different fault on its first retry.
        retryFingerprint:
          diagnosis.retryFingerprint ?? ledgerFields.retryFingerprint,
        retryCount:
          diagnosis.retryFingerprint === undefined
            ? ledgerFields.retryCount
            : ledgerFields.retryFingerprint === diagnosis.retryFingerprint
              ? (ledgerFields.retryCount ?? 0)
              : 0,
        // Semantic identities / contradiction ledger / cumulative budget:
        // absent means "writer knows nothing" → carry the prior forward.
        gapIdentities: diagnosis.gapIdentities ?? ledgerFields.gapIdentities,
        contradictions:
          diagnosis.contradictions ?? ledgerFields.contradictions,
        planningAttempts:
          diagnosis.planningAttempts ?? ledgerFields.planningAttempts,
        planningStartedAt:
          diagnosis.planningStartedAt ?? ledgerFields.planningStartedAt,
      };
    } else {
      // Non-planning diagnosis: carry the ledger forward untouched.
      merged = {
        ...diagnosis,
        ...(ledgerFields.openIssues.length
          ? { openIssues: ledgerFields.openIssues }
          : {}),
        ...(ledgerFields.researchIssues.length
          ? { researchIssues: ledgerFields.researchIssues }
          : {}),
        ...(ledgerFields.draftIssues.length
          ? { draftIssues: ledgerFields.draftIssues }
          : {}),
        ...(ledgerFields.latestResearchIssues.length
          ? { latestResearchIssues: ledgerFields.latestResearchIssues }
          : {}),
        ...(ledgerFields.latestDraftIssues.length
          ? { latestDraftIssues: ledgerFields.latestDraftIssues }
          : {}),
        ...(typeof ledgerFields.researchReruns === "number"
          ? { researchReruns: ledgerFields.researchReruns }
          : {}),
        ...(ledgerFields.researchHash
          ? { researchHash: ledgerFields.researchHash }
          : {}),
        ...(ledgerFields.retryFingerprint
          ? { retryFingerprint: ledgerFields.retryFingerprint }
          : {}),
        ...(typeof ledgerFields.retryCount === "number"
          ? { retryCount: ledgerFields.retryCount }
          : {}),
        ...(ledgerFields.gapIdentities
          ? { gapIdentities: ledgerFields.gapIdentities }
          : {}),
        ...(ledgerFields.contradictions
          ? { contradictions: ledgerFields.contradictions }
          : {}),
        ...(typeof ledgerFields.planningAttempts === "number"
          ? { planningAttempts: ledgerFields.planningAttempts }
          : {}),
        ...(ledgerFields.planningStartedAt
          ? { planningStartedAt: ledgerFields.planningStartedAt }
          : {}),
      };
    }
  }
  return writeDiagnosis(projectRoot, runId, merged, phaseId);
}
/**
 * Operator-driven budget reset: zero the phase-level researchReruns counter
 * while preserving the rest of the planning ledger. Called from retry_draft
 * and fresh run starts; never from within the self-heal loop.
 */
export function resetPhaseResearchReruns(
  projectRoot: string,
  phaseId: string,
): boolean {
  const path = phaseDiagnosisPath(projectRoot, phaseId);
  if (!existsSync(path)) return false;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as PersistedDiagnosis;
    if (typeof parsed.researchReruns !== "number" || parsed.researchReruns === 0) {
      return false;
    }
    writeFileSync(
      path,
      `${JSON.stringify({ ...parsed, researchReruns: 0 }, null, 2)}\n`,
      "utf-8",
    );
    return true;
  } catch {
    return false;
  }
}
/**
 * Persist one draft-retry attempt on the PHASE diagnosis copy (the durable
 * ledger) — the run-dir copy is rewritten by every diagnosis on that run, so
 * the circuit breaker state lives on the phase copy exactly like the planning
 * ledger and the research-rerun budget.
 *
 * A distinct rejection fingerprint resets the counter (a genuinely different
 * fault gets a fresh budget). `resetBreaker` is the operator-informed retry
 * after `blocked`: an explicit decision against a surfaced diagnosis clears
 * the breaker so `retry_draft` is never permanently disabled.
 *
 * Returns the state that was persisted, or null when the phase has no
 * diagnosis (nothing to attach a breaker to).
 */
export function recordPhaseDraftRetryAttempt(
  projectRoot: string,
  phaseId: string,
  retryFingerprint: string,
  opts?: { resetBreaker?: boolean },
): { retryFingerprint: string; retryCount: number } | null {
  if (!retryFingerprint) return null;
  const path = phaseDiagnosisPath(projectRoot, phaseId);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as PersistedDiagnosis;
    const sameRejection =
      !opts?.resetBreaker && parsed.retryFingerprint === retryFingerprint;
    const retryCount = sameRejection ? (parsed.retryCount ?? 0) + 1 : 1;
    writeFileSync(
      path,
      `${JSON.stringify(
        { ...parsed, retryFingerprint, retryCount },
        null,
        2,
      )}\n`,
      "utf-8",
    );
    return { retryFingerprint, retryCount };
  } catch {
    return null;
  }
}
/**
 * Persist one planning draft attempt on the PHASE diagnosis copy (the durable
 * ledger) — the cross-retry cumulative budget. Sets `planningStartedAt` on
 * the first recorded attempt and never moves it afterwards. Returns the state
 * that was persisted, or null when the phase has no diagnosis yet (the first
 * attempt lands on the first failure diagnosis instead — see
 * buildPlanningFailureDiagnosis).
 */
export function recordPhasePlanningAttempt(
  projectRoot: string,
  phaseId: string,
): { planningAttempts: number; planningStartedAt: string } | null {
  const path = phaseDiagnosisPath(projectRoot, phaseId);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as PersistedDiagnosis;
    // A complete/clear stub is not a planning ledger — leave it alone.
    if (parsed.fingerprint === "complete") return null;
    const planningAttempts = (parsed.planningAttempts ?? 0) + 1;
    const planningStartedAt =
      parsed.planningStartedAt ?? new Date().toISOString();
    writeFileSync(
      path,
      `${JSON.stringify(
        { ...parsed, planningAttempts, planningStartedAt },
        null,
        2,
      )}\n`,
      "utf-8",
    );
    return { planningAttempts, planningStartedAt };
  } catch {
    return null;
  }
}
/**
 * Operator-driven cumulative-budget reset after a planning deadlock: zero the
 * attempts counter and re-anchor the clock while preserving the gap/contra-
 * diction ledger (the breaker reset semantics, applied to the deadlock gate).
 */
export function resetPhasePlanningBudget(
  projectRoot: string,
  phaseId: string,
): boolean {
  const path = phaseDiagnosisPath(projectRoot, phaseId);
  if (!existsSync(path)) return false;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8")) as PersistedDiagnosis;
    if (
      (parsed.planningAttempts ?? 0) === 0 &&
      !parsed.planningStartedAt &&
      (parsed.contradictions ?? []).length === 0
    ) {
      return false;
    }
    writeFileSync(
      path,
      `${JSON.stringify(
        {
          ...parsed,
          planningAttempts: 0,
          planningStartedAt: undefined,
          contradictions: undefined,
        },
        null,
        2,
      )}\n`,
      "utf-8",
    );
    return true;
  } catch {
    return false;
  }
}
/**
 * Structured diagnosis for research/draft process failures (Change Intent
 * reject, empty research, needs_intent, etc.) — same shape as develop failures
 * so get_run / get_phase_status / dashboard can show it.
 */
export function buildPlanningFailureDiagnosis(opts: {
  stage: "research" | "draft";
  title: string;
  detail: string;
  phaseId: string;
  runId: string;
  /** Stable class tag for fingerprint (e.g. change-intent, empty-research). */
  kind?: string;
  /** Planning self-heal: which leg to re-run (research | draft | both). */
  faultLeg?: "research" | "draft" | "both";
  operatorActions?: string[];
  /**
   * Structured judge/gate gaps (authoritative). A judge gap may itself contain
   * "; ", so a flat "; "-joined detail cannot round-trip losslessly — persist
   * the array and let retry_draft/self-heal feed it back verbatim.
   */
  issues?: string[];
  /**
   * Already-merged cumulative ledger (computed by the caller via
   * mergePlanningIssueLedger against the prior phase diagnosis). Persisted
   * verbatim so the next round seeds from the full ledger, not this verdict.
   */
  openIssues?: string[];
  researchIssues?: string[];
  draftIssues?: string[];
  /** This verdict's attribution split (not cumulative) — see PersistedDiagnosis. */
  latestResearchIssues?: string[];
  latestDraftIssues?: string[];
  researchReruns?: number;
  /** SHA-256 hex of the RESEARCH.md body at diagnosis time. */
  researchHash?: string;
  /**
   * Normalized fingerprint of the draft-gate rejection set (see
   * `draftIssuesFingerprint`). Persisted as `retryFingerprint` on the PHASE
   * ledger so the next retry can tell "same rejection" from "new fault".
   */
  draftIssuesFingerprint?: string;
  /**
   * Prior diagnosis retry state. Every failure REWRITES the phase diagnosis,
   * so a hardcoded retryCount reset would zero the circuit-breaker count on
   * every round and the breaker could never escalate (the phase-228 loop).
   * When the new fingerprint matches the prior one the accumulated count is
   * carried forward; a genuinely different rejection starts a fresh budget.
   */
  priorRetryFingerprint?: string;
  priorRetryCount?: number;
  /** Semantic identity map (canonical gap ids) — see PersistedDiagnosis. */
  gapIdentities?: Record<string, string>;
  /** Cumulative judge self-contradictions (planning-deadlock input). */
  contradictions?: PlanningGapContradiction[];
  /** Gaps the arbiter refused to reproduce in this verdict (audit only). */
  contestedRejections?: string[];
  /** This verdict's suggestedFixes (judge self-contradiction context). */
  latestSuggestedFixes?: string[];
  /** This verdict's resolvedGaps (kept resolved across retry boundaries). */
  latestResolvedGaps?: string[];
  /** Cumulative draft attempts (cross-retry budget). */
  planningAttempts?: number;
  /** First-failure anchor for the cumulative wall-clock budget. */
  planningStartedAt?: string;
}): PersistedDiagnosis {
  const detail = (opts.detail ?? "").trim() || "(no detail)";
  const kind =
    opts.kind?.trim() ||
    (opts.stage === "draft" ? "draft-failed" : "research-failed");
  const fingerprint = createHash("sha256")
    .update(`planning:${opts.stage}:${kind}:${detail.slice(0, 400)}`)
    .digest("hex")
    .slice(0, 16);
  // When research-attributed gaps are open, a draft-only retry cannot converge
  // (the judge re-raises the research gap against an unchanged RESEARCH.md) —
  // the operator guidance must say retry_draft will re-run the research leg,
  // not "research intact".
  const hasOpenResearchGaps = (opts.researchIssues ?? []).length > 0;
  const isDeadlock = kind === "planning-deadlock";
  const defaultActions =
    isDeadlock
      ? [
          "Do NOT call retry_draft again blindly — the planning loop is in a judgement deadlock, and another identical retry re-runs the same rejection cycle.",
          "Read the open-issue ledger and the judge contradiction set (get_operator_suggestions / diagnosis.contradictions): each entry names a gap and what it conflicts with (a prior verdict, a judge-prescribed fix, or deterministic ground truth).",
          "Break the deadlock by changing an INPUT, not the wording: rerun_research with operator clarification, revise the ask / Change Intent so the contradicted requirement is settled, or hand-review RESEARCH.md and PHASE.md in the repo and correct the contested facts.",
          "After an input change, retry_draft from this blocked state is an informed retry: it clears the deadlock budget and the draft-gate breaker.",
        ]
      : opts.stage === "draft"
      ? hasOpenResearchGaps
        ? [
            "Call retry_draft only when the run stage is failed or interrupted — not in_review. It re-runs the research leg for the open research-attributed gaps first (bounded by the research-rerun budget), then re-drafts.",
            "At in_review use submit_review(request_changes) to fix PHASE.md validation or content, then approve.",
            "The open research-attributed gaps cannot be closed by re-drafting — do not hand-edit PHASE.md to work around them; let the research leg answer or explicitly record them as unverifiable.",
            "Inspect get_run.dev_output / diagnosis.evidence for the exact gate issues.",
          ]
        : [
            "Call retry_draft only when the run stage is failed or interrupted (research intact) — not in_review.",
            "At in_review use submit_review(request_changes) to fix PHASE.md validation or content, then approve.",
            "Retry draft after fixing PHASE.md Success Criteria / Automated Checks to match Change Intent (form contracts need fill+submit proof; click-to-navigate needs click / onClick / href / router.push; chat mounts (composer/bubble) with a form contract also need live AI SDK static tool parts: type: tool-<name> / parseToolResult / extractActiveForm — not only tool-invocation fixtures). Runtime proofs on dockerized apps must be finite: docker compose up -d <svc> + trap 'docker compose down' EXIT, then probe.",
            "Inspect get_run.dev_output / diagnosis.evidence for the exact gate issues.",
          ]
      : [
          "Retry research with a clearer change description / intent, or open_project with a non-empty intent if BLUEPRINT is missing.",
          "Inspect get_run.dev_output / diagnosis.evidence for the research failure detail.",
        ];
  return {
    audience: "coding",
    operatorActions: opts.operatorActions?.length
      ? opts.operatorActions
      : defaultActions,
    class: "process",
    confidence: "high",
    title: opts.title.slice(0, 160),
    // Planning gaps are "; "-joined judge findings; the retry_draft feedback
    // loop extracts them from evidence, so keep a realistic multi-gap list
    // intact (phase-196-class rejections run ~3.5k chars).
    rootCause: detail.slice(0, 4_000),
    evidence: detail.slice(0, 12_000),
    nextActions:
      isDeadlock
        ? "Break the judgement deadlock: change an input (rerun_research with clarification, revise the ask/Intent, or correct the contested facts), then retry_draft as an informed retry."
        : opts.stage === "draft"
          ? hasOpenResearchGaps
            ? "Retry draft (re-runs the research leg for the open research gaps first)."
            : "Retry draft (research intact)."
          : "Retry research or fix bootstrap intent.",
    ...(opts.issues?.length
      ? {
          issues: opts.issues
            .map((issue) => issue.trim())
            .filter(Boolean)
            .slice(0, 40),
        }
      : {}),
    ...(Array.isArray(opts.openIssues)
      ? { openIssues: opts.openIssues.map((g) => g.trim()).filter(Boolean) }
      : {}),
    ...(Array.isArray(opts.researchIssues)
      ? { researchIssues: opts.researchIssues.map((g) => g.trim()).filter(Boolean) }
      : {}),
    ...(Array.isArray(opts.draftIssues)
      ? { draftIssues: opts.draftIssues.map((g) => g.trim()).filter(Boolean) }
      : {}),
    ...(Array.isArray(opts.latestResearchIssues)
      ? {
          latestResearchIssues: opts.latestResearchIssues
            .map((g) => g.trim())
            .filter(Boolean)
            .slice(0, 40),
        }
      : {}),
    ...(Array.isArray(opts.latestDraftIssues)
      ? {
          latestDraftIssues: opts.latestDraftIssues
            .map((g) => g.trim())
            .filter(Boolean)
            .slice(0, 40),
        }
      : {}),
    ...(typeof opts.researchReruns === "number"
      ? { researchReruns: opts.researchReruns }
      : {}),
    ...(opts.researchHash ? { researchHash: opts.researchHash } : {}),
    ...(opts.draftIssuesFingerprint
      ? {
          retryFingerprint: opts.draftIssuesFingerprint,
          retryCount:
            opts.priorRetryFingerprint !== undefined &&
            opts.priorRetryFingerprint === opts.draftIssuesFingerprint
              ? (opts.priorRetryCount ?? 0)
              : 0,
        }
      : {}),
    ...(opts.gapIdentities ? { gapIdentities: opts.gapIdentities } : {}),
    ...(opts.contradictions?.length
      ? { contradictions: opts.contradictions }
      : {}),
    ...(opts.contestedRejections?.length
      ? { contestedRejections: opts.contestedRejections.map((g) => g.trim()).filter(Boolean) }
      : {}),
    ...(opts.latestSuggestedFixes?.length
      ? {
          latestSuggestedFixes: opts.latestSuggestedFixes
            .map((g) => g.trim())
            .filter(Boolean)
            .slice(0, 40),
        }
      : {}),
    ...(opts.latestResolvedGaps?.length
      ? {
          latestResolvedGaps: opts.latestResolvedGaps
            .map((g) => g.trim())
            .filter(Boolean)
            .slice(0, 40),
        }
      : {}),
    ...(typeof opts.planningAttempts === "number"
      ? { planningAttempts: opts.planningAttempts }
      : {}),
    ...(opts.planningStartedAt
      ? { planningStartedAt: opts.planningStartedAt }
      : {}),
    fingerprint: `planning-${kind}-${fingerprint}`,
    codingAgentShouldFix: true,
    tags: [
      "planning",
      opts.stage,
      kind,
      ...(opts.faultLeg ? [`fault-leg-${opts.faultLeg}`] : []),
    ],
    phaseId: opts.phaseId,
    runId: opts.runId,
    updatedAt: new Date().toISOString(),
  };
}
export function readDiagnosis(
  projectRoot: string,
  runId: string,
): PersistedDiagnosis | null {
  const path = diagnosisPath(projectRoot, runId);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as PersistedDiagnosis;
  } catch {
    return null;
  }
}
export function readLatestDiagnosisForPhase(
  projectRoot: string,
  phaseId: string,
): PersistedDiagnosis | null {
  const path = phaseDiagnosisPath(projectRoot, phaseId);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as PersistedDiagnosis;
  } catch {
    return null;
  }
}
export function appendRunLog(
  projectRoot: string,
  runId: string,
  line: string,
): void {
  ensureRunDir(projectRoot, runId);
  const path = runLogPath(projectRoot, runId);
  writeFileSync(path, `${line}\n`, { flag: "a", encoding: "utf-8" });
}
export function readRunLog(projectRoot: string, runId: string): string {
  const path = runLogPath(projectRoot, runId);
  if (!existsSync(path)) return "";
  return readFileSync(path, "utf-8");
}
export function writeRunMemory(
  projectRoot: string,
  runId: string,
  entries: IterationMemoryEntry[],
): void {
  ensureRunDir(projectRoot, runId);
  writeFileSync(
    runMemoryPath(projectRoot, runId),
    JSON.stringify(entries, null, 2),
    "utf-8",
  );
}
export function readRunMemory(
  projectRoot: string,
  runId: string,
): IterationMemoryEntry[] {
  const path = runMemoryPath(projectRoot, runId);
  if (!existsSync(path)) return [];
  return JSON.parse(readFileSync(path, "utf-8")) as IterationMemoryEntry[];
}
