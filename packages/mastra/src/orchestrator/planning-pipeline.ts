/**
 * Planning pipeline self-heal: fault routing and judge retry helpers.
 */

import { createHash } from "node:crypto";
import { isSpecificationAsk, PLANNING_AUTOMATED_CHECKS_RULES, normalizeGap } from "@slopcontrol/artifacts";
import { isChatJsonTimeoutError } from "@slopcontrol/llm";

export type PlanningFaultLeg = "none" | "research" | "draft" | "both";

/**
 * Detect broken agent output (empty or chat-preamble with no extractable
 * markdown document). Returns a human-readable reason, or null when the
 * output contains a usable markdown document (a `# ` heading or a fenced
 * ```markdown / ```md block).
 */
export function brokenOutputReason(text: string | null): string | null {
  if (text == null) return "empty output";
  const trimmed = text.trim();
  if (!trimmed) return "empty output";
  const hasHeading = /^#\s+/m.test(trimmed);
  const hasFence = /```(?:markdown|md)\s*\n[\s\S]*?```/i.test(trimmed);
  if (!hasHeading && !hasFence) {
    return "no markdown document (chat preamble only)";
  }
  return null;
}

/**
 * Per-phase planning-loop budget, resolved once per phase and consulted at
 * every loop boundary. One record instead of scattered constants so an
 * operator can tune the whole envelope (and so the exhausted-budget
 * diagnosis can carry the full policy, not one magic number).
 */
export interface PlanningBudget {
  /** Max repair legs per quality-gate critic loop. */
  legRetries: number;
  /** Max outer self-heal rounds (research → draft → intent gate). */
  selfHealRounds: number;
  /** Max research re-runs for a phase before failing closed. */
  researchReruns: number;
  /**
   * Wall-clock budget for one phase's whole planning loop, checked at loop
   * boundaries (self-heal round tops, critic-loop judgement boundaries).
   */
  wallClockMs: number;
  /**
   * CROSS-RETRY cumulative draft attempts per phase. Per-attempt budgets
   * (wallClockMs, selfHealRounds) reset on every retry_draft, so an operator
   * agent re-issuing retry_draft defeats them; this envelope spans retries.
   * Exceeding it escalates to a planning-deadlock blocked diagnosis.
   */
  phaseMaxAttempts: number;
  /**
   * CROSS-RETRY cumulative wall-clock per phase, anchored at the first
   * planning failure (planningStartedAt). Exceeding it escalates to a
   * planning-deadlock blocked diagnosis.
   */
  cumulativeMs: number;
}

export const DEFAULT_PLANNING_BUDGET: PlanningBudget = {
  legRetries: 2,
  selfHealRounds: 3,
  researchReruns: 2,
  // Generous default: a planning round runs several multi-minute agent turns.
  wallClockMs: 60 * 60 * 1000,
  // Six full draft attempts across retries is a judgement impasse, not bad
  // luck — escalate with the open ledger instead of a seventh blind retry.
  phaseMaxAttempts: 6,
  // Three hours of cumulative failing planning (the 228 incident ran 13h56m).
  cumulativeMs: 3 * 60 * 60 * 1000,
};

const budgetEnvInt = (raw: string | undefined, fallback: number): number => {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
};

/** Resolve the planning budget with per-knob env overrides (fail to defaults). */
export function resolvePlanningBudget(
  env: NodeJS.ProcessEnv = process.env,
): PlanningBudget {
  return {
    legRetries: budgetEnvInt(
      env.SLOPCONTROL_PLANNING_LEG_RETRIES,
      DEFAULT_PLANNING_BUDGET.legRetries,
    ),
    selfHealRounds: budgetEnvInt(
      env.SLOPCONTROL_PLANNING_SELF_HEAL_ROUNDS,
      DEFAULT_PLANNING_BUDGET.selfHealRounds,
    ),
    researchReruns: budgetEnvInt(
      env.SLOPCONTROL_PLANNING_RESEARCH_RERUNS,
      DEFAULT_PLANNING_BUDGET.researchReruns,
    ),
    wallClockMs: budgetEnvInt(
      env.SLOPCONTROL_PLANNING_WALL_CLOCK_MS,
      DEFAULT_PLANNING_BUDGET.wallClockMs,
    ),
    phaseMaxAttempts: budgetEnvInt(
      env.SLOPCONTROL_PLANNING_PHASE_MAX_ATTEMPTS,
      DEFAULT_PLANNING_BUDGET.phaseMaxAttempts,
    ),
    cumulativeMs: budgetEnvInt(
      env.SLOPCONTROL_PLANNING_CUMULATIVE_MS,
      DEFAULT_PLANNING_BUDGET.cumulativeMs,
    ),
  };
}

/** Back-compat aliases (existing call sites / tests) — prefer PlanningBudget. */
export const MAX_PLANNING_SELF_HEAL_ROUNDS = DEFAULT_PLANNING_BUDGET.selfHealRounds;
export const MAX_PLANNING_LEG_RETRIES = DEFAULT_PLANNING_BUDGET.legRetries;
export const MAX_PLANNING_RESEARCH_RERUNS = DEFAULT_PLANNING_BUDGET.researchReruns;

/** Which budget knob ran out — the unified exhausted-budget diagnosis axis. */
export type PlanningBudgetKnob =
  | "leg-retries"
  | "self-heal-rounds"
  | "research-reruns"
  | "wall-clock";

/** One exhausted-budget detail message per knob (same shape everywhere). */
export function planningBudgetExhaustedDetail(opts: {
  knob: PlanningBudgetKnob;
  budget: PlanningBudget;
  phaseId: string;
}): string {
  const { knob, budget, phaseId } = opts;
  switch (knob) {
    case "research-reruns":
      return `Phase ${phaseId} exceeded ${budget.researchReruns} research re-runs without producing a judge-passing draft. The research leg keeps being rejected — surface the unresolved gaps to the operator rather than looping.`;
    case "wall-clock":
      return `Phase ${phaseId} planning exceeded its wall-clock budget of ${Math.round(budget.wallClockMs / 60_000)}m without producing a judge-passing draft. Surface the unresolved gaps to the operator rather than looping.`;
    case "self-heal-rounds":
      return `Phase ${phaseId} exhausted ${budget.selfHealRounds} planning self-heal rounds without producing a judge-passing draft. Surface the unresolved gaps to the operator rather than looping.`;
    case "leg-retries":
      return `Phase ${phaseId} exhausted ${budget.legRetries} leg-repair retries in a planning quality loop. Surface the unresolved gaps to the operator rather than looping.`;
  }
}

/** Max JSON judge retries on infra/parse failure before fail-closed. */
export const MAX_PLANNING_JUDGE_RETRIES = 3;

/** Wall-clock for research / phase-planner agent turns (cloud models can run 5+ min). */
export const PLANNING_AGENT_TIMEOUT_MS = 600_000;

export function planningAgentRunOpts(maxSteps: number): {
  maxSteps: number;
  timeoutMs: number;
} {
  return { maxSteps, timeoutMs: PLANNING_AGENT_TIMEOUT_MS };
}

const INFRA_ISSUE_RE =
  /could not be verified|unreadable judge|LLM judge failed|judge failed/i;

/** Thrown when a planning judge call errors on every retry without a verdict. */
export class PlanningJudgeInfraError extends Error {
  constructor(readonly rootCause: unknown) {
    const detail =
      rootCause instanceof Error
        ? rootCause.message
        : String(rootCause ?? "unknown");
    super(`Planning judge failed with no verdict: ${detail}`);
    this.name = "PlanningJudgeInfraError";
  }
}

