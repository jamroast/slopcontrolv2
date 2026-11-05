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
  /**
   * Semantic gap identity map: normalizeGap(gap) → canonical gapId. Reworded
   * judge rejections of the same underlying fault share one canonical id
   * (assigned by the planning gap reconciler), so the draft-gate circuit
   * breaker can fingerprint the rejection SET semantically instead of by
   * literal text.
   */
  gapIdentities?: Record<string, string>;
  /**
   * Cumulative judge self-contradictions detected by the reconciler (a new
   * gap that conflicts with a prior gap, a judge-prescribed fix, a resolved
   * gap, or a deterministic ground-truth fact). Feeds the planning-deadlock
   * escalation — a judge arguing with itself cannot be converged against.
   */
  contradictions?: PlanningGapContradiction[];
  /**
   * Gaps the rejection arbiter refused to reproduce in the LATEST verdict
   * (excluded from the binding set, kept for audit). Replaced each verdict.
   */
  contestedRejections?: string[];
  /** Last verdict's suggestedFixes — fed back to the judge so it can see its
   * own prescriptions (anti flip-flop convergence context). */
  latestSuggestedFixes?: string[];
  /** Last verdict's resolvedGaps — fed back so a resolved finding stays
   * resolved across retry_draft boundaries. */
  latestResolvedGaps?: string[];
  /**
   * Cumulative planning draft attempts for this phase, across retry_draft
   * boundaries (per-attempt budgets reset every retry; this one does not).
   */
  planningAttempts?: number;
  /**
   * ISO timestamp of the FIRST planning failure for this phase — the anchor
   * for the cumulative planning wall-clock budget (never reset by retries;
   * cleared only by an operator-informed retry after escalation).
   */
  planningStartedAt?: string;
};

