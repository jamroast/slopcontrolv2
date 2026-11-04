import { createHash } from "node:crypto";

/**
 * Persisted diagnosis shape. Lives in its own module (not the index barrel)
 * so modules that both the barrel re-exports and that need the type can
 * import it without a circular reference.
 */
export type PersistedDiagnosis = {
  audience: "operator" | "coding";
  operatorActions: string[];
  class: string;
  confidence: string;
  title: string;
  rootCause: string;
  evidence: string;
  nextActions: string;
  fingerprint: string;
  codingAgentShouldFix: boolean;
  /** Classifier: fixable by harness/environment (deps, services, ports). */
  harnessRecoverable?: boolean;
  /** Classifier tags for coding-retry routing (long-lived, host-utility, …). */
  tags?: string[];
  /**
   * Structured planning gaps (judge findings / gate issues). Authoritative for
   * retry_draft + self-heal feedback: a gap may contain "; ", which a flat
   * "; "-joined detail cannot round-trip losslessly.
   */
  issues?: string[];
  /**
   * Cumulative unresolved planning gaps, accumulated across verdicts rather
   * than overwritten each round. A gap only leaves when a later verdict lists
   * it in resolvedGaps — never silently forgotten.
   */
  openIssues?: string[];
  /** Cumulative research-attributed gaps (stale on research regen). */
  researchIssues?: string[];
  /** Cumulative draft-attributed gaps (survive research regen). */
  draftIssues?: string[];
  /**
   * THIS verdict's research-attributed gaps (not cumulative). The cumulative
   * ledger accretes judge rewordings of the same underlying fault across
   * rounds; the latest split is what the next leg must act on. Persisted only
   * when the judge returned an attribution split.
   */
  latestResearchIssues?: string[];
  /** THIS verdict's draft-attributed gaps (not cumulative) — see above. */
  latestDraftIssues?: string[];
  /** Research re-runs that did not unblock the phase (budget for A3). */
  researchReruns?: number;
  /**
   * Normalized fingerprint of the draft-gate rejection set (see
   * `draftIssuesFingerprint`). Durable on the PHASE diagnosis copy only — the
   * draft-gate circuit breaker compares it with the CURRENT rejection set to
   * decide whether another automatic re-draft can make progress.
   */
  retryFingerprint?: string;
  /**
   * Automatic re-drafts already spent on `retryFingerprint`. Resets to 0 when
   * the rejection set changes (a genuinely different fault still retries) and
   * when the operator issues an informed `retry_draft` after `blocked`.
   */
  retryCount?: number;
  /**
   * SHA-256 hex of the RESEARCH.md body at the time this diagnosis was
   * written. seedPriorQualityGaps invalidates research-attributed gaps only
   * when the content changed — mtime is unreliable (rewrite-same-content,
   * agent timestamps, touch).
   */
  researchHash?: string;
  failingStep?: {
    name: string;
    command?: string;
    exitCode: number;
    /** Stable id matching verify_steps[].id when present. */
    stepId?: string;
  };
  phaseId?: string;
  runId?: string;
  updatedAt: string;
};

/** Cumulative planning-gap ledger (research vs draft attribution split). */
export type PlanningIssueLedger = {
  openIssues: string[];
  researchIssues: string[];
  draftIssues: string[];
};

/**
 * Whitespace/punctuation-insensitive identity for a gap string: lower-cased,
 * code fences and stray punctuation collapsed, so judge rewordings like
 * `token \`npm test\`` vs `token npm test.` dedupe to one ledger entry.
 */