/** Human-readable detail from an unknown judge error (for logs/diagnoses). */
export function planningJudgeErrorDetail(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function isPlanningJudgeInfraIssue(issue: string): boolean {
  return INFRA_ISSUE_RE.test(issue);
}

export function mergeFaultLegs(
  ...legs: Array<PlanningFaultLeg | undefined>
): PlanningFaultLeg {
  const set = new Set(legs.filter(Boolean));
  if (set.has("both") || (set.has("research") && set.has("draft"))) {
    return "both";
  }
  if (set.has("research")) return "research";
  if (set.has("draft")) return "draft";
  return "none";
}

export function formatJudgeFeedbackBlock(opts: {
  title: string;
  gaps: string[];
  suggestedFixes?: string[];
}): string {
  if (opts.gaps.length === 0) return "";
  const fixes =
    opts.suggestedFixes && opts.suggestedFixes.length > 0
      ? opts.suggestedFixes.map((s, i) => `- ${s}`).join("\n")
      : "";
  return `${opts.title}:
${opts.gaps.map((g) => `- ${g}`).join("\n")}${fixes ? `\nSuggested fixes:\n${fixes}` : ""}`;
}

export function researchQualityRetryPrompt(opts: {
  intentBlock: string;
  description: string;
  researchPath: string;
  researchDate: string;
  judgeFeedback: string;
}): string {
  return `Your previous RESEARCH.md failed the quality judge.
${opts.judgeFeedback}

Rewrite the FULL RESEARCH.md. Rules:
- Use Date: ${opts.researchDate} near the top.
- Include verified file paths, proposed Automated Checks for PHASE, risks, and concrete uiMount decisions.
- write_file path: ${opts.researchPath}
- Also return the same markdown starting with #.
- End with RESEARCH_COMPLETE.

${opts.intentBlock}

Change request:
${opts.description}`;
}

export function phaseQualityRetryPrompt(opts: {
  canonicalPath: string;
  intentBlock: string;
  description: string;
  research: string;
  judgeFeedback: string;
  /** Toolchain-rendered checks contract (defaults to the node-default rules). */
  checkRules?: string;
  /**
   * Values the operator's own research / a prior rejection already superseded.
   * Rendered so the re-draft stops reproducing the stale values the judge keeps
   * flagging.
   */
  correctedFacts?: CorrectedFact[];
  /**
   * Prior draft-gate judge gaps. Rendered as binding verbatim constraints so an
   * in-loop critic repair reproduces the judge's exact corrections.
   */
  priorJudgeIssues?: string[];
}): string {
  const corrected = formatCorrectedFactsBlock(opts.correctedFacts ?? []);
  const verbatim = verbatimDirectivesFromJudgeIssues(opts.priorJudgeIssues ?? []);
  const binding = bindingCorrectionsInstruction(opts.priorJudgeIssues ?? []);
  const bindingLines = [verbatim, binding].filter(Boolean).join("");
  const bindingSection = bindingLines ? `\n${bindingLines}` : "";
  return `Your previous PHASE.md failed the quality judge.
${opts.judgeFeedback}
${corrected}${bindingSection}
Rewrite the FULL PHASE.md starting with \`# Phase …\` — output ONLY the markdown document.
If you use write_file, path must be exactly: ${opts.canonicalPath}
Required sections: ## Scope, ## File Changes, ## Success Criteria, ## Automated Checks (bash fence), ## Blueprint Deltas.
Base Scope/File Changes ONLY on the RESEARCH below.
${opts.intentBlock}
${opts.checkRules ?? PLANNING_AUTOMATED_CHECKS_RULES}
End with PHASE_COMPLETE.

Description:
${opts.description}

Research:
${opts.research}`;
}

const JUDGE_PARSE_OR_EMPTY_RE =
  /parse failed|empty content|timed out|no verdict/i;

/* ------------------------------------------------------------------ */
/* Section-scoped repair — rewrite only the judge-faulted sections.      */
/* ------------------------------------------------------------------ */

/** PHASE.md sections a section-scoped repair may rewrite (others frozen). */
export const REPAIRABLE_PHASE_SECTIONS = [
  "Scope",
  "File Changes",
  "Success Criteria",
  "Automated Checks",
  "Blueprint Deltas",
] as const;

/**
 * Map a verdict's binding gaps to the PHASE.md sections whose rewrite closes
 * them (judge-attributed via `gapsDetailed`). Returns null when any binding
 * gap lacks a valid repairable-section attribution — the caller falls back
 * to a full rewrite rather than guessing (never a keyword/regex mapping:
 * section attribution is the judge's structured output, validated here).
 */
export function faultSectionsFromVerdict(verdict: {
  gaps: string[];
  gapsDetailed?: Array<{ gap: string; section: string }>;
}): string[] | null {
  if (verdict.gaps.length === 0 || !verdict.gapsDetailed?.length) return null;
  const byGap = new Map(verdict.gapsDetailed.map((d) => [d.gap, d.section]));
  const sections: string[] = [];
  const seen = new Set<string>();
  for (const gap of verdict.gaps) {
    const raw = byGap.get(gap);
    if (!raw) return null;
    const name = raw.replace(/^#+\s*/, "").trim().toLowerCase();
    const canonical = REPAIRABLE_PHASE_SECTIONS.find(
      (s) => s.toLowerCase() === name,
    );
    if (!canonical) return null;
    if (!seen.has(canonical)) {
      seen.add(canonical);
      sections.push(canonical);
    }
  }
  return sections;
}

/** One `## ` section of a markdown document. */
export interface MarkdownSection {
  /** Heading text without the leading `## ` (trimmed). */
  heading: string;
  /** Content after the heading line, up to (not incl.) the next `## ` or EOF. */
  body: string;
}

/**
 * Fence-aware `## ` splitter: headings inside ``` fences (heredocs, commented
 * examples) never split. Structural markdown extraction only.
 */
export function splitMarkdownSections(doc: string): {
  preamble: string;
  sections: MarkdownSection[];
} {
  const lines = (doc ?? "").replace(/\r\n/g, "\n").split("\n");
  const preamble: string[] = [];
  const sections: MarkdownSection[] = [];
  let inFence = false;
  let current: MarkdownSection | null = null;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (!inFence && /^##\s+/.test(line)) {
      current = { heading: line.replace(/^##\s+/, "").trim(), body: "" };
      sections.push(current);
      continue;
    }
    if (current) {
      current.body += `${line}\n`;
    } else {
      preamble.push(line);
    }
  }
  for (const section of sections) section.body = section.body.replace(/\s+$/, "");
  return { preamble: preamble.join("\n").replace(/\s+$/, ""), sections };
}

/**
 * Splice replacement sections into the current doc: allowed (faulted)
 * sections are swapped wholesale; every other section stays byte-frozen.
 * Returns null when a required replacement is missing — the caller falls
 * back to a full rewrite.
 */
export function splicePhaseDocSections(opts: {
  currentDoc: string;
  replacementText: string;
  /** Canonical section names allowed to change (fault attribution). */
  sections: string[];
}): { doc: string; replaced: string[] } | null {
  const current = splitMarkdownSections(opts.currentDoc);
  const replacement = splitMarkdownSections(opts.replacementText);
  const allowed = new Map(
    opts.sections.map((name) => [name.toLowerCase(), name] as const),
  );
  const replByKey = new Map(
    replacement.sections.map((s) => [s.heading.toLowerCase(), s] as const),
  );
  const replaced: string[] = [];
  const outSections: MarkdownSection[] = [];
  for (const section of current.sections) {
    const key = section.heading.toLowerCase();
    const canonical = allowed.get(key);
    if (!canonical) {
      outSections.push(section);
      continue;
    }
    const repl = replByKey.get(key);
    if (!repl) return null;
    outSections.push(repl);
    replaced.push(canonical);
  }
  // A faulted section absent from the current doc must be supplied (append).
  for (const [key, canonical] of allowed) {
    if (current.sections.some((s) => s.heading.toLowerCase() === key)) continue;
    const repl = replByKey.get(key);
    if (!repl) return null;
    outSections.push(repl);
    replaced.push(canonical);
  }
  const doc = `${[
    current.preamble,
    ...outSections.map((s) => `## ${s.heading}\n${s.body}`),
  ]
    .filter((part) => part.trim().length > 0)
    .join("\n\n")}\n`;
  return { doc, replaced };
}

/**
 * Section-scoped repair prompt: rewrite ONLY the judge-faulted sections.
 * The frozen remainder of the document is not shown as editable output —
 * the agent returns replacement section text, never the full doc.
 */
export function phaseQualitySectionRepairPrompt(opts: {
  intentBlock: string;
  description: string;
  research: string;
  judgeFeedback: string;
  /** Canonical section names to rewrite (from faultSectionsFromVerdict). */
  sections: string[];
  /** Current full PHASE.md (context; only `sections` may change). */
  currentDoc: string;
  checkRules?: string;
  correctedFacts?: CorrectedFact[];
  priorJudgeIssues?: string[];
}): string {
  const corrected = formatCorrectedFactsBlock(opts.correctedFacts ?? []);
  const verbatim = verbatimDirectivesFromJudgeIssues(opts.priorJudgeIssues ?? []);
  const binding = bindingCorrectionsInstruction(opts.priorJudgeIssues ?? []);
  const bindingLines = [verbatim, binding].filter(Boolean).join("");
  const bindingSection = bindingLines ? `\n${bindingLines}` : "";
  const sectionList = opts.sections.map((s) => `## ${s}`).join(", ");
  return `Your previous PHASE.md failed the quality judge.
${opts.judgeFeedback}
${corrected}${bindingSection}
Rewrite ONLY these sections of the existing PHASE.md: ${sectionList}
Every other section is FROZEN — it already passed the judge and must not change.

Output contract (strict):
- Output ONLY the full replacement text for each listed section, each starting with its exact \`## <Name>\` heading.
- Do NOT output any other section. Do NOT output the document title. No preamble, no commentary.
- Do NOT call write_file — return the section markdown as your reply text.
- Base content ONLY on the RESEARCH below; fix the cause, not the wording.
${opts.intentBlock}
${opts.checkRules ?? PLANNING_AUTOMATED_CHECKS_RULES}
End with PHASE_COMPLETE.

Description:
${opts.description}

Current PHASE.md (only the listed sections may change):
${opts.currentDoc}

Research:
${opts.research}`;
}

/** True when a thrown judge error looks like JSON/empty/timeout infra, not content. */
export function isPlanningJudgeParseFailure(err: unknown): boolean {
  const detail =
    err instanceof PlanningJudgeInfraError
      ? planningJudgeErrorDetail(err.rootCause)
      : err instanceof Error
        ? err.message
        : String(err ?? "");
  return JUDGE_PARSE_OR_EMPTY_RE.test(detail);
}

/** Run a planning JSON judge with infra/parse retries (does not burn leg-repair passes). */
export async function callPlanningJudgeWithInfraRetry<T>(
  call: () => Promise<T>,
  extractGaps: (result: T) => string[],
  maxRetries: number = MAX_PLANNING_JUDGE_RETRIES,
  opts?: { fallbackCall?: () => Promise<T> },
): Promise<{ result: T; judgeInfraFailed: boolean; usedFallback?: boolean }> {
  const runLeg = async (
    legCall: () => Promise<T>,
  ): Promise<{ result: T; judgeInfraFailed: boolean }> => {
    let last: T | undefined;
    let lastError: unknown;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        last = await legCall();
        const gaps = extractGaps(last);
        const infra = gaps.some(isPlanningJudgeInfraIssue);
        if (!infra) return { result: last, judgeInfraFailed: false };
        if (attempt < maxRetries - 1) continue;
        return { result: last, judgeInfraFailed: true };
      } catch (err) {
        lastError = err;
        // A timeout is a latency signal, not a flaky verdict — the same
        // endpoint's ladder already burned its bounded retries, so re-paying
        // full timeout windows here just multiplies wall time. Skip the
        // remaining same-leg attempts; the caller's fallback endpoint (a
        // different provider) is the useful failover.
        if (
          attempt < maxRetries - 1 &&
          !isChatJsonTimeoutError(err)
        ) {
          continue;
        }
        if (last) return { result: last, judgeInfraFailed: true };
        throw new PlanningJudgeInfraError(lastError);
      }
    }
    throw new PlanningJudgeInfraError(
      lastError ?? new Error("retry loop exhausted"),
    );
  };

  try {
    const primary = await runLeg(call);
    if (
      !primary.judgeInfraFailed ||
      !opts?.fallbackCall ||
      !extractGaps(primary.result).some(isPlanningJudgeInfraIssue)
    ) {
      return primary;
    }
    const fallback = await runLeg(opts.fallbackCall);
    return { ...fallback, usedFallback: true };
  } catch (err) {
    if (!opts?.fallbackCall || !isPlanningJudgeParseFailure(err)) {
      throw err;
    }
    const fallback = await runLeg(opts.fallbackCall);
    return { ...fallback, usedFallback: true };
  }
}