/** A judge gap in conflict with an earlier verdict / fix / ground truth. */
export type PlanningGapContradiction = {
  /** The current gap text (verbatim from the latest verdict). */
  gap: string;
  /** What it conflicts with: prior gap/fix wording or a deterministic fact. */
  conflictsWith: string;
  /** "prior-gap" | "suggested-fix" | "resolved-gap" | "ground-truth" */
  source: string;
  /** Reconciler note (why this is a contradiction). */
  note?: string;
  /** Which planning leg produced it (draft | research). */
  leg?: string;
  /** ISO timestamp. */
  at: string;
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
  /**
   * Semantic identity map from the phase diagnosis. When supplied, the
   * rejection set is fingerprinted by canonical gap id, so a judge that
   * rewords the same underlying fault trips the breaker instead of resetting
   * it. Absent → literal-text fingerprint (legacy behaviour).
   */
  gapIdentities?: Record<string, string>;
}): DraftRetryGateDecision {
  const fingerprint = opts.gapIdentities
    ? semanticGapSetFingerprint(opts.draftIssues, opts.gapIdentities)
    : draftIssuesFingerprint(opts.draftIssues);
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

/**
 * The rejection set the `retry_draft` gate fingerprints from a persisted
 * phase diagnosis. Preference order mirrors the orchestrator's own
 * fingerprint input: this verdict's draft-attributed split, then the
 * cumulative draft ledger, then the raw structured issue list. EMPTY arrays
 * must fall through, not shadow: a non-judge gate failure (e.g. the Change
 * Intent gate) carries an empty cumulative draft ledger forward while the
 * rejection set it fingerprinted lives on `issues` — fingerprinting []
 * would disable the breaker entirely.
 */
export function selectDraftRetryIssueSet(
  diagnosis: Pick<
    PersistedDiagnosis,
    "latestDraftIssues" | "draftIssues" | "issues"
  >,
): string[] {
  const set =
    Array.isArray(diagnosis.latestDraftIssues) &&
    diagnosis.latestDraftIssues.length > 0
      ? diagnosis.latestDraftIssues
      : Array.isArray(diagnosis.draftIssues) && diagnosis.draftIssues.length > 0
        ? diagnosis.draftIssues
        : (diagnosis.issues ?? []);
  return set.map((issue) => issue.trim()).filter(Boolean);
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

/* ------------------------------------------------------------------ */
/* Semantic gap identities (reconciler-fed circuit-breaker fingerprint). */
/* ------------------------------------------------------------------ */

/**
 * Canonical identity for a gap, derived from its normalized wording. Gaps the
 * reconciler judges to be rewordings of one underlying fault share the FIRST
 * wording's canonical id (see applyGapIdentityMatches), so the breaker sees
 * one stable fault instead of a fresh rejection each round.
 */
export function canonicalGapId(gap: string): string {
  return sha256Hex(normalizeGap(gap)).slice(0, 12);
}

/**
 * Fold reconciler matches into the identity map. A `same`-classified gap
 * inherits its matched prior's canonical id; anything else keeps (or gains)
 * its own. Pure: returns a new map.
 */
export function applyGapIdentityMatches(
  identities: Record<string, string> | undefined,
  matches: Array<{ gap: string; matchesGap?: string }>,
): Record<string, string> {
  const next: Record<string, string> = { ...(identities ?? {}) };
  for (const match of matches) {
    const key = normalizeGap(match.gap ?? "");
    if (!key) continue;
    const matched = (match.matchesGap ?? "").trim();
    if (matched) {
      const priorKey = normalizeGap(matched);
      const priorId = next[priorKey] ?? canonicalGapId(matched);
      if (priorKey) next[priorKey] = priorId;
      next[key] = priorId;
    } else {
      next[key] = next[key] ?? canonicalGapId(match.gap);
    }
  }
  return next;
}

/**
 * Fingerprint a rejection SET by canonical gap identity: reworded rejections
 * of an already-seen fault hash identically, so the draft-gate circuit
 * breaker trips on the second semantically-identical rejection regardless of
 * judge phrasing drift. Unmapped gaps fall back to their own canonical id
 * (degrades to today's literal behaviour when the reconciler never ran).
 */
export function semanticGapSetFingerprint(
  gaps: string[],
  identities: Record<string, string> | undefined,
): string {
  const ids = new Set<string>();
  for (const gap of gaps) {
    const trimmed = (gap ?? "").trim();
    if (!trimmed) continue;
    const id = identities?.[normalizeGap(trimmed)] ?? canonicalGapId(trimmed);
    if (id) ids.add(id);
  }
  if (ids.size === 0) return "";
  return sha256Hex([...ids].sort().join("|")).slice(0, 16);
}

/** Unarbitrated judge self-contradictions tolerated before deadlock. */
export const PLANNING_CONTRADICTION_DEADLOCK_LIMIT = 3;

/** Merge new contradictions into the cumulative set (dedupe by gap+conflict). */
export function mergePlanningContradictions(
  prior: PlanningGapContradiction[] | undefined,
  added: PlanningGapContradiction[],
  cap = 24,
): PlanningGapContradiction[] {
  const out = new Map<string, PlanningGapContradiction>();
  for (const c of prior ?? []) {
    out.set(`${normalizeGap(c.gap)}::${normalizeGap(c.conflictsWith)}`, c);
  }
  for (const c of added) {
    const key = `${normalizeGap(c.gap)}::${normalizeGap(c.conflictsWith)}`;
    if (key !== "::") out.set(key, c);
  }
  return [...out.values()].slice(-cap);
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

/* ------------------------------------------------------------------ */
/* Planning deadlock: cumulative cross-retry budget + contradiction cap. */
/* ------------------------------------------------------------------ */

/** Which cumulative planning budget tripped (the deadlock diagnosis axis). */
export type PlanningDeadlockReason =
  | "attempts"
  | "cumulative-ms"
  | "contradictions";

export type PlanningDeadlockDecision =
  | { deadlocked: true; reason: PlanningDeadlockReason; detail: string }
  | { deadlocked: false };

/**
 * Cross-retry planning deadlock: per-attempt budgets (wall-clock, self-heal
 * rounds) reset on every retry_draft, so a judgement impasse can loop for
 * hours. This gate is the cumulative envelope — total draft attempts, total
 * wall-clock since the first planning failure, and unarbitrated judge
 * self-contradictions — after which the phase escalates to a blocked
 * `planning-deadlock` diagnosis instead of another blind retry.
 */
export function decidePlanningDeadlock(opts: {
  /** Cumulative draft attempts recorded on the phase diagnosis. */
  planningAttempts: number;
  /** ISO timestamp of the first planning failure (cumulative clock anchor). */
  planningStartedAt?: string;
  /** Cumulative unarbitrated contradictions on the phase diagnosis. */
  contradictionCount: number;
  budget: { phaseMaxAttempts: number; cumulativeMs: number };
  nowMs?: number;
}): PlanningDeadlockDecision {
  const { budget } = opts;
  if (
    budget.phaseMaxAttempts > 0 &&
    opts.planningAttempts >= budget.phaseMaxAttempts
  ) {
    return {
      deadlocked: true,
      reason: "attempts",
      detail:
        `Phase has burned ${opts.planningAttempts} planning draft attempts ` +
        `(budget ${budget.phaseMaxAttempts}) without a judge-passing draft.`,
    };
  }
  if (opts.planningStartedAt && budget.cumulativeMs > 0) {
    const started = Date.parse(opts.planningStartedAt);
    const now = opts.nowMs ?? Date.now();
    if (Number.isFinite(started) && now - started >= budget.cumulativeMs) {
      return {
        deadlocked: true,
        reason: "cumulative-ms",
        detail:
          `Phase planning has been failing for ` +
          `${Math.round((now - started) / 60_000)}m cumulative ` +
          `(budget ${Math.round(budget.cumulativeMs / 60_000)}m).`,
      };
    }
  }
  if (opts.contradictionCount >= PLANNING_CONTRADICTION_DEADLOCK_LIMIT) {
    return {
      deadlocked: true,
      reason: "contradictions",
      detail:
        `The planning judge produced ${opts.contradictionCount} unresolved ` +
        `self-contradictions (gaps conflicting with its own prior verdicts, ` +
        `prescribed fixes, or deterministic ground truth).`,
    };
  }
  return { deadlocked: false };
}

/** 409 body for a refused blind retry_draft while a planning deadlock stands. */
export interface PlanningDeadlockRetryRefusal {
  error: "planning_deadlock";
  message: string;
  hint: string;
  suggestedTools: string[];
  deadlock: {
    title?: string;
    contradictions: PlanningGapContradiction[];
    contestedRejections: string[];
    openIssues: string[];
    planningAttempts: number;
    planningStartedAt?: string;
  };
}

/**
 * retry_draft admission while a planning-deadlock diagnosis stands:
 * - `refuse` — a blind retry (the chat auto-retry on failed/interrupted):
 *   the loop already proved it cannot learn its way out; the refusal body
 *   names the impasse and the input-changing exits.
 * - `allow` with `informedReset` — an explicit operator retry from the
 *   `blocked` surface: the caller resets the cumulative budget + contradiction
 *   ledger so the retry is not instantly re-deadlocked by what the operator
 *   has now seen.
 */
export type PlanningDeadlockRetryGateDecision =
  | { action: "refuse"; refusal: PlanningDeadlockRetryRefusal }
  | { action: "allow"; informedReset: boolean };

export function decidePlanningDeadlockRetryGate(opts: {
  /** Current run stage. */
  stage: string | undefined;
  /** Latest phase diagnosis, when one exists. */
  diagnosis: PersistedDiagnosis | null;
}): PlanningDeadlockRetryGateDecision {
  const diagnosis = opts.diagnosis;
  const deadlocked = (diagnosis?.tags ?? []).includes("planning-deadlock");
  if (!deadlocked) return { action: "allow", informedReset: false };
  if (opts.stage === "blocked") return { action: "allow", informedReset: true };
  return {
    action: "refuse",
    refusal: {
      error: "planning_deadlock",
      message:
        "The planning loop is in a judgement deadlock and refused to keep retrying blindly. " +
        "Inspect the contradiction set + open-issue ledger (get_operator_suggestions / diagnosis.contradictions), " +
        "then break the deadlock by changing an INPUT: rerun_research with clarification, revise the ask / Change Intent, " +
        "or correct the contested facts. retry_draft from the blocked surface is an informed retry.",
      hint: "get_operator_suggestions",
      suggestedTools: [
        "get_operator_suggestions",
        "get_run",
        "rerun_research",
        "retry_draft",
      ],
      deadlock: {
        ...(diagnosis?.title ? { title: diagnosis.title } : {}),
        contradictions: (diagnosis?.contradictions ?? []).slice(0, 12),
        contestedRejections: (diagnosis?.contestedRejections ?? []).slice(
          0,
          12,
        ),
        openIssues: (diagnosis?.openIssues ?? []).slice(0, 20),
        planningAttempts: diagnosis?.planningAttempts ?? 0,
        ...(diagnosis?.planningStartedAt
          ? { planningStartedAt: diagnosis.planningStartedAt }
          : {}),
      },
    },
  };
}
