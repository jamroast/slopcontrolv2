import { z } from "zod";
import type { LlmEndpoint } from "@slopcontrol/types";
import { consolidateText } from "@slopcontrol/artifacts";
import {
  chatJson,
  CHAT_JSON_PLANNING_JUDGE_TIMEOUT_MS,
  CHAT_JSON_PLANNING_JUDGE_MAX_TOKENS,
} from "./json-chat.js";

/**
 * Planning rejection arbiter — an INDEPENDENT second judgement (a different
 * endpoint than the primary judge) that verifies contested findings before
 * they stay binding.
 *
 * Why: a single LLM judge can flip-flop (reject what it prescribed last
 * round), re-open resolved findings, or assert facts the deterministic
 * evidence blocks already settled (e.g. "file missing" for a file on disk).
 * Feeding those back as binding constraints makes the repair loop chase a
 * moving target forever. The arbiter re-checks each contested finding
 * against the document + the deterministic evidence with a narrow verdict:
 * reproduced (objectively present AND objectively fatal) or not.
 *
 * Only reproduced findings stay binding. Non-reproduced findings are recorded
 * as contestedRejections (audit) — never silently dropped: the exclusion is
 * logged and persisted on the phase diagnosis.
 *
 * Fails closed: an unreadable arbiter verdict throws; callers keep the
 * contested findings binding (the safe direction) and surface the error.
 */

export const PlanningArbiterEntrySchema = z.object({
  /** 1-based index into the contested-findings list. */
  gapIndex: z.number().int().min(1),
  /** true only when the finding is objectively present AND objectively fatal. */
  reproduced: z.boolean(),
  /** One-line reason (kept for the audit ledger). */
  reason: z.string().optional(),
});

export const PlanningArbiterVerdictSchema = z.object({
  verdicts: z.array(PlanningArbiterEntrySchema),
});

export type PlanningArbiterEntry = {
  /** The contested gap, verbatim from the caller's list. */
  gap: string;
  reproduced: boolean;
  reason?: string;
};
export type PlanningArbiterResult = { verdicts: PlanningArbiterEntry[] };

/** Thrown when the arbiter output fails deterministic validation. */
export class PlanningArbiterError extends Error {
  constructor(detail: string) {
    super(`Planning arbitration could not be verified: ${detail}`);
    this.name = "PlanningArbiterError";
  }
}

const SYSTEM_PROMPT = `You are SlopControl's independent rejection arbiter. A quality judge rejected a document, and some of its findings are contested: they repeat earlier findings the document was rewritten to address, or they conflict with the judge's own prior verdicts / prescribed fixes / deterministic ground truth. You verify each contested finding against the document and the evidence. Respond with ONLY a single JSON object.

Schema:
- verdicts: array of { gapIndex, reproduced, reason? } — exactly one entry per contested finding, in order.

reproduced rules — true ONLY when BOTH hold:
1. The finding is objectively present in the document as written (quote-level: the faulty text / missing element is really there).
2. The finding is objectively fatal: the phase cannot pass as written — a check targets a MISSING path, a check fails under a reasonable correct implementation, a required section is missing or placeholder, or the draft contradicts the research / change intent.

reproduced is FALSE when:
- The deterministic evidence already settles the finding's core claim (e.g. the finding asserts a file is missing that the evidence confirms exists, or demands a token the evidence confirms verbatim on disk).
- The document already satisfies the finding (the rewrite addressed it and the finding is stale).
- The finding is a robustness/hardening preference, a hypothetical evasion ("an implementer could write X"), or a style disagreement — not objectively fatal.
- The finding contradicts the judge's own prescribed fix and the document follows that prescription.

You verify; you do not improve, reword, or raise new findings.`;

export interface ArbitratePlanningGapsOptions {
  endpoint: LlmEndpoint;
  modelId?: string;
  /** Judged artifact label (e.g. PHASE.md / RESEARCH.md). */
  docLabel?: string;
  /** The judged document (excerpt). */
  docExcerpt: string;
  /** Deterministic evidence blocks (check targets, verified tokens, …). */
  evidenceBlocks?: string[];
  /** Contested findings, each with what it conflicts with when known. */
  contested: Array<{ gap: string; conflictsWith?: string }>;
  timeoutMs?: number;
}