export function faultLegFromPhaseQualityVerdict(opts: {
  ok: boolean;
  researchFaults: string[];
  draftFaults: string[];
}): PlanningFaultLeg {
  if (opts.ok) return "none";
  const hasResearch = opts.researchFaults.length > 0;
  const hasDraft =
    opts.draftFaults.length > 0 || (!hasResearch && !opts.ok);
  return mergeFaultLegs(
    hasResearch ? "research" : "none",
    hasDraft ? "draft" : "none",
  );
}

/** Whether the planning self-heal loop should re-run research/draft legs. */
export function shouldContinuePlanningSelfHeal(opts: {
  stage: string;
  faultLeg: PlanningFaultLeg;
  judgeInfraFailed?: boolean;
  round: number;
  maxRounds: number;
}): boolean {
  return (
    opts.stage === "failed" &&
    !opts.judgeInfraFailed &&
    opts.faultLeg !== "none" &&
    opts.round < opts.maxRounds - 1
  );
}

const FILL_SUBMIT_GATE_RE =
  /fill\+submit|fill\/submit|submit form|primary action.*submit|interactive control at locked mount|actionable mount|fillable mount/i;

const SPEC_ONLY_PHASE_RE =
  /specification\s+phase|specification-only|no source(?:\s|-)?code edits|no source edits this phase|implementation is deferred|records decisions|deferred to phases? \d+/i;

