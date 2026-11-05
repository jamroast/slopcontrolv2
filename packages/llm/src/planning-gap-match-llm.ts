import { z } from "zod";
import type { LlmEndpoint } from "@slopcontrol/types";
import { consolidateText } from "@slopcontrol/artifacts";
import {
  chatJson,
  CHAT_JSON_PLANNING_JUDGE_TIMEOUT_MS,
  CHAT_JSON_PLANNING_JUDGE_MAX_TOKENS,
} from "./json-chat.js";

/**
 * Planning gap reconciler — the semantic memory of the planning critic loop.
 *
 * Classifies each gap in a NEW judge verdict against the prior ledger (open
 * gaps, verified-resolved gaps, judge-prescribed fixes) and deterministic
 * ground truth, so downstream deterministic code can:
 *  - assign reworded rejections one canonical gap identity (the draft-gate
 *    circuit breaker then trips on the second semantically-identical
 *    rejection instead of being reset by judge phrasing drift), and
 *  - surface judge self-contradictions (a gap that conflicts with a prior
 *    verdict, a fix the judge itself prescribed, or disk-verified fact) for
 *    arbitration / deadlock escalation instead of feeding them as binding.
 *
 * References are INDEX-based (N1.. for new findings, P1.. for priors) so the
 * deterministic validator never compares model-quoted text against originals.
 * Classification only — all consumption is deterministic. Fails closed: an
 * unclassifiable or incomplete verdict throws, and callers route that through
 * the planning infra-retry ladder (never a silent "all gaps are new" fallback,
 * which would disable the breaker exactly when the loop needs it).
 */

export const PlanningGapMatchEntrySchema = z.object({
  /** 1-based index into the NEW findings list. */
  gapIndex: z.number().int().min(1),
  /**
   * same — restates a prior open finding (same underlying fault, new wording).
   * contradicts — conflicts with a prior resolved finding, a prior suggested
   *   fix, a prior open finding, or a ground-truth fact.
   * new — genuinely new, raised for the first time, not contradictory.
   */
  verdict: z.enum(["same", "new", "contradicts"]),
  /** 1-based index into the PRIORS list (required for same/contradicts). */
  matchesPriorIndex: z.number().int().min(1).optional(),
  /** One-line justification (kept for the contradiction ledger). */
  note: z.string().optional(),
});

export const PlanningGapMatchVerdictSchema = z.object({
  matches: z.array(PlanningGapMatchEntrySchema),
});

export type PlanningGapMatchEntry = {
  /** The new gap, verbatim from the caller's `newGaps`. */
  gap: string;
  verdict: "same" | "new" | "contradicts";
  /** The matched prior text (verbatim caller input) with its source kind. */
  matchesPrior?: { text: string; kind: PriorGapKind };
  note?: string;
};
export type PlanningGapMatch = { matches: PlanningGapMatchEntry[] };

export type PriorGapKind = "open" | "resolved" | "fix" | "fact";

/** Thrown when the reconciler output fails deterministic validation. */
export class PlanningGapMatchError extends Error {
  constructor(detail: string) {
    super(`Planning gap match could not be verified: ${detail}`);
    this.name = "PlanningGapMatchError";
  }
}

const SYSTEM_PROMPT = `You are SlopControl's planning-gap reconciler. A quality judge has rejected the same document across several rounds. You classify each finding in the LATEST rejection against what came before. You do not judge the document yourself — you only compare findings. Respond with ONLY a single JSON object.

Schema:
- matches: array of { gapIndex, verdict, matchesPriorIndex?, note? } — exactly one entry per NEW finding.

verdict values:
- "same": the finding restates a PRIOR [open] finding in different words — same underlying fault, same demanded change, even if phrased differently or narrowed/widened slightly.
- "contradicts": the finding conflicts with something authoritative that came before:
  * a [resolved] finding the judge already verified as fixed (re-opening it),
  * a [fix] the judge itself prescribed earlier (now rejecting what it prescribed),
  * a prior [open] finding that says the opposite,
  * a [fact] (e.g. the finding asserts a file is missing that SlopControl confirmed exists on disk, or demands a token SlopControl verified verbatim on disk).
- "new": none of the above — a genuinely fresh, non-contradictory finding.

Rules:
- matchesPriorIndex: for "same" and "contradicts", the P-number of the prior finding / fix / fact it relates to. Omit for "new".
- Judge rewording does NOT make a finding new: if the demanded fix is materially the same as a prior [open] finding, verdict is "same".
- A finding that would UNDO a prescribed fix or re-assert a resolved finding is ALWAYS "contradicts", never "same".
- Classify EVERY new finding exactly once, in order, by its N-number.`;