/** Deterministic validation: every contested finding arbitrated exactly once.
 * Returned entries carry the caller's VERBATIM gap (mapped by index). */
export function parsePlanningArbiterPayload(
  parsed: unknown,
  opts: { originalGaps: string[]; presentedCount: number },
): PlanningArbiterResult {
  const asObj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<
    string,
    unknown
  >;
  const rawVerdicts = Array.isArray(asObj.verdicts) ? asObj.verdicts : [];
  const seen = new Set<number>();
  const verdicts: PlanningArbiterEntry[] = [];
  for (const raw of rawVerdicts) {
    const entry = (raw && typeof raw === "object" ? raw : {}) as Record<
      string,
      unknown
    >;
    const gapIndex =
      typeof entry.gapIndex === "number" && Number.isInteger(entry.gapIndex)
        ? entry.gapIndex
        : NaN;
    if (
      !Number.isInteger(gapIndex) ||
      gapIndex < 1 ||
      gapIndex > opts.presentedCount
    ) {
      throw new PlanningArbiterError(
        `arbiter returned an out-of-range gapIndex: ${String(entry.gapIndex)}`,
      );
    }
    if (seen.has(gapIndex)) {
      throw new PlanningArbiterError(
        `arbiter verdict for C${gapIndex} returned twice`,
      );
    }
    seen.add(gapIndex);
    if (typeof entry.reproduced !== "boolean") {
      throw new PlanningArbiterError(
        `arbiter returned no boolean verdict for C${gapIndex}`,
      );
    }
    verdicts.push({
      gap: opts.originalGaps[gapIndex - 1]!,
      reproduced: entry.reproduced,
      ...(typeof entry.reason === "string" && entry.reason.trim()
        ? { reason: entry.reason.trim().slice(0, 400) }
        : {}),
    });
  }
  if (seen.size < opts.presentedCount) {
    throw new PlanningArbiterError(
      `arbiter left ${opts.presentedCount - seen.size} contested finding(s) undecided`,
    );
  }
  return { verdicts };
}

export async function arbitratePlanningGapsViaLlm(
  opts: ArbitratePlanningGapsOptions,
): Promise<PlanningArbiterResult> {
  const docLabel = opts.docLabel ?? "PHASE.md";
  // Caller passes non-empty gaps; cap the batch. Prompt shows clipped text but
  // results map back to the caller's verbatim gaps by index.
  const original = opts.contested.slice(0, 16);
  const presented = original.map((item) => ({
    gap: consolidateText((item.gap ?? "").trim(), 1_200),
    conflictsWith: item.conflictsWith?.trim()
      ? consolidateText(item.conflictsWith.trim(), 400)
      : undefined,
  }));
  if (presented.length === 0) return { verdicts: [] };

  const evidence = (opts.evidenceBlocks ?? [])
    .map((block) => (block ?? "").trim())
    .filter(Boolean);

  const { parsed } = await chatJson({
    endpoint: opts.endpoint,
    modelId: opts.modelId,
    temperature: 0,
    timeoutMs: opts.timeoutMs ?? CHAT_JSON_PLANNING_JUDGE_TIMEOUT_MS,
    maxTokens: CHAT_JSON_PLANNING_JUDGE_MAX_TOKENS,
    schema: PlanningArbiterVerdictSchema.partial(),
    schemaHint: "Return ONE JSON object ({ verdicts: [...] }), never an array",
    system: SYSTEM_PROMPT,
    user: [
      ...evidence,
      ...(evidence.length ? ["", ""] : []),
      `${docLabel} excerpt:`,
      consolidateText(opts.docExcerpt ?? "", 96_000),
      "",
      "Contested findings to verify:",
      ...presented.map(
        (item, i) =>
          `C${i + 1}. ${item.gap}${item.conflictsWith ? `\n   (conflicts with: ${item.conflictsWith})` : ""}`,
      ),
    ].join("\n"),
  });
  return parsePlanningArbiterPayload(parsed, {
    originalGaps: original.map((item) => item.gap),
    presentedCount: presented.length,
  });
}