/** Stable fingerprint for planning gate issue lists (self-heal oscillation detection). */
export function planningGateIssueFingerprint(issues: string[]): string {
  const normalized = issues
    .map((issue) => issue.replace(/\s+/g, " ").trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join("|");
  if (!normalized) return "";
  return createHash("sha256").update(normalized).digest("hex").slice(0, 16);
}

export function isEngagementFillSubmitGateIssue(issue: string): boolean {
  return FILL_SUBMIT_GATE_RE.test(issue);
}

export function isSpecOnlyPhaseDocExcerpt(doc: string): boolean {
  return SPEC_ONLY_PHASE_RE.test(doc);
}

/**
 * True when engagement fill/submit gate failures contradict a spec-only phase
 * (description or drafted PHASE scope).
 */
export function isIntentEngagementContradiction(opts: {
  gateIssues: string[];
  phaseDocExcerpt?: string;
  description?: string;
}): boolean {
  const engagementIssues = opts.gateIssues.filter(isEngagementFillSubmitGateIssue);
  if (engagementIssues.length === 0) return false;
  if (opts.description && isSpecificationAsk(opts.description)) return true;
  if (opts.phaseDocExcerpt && isSpecOnlyPhaseDocExcerpt(opts.phaseDocExcerpt)) {
    return true;
  }
  return false;
}

/**
 * After the first failed self-heal round, re-classify Change Intent when the
 * judge keeps demanding engagement proofs against a spec-only phase or repeats
 * the same fill/submit fault (draft cannot converge without intent fix).
 */
export function shouldReclassifyIntentForPlanningSelfHeal(opts: {
  gateIssues: string[];
  phaseDocExcerpt?: string;
  description?: string;
  priorGateFingerprints: string[];
  round: number;
}): boolean {
  if (opts.round < 1 || opts.gateIssues.length === 0) return false;
  const fp = planningGateIssueFingerprint(opts.gateIssues);
  const repeatedEngagementFault =
    fp.length > 0 &&
    opts.priorGateFingerprints.includes(fp) &&
    opts.gateIssues.some(isEngagementFillSubmitGateIssue);
  if (repeatedEngagementFault) return true;
  return isIntentEngagementContradiction(opts);
}

/**
 * Gaps a deferred draft failure stores for the next self-heal round.
 * Structured `issues` win: a gap may itself contain "; ", which splitting
 * `detail` would fragment.
 */
export function nextSelfHealDraftIssues(
  detail: string,
  issues?: string[],
): string[] {
  if (issues?.length) {
    return [...new Set(issues.map((issue) => issue.trim()).filter(Boolean))];
  }
  return detail
    .split("; ")
    .map((issue) => issue.trim())
    .filter(Boolean);
}

/**
 * Prior DRAFT-gate gaps to carry into an operator-triggered `retry_draft`.
 *
 * The planning self-heal loop feeds each round's judge gaps forward, but the
 * operator action used to call `draftPhase` with no feedback and delete the
 * diagnosis first — so every retry_draft regenerated the same check defects
 * (an unsatisfiable grep, a missing test file) that the judge had already
 * rejected. Extract those gaps from the persisted diagnosis instead.
 *
 * Only draft-gate diagnoses qualify: a develop/verify diagnosis is not
 * actionable for a PHASE.md draft.
 */
export function priorDraftJudgeIssuesFromDiagnosis(
  diagnosis: {
    title?: string;
    rootCause?: string;
    evidence?: string;
    tags?: string[];
    issues?: string[];
    draftIssues?: string[];
    latestDraftIssues?: string[];
  } | null,
): string[] {
  if (!diagnosis) return [];
  const tags = diagnosis.tags ?? [];
  const isDraftGate =
    tags.includes("draft") || /^draft rejected/i.test(diagnosis.title ?? "");
  if (!isDraftGate) return [];
  // Structured gaps are authoritative (a gap may itself contain "; ").
  // Prefer THIS verdict's draft-attributed split: the cumulative draftIssues
  // ledger accretes the judge's rewordings of the same underlying fault round
  // over round (phase-30: 18 entries, several mutually contradictory), so
  // feeding it forward paralyses the drafter — it cannot tell which faults
  // the CURRENT verdict actually demands fixed. The latest split is the
  // actionable verdict; the ledger remains as judge convergence memory.
  // Fall back to the draft-attributed ledger (and then raw issues) for
  // diagnoses written before the latest-split existed.
  const structured = (
    diagnosis.latestDraftIssues?.length
      ? diagnosis.latestDraftIssues
      : diagnosis.draftIssues?.length
        ? diagnosis.draftIssues
        : (diagnosis.issues ?? [])
  )
    .map((issue) => issue.trim())
    .filter(Boolean);
  if (structured.length > 0) return [...new Set(structured)];
  // Fallback for older diagnoses: evidence is the longer copy (rootCause caps
  // at 4k and can slice a gap).
  const detail = (diagnosis.evidence || diagnosis.rootCause || "").trim();
  if (!detail) return [];
  return [
    ...new Set(
      detail
        .split("; ")
        .map((issue) => issue.trim())
        .filter(Boolean),
    ),
  ];
}

/**
 * Gaps the PHASE quality judge raised (only), for the convergence block.
 *
 * Structural/shell-validator diagnoses are NOT quality verdicts: feeding their
 * findings to the judge as "gaps you already raised" anchors it on mechanics it
 * never judged (phase-197: a false-positive brittle-grep finding echoed forever).
 */
export function priorQualityJudgeGapsFromDiagnosis(
  diagnosis: {
    title?: string;
    rootCause?: string;
    evidence?: string;
    tags?: string[];
    issues?: string[];
    openIssues?: string[];
  } | null,
): string[] {
  if (!diagnosis) return [];
  const tags = diagnosis.tags ?? [];
  // Infra diagnoses (“…phase quality judge infra”, kind phase-quality-infra)
  // carry transport messages, not content gaps — they must not seed either.
  const isQuality =
    !tags.includes("phase-quality-infra") &&
    (tags.includes("phase-quality") ||
      (/phase quality judge/i.test(diagnosis.title ?? "") &&
        !/infra/i.test(diagnosis.title ?? "")));
  if (!isQuality) return [];
  // Belt and braces: transport/infra messages are not content gaps even when
  // the diagnosis is tagged `phase-quality` (e.g. the "no LLM judge bound"
  // failure keeps that kind while carrying "…could not be verified…").
  const contentGaps = (issues: string[]) =>
    [...new Set(issues.map((issue) => issue.trim()).filter(Boolean))].filter(
      (issue) => !isPlanningJudgeInfraIssue(issue),
    );
  // Prefer the cumulative ledger; fall back to this verdict's issues for
  // older diagnoses written before the ledger existed.
  const structured = contentGaps(
    diagnosis.openIssues?.length ? diagnosis.openIssues : (diagnosis.issues ?? []),
  );
  if (structured.length > 0) return structured;
  const detail = (diagnosis.evidence || diagnosis.rootCause || "").trim();
  if (!detail) return [];
  return contentGaps(detail.split("; "));
}

/**
 * Seed the quality judge's convergence memory.
 *
 * Returns [] when the only diagnosis is not a quality verdict. When
 * RESEARCH.md was regenerated after the verdict, drops only research-
 * attributed gaps — a re-research leg can invalidate the facts those gaps were
 * about, but draft-mechanics gaps (which no research change can fix) stay in
 * the loop so they are not forgotten and rediscovered a later round.
 */
export function seedPriorQualityGaps(opts: {
  diagnosis: {
    title?: string;
    rootCause?: string;
    evidence?: string;
    tags?: string[];
    issues?: string[];
    openIssues?: string[];
    researchIssues?: string[];
    draftIssues?: string[];
    updatedAt?: string;
    researchHash?: string;
  } | null;
  /** SHA-256 hex of the current RESEARCH.md body (preferred staleness key). */
  researchHash?: string;
  /** Legacy staleness fallback for diagnoses written before content hashing. */
  researchMtimeMs?: number;
}): string[] {
  const { diagnosis } = opts;
  if (!diagnosis) return [];
  const gaps = priorQualityJudgeGapsFromDiagnosis(diagnosis);
  if (gaps.length === 0) return [];
  // With the split ledger we know each gap's attribution. A research-attributed
  // gap can only be closed by a re-research leg, so it must NEVER seed the draft
  // loop — the drafter cannot fix it, the phase-quality judge re-asserts it every
  // leg and faultLeg escalates to "both" forever (re-running research that
  // changed nothing). Drop research gaps unconditionally for split diagnoses,
  // whether or not RESEARCH was regenerated since the verdict. Genuine research
  // faults still surface through the research-reruns budget (the persisted
  // openIssues/researchIssues ledger is untouched here).
  const hasSplit =
    Array.isArray(diagnosis.researchIssues) ||
    Array.isArray(diagnosis.draftIssues);
  if (hasSplit) {
    const research = new Set(
      (diagnosis.researchIssues ?? []).map((g) => normalizeGap(g)),
    );
    return gaps.filter((g) => !research.has(normalizeGap(g)));
  }
  // Legacy diagnosis without the split: we cannot distinguish attribution.
  // Preserve the old fail-safe — drop everything only when RESEARCH was
  // regenerated after the verdict; otherwise keep the gaps.
  let researchRegen = false;
  if (opts.researchHash && diagnosis.researchHash) {
    // Content hash: rewrite-same-content does NOT invalidate (no false drop),
    // mtime does not matter.
    researchRegen = opts.researchHash !== diagnosis.researchHash;
  } else {
    // Legacy mtime fallback (pre-hash diagnoses only).
    const diagnosedAt = Date.parse(diagnosis.updatedAt ?? "");
    researchRegen =
      Number.isFinite(diagnosedAt) &&
      typeof opts.researchMtimeMs === "number" &&
      opts.researchMtimeMs > diagnosedAt;
  }
  return researchRegen ? [] : gaps;
}

/**
 * Prior gaps minus the ones the judge verified as fixed (verbatim match after
 * whitespace/case normalization), so resolved findings cannot be re-asserted.
 */
export function priorGapsAfterResolution(
  priorGaps: string[],
  resolvedGaps: string[],
): string[] {
  const resolved = new Set(resolvedGaps.map(normalizeGap));
  return priorGaps.filter((gap) => !resolved.has(normalizeGap(gap)));
}

/**
 * Restrict a verdict to its binding gap set after reconciliation: gaps are
 * replaced outright, and string-array attribution fields (researchFaults /
 * draftFaults) are filtered to members of the binding set so fault routing
 * cannot escalate on a contested (non-reproduced) gap.
 */
export function filterVerdictToBindingGaps<V extends { gaps: string[] }>(
  verdict: V,
  bindingGaps: string[],
): V {
  const binding = new Set(bindingGaps);
  const out: V = { ...verdict, gaps: bindingGaps };
  const record = out as unknown as Record<string, unknown>;
  for (const key of ["researchFaults", "draftFaults"] as const) {
    const value = record[key];
    if (Array.isArray(value)) {
      record[key] = value.filter(
        (item): item is string => typeof item === "string" && binding.has(item),
      );
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Bounded critic loop — one primitive for judge→repair→re-judge legs. */
/* ------------------------------------------------------------------ */

/** A judge verdict shape the critic loop can accumulate a ledger from. */
export interface CriticLoopVerdict {
  ok: boolean;
  gaps: string[];
  resolvedGaps?: string[];
}

/**
 * Post-judgement reconciliation result (semantic gap match + arbitration):
 * the binding gap set after contested findings are excluded.
 */
export interface CriticLoopReconcileResult {
  /** Gaps that remain binding (contested/non-reproduced gaps removed). */
  gaps: string[];
  /** Gaps excluded because arbitration did not reproduce them (audit). */
  contested?: string[];
}

export type CriticLoopOutcome<V extends CriticLoopVerdict> =
  | {
      kind: "passed";
      priorGaps: string[];
      /**
       * Gaps the arbiter excluded from the final rejecting verdict before it
       * passed (set when the rejection was not reproduced — a "pass with
       * note" the caller should log/persist for audit).
       */
      contested?: string[];
    }
  /** Judge call threw after infra retries — hard infra failure, no verdict. */
  | { kind: "judge-error"; error: unknown; priorGaps: string[] }
  /** Judge degraded to an infra verdict (gaps carry transport messages). */
  | { kind: "infra-failed"; gaps: string[]; priorGaps: string[] }
  /**
   * Loop left via fault routing (shouldEscalate reason) or exhausted leg
   * retries ("max-leg-retries"). `verdict` is the last real judgement;
   * `priorGaps` is the accumulated ledger for the diagnosis.
   */
  | {
      kind: "escalated";
      verdict: V;
      reason: unknown;
      priorGaps: string[];
      legRetries: number;
    }
  /** Repair leg (agent turn) threw. `verdict` is the judgement being fixed. */
  | {
      kind: "repair-error";
      error: unknown;
      verdict: V;
      priorGaps: string[];
      legRetries: number;
    }
  /**
   * Wall-clock deadline hit at a loop boundary (before the next judgement).
   * Carries the accumulated ledger so the caller's budget diagnosis shows
   * WHAT was unresolved, not just that time ran out.
   */
  | { kind: "budget-exhausted"; priorGaps: string[]; legRetries: number };

/**
 * One bounded critic-loop primitive shared by the planning quality gates
 * (research leg, draft leg). Owns the loop mechanics: judge invocation with
 * the convergence ledger, ledger accumulation (union prior+new, subtract
 * verified-resolved), leg-retry bounding, and outcome classification. The
 * caller supplies the leg-specific pieces as callbacks: how to judge, when
 * to escalate (fault routing), and how to run one repair leg.
 *
 * Invariants preserved from the hand-rolled loops:
 * - The ledger accumulates across judgements (never replaces) so a gap an
 *   earlier verdict raised but this one neither re-raised nor resolved is
 *   not forgotten (phase-201 pattern).
 * - resolvedGaps are subtracted verbatim — a resolved finding cannot be
 *   re-asserted (phase-197 anti-confabulation pressure).
 */
export async function runBoundedCriticLoop<V extends CriticLoopVerdict>(opts: {
  /** Seeded convergence memory (persisted diagnosis + self-heal rounds). */
  initialPriorGaps: string[];
  maxLegRetries: number;
  /** One judgement (infra retry + fallback inside). Throws on hard error. */
  judge: (
    priorGaps: string[],
  ) => Promise<{ result: V; judgeInfraFailed: boolean }>;
  /**
   * After a failed verdict: return a non-null escalation reason to leave the
   * loop (fault routing); null lets the loop run a repair leg.
   */
  shouldEscalate?: (verdict: V, legRetriesSoFar: number) => unknown | null;
  /** Run one repair leg (prompt + agent + harvest). Throws = repair failure. */
  repair: (verdict: V, legRetry: number) => Promise<void>;
  /**
   * Deterministic filter applied to a verdict's gaps before ledger
   * accumulation (e.g. drop infra/transport phrasing that must not persist).
   */
  filterAccumulatedGaps?: (gaps: string[]) => string[];
  /** Called when the judge verified prior gaps as fixed. */
  onResolvedGaps?: (resolvedGaps: string[]) => void;
  /**
   * Wall-clock deadline (Date.now() ms). Checked at every loop boundary —
   * when hit, the loop exits with "budget-exhausted" carrying the ledger.
   */
  deadlineMs?: number;
  /**
   * Post-judgement reconciliation (semantic gap identity + rejection
   * arbitration). Runs after every failed verdict, before accumulation: the
   * returned gaps REPLACE the verdict's binding set, and attribution arrays
   * on the verdict (researchFaults/draftFaults when present) are filtered to
   * the binding set. When every gap is excluded, the rejection was not
   * reproduced — the loop passes with the contested list attached.
   */
  reconcileGaps?: (
    priorGaps: string[],
    verdict: V,
  ) => Promise<CriticLoopReconcileResult>;
  /** Called after reconciliation with the gap set that stayed binding. */
  onReconciled?: (info: { kept: string[]; contested: string[] }) => void;
  /** Called with the final (reconciled) verdict of every judgement. */
  onVerdict?: (verdict: V) => void;
}): Promise<CriticLoopOutcome<V>> {
  let priorGaps = [...opts.initialPriorGaps];
  let legRetries = 0;
  while (true) {
    if (opts.deadlineMs !== undefined && Date.now() >= opts.deadlineMs) {
      return { kind: "budget-exhausted", priorGaps, legRetries };
    }
    let judged: { result: V; judgeInfraFailed: boolean };
    try {
      judged = await opts.judge(priorGaps);
    } catch (error) {
      return { kind: "judge-error", error, priorGaps };
    }
    if (judged.judgeInfraFailed) {
      return { kind: "infra-failed", gaps: judged.result.gaps, priorGaps };
    }
    let verdict = judged.result;
    if (verdict.ok) {
      opts.onVerdict?.(verdict);
      return { kind: "passed", priorGaps };
    }
    if (opts.reconcileGaps) {
      let reconciled: CriticLoopReconcileResult;
      try {
        reconciled = await opts.reconcileGaps(priorGaps, verdict);
      } catch (error) {
        // A persistently-failing reconciler fails CLOSED (its own bounded
        // retry ladder already ran) — surface it exactly like a judge infra
        // error, never as a silent pass or a run-crashing exception.
        return { kind: "judge-error", error, priorGaps };
      }
      const binding = reconciled.gaps;
      const contested = reconciled.contested ?? [];
      if (binding.length !== verdict.gaps.length || contested.length > 0) {
        verdict = filterVerdictToBindingGaps(verdict, binding);
        opts.onReconciled?.({ kept: binding, contested });
      }
      if (binding.length === 0) {
        // The whole rejection was contested away — the judge's findings were
        // not independently reproduced. Pass with the audit trail attached;
        // the caller logs/persists the contested set (never silent).
        opts.onVerdict?.(verdict);
        return { kind: "passed", priorGaps, contested };
      }
    }
    opts.onVerdict?.(verdict);

    // Accumulate the running convergence set: union the prior seed with this
    // verdict's (filtered) gaps, dedupe, then subtract verified-resolved.
    const newGaps = opts.filterAccumulatedGaps?.(verdict.gaps) ?? verdict.gaps;
    const seen = new Set<string>();
    const accumulated: string[] = [];
    for (const g of [...priorGaps, ...newGaps]) {
      const key = normalizeGap(g);
      if (!seen.has(key)) {
        seen.add(key);
        accumulated.push(g);
      }
    }
    const resolvedGaps = verdict.resolvedGaps ?? [];
    priorGaps = priorGapsAfterResolution(accumulated, resolvedGaps);
    if (resolvedGaps.length > 0) opts.onResolvedGaps?.(resolvedGaps);

    const reason = opts.shouldEscalate?.(verdict, legRetries) ?? null;
    if (reason !== null && reason !== undefined) {
      return { kind: "escalated", verdict, reason, priorGaps, legRetries };
    }
    if (legRetries >= opts.maxLegRetries) {
      return {
        kind: "escalated",
        verdict,
        reason: "max-leg-retries",
        priorGaps,
        legRetries,
      };
    }

    legRetries++;
    try {
      await opts.repair(verdict, legRetries);
    } catch (error) {
      return { kind: "repair-error", error, verdict, priorGaps, legRetries };
    }
  }
}

/** Title used when carrying a prior draft's judge gaps into the next draft. */
export const PRIOR_DRAFT_FEEDBACK_TITLE =
  "Prior PHASE.md draft was rejected by the quality judge — address every gap below in the rewritten draft";

/** A research-backed correction carried into re-draft prompts. */
export type CorrectedFact = {
  /** Superseded wording/value the rejections flagged — never reproduce it. */
  rejected: string;
  /** Research-backed replacement value, when the source states one. */
  correction?: string;
};

/**
 * Shape of the Change Intent `researchNote` entries written by
 * `reconcileChangeIntentFromResearch` (the intent-vs-research conflict
 * classifier already judged these corrections — this is extraction only).
 */
const RESEARCH_NOTE_OVERRIDE_RE =
  /Research overrides intent wording "([^"]+)"(?:\s+—\s+([^—]+?))?\s+—\s+implement per RESEARCH\.md, not the original phrasing/g;

/** Gap wording that marks a value as stale/superseded rather than merely wrong. */
const SUPERSEDED_VALUE_RE =
  /\b(?:supersed(?:e|ed|es)|deprecated|stale|no longer (?:valid|correct|supported|used)|instead of|rather than|replaced (?:by|with)|do not (?:use|reproduce|re-?assert|keep|write)|must not (?:use|reproduce|keep|write))\b/i;

/** Gap wording that marks a cited file as fabricated / missing on disk. */
const FABRICATED_FILE_RE =
  /\b(?:does not exist|no such file|verified absent|fabricated)\b/i;

/**
 * Assignment prefix before a quoted literal, e.g. `aud = "jamroast"`. The
 * captured name is used verbatim as the RESEARCH.md lookup key — the value is
 * never inferred from free text.
 */
const PREFIXED_ASSIGNMENT_RE =
  /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*=\s*(?:`([^`]+)`|"([^"]+)"|'([^']+)')/g;

/** Fixed correction carried for a fabricated / missing-file gap. */
const MISSING_FILE_CORRECTION = "does not exist — use <real file>";

/** Backticked / double-quoted values named inside a gap line. */
function quotedValues(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(/`([^`]+)`|"([^"]+)"/g)) {
    const value = (match[1] ?? match[2] ?? "").trim();
    if (value) out.push(value);
  }
  return out;
}