export interface MatchPlanningGapsOptions {
  endpoint: LlmEndpoint;
  modelId?: string;
  /** Prior OPEN ledger gaps (verbatim). */
  priorGaps: string[];
  /** Prior verdicts' resolvedGaps (verbatim) — re-opening one is a contradiction. */
  priorResolvedGaps?: string[];
  /** Prior verdicts' suggestedFixes (verbatim) — rejecting one is a contradiction. */
  priorSuggestedFixes?: string[];
  /** Deterministic ground-truth facts (disk-verified paths/tokens). */
  groundTruthFacts?: string[];
  /** The NEW verdict's gaps (verbatim). */
  newGaps: string[];
  /** Judged artifact label for the prompt (e.g. PHASE.md / RESEARCH.md). */
  docLabel?: string;
  timeoutMs?: number;
}

const clip = (text: string, max: number) =>
  consolidateText((text ?? "").trim(), max);

const clipList = (items: string[], cap: number, each: number) =>
  items
    .map((item) => clip(item, each))
    .filter(Boolean)
    .slice(0, cap);

/**
 * Deterministic validation of the reconciler payload: every new finding
 * classified exactly once, indexes in range, same/contradicts carry a prior
 * reference. Returns matches mapped back to the caller's verbatim strings.
 */
export function parsePlanningGapMatchPayload(
  parsed: unknown,
  opts: {
    newGaps: string[];
    priors: Array<{ text: string; kind: PriorGapKind }>;
  },
): PlanningGapMatch {
  const asObj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<
    string,
    unknown
  >;
  const rawMatches = Array.isArray(asObj.matches) ? asObj.matches : [];
  const seen = new Set<number>();
  const matches: PlanningGapMatchEntry[] = [];
  for (const raw of rawMatches) {
    const entry = (raw && typeof raw === "object" ? raw : {}) as Record<
      string,
      unknown
    >;
    const gapIndex =
      typeof entry.gapIndex === "number" && Number.isInteger(entry.gapIndex)
        ? entry.gapIndex
        : NaN;
    if (!Number.isInteger(gapIndex) || gapIndex < 1 || gapIndex > opts.newGaps.length) {
      throw new PlanningGapMatchError(
        `reconciler returned an out-of-range gapIndex: ${String(entry.gapIndex)}`,
      );
    }
    if (seen.has(gapIndex)) {
      throw new PlanningGapMatchError(
        `reconciler classified finding N${gapIndex} twice`,
      );
    }
    seen.add(gapIndex);
    const verdict =
      entry.verdict === "same" ||
      entry.verdict === "contradicts" ||
      entry.verdict === "new"
        ? entry.verdict
        : null;
    if (!verdict) {
      throw new PlanningGapMatchError(
        `reconciler returned an invalid verdict for N${gapIndex}`,
      );
    }
    const priorIndex =
      typeof entry.matchesPriorIndex === "number" &&
      Number.isInteger(entry.matchesPriorIndex)
        ? entry.matchesPriorIndex
        : undefined;
    if (priorIndex !== undefined && (priorIndex < 1 || priorIndex > opts.priors.length)) {
      throw new PlanningGapMatchError(
        `reconciler returned an out-of-range matchesPriorIndex: ${priorIndex}`,
      );
    }
    if (verdict !== "new" && priorIndex === undefined) {
      throw new PlanningGapMatchError(
        `reconciler must reference a prior for a ${verdict} verdict on N${gapIndex}`,
      );
    }
    matches.push({
      gap: opts.newGaps[gapIndex - 1]!,
      verdict,
      ...(priorIndex !== undefined
        ? { matchesPrior: opts.priors[priorIndex - 1]! }
        : {}),
      ...(typeof entry.note === "string" && entry.note.trim()
        ? { note: entry.note.trim().slice(0, 400) }
        : {}),
    });
  }
  if (seen.size < opts.newGaps.length) {
    throw new PlanningGapMatchError(
      `reconciler left ${opts.newGaps.length - seen.size} new finding(s) unclassified`,
    );
  }
  return { matches };
}