export function normalizeGap(gap: string): string {
  return gap
    .trim()
    .toLowerCase()
    .replace(/[`*_"'(),.;:\[\]{}<>!]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** SHA-256 hex of a document body (staleness key for RESEARCH.md). */
export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * Stable fingerprint for a draft-gate rejection SET (order/whitespace/case
 * insensitive), mirroring `planningGateIssueFingerprint` in the orchestrator.
 *
 * The detail-based `fingerprint` on the diagnosis hashes prose, so a judge
 * rewording of the same underlying fault yields a new hash and an identical
 * rejection bounces between runs forever. This helper keys off the normalized
 * set instead, which is what the draft-gate circuit breaker compares.
 */
/** Identical draft-gate rejection sets allowed before escalating to `blocked`. */
export const DRAFT_RETRY_FINGERPRINT_LIMIT = 2;

/**
 * What `retry_draft` should do given the last persisted rejection fingerprint
 * and the current rejection set.
 *
 * - `escalate`: the same rejection set has already been re-drafted
 *   `DRAFT_RETRY_FINGERPRINT_LIMIT` times — another identical attempt cannot
 *   converge, so stop and surface the operator gate.
 * - `retry`: a genuinely different rejection (fresh budget) or an
 *   operator-informed retry after the run already escalated.
 */
export type DraftRetryGateDecision =
  | { action: "escalate"; fingerprint: string; retryCount: number }
  | { action: "retry"; fingerprint: string; retryCount: number };

export function decideDraftRetryGate(opts: {
  /** CURRENT draft-gate rejection set (already trimmed). */
  draftIssues: string[];
  /** `retryFingerprint` from the persisted phase diagnosis, if any. */
  priorFingerprint?: string;
  /** `retryCount` from the persisted phase diagnosis, if any. */
  priorRetryCount?: number;
  /** True when the operator explicitly retried an already-`blocked` run. */
  operatorInformed?: boolean;
}): DraftRetryGateDecision {
  const fingerprint = draftIssuesFingerprint(opts.draftIssues);
  const priorRetryCount = opts.priorRetryCount ?? 0;
  const sameRejection =
    fingerprint.length > 0 && opts.priorFingerprint === fingerprint;
  if (
    !opts.operatorInformed &&
    sameRejection &&
    priorRetryCount >= DRAFT_RETRY_FINGERPRINT_LIMIT
  ) {
    return { action: "escalate", fingerprint, retryCount: priorRetryCount };
  }
  return {
    action: "retry",
    fingerprint,
    retryCount: sameRejection && !opts.operatorInformed ? priorRetryCount + 1 : 1,
  };
}

export function draftIssuesFingerprint(draftIssues: string[]): string {
  const normalized = draftIssues
    .map((issue) => issue.replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join("|");
  if (!normalized) return "";
  return sha256Hex(normalized).slice(0, 16);
}

function mergeGapSet(
  prev: string[],
  added: string[],
  resolved: Set<string>,
): string[] {
  // Preserve first-seen wording; drop anything the judge verified as resolved.
  const out = new Map<string, string>();
  for (const g of prev) {
    const n = normalizeGap(g);
    if (n) out.set(n, g);
  }
  for (const g of added) {
    const n = normalizeGap(g);
    if (n && !out.has(n)) out.set(n, g);
  }
  for (const key of out.keys()) {
    if (resolved.has(key)) out.delete(key);
  }
  return [...out.values()];
}

/**
 * Accumulate a verdict into the phase's open-issue ledger: union the new gaps
 * with the prior set, then subtract the judge-verified resolvedGaps. Nothing
 * leaves except a resolvedGaps match — a gap can no longer be forgotten and
 * rediscovered a later round.
 */
export function mergePlanningIssueLedger(
  prev: PlanningIssueLedger | null,
  verdict: {
    gaps: string[];
    resolvedGaps: string[];
    researchFaults: string[];
    draftFaults: string[];
  },
): PlanningIssueLedger {
  const resolved = new Set((verdict.resolvedGaps ?? []).map(normalizeGap));
  // Un-attributed gaps: the judge rejected but filled neither attribution list.
  // faultLegFromPhaseQualityVerdict defaults that case to draft; mirror it by
  // folding the raw gaps into draftIssues. When an attribution IS present we
  // trust it — the judge may word `gaps` differently than the split, so matching
  // gaps→attribution by text would double-count a reworded gap.
  const hasAttribution =
    (verdict.researchFaults?.length ?? 0) > 0 ||
    (verdict.draftFaults?.length ?? 0) > 0;
  const unAttributed = hasAttribution ? [] : (verdict.gaps ?? []);
  const researchIssues = mergeGapSet(
    prev?.researchIssues ?? [],
    verdict.researchFaults ?? [],
    resolved,
  );
  const draftIssues = mergeGapSet(
    prev?.draftIssues ?? [],
    [...(verdict.draftFaults ?? []), ...unAttributed],
    resolved,
  );
  // openIssues is the union of the two attribution buckets — deriving it from
  // the split (not the raw `gaps`, which the judge may word differently than
  // its researchFaults/draftFaults) keeps the research-regen subtraction in
  // seedPriorQualityGaps aligned with the seeded gaps.
  const union = new Map<string, string>();
  for (const g of [...researchIssues, ...draftIssues]) {
    union.set(normalizeGap(g), g);
  }
  // Preserve prior openIssues entries that are still unresolved but were never
  // attributed (e.g. a legacy verdict written before the split existed).
  for (const g of prev?.openIssues ?? []) {
    const n = normalizeGap(g);
    if (!resolved.has(n) && !union.has(n)) union.set(n, g);
  }
  return { openIssues: [...union.values()], researchIssues, draftIssues };
}