/** `NAME = "literal"` pairs named inside a gap line (prefix stripped). */
function prefixedAssignments(text: string): Array<{ name: string; value: string }> {
  const out: Array<{ name: string; value: string }> = [];
  for (const match of text.matchAll(PREFIXED_ASSIGNMENT_RE)) {
    const name = (match[1] ?? "").trim();
    const value = (match[2] ?? match[3] ?? match[4] ?? "").trim();
    if (name && value) out.push({ name, value });
  }
  return out;
}

/** True when the quoted value is itself an `NAME = "literal"` assignment. */
function isPrefixedAssignment(value: string): boolean {
  return [...value.matchAll(PREFIXED_ASSIGNMENT_RE)].length > 0;
}

/** True when a quoted value reads like a repo file path rather than a value. */
function looksLikeFilePath(value: string): boolean {
  return /[/\\]/.test(value) || /\.[A-Za-z0-9]{1,8}$/.test(value);
}

/**
 * Gap wording that requires something to be ABSENT (a negated grep). Kept
 * structural: the gate criteria themselves are untouched — this only decides
 * how the already-judged gap is rendered.
 */
const NEGATED_PRESENCE_RE =
  /\b(?:must not be present|(?:is|are|should|must)\s+not\s+(?:be\s+)?present|no such|absent)\b/i;