export async function matchPlanningGapsViaLlm(
  opts: MatchPlanningGapsOptions,
): Promise<PlanningGapMatch> {
  const docLabel = opts.docLabel ?? "PHASE.md";
  // Prompt shows clipped text; matches always map back to the caller's
  // VERBATIM strings (identity keys and contested filtering depend on it).
  // Pairs keep prompt indexes aligned with raw indexes even when clipping
  // drops empties.
  const newPairs = opts.newGaps
    .map((raw) => ({ raw, shown: clip(raw, 1_200) }))
    .filter((p) => p.shown)
    .slice(0, 24);
  if (newPairs.length === 0) return { matches: [] };
  const newGaps = newPairs.map((p) => p.raw);

  // One continuously-numbered priors list, kind-tagged: P1.. across
  // open → resolved → fix → fact. Raw (unclipped) texts are kept parallel so
  // matches map back to verbatim caller input.
  const priorSources: Array<{
    kind: PriorGapKind;
    items: Array<{ raw: string; shown: string }>;
  }> = [
    {
      kind: "open",
      items: opts.priorGaps
        .map((raw) => ({ raw, shown: clip(raw, 800) }))
        .filter((p) => p.shown)
        .slice(0, 24),
    },
    {
      kind: "resolved",
      items: (opts.priorResolvedGaps ?? [])
        .map((raw) => ({ raw, shown: clip(raw, 800) }))
        .filter((p) => p.shown)
        .slice(0, 16),
    },
    {
      kind: "fix",
      items: (opts.priorSuggestedFixes ?? [])
        .map((raw) => ({ raw, shown: clip(raw, 800) }))
        .filter((p) => p.shown)
        .slice(0, 16),
    },
    {
      kind: "fact",
      items: (opts.groundTruthFacts ?? [])
        .map((raw) => ({ raw, shown: clip(raw, 400) }))
        .filter((p) => p.shown)
        .slice(0, 24),
    },
  ];
  const priors: Array<{ text: string; kind: PriorGapKind }> = [];
  const priorLines: string[] = [];
  for (const source of priorSources) {
    for (const item of source.items) {
      priors.push({ text: item.raw, kind: source.kind });
      priorLines.push(`P${priors.length}. [${source.kind}] ${item.shown}`);
    }
  }

  const { parsed } = await chatJson({
    endpoint: opts.endpoint,
    modelId: opts.modelId,
    temperature: 0,
    timeoutMs: opts.timeoutMs ?? CHAT_JSON_PLANNING_JUDGE_TIMEOUT_MS,
    maxTokens: CHAT_JSON_PLANNING_JUDGE_MAX_TOKENS,
    schema: PlanningGapMatchVerdictSchema.partial(),
    schemaHint: "Return ONE JSON object ({ matches: [...] }), never an array",
    system: SYSTEM_PROMPT,
    user: [
      `Judged artifact: ${docLabel}`,
      "",
      ...(priorLines.length
        ? ["PRIORS (open / resolved / fix / fact):", ...priorLines, ""]
        : []),
      "NEW findings to classify:",
      ...newPairs.map((p, i) => `N${i + 1}. ${p.shown}`),
    ].join("\n"),
  });
  return parsePlanningGapMatchPayload(parsed, { newGaps, priors });
}