/** A bare (unquoted) repo path token inside a gap line, e.g. `tests/x.test.ts`. */
const BARE_FILE_PATH_RE =
  /(?:^|[\s`"'(])((?:[\w.@+-]+\/)+[\w.@+-]+\.(?:test\.)?[cm]?[jt]sx?)(?=$|[\s`"'),.;:])/g;

/** A bare (unquoted) API route token inside a gap line, e.g. `/api/me`. */
const BARE_ROUTE_PATH_RE =
  /(?:^|[\s`"'(])(\/api\/[\w\-./:{}+*]*[\w\-}*])(?=$|[\s`"'),.;:])/g;

/** An unquoted `NAME = value` assignment inside a gap line. */
const UNQUOTED_ASSIGNMENT_RE =
  /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*=\s*(?!["'`])([^\s,;()\[\]"'`]+)/g;

/** True when a value is an absolute route path (`/api/me`) rather than a file. */
function looksLikeRoutePath(value: string): boolean {
  if (!value.startsWith("/") || /\s/.test(value)) return false;
  return !/\.[A-Za-z0-9]{1,8}$/.test(value);
}

/**
 * True when a quoted token is a repo file path (not a URL, not an assignment,
 * not a route). Used to decide which gap tokens become exact-file directives.
 */
function isFileCandidate(value: string): boolean {
  if (!looksLikeFilePath(value)) return false;
  if (looksLikeRoutePath(value)) return false;
  if (/\s/.test(value)) return false;
  if (isPrefixedAssignment(value)) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return false;
  return true;
}

/** File paths named inside a gap line (quoted first, then bare tokens). */
function filePathsInGap(gap: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    const trimmed = value.trim();
    if (!isFileCandidate(trimmed) || seen.has(trimmed)) return;
    seen.add(trimmed);
    out.push(trimmed);
  };
  for (const value of quotedValues(gap)) push(value);
  for (const match of gap.matchAll(BARE_FILE_PATH_RE)) push(match[1] ?? "");
  return out;
}

/** Absolute route paths (`/api/...`) named inside a gap line. */
function routePathsInGap(gap: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    const trimmed = value.trim();
    if (!looksLikeRoutePath(trimmed) || seen.has(trimmed)) return;
    seen.add(trimmed);
    out.push(trimmed);
  };
  for (const value of quotedValues(gap)) push(value);
  for (const match of gap.matchAll(BARE_ROUTE_PATH_RE)) push(match[1] ?? "");
  return out;
}

/** `NAME = value` pairs named inside a gap line (quoted or unquoted). */
function assignmentsInGap(gap: string): Array<{ name: string; value: string }> {
  const out: Array<{ name: string; value: string }> = [];
  const seen = new Set<string>();
  const push = (name: string, value: string) => {
    const key = `${name}=${value}`;
    if (!name || !value || seen.has(key)) return;
    seen.add(key);
    out.push({ name, value });
  };
  for (const assignment of prefixedAssignments(gap)) {
    push(assignment.name, assignment.value);
  }
  for (const match of gap.matchAll(UNQUOTED_ASSIGNMENT_RE)) {
    push(
      (match[1] ?? "").trim(),
      (match[2] ?? "").trim().replace(/[.,;:]+$/, ""),
    );
  }
  return out;
}

/**
 * The token a negated-grep gap must keep asserting as absent, e.g.
 * `enforceMcpAudience: false`. Prefers an assignment-shaped quoted token, then
 * any single-word quoted token. Prose (the negation phrasing itself) never
 * qualifies.
 */
function negatedGrepToken(gap: string): string | undefined {
  const candidates = quotedValues(gap).filter(
    (value) =>
      !looksLikeRoutePath(value) &&
      !isFileCandidate(value) &&
      !NEGATED_PRESENCE_RE.test(value),
  );
  const token =
    candidates.find((value) => /[=:]/.test(value)) ??
    candidates.find((value) => !/\s/.test(value));
  if (token) return token;
  const assignment = assignmentsInGap(gap)[0];
  return assignment ? `${assignment.name}: ${assignment.value}` : undefined;
}

/**
 * Hard imperatives for one judge gap. A gap that carries a superseded /
 * fabricated mention keeps only its final candidate token (the correction);
 * the superseded one is already carried by the corrected-facts block and the
 * raw gap bullet. Returns `[]` when nothing recognizable was found.
 */
function gapVerbatimDirectives(gap: string): string[] {
  const supersededGap =
    SUPERSEDED_VALUE_RE.test(gap) || FABRICATED_FILE_RE.test(gap);
  const required = <T>(items: T[]): T[] => {
    if (!supersededGap) return items;
    return items.length > 1 ? [items[items.length - 1]!] : [];
  };
  const out: string[] = [];
  const negated = NEGATED_PRESENCE_RE.test(gap);
  const files = filePathsInGap(gap);
  const routes = routePathsInGap(gap);
  const assignments = required(assignmentsInGap(gap));
  const grepFile = files[0];
  let negatedDirective = false;

  for (const assignment of assignments) {
    out.push(
      `MUST use \`${assignment.name} = "${assignment.value}"\` verbatim — do not paraphrase, rename, or substitute the value.`,
    );
  }

  if (negated) {
    const token = negatedGrepToken(gap);
    if (token) {
      out.push(
        grepFile
          ? `The grep for \`${token}\` in \`${grepFile}\` MUST remain "must not be present" — do not flip it into a positive assertion.`
          : `The grep for \`${token}\` MUST remain "must not be present" — do not flip it into a positive assertion.`,
      );
      negatedDirective = true;
    }
  }

  if (routes.length >= 2) {
    const list = routes.map((route) => `\`${route}\``).join(" and ");
    out.push(
      `MUST keep ${list} sharing one flag (not GET /-only) — do not scope the flag to a single route.`,
    );
  } else if (routes.length === 1) {
    out.push(
      `MUST keep the route \`${routes[0]}\` exactly as scoped (not GET /-only) — do not rename or narrow it.`,
    );
  }

  for (const file of required(files)) {
    // The negated-grep directive above already pins this file verbatim.
    if (negatedDirective && file === grepFile) continue;
    out.push(
      `MUST target the exact file \`${file}\` (do not rename or substitute).`,
    );
  }

  return out;
}

/**
 * Render prior draft-gate judge gaps as BINDING verbatim constraints. Pure and
 * deterministic (no LLM): each gap contributes the exact constants, file
 * paths, negated-grep requirements, and route/scope decisions the judge named.
 * A gap with no recognizable token still gets one generic binding directive, so
 * no gap silently loses binding treatment. Returns "" for an empty list.
 */
export function verbatimDirectivesFromJudgeIssues(issues: string[]): string {
  const directives: string[] = [];
  const seen = new Set<string>();
  const push = (directive: string) => {
    const key = directive.trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    directives.push(directive);
  };
  for (const raw of issues) {
    const gap = (raw ?? "").replace(/\s+/g, " ").trim();
    if (!gap) continue;
    const found = gapVerbatimDirectives(gap);
    if (found.length === 0) {
      push(
        `MUST reproduce this judge correction's exact wording verbatim — no paraphrase, no rename, no substitute: ${gap}`,
      );
      continue;
    }
    for (const directive of found) push(directive);
  }
  if (directives.length === 0) return "";
  return `## Binding corrections from the quality judge (reproduce verbatim — these are not suggestions)\n${directives
    .map((directive) => `- ${directive}`)
    .join("\n")}\n`;
}

/**
 * Trailing binding paragraph for a retried draft prompt. Empty when there are
 * no prior judge gaps, so a first draft keeps its original prompt shape.
 */
export function bindingCorrectionsInstruction(issues: string[]): string {
  const gaps = issues.filter((issue) => (issue ?? "").trim());
  if (gaps.length === 0) return "";
  return `BINDING CORRECTIONS: this is a retried draft. MUST reproduce the judge's exact file paths, constant values, and route/scope decisions verbatim; do NOT introduce new names/values.`;
}

/**
 * Deterministic RESEARCH.md resolver: the exact `NAME=value` / `NAME="value"`
 * line keyed to the assignment name (never free-text, never an LLM call).
 * Returns `undefined` when RESEARCH.md does not state the assignment.
 */
function researchAssignmentValue(
  researchBody: string | undefined,
  name: string,
): string | undefined {
  const body = researchBody ?? "";
  if (!body.trim() || !name) return undefined;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const line = new RegExp(
    "^[ \\t]*(?:[-*+]\\s+)?`?" +
      escaped +
      "[ \\t]*=[ \\t]*(?:`([^`\\n]+)`|\"([^\"\\n]+)\"|'([^'\\n]+)'|([^\\s#`]+))",
    "m",
  );
  const match = line.exec(body);
  if (!match) return undefined;
  const value = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? "").trim();
  return value || undefined;
}

/**
 * Corrected facts for re-draft prompts: values the operator's own research or
 * a previous draft-gate rejection already superseded.
 *
 * Both sources are already LLM-classified upstream — this helper is structural
 * extraction, never a fresh generator call:
 *  - `researchNote` on the Change Intent, written by
 *    `reconcileChangeIntentFromResearch` from the intent-vs-research conflict
 *    classifier.
 *  - Prior diagnosis draft-gate gaps (or the CURRENT in-loop verdict, passed as
 *    `currentDraftIssues`) that name a superseded value or a fabricated file,
 *    seeded only while the stored `researchHash` still matches the current
 *    RESEARCH.md (a regenerated research doc invalidates the facts it talked
 *    about). Replacement values are resolved from the current `researchBody`
 *    by exact assignment line — deterministic extraction, no generator call.
 *
 * The diagnosis leg is null-safe: `diagnosis` may be `null` (the self-heal loop
 * deletes the phase diagnosis and re-seeds from the current verdict only), in
 * which case `currentDraftIssues` + `researchBody` are still processed.
 *
 * Resolved-gap discipline: the persisted `draftIssues`/`latestDraftIssues`
 * ledger already had the judge-verified `resolvedGaps` subtracted (see
 * `mergePlanningIssueLedger`), so a corrected fact derived from it can never
 * re-assert a resolved gap.
 */
export function correctedFactsFromDiagnosis(opts: {
  diagnosis: {
    title?: string;
    tags?: string[];
    issues?: string[];
    draftIssues?: string[];
    latestDraftIssues?: string[];
    researchHash?: string;
  } | null;
  /** Change Intent researchNote (research-backed corrections). */
  researchNote?: string;
  /**
   * The CURRENT draft-gate rejection set (may be empty). When provided it wins
   * over the diagnosis arrays — the in-loop verdict is more actionable than
   * the cumulative ledger.
   */
  currentDraftIssues?: string[];
  /** SHA-256 hex of the CURRENT RESEARCH.md body. */
  researchHash?: string;
  /**
   * The CURRENT RESEARCH.md body, used to resolve authoritative replacement
   * values by exact assignment line. Optional — callers without a body simply
   * emit facts without corrections.
   */
  researchBody?: string;
}): CorrectedFact[] {
  const facts: CorrectedFact[] = [];
  const seen = new Set<string>();
  const add = (fact: CorrectedFact) => {
    const key = normalizeGap(fact.rejected);
    if (!key || seen.has(key)) return;
    seen.add(key);
    facts.push(fact);
  };

  // 1. Change Intent researchNote — research overrides the original wording.
  const note = (opts.researchNote ?? "").trim();
  if (note) {
    for (const match of note.matchAll(RESEARCH_NOTE_OVERRIDE_RE)) {
      const rejected = (match[1] ?? "").trim();
      if (!rejected) continue;
      const correction = (match[2] ?? "").trim();
      add({ rejected, ...(correction ? { correction } : {}) });
    }
  }

  // 2. Prior / in-loop draft-gate gaps that name a superseded value or a
  //    fabricated file. The diagnosis is optional: the self-heal loop passes
  //    `diagnosis: null` + `currentDraftIssues`, and those gaps must still be
  //    extracted.
  const diagnosis = opts.diagnosis;
  // Stale research invalidates the facts a diagnosis talked about. Without a
  // prior diagnosis there is no stored hash to compare — correct, because the
  // loop deletes the phase diagnosis and re-seeds from the current verdict.
  if (
    opts.researchHash &&
    diagnosis?.researchHash &&
    opts.researchHash !== diagnosis.researchHash
  ) {
    return facts;
  }
  const sourceGaps = (opts.currentDraftIssues ??
    (diagnosis
      ? diagnosis.latestDraftIssues?.length
        ? diagnosis.latestDraftIssues
        : diagnosis.draftIssues?.length
          ? diagnosis.draftIssues
          : (diagnosis.issues ?? [])
      : []))
    .map((gap) => gap.trim())
    .filter(Boolean);
  for (const gap of sourceGaps) {
    // 2a. Fabricated / missing file: fixed correction template, no scraping.
    if (FABRICATED_FILE_RE.test(gap)) {
      const cited = quotedValues(gap);
      const path =
        cited.find((value) => looksLikeFilePath(value)) ??
        cited.find((value) => !/\s/.test(value));
      if (path) {
        add({ rejected: path, correction: MISSING_FILE_CORRECTION });
        continue;
      }
    }
    if (!SUPERSEDED_VALUE_RE.test(gap)) continue;
    // 2b. `NAME = "literal"` — emit the bare value, resolve the replacement
    //     from the current RESEARCH.md by exact assignment line.
    const prefixed = prefixedAssignments(gap);
    const handled = new Set<string>();
    for (const assignment of prefixed) {
      handled.add(assignment.value);
      const correction = researchAssignmentValue(
        opts.researchBody,
        assignment.name,
      );
      add({
        rejected: assignment.value,
        ...(correction ? { correction } : {}),
      });
    }
    // 2c. Any other superseded value named in the gap.
    for (const value of quotedValues(gap)) {
      if (handled.has(value) || isPrefixedAssignment(value)) continue;
      add({ rejected: value });
    }
  }
  return facts;
}

/** Render corrected facts for a re-draft / quality-retry prompt. */
export function formatCorrectedFactsBlock(facts: CorrectedFact[]): string {
  if (facts.length === 0) return "";
  const lines = facts.map((fact) =>
    fact.correction
      ? `- Do not reproduce \`${fact.rejected}\` — the research-backed value is \`${fact.correction}\`.`
      : `- Do not reproduce \`${fact.rejected}\` — a prior gate rejection flagged it as superseded; verify the current value in RESEARCH.md / the target file before asserting it.`,
  );
  return `## Corrected facts (already resolved upstream — do not reproduce the superseded values)\n${lines.join("\n")}\n`;
}

/**
 * Union corrected-fact lists (first-seen order, dedupe on the normalized
 * rejected value). Later sources may carry a correction the earlier one lacked
 * — the correction is preserved in that case.
 */
export function mergeCorrectedFacts(
  ...lists: CorrectedFact[][]
): CorrectedFact[] {
  const merged = new Map<string, CorrectedFact>();
  for (const list of lists) {
    for (const fact of list) {
      const key = normalizeGap(fact.rejected);
      if (!key) continue;
      const existing = merged.get(key);
      if (!existing) {
        merged.set(key, { ...fact });
        continue;
      }
      if (!existing.correction && fact.correction) {
        merged.set(key, { ...existing, correction: fact.correction });
      }
    }
  }
  return [...merged.values()];
}

/**
 * The exact block `draftPhase` injects into the draft prompt when a retry or a
 * self-heal round carries prior judge gaps. Empty string when there are none.
 */
export function formatPriorDraftFeedbackBlock(
  issues: string[],
  correctedFacts: CorrectedFact[] = [],
): string {
  const corrected = formatCorrectedFactsBlock(correctedFacts);
  if (issues.length === 0) return corrected;
  const correctedSection = corrected ? `\n${corrected}` : "";
  const verbatim = verbatimDirectivesFromJudgeIssues(issues);
  const verbatimSection = verbatim ? `\n${verbatim}` : "";
  return `${formatJudgeFeedbackBlock({
    title: PRIOR_DRAFT_FEEDBACK_TITLE,
    gaps: issues,
  })}\nHow to address them: fix the cause, not the wording. For an ungrounded-token gap (a check greps a string RESEARCH never quoted), re-scope the check to tokens quoted in RESEARCH's \`## Check targets (verified)\`, or verify the exact string against the target file with read_file before asserting it — never re-assert the flagged token unchanged.\n${verbatimSection}${correctedSection}`;
}
