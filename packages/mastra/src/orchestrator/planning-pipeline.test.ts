import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  faultLegFromPhaseQualityVerdict,
  isPlanningJudgeInfraIssue,
  isIntentEngagementContradiction,
  mergeFaultLegs,
  planningGateIssueFingerprint,
  priorDraftJudgeIssuesFromDiagnosis,
  priorQualityJudgeGapsFromDiagnosis,
  priorGapsAfterResolution,
  seedPriorQualityGaps,
  shouldContinuePlanningSelfHeal,
  shouldReclassifyIntentForPlanningSelfHeal,
  MAX_PLANNING_SELF_HEAL_ROUNDS,
  callPlanningJudgeWithInfraRetry,
  PlanningJudgeInfraError,
  isPlanningJudgeParseFailure,
  phaseQualityRetryPrompt,
  formatPriorDraftFeedbackBlock,
  verbatimDirectivesFromJudgeIssues,
  bindingCorrectionsInstruction,
  formatCorrectedFactsBlock,
  correctedFactsFromDiagnosis,
  mergeCorrectedFacts,
  PRIOR_DRAFT_FEEDBACK_TITLE,
  type CorrectedFact,
  brokenOutputReason,
  runBoundedCriticLoop,
  resolvePlanningBudget,
  planningBudgetExhaustedDetail,
  DEFAULT_PLANNING_BUDGET,
  MAX_PLANNING_LEG_RETRIES,
  MAX_PLANNING_RESEARCH_RERUNS,
} from "./planning-pipeline.js";

describe("planning-pipeline", () => {
  it("detects judge infra issues", () => {
    assert.equal(
      isPlanningJudgeInfraIssue("LLM judge failed"),
      true,
    );
    assert.equal(
      isPlanningJudgeInfraIssue("Missing /sign-in route"),
      false,
    );
  });

  it("brokenOutputReason flags empty and chat-preamble output", () => {
    assert.equal(brokenOutputReason(null), "empty output");
    assert.equal(brokenOutputReason(""), "empty output");
    assert.equal(brokenOutputReason("   \n  "), "empty output");
    assert.equal(
      brokenOutputReason("Here's the PHASE.md for this phase:"),
      "no markdown document (chat preamble only)",
    );
    assert.equal(
      brokenOutputReason("Let me draft that for you."),
      "no markdown document (chat preamble only)",
    );
  });

  it("brokenOutputReason accepts a real markdown document", () => {
    assert.equal(
      brokenOutputReason("# Phase 36 — Account-scoped sessions\n\n## Scope\n\nBackend-only."),
      null,
    );
    // A chat preamble followed by a real document is still usable.
    assert.equal(
      brokenOutputReason(
        "Here's the draft:\n\n# Phase 36 — Account-scoped sessions\n\n## Scope\n\nBackend-only.",
      ),
      null,
    );
  });

  it("merges fault legs", () => {
    assert.equal(mergeFaultLegs("research", "draft"), "both");
    assert.equal(mergeFaultLegs("draft", "none"), "draft");
  });

  it("derives fault leg from phase quality verdict", () => {
    assert.equal(
      faultLegFromPhaseQualityVerdict({
        ok: false,
        researchFaults: ["Thin RESEARCH — no route named"],
        draftFaults: [],
      }),
      "research",
    );
    assert.equal(
      faultLegFromPhaseQualityVerdict({
        ok: false,
        researchFaults: [],
        draftFaults: ["PHASE omitted grep proofs"],
      }),
      "draft",
    );
    assert.equal(
      faultLegFromPhaseQualityVerdict({
        ok: true,
        researchFaults: [],
        draftFaults: [],
      }),
      "none",
    );
  });

  it("shouldContinuePlanningSelfHeal advances content faults only", () => {
    const max = MAX_PLANNING_SELF_HEAL_ROUNDS;
    assert.equal(
      shouldContinuePlanningSelfHeal({
        stage: "failed",
        faultLeg: "draft",
        round: 0,
        maxRounds: max,
      }),
      true,
    );
    assert.equal(
      shouldContinuePlanningSelfHeal({
        stage: "failed",
        faultLeg: "draft",
        judgeInfraFailed: true,
        round: 0,
        maxRounds: max,
      }),
      false,
      "infra failure must not burn self-heal rounds",
    );
    assert.equal(
      shouldContinuePlanningSelfHeal({
        stage: "failed",
        faultLeg: "none",
        round: 0,
        maxRounds: max,
      }),
      false,
    );
    assert.equal(
      shouldContinuePlanningSelfHeal({
        stage: "failed",
        faultLeg: "draft",
        round: max - 1,
        maxRounds: max,
      }),
      false,
      "last round must not continue",
    );
  });

  it("phaseQualityRetryPrompt instructs a `# Phase …` title (matches validatePhaseDocForDev)", () => {
    const prompt = phaseQualityRetryPrompt({
      canonicalPath: ".slopcontrol/phases/25-x/PHASE.md",
      intentBlock: "intent",
      description: "desc",
      research: "research",
      judgeFeedback: "feedback",
    });
    assert.match(prompt, /starting with `# Phase …`/);
    assert.doesNotMatch(prompt, /starting with # Title/);
  });

  it("phaseQualityRetryPrompt re-states the Automated Checks rules (vitest grep-quiet antipattern)", () => {
    const prompt = phaseQualityRetryPrompt({
      canonicalPath: ".slopcontrol/phases/25-x/PHASE.md",
      intentBlock: "intent",
      description: "desc",
      research: "research",
      judgeFeedback: "feedback",
    });
    assert.match(prompt, /Never pipe vitest\/jest to `grep -q`/);
    assert.match(prompt, /npx vitest run … \|\| exit 1/);
  });

  it("callPlanningJudgeWithInfraRetry surfaces the underlying cause on total failure", async () => {
    await assert.rejects(
      () =>
        callPlanningJudgeWithInfraRetry(
          async () => {
            throw new Error("JSON chat parse failed at position 1");
          },
          () => [],
          2,
        ),
      (err: unknown) => {
        assert.ok(err instanceof PlanningJudgeInfraError);
        assert.ok(
          (err as Error).message.includes("JSON chat parse failed at position 1"),
          `message must carry the cause, got: ${(err as Error).message}`,
        );
        return true;
      },
    );
  });

  it("callPlanningJudgeWithInfraRetry returns judgeInfraFailed on verdict-shaped infra issues", async () => {
    const { result, judgeInfraFailed } = await callPlanningJudgeWithInfraRetry(
      async () => ({ gaps: ["LLM judge failed"] }),
      (r: { gaps: string[] }) => r.gaps,
      2,
    );
    assert.equal(judgeInfraFailed, true);
    assert.deepEqual(result.gaps, ["LLM judge failed"]);
  });

  it("isPlanningJudgeParseFailure detects JSON parse and empty-content errors", () => {
    assert.equal(
      isPlanningJudgeParseFailure(
        new PlanningJudgeInfraError(new Error("JSON chat parse failed at position 4")),
      ),
      true,
    );
    assert.equal(
      isPlanningJudgeParseFailure(new Error("JSON chat returned empty content")),
      true,
    );
    assert.equal(
      isPlanningJudgeParseFailure(new Error("Missing /sign-in route")),
      false,
    );
  });

  it("callPlanningJudgeWithInfraRetry falls back after primary parse failures", async () => {
    let primaryCalls = 0;
    let fallbackCalls = 0;
    const { result, judgeInfraFailed, usedFallback } =
      await callPlanningJudgeWithInfraRetry(
        async () => {
          primaryCalls += 1;
          throw new Error("JSON chat parse failed at position 4");
        },
        (r: { ok: boolean }) => (r.ok ? [] : ["LLM judge failed"]),
        1,
        {
          fallbackCall: async () => {
            fallbackCalls += 1;
            return { ok: true };
          },
        },
      );
    assert.equal(primaryCalls, 1);
    assert.equal(fallbackCalls, 1);
    assert.equal(usedFallback, true);
    assert.equal(judgeInfraFailed, false);
    assert.equal(result.ok, true);
  });

  it("callPlanningJudgeWithInfraRetry does not re-pay same-leg retries on timeout", async () => {
    // A timeout is a latency signal — the same endpoint's ladder already
    // burned its bounded retries, so the wrapper must fail over to the
    // fallback endpoint instead of tripling wall time on the dead one.
    let primaryCalls = 0;
    let fallbackCalls = 0;
    const { result, judgeInfraFailed, usedFallback } =
      await callPlanningJudgeWithInfraRetry(
        async () => {
          primaryCalls += 1;
          throw new Error("JSON chat timed out after 300000ms (attempt 2/3)");
        },
        (r: { ok: boolean }) => (r.ok ? [] : ["LLM judge failed"]),
        3,
        {
          fallbackCall: async () => {
            fallbackCalls += 1;
            return { ok: true };
          },
        },
      );
    assert.equal(primaryCalls, 1, "no same-leg retry on timeout");
    assert.equal(fallbackCalls, 1, "fallback endpoint gets the failover");
    assert.equal(usedFallback, true);
    assert.equal(judgeInfraFailed, false);
    assert.equal(result.ok, true);
  });

  it("callPlanningJudgeWithInfraRetry still retries same-leg parse failures", async () => {
    // Contrast: parse/empty failures are cheap model tics worth re-trying.
    let primaryCalls = 0;
    await assert.rejects(
      () =>
        callPlanningJudgeWithInfraRetry(
          async () => {
            primaryCalls += 1;
            throw new Error("JSON chat parse failed at position 4");
          },
          () => [],
          3,
        ),
      PlanningJudgeInfraError,
    );
    assert.equal(primaryCalls, 3);
  });

  it("planningGateIssueFingerprint is stable for equivalent issue sets", () => {
    const a = planningGateIssueFingerprint([
      "No fill+submit proof at page mount",
      "Spec-only phase",
    ]);
    const b = planningGateIssueFingerprint([
      "  Spec-only phase  ",
      "No fill+submit proof at page mount",
    ]);
    assert.equal(a, b);
    assert.notEqual(a, "");
  });

  it("isIntentEngagementContradiction detects spec description vs fill+submit gate", () => {
    assert.equal(
      isIntentEngagementContradiction({
        gateIssues: ["No fill+submit proof at the page mount"],
        description: "Specify the foundation end-user authentication layer",
      }),
      true,
    );
    assert.equal(
      isIntentEngagementContradiction({
        gateIssues: ["Missing ## Scope section"],
        description: "Specify the auth layer",
      }),
      false,
    );
  });

  it("shouldReclassifyIntentForPlanningSelfHeal after repeated engagement faults", () => {
    const issues = ["No fill+submit proof at the page mount"];
    const fp = planningGateIssueFingerprint(issues);
    assert.equal(
      shouldReclassifyIntentForPlanningSelfHeal({
        gateIssues: issues,
        description: "Build the sign-up form",
        priorGateFingerprints: [fp],
        round: 1,
      }),
      true,
    );
    assert.equal(
      shouldReclassifyIntentForPlanningSelfHeal({
        gateIssues: issues,
        description: "Build the sign-up form",
        priorGateFingerprints: [],
        round: 0,
      }),
      false,
      "first round should not reclassify on repetition alone",
    );
  });
});

describe("priorDraftJudgeIssuesFromDiagnosis", () => {
  it("carries deduped draft-gate gaps from evidence", () => {
    const issues = priorDraftJudgeIssuesFromDiagnosis({
      title: "Draft rejected: phase quality judge",
      rootCause: "Check 3 greps token:read in routes.ts — unsatisfiable",
      evidence:
        "Check 3 greps token:read in routes.ts — unsatisfiable; Check 2 single-gate scan excludes the registry test; Check 3 greps token:read in routes.ts — unsatisfiable",
      tags: ["planning", "draft", "phase-quality"],
    });
    assert.deepEqual(issues, [
      "Check 3 greps token:read in routes.ts — unsatisfiable",
      "Check 2 single-gate scan excludes the registry test",
    ]);
  });

  it("falls back to rootCause when evidence is empty", () => {
    const issues = priorDraftJudgeIssuesFromDiagnosis({
      title: "Draft rejected: invalid PHASE.md (structural)",
      rootCause: "Automated Checks restarts infra with docker compose up",
      evidence: "",
      tags: ["planning", "draft", "draft-structural"],
    });
    assert.deepEqual(issues, [
      "Automated Checks restarts infra with docker compose up",
    ]);
  });

  it("ignores develop/verify diagnoses (not actionable for a draft)", () => {
    assert.deepEqual(
      priorDraftJudgeIssuesFromDiagnosis({
        title: "Verify failed",
        rootCause: "testCommand exited 1",
        evidence: "testCommand exited 1",
        tags: ["verify", "product"],
      }),
      [],
    );
  });

  it("returns [] without a diagnosis", () => {
    assert.deepEqual(priorDraftJudgeIssuesFromDiagnosis(null), []);
  });

  it("prefers the latest verdict's draft split over the cumulative ledger", () => {
    // Phase-30 loop shape: the cumulative draftIssues ledger accreted 18
    // reworded variants (several contradictory) across 9 retries — feeding it
    // to the drafter paralysed it. The latest split is the actionable verdict.
    const staleLedgerVariant =
      "Automated Checks still includes a live Playwright run (`npx playwright test tests/e2e/embedded-signin.spec.ts || exit 1`) gated on operator-provisioned `E2E_BASE_URL`/`E2E_IDP_EMAIL`/`E2E_IDP_PASSWORD`. This is a runtime app proof against a deployed base URL, violating the Automated Checks rule 'app-runtime proofs use build/typecheck or a short Node one-shot' and requiring env not available in the fenced verify environment.";
    const currentVerdictGap =
      "Automated Checks still includes a live Playwright run (`npx playwright test tests/e2e/embedded-signin.spec.ts`) as a runtime app proof against a booted app server (Playwright `webServer`), violating the Automated Checks rule 'app-runtime proofs use build/typecheck or a short Node one-shot'.";
    const wiringGap =
      "File Changes omits wiring `embedded-sign-in.tsx`/`page.tsx` to point the iframe to the local stub, so the fenced e2e cannot load the stub iframe.";
    const issues = priorDraftJudgeIssuesFromDiagnosis({
      title: "Draft rejected: phase quality judge",
      tags: ["planning", "draft", "phase-quality", "fault-leg-both"],
      issues: [currentVerdictGap, wiringGap],
      draftIssues: [staleLedgerVariant, currentVerdictGap, wiringGap],
      latestDraftIssues: [currentVerdictGap, wiringGap],
    });
    assert.deepEqual(issues, [currentVerdictGap, wiringGap]);
    assert.ok(
      !issues.includes(staleLedgerVariant),
      "stale ledger variants must not reach the drafter",
    );
  });

  it("falls back to the cumulative draft ledger for pre-split diagnoses", () => {
    const issues = priorDraftJudgeIssuesFromDiagnosis({
      title: "Draft rejected: phase quality judge",
      tags: ["planning", "draft", "phase-quality"],
      issues: ["raw issue"],
      draftIssues: ["ledger gap one", "ledger gap two"],
    });
    assert.deepEqual(issues, ["ledger gap one", "ledger gap two"]);
  });
});

describe("quality-judge convergence memory", () => {
  const qualityDiagnosis = {
    title: "Draft rejected: phase quality judge",
    tags: ["planning", "draft", "phase-quality"],
    issues: ["Check 2 greps a string the doc does not contain", "Verdict line undeclared"],
    updatedAt: "2026-10-20T10:00:00.000Z",
  };

  it("seeds only quality-judge gaps, never structural shell findings", () => {
    assert.deepEqual(priorQualityJudgeGapsFromDiagnosis(qualityDiagnosis), [
      "Check 2 greps a string the doc does not contain",
      "Verdict line undeclared",
    ]);

    const structural = {
      title: "Draft rejected: invalid PHASE.md (structural)",
      tags: ["planning", "draft", "draft-structural"],
      issues: ["Brittle Automated Check requires multiple tokens on ONE line"],
    };
    assert.deepEqual(priorQualityJudgeGapsFromDiagnosis(structural), []);

    // The draft-prompt helper still carries structural gaps for re-drafting.
    assert.deepEqual(priorDraftJudgeIssuesFromDiagnosis(structural), [
      "Brittle Automated Check requires multiple tokens on ONE line",
    ]);
  });

  it("never seeds from judge-infra diagnoses (transport messages, not content gaps)", () => {
    const infra = {
      title: "Draft rejected: phase quality judge infra",
      tags: ["planning", "draft", "phase-quality-infra"],
      issues: [
        "PHASE quality could not be verified (JSON chat timed out after 300000ms)",
      ],
      updatedAt: "2026-10-20T10:00:00.000Z",
    };
    assert.deepEqual(priorQualityJudgeGapsFromDiagnosis(infra), []);
    // Legacy infra diagnosis without tags — the title branch must not leak it.
    const legacyInfra = {
      title: "Draft rejected: phase quality judge infra",
      issues: ["PHASE quality could not be verified (LLM judge failed)"],
    };
    assert.deepEqual(priorQualityJudgeGapsFromDiagnosis(legacyInfra), []);
    // …while a legacy QUALITY diagnosis (no tags) still seeds via its title.
    const legacyQuality = {
      title: "Draft rejected: phase quality judge",
      issues: ["Verdict line undeclared"],
    };
    assert.deepEqual(priorQualityJudgeGapsFromDiagnosis(legacyQuality), [
      "Verdict line undeclared",
    ]);
  });

  it("filters infra-shaped messages even when the diagnosis is tagged phase-quality", () => {
    // The "no LLM judge bound" failure keeps kind/tag phase-quality and a title
    // without "infra", so the tag/title gate alone would seed its transport text.
    assert.deepEqual(
      priorQualityJudgeGapsFromDiagnosis({
        title: "Draft rejected: phase quality judge",
        tags: ["planning", "draft", "phase-quality"],
        issues: [
          "PHASE quality could not be verified (no LLM judge bound)",
          "Verdict line undeclared",
        ],
      }),
      ["Verdict line undeclared"],
    );
    assert.deepEqual(
      priorQualityJudgeGapsFromDiagnosis({
        title: "Draft rejected: phase quality judge",
        tags: ["planning", "draft", "phase-quality"],
        issues: ["PHASE quality could not be verified (JSON chat timed out after 300000ms)"],
      }),
      [],
    );
  });

  it("drops seeds when RESEARCH.md was regenerated after the verdict", () => {
    const diagnosedAt = Date.parse(qualityDiagnosis.updatedAt);
    // Research older than the verdict → still relevant.
    assert.equal(
      seedPriorQualityGaps({
        diagnosis: qualityDiagnosis,
        researchMtimeMs: diagnosedAt - 60_000,
      }).length,
      2,
    );
    // Research regenerated after the verdict → gaps may be obsolete.
    assert.deepEqual(
      seedPriorQualityGaps({
        diagnosis: qualityDiagnosis,
        researchMtimeMs: diagnosedAt + 60_000,
      }),
      [],
    );
    // Non-quality diagnosis → never seeded.
    assert.deepEqual(
      seedPriorQualityGaps({
        diagnosis: { ...qualityDiagnosis, tags: ["planning", "draft"], title: "Draft rejected: PHASE structure" },
        researchMtimeMs: diagnosedAt - 1,
      }),
      [],
    );
  });

  it("keeps draft-attributed gaps and drops research ones when RESEARCH regenerated", () => {
    const diagnosedAt = Date.parse(qualityDiagnosis.updatedAt);
    const ledgerDiagnosis = {
      ...qualityDiagnosis,
      openIssues: ["draft: bare npm test", "research: stale file claim"],
      researchIssues: ["research: stale file claim"],
      draftIssues: ["draft: bare npm test"],
    };
    // Research regenerated after the verdict → drop research gaps, keep draft.
    assert.deepEqual(
      seedPriorQualityGaps({
        diagnosis: ledgerDiagnosis,
        researchMtimeMs: diagnosedAt + 60_000,
      }),
      ["draft: bare npm test"],
    );
    // Research older than the verdict → both gaps still in the persisted
    // ledger, but split-ledger seeding always excludes research-attributed
    // gaps from the draft loop (the drafter cannot fix them).
    assert.deepEqual(
      seedPriorQualityGaps({
        diagnosis: ledgerDiagnosis,
        researchMtimeMs: diagnosedAt - 60_000,
      }),
      ["draft: bare npm test"],
    );
    // Legacy diagnosis without the split → old fail-safe (drop all on regen).
    assert.deepEqual(
      seedPriorQualityGaps({
        diagnosis: qualityDiagnosis,
        researchMtimeMs: diagnosedAt + 60_000,
      }),
      [],
    );
  });

  it("never seeds research-attributed gaps into the draft loop (split ledger)", () => {
    // Regression: a research gap seeded into the draft loop is unfixable by
    // the drafter, so the phase-quality judge re-asserted it every leg and
    // faultLeg re-escalated to "both" forever (an endless research re-run).
    const splitDiagnosis = {
      ...qualityDiagnosis,
      researchHash: "hash-v1",
      openIssues: ["draft: bare npm test", "research: stale file claim"],
      researchIssues: ["research: stale file claim"],
      draftIssues: ["draft: bare npm test"],
    };
    assert.deepEqual(
      seedPriorQualityGaps({
        diagnosis: splitDiagnosis,
        researchHash: "hash-v1",
      }),
      ["draft: bare npm test"],
    );
    // The persisted ledger is untouched — genuine research faults still
    // surface via the research-reruns budget, not the draft seed.
    assert.deepEqual(splitDiagnosis.researchIssues, [
      "research: stale file claim",
    ]);
    assert.deepEqual(splitDiagnosis.openIssues, [
      "draft: bare npm test",
      "research: stale file claim",
    ]);
  });

  it("dropping resolved gaps is whitespace/case tolerant but otherwise verbatim", () => {
    const prior = ["Check 2 greps `runs the /auth`", "Verdict line undeclared"];
    assert.deepEqual(
      priorGapsAfterResolution(prior, ["  check 2 greps   `runs the /auth` "]),
      ["Verdict line undeclared"],
    );
    assert.deepEqual(priorGapsAfterResolution(prior, []), prior);
    assert.deepEqual(priorGapsAfterResolution(prior, ["some other gap"]), prior);
  });

  it("keys research staleness on content hash, not mtime", () => {
    const diagnosedWithHash = {
      ...qualityDiagnosis,
      researchHash: "hash-v1",
      researchIssues: ["research: stale file claim"],
      draftIssues: ["draft: bare npm test"],
      openIssues: ["draft: bare npm test", "research: stale file claim"],
    };
    // Same content (hash matches) → research gap still dropped from the draft
    // loop; a split-ledger research gap never seeds the draft leg, so the
    // judge cannot re-assert it and faultLeg cannot re-escalate to "both".
    assert.deepEqual(
      seedPriorQualityGaps({
        diagnosis: diagnosedWithHash,
        researchHash: "hash-v1",
        researchMtimeMs: Date.parse(qualityDiagnosis.updatedAt) + 999_999,
      }),
      ["draft: bare npm test"],
    );
    // Changed content (hash differs) → research gap dropped, draft gap kept.
    assert.deepEqual(
      seedPriorQualityGaps({
        diagnosis: diagnosedWithHash,
        researchHash: "hash-v2",
      }),
      ["draft: bare npm test"],
    );
    // Legacy diagnosis (no stored hash): mtime fallback still applies.
    assert.deepEqual(
      seedPriorQualityGaps({
        diagnosis: qualityDiagnosis,
        researchHash: "hash-v2",
        researchMtimeMs: Date.parse(qualityDiagnosis.updatedAt) + 60_000,
      }),
      [],
    );
  });
});

describe("runBoundedCriticLoop", () => {
  type V = { ok: boolean; gaps: string[]; resolvedGaps?: string[] };
  const verdict = (ok: boolean, gaps: string[], resolvedGaps: string[] = []): V => ({
    ok,
    gaps,
    resolvedGaps,
  });

  it("passes on the first ok verdict with the seeded ledger intact", async () => {
    const seen: string[][] = [];
    const outcome = await runBoundedCriticLoop<V>({
      initialPriorGaps: ["seed gap"],
      maxLegRetries: 2,
      judge: async (priorGaps) => {
        seen.push([...priorGaps]);
        return { result: verdict(true, []), judgeInfraFailed: false };
      },
      repair: async () => {
        throw new Error("repair must not run");
      },
    });
    assert.equal(outcome.kind, "passed");
    assert.deepEqual(seen, [["seed gap"]]);
  });

  it("accumulates gaps across judgements and feeds them back to the judge", async () => {
    const seen: string[][] = [];
    const verdicts = [
      verdict(false, ["gap A"]),
      verdict(false, ["gap B"]),
      verdict(true, []),
    ];
    let repairs = 0;
    const outcome = await runBoundedCriticLoop<V>({
      initialPriorGaps: [],
      maxLegRetries: 3,
      judge: async (priorGaps) => {
        seen.push([...priorGaps]);
        return { result: verdicts.shift()!, judgeInfraFailed: false };
      },
      repair: async () => {
        repairs++;
      },
    });
    assert.equal(outcome.kind, "passed");
    assert.equal(repairs, 2);
    // Second judgement sees gap A; third sees A+B (accumulated, not replaced).
    assert.deepEqual(seen, [[], ["gap A"], ["gap A", "gap B"]]);
  });

  it("subtracts verified-resolved gaps from the ledger", async () => {
    const seen: string[][] = [];
    const resolvedLogged: string[][] = [];
    const verdicts = [
      verdict(false, ["gap A", "gap B"]),
      // Judge verifies A fixed, keeps B, then passes.
      verdict(false, ["gap B"], ["gap A"]),
      verdict(true, []),
    ];
    const outcome = await runBoundedCriticLoop<V>({
      initialPriorGaps: [],
      maxLegRetries: 3,
      judge: async (priorGaps) => {
        seen.push([...priorGaps]);
        return { result: verdicts.shift()!, judgeInfraFailed: false };
      },
      onResolvedGaps: (g) => resolvedLogged.push(g),
      repair: async () => {},
    });
    assert.equal(outcome.kind, "passed");
    assert.deepEqual(seen[2], ["gap B"]);
    assert.deepEqual(resolvedLogged, [["gap A"]]);
  });

  it("drops infra-phrased gaps from the accumulated ledger via the filter", async () => {
    const seen: string[][] = [];
    const verdicts = [
      verdict(false, [
        "PHASE quality could not be verified (JSON chat timed out)",
        "real content gap",
      ]),
      verdict(true, []),
    ];
    const outcome = await runBoundedCriticLoop<V>({
      initialPriorGaps: [],
      maxLegRetries: 1,
      filterAccumulatedGaps: (gaps) =>
        gaps.filter((g) => !isPlanningJudgeInfraIssue(g)),
      judge: async (priorGaps) => {
        seen.push([...priorGaps]);
        return { result: verdicts.shift()!, judgeInfraFailed: false };
      },
      repair: async () => {},
    });
    assert.equal(outcome.kind, "passed");
    assert.deepEqual(seen[1], ["real content gap"]);
  });

  it("escalates via shouldEscalate without burning a repair leg", async () => {
    let repairs = 0;
    const outcome = await runBoundedCriticLoop<V>({
      initialPriorGaps: [],
      maxLegRetries: 2,
      judge: async () => ({
        result: verdict(false, ["research is thin"]),
        judgeInfraFailed: false,
      }),
      shouldEscalate: () => "research",
      repair: async () => {
        repairs++;
      },
    });
    assert.equal(outcome.kind, "escalated");
    if (outcome.kind === "escalated") {
      assert.equal(outcome.reason, "research");
      assert.deepEqual(outcome.priorGaps, ["research is thin"]);
    }
    assert.equal(repairs, 0);
  });

  it("escalates with max-leg-retries after exhausting repairs", async () => {
    let repairs = 0;
    const outcome = await runBoundedCriticLoop<V>({
      initialPriorGaps: [],
      maxLegRetries: 2,
      judge: async () => ({
        result: verdict(false, ["still broken"]),
        judgeInfraFailed: false,
      }),
      repair: async () => {
        repairs++;
      },
    });
    assert.equal(repairs, 2);
    assert.equal(outcome.kind, "escalated");
    if (outcome.kind === "escalated") {
      assert.equal(outcome.reason, "max-leg-retries");
      assert.equal(outcome.legRetries, 2);
    }
  });

  it("classifies judge throws as judge-error and repair throws as repair-error", async () => {
    const judgeError = await runBoundedCriticLoop<V>({
      initialPriorGaps: [],
      maxLegRetries: 2,
      judge: async () => {
        throw new Error("endpoint down");
      },
      repair: async () => {},
    });
    assert.equal(judgeError.kind, "judge-error");

    const repairError = await runBoundedCriticLoop<V>({
      initialPriorGaps: [],
      maxLegRetries: 2,
      judge: async () => ({
        result: verdict(false, ["gap"]),
        judgeInfraFailed: false,
      }),
      repair: async () => {
        throw new Error("agent crashed");
      },
    });
    assert.equal(repairError.kind, "repair-error");
    if (repairError.kind === "repair-error") {
      assert.equal(repairError.legRetries, 1);
    }
  });

  it("classifies degraded judge verdicts as infra-failed", async () => {
    const outcome = await runBoundedCriticLoop<V>({
      initialPriorGaps: ["seed"],
      maxLegRetries: 2,
      judge: async () => ({
        result: verdict(false, ["LLM judge failed (timeout)"]),
        judgeInfraFailed: true,
      }),
      repair: async () => {},
    });
    assert.equal(outcome.kind, "infra-failed");
    if (outcome.kind === "infra-failed") {
      assert.deepEqual(outcome.gaps, ["LLM judge failed (timeout)"]);
    }
  });

  it("exits with budget-exhausted at a loop boundary when the deadline passes", async () => {
    let judgements = 0;
    const outcome = await runBoundedCriticLoop<V>({
      initialPriorGaps: ["unresolved gap"],
      maxLegRetries: 5,
      deadlineMs: Date.now() - 1, // already past
      judge: async () => {
        judgements++;
        return { result: verdict(true, []), judgeInfraFailed: false };
      },
      repair: async () => {},
    });
    assert.equal(outcome.kind, "budget-exhausted");
    if (outcome.kind === "budget-exhausted") {
      assert.deepEqual(outcome.priorGaps, ["unresolved gap"]);
    }
    assert.equal(judgements, 0, "deadline checked before the next judgement");
  });

  it("deadline fires after a repair leg, carrying the accumulated ledger", async () => {
    let now = 1_000;
    const realNow = Date.now;
    Date.now = () => now;
    try {
      const outcome = await runBoundedCriticLoop<V>({
        initialPriorGaps: [],
        maxLegRetries: 5,
        deadlineMs: 2_000,
        judge: async () => ({
          result: verdict(false, ["gap A"]),
          judgeInfraFailed: false,
        }),
        repair: async () => {
          now = 5_000; // repair leg burns past the deadline
        },
      });
      assert.equal(outcome.kind, "budget-exhausted");
      if (outcome.kind === "budget-exhausted") {
        assert.deepEqual(outcome.priorGaps, ["gap A"]);
        assert.equal(outcome.legRetries, 1);
      }
    } finally {
      Date.now = realNow;
    }
  });
});

describe("PlanningBudget", () => {
  it("defaults match the legacy MAX_* constants", () => {
    assert.equal(DEFAULT_PLANNING_BUDGET.legRetries, MAX_PLANNING_LEG_RETRIES);
    assert.equal(
      DEFAULT_PLANNING_BUDGET.selfHealRounds,
      MAX_PLANNING_SELF_HEAL_ROUNDS,
    );
    assert.equal(
      DEFAULT_PLANNING_BUDGET.researchReruns,
      MAX_PLANNING_RESEARCH_RERUNS,
    );
    assert.equal(DEFAULT_PLANNING_BUDGET.wallClockMs, 60 * 60 * 1000);
  });

  it("env overrides each knob; garbage falls back to defaults", () => {
    const budget = resolvePlanningBudget({
      SLOPCONTROL_PLANNING_LEG_RETRIES: "5",
      SLOPCONTROL_PLANNING_SELF_HEAL_ROUNDS: "7",
      SLOPCONTROL_PLANNING_RESEARCH_RERUNS: "0",
      SLOPCONTROL_PLANNING_WALL_CLOCK_MS: "900000",
      SLOPCONTROL_PLANNING_PHASE_MAX_ATTEMPTS: "4",
      SLOPCONTROL_PLANNING_CUMULATIVE_MS: "1800000",
    } as NodeJS.ProcessEnv);
    assert.deepEqual(budget, {
      legRetries: 5,
      selfHealRounds: 7,
      researchReruns: 0,
      wallClockMs: 900_000,
      phaseMaxAttempts: 4,
      cumulativeMs: 1_800_000,
    });
    const garbage = resolvePlanningBudget({
      SLOPCONTROL_PLANNING_LEG_RETRIES: "soon",
      SLOPCONTROL_PLANNING_WALL_CLOCK_MS: "-4",
      SLOPCONTROL_PLANNING_PHASE_MAX_ATTEMPTS: "lots",
      SLOPCONTROL_PLANNING_CUMULATIVE_MS: "-1",
    } as NodeJS.ProcessEnv);
    assert.equal(garbage.legRetries, DEFAULT_PLANNING_BUDGET.legRetries);
    assert.equal(garbage.wallClockMs, DEFAULT_PLANNING_BUDGET.wallClockMs);
    assert.equal(
      garbage.phaseMaxAttempts,
      DEFAULT_PLANNING_BUDGET.phaseMaxAttempts,
    );
    assert.equal(garbage.cumulativeMs, DEFAULT_PLANNING_BUDGET.cumulativeMs);
  });

  it("one exhausted-budget detail shape per knob, carrying the policy numbers", () => {
    const budget = resolvePlanningBudget({} as NodeJS.ProcessEnv);
    assert.match(
      planningBudgetExhaustedDetail({ knob: "research-reruns", budget, phaseId: "01-x" }),
      /exceeded 2 research re-runs/,
    );
    assert.match(
      planningBudgetExhaustedDetail({ knob: "wall-clock", budget, phaseId: "01-x" }),
      /wall-clock budget of 60m/,
    );
    assert.match(
      planningBudgetExhaustedDetail({ knob: "self-heal-rounds", budget, phaseId: "01-x" }),
      /exhausted 3 planning self-heal rounds/,
    );
    assert.match(
      planningBudgetExhaustedDetail({ knob: "leg-retries", budget, phaseId: "01-x" }),
      /exhausted 2 leg-repair retries/,
    );
  });
});

describe("corrected facts (superseded values seeded into re-drafts)", () => {
  const researchNote =
    'Research overrides intent wording "--packages=external" — use targeted externals — implement per RESEARCH.md, not the original phrasing ' +
    'Research overrides intent wording "--bundle" — implement per RESEARCH.md, not the original phrasing';

  it("seeds research-backed corrections from the Change Intent researchNote", () => {
    const facts = correctedFactsFromDiagnosis({
      diagnosis: null,
      researchNote,
    });
    assert.deepEqual(facts, [
      { rejected: "--packages=external", correction: "use targeted externals" },
      { rejected: "--bundle" },
    ]);
  });

  it("seeds superseded values from the prior diagnosis gaps (researchHash match)", () => {
    const facts = correctedFactsFromDiagnosis({
      diagnosis: {
        latestDraftIssues: [
          "Check 2 greps `--packages=external`, which RESEARCH supersedes with targeted externals",
          "Scope is missing the migration bullet",
        ],
        researchHash: "abc123",
      },
      researchHash: "abc123",
    });
    assert.deepEqual(facts, [{ rejected: "--packages=external" }]);
  });

  it("skips diagnosis-derived facts when RESEARCH.md was regenerated", () => {
    const facts = correctedFactsFromDiagnosis({
      diagnosis: {
        latestDraftIssues: [
          "Check 2 greps `--packages=external`, which RESEARCH supersedes with targeted externals",
        ],
        researchHash: "old-hash",
      },
      researchHash: "new-hash",
      researchNote: 'Research overrides intent wording "--bundle" — implement per RESEARCH.md, not the original phrasing',
    });
    // The stale diagnosis is ignored, the (current) researchNote is not.
    assert.deepEqual(facts, [{ rejected: "--bundle" }]);
  });

  it("prefers the CURRENT verdict set over the cumulative ledger", () => {
    const facts = correctedFactsFromDiagnosis({
      diagnosis: {
        draftIssues: [
          "Check 9 greps `legacy-flag`, which RESEARCH deprecated",
        ],
        latestDraftIssues: [
          "Check 9 greps `legacy-flag`, which RESEARCH deprecated",
        ],
      },
      currentDraftIssues: [],
    });
    assert.deepEqual(facts, []);
  });

  it("flags a fabricated/missing file gap with the fixed missing-file correction", () => {
    const facts = correctedFactsFromDiagnosis({
      diagnosis: {
        latestDraftIssues: [
          "Check 3 cites `auth.audience.test.ts`, which does not exist in the repo",
        ],
        researchHash: "abc123",
      },
      researchHash: "abc123",
    });
    assert.deepEqual(facts, [
      {
        rejected: "auth.audience.test.ts",
        correction: "does not exist — use <real file>",
      },
    ]);
  });

  it("strips the assignment prefix and resolves the replacement from RESEARCH.md", () => {
    const researchBody = [
      "# RESEARCH",
      "",
      "JWT verification settings:",
      "",
      'aud="https://jamroast.com"',
      "",
    ].join("\n");
    const facts = correctedFactsFromDiagnosis({
      diagnosis: {
        latestDraftIssues: [
          'Check 2 pins `aud = "jamroast"`, which the current config supersedes',
        ],
        researchHash: "abc123",
      },
      researchHash: "abc123",
      researchBody,
    });
    assert.deepEqual(facts, [
      { rejected: "jamroast", correction: "https://jamroast.com" },
    ]);
  });

  it("resolves a replacement from an unquoted NAME=value RESEARCH.md line", () => {
    const facts = correctedFactsFromDiagnosis({
      diagnosis: {
        latestDraftIssues: [
          'Check 4 asserts `SIGNING_KEY = "legacy-secret"`, which RESEARCH supersedes with the rotated key',
        ],
      },
      researchBody: "- SIGNING_KEY=rotated-secret\n",
    });
    assert.deepEqual(facts, [
      { rejected: "legacy-secret", correction: "rotated-secret" },
    ]);
  });

  it("drops researchBody-derived facts when RESEARCH.md was regenerated", () => {
    const facts = correctedFactsFromDiagnosis({
      diagnosis: {
        latestDraftIssues: [
          'Check 2 pins `aud = "jamroast"`, which the current config supersedes',
        ],
        researchHash: "old-hash",
      },
      researchHash: "new-hash",
      researchBody: 'aud="https://jamroast.com"\n',
    });
    assert.deepEqual(facts, []);
  });

  it("extracts in-loop verdict gaps when diagnosis is null (self-heal loop)", () => {
    const researchBody = [
      'aud="https://jamroast.com"',
      "",
    ].join("\n");
    const facts = correctedFactsFromDiagnosis({
      diagnosis: null,
      currentDraftIssues: [
        'Check 2 pins `aud = "jamroast"`, which the current config supersedes',
        "Check 3 cites `auth.audience.test.ts`, which does not exist in the repo",
      ],
      researchBody,
      researchHash: "current-hash",
    });
    assert.deepEqual(facts, [
      { rejected: "jamroast", correction: "https://jamroast.com" },
      {
        rejected: "auth.audience.test.ts",
        correction: "does not exist — use <real file>",
      },
    ]);
    const block = formatCorrectedFactsBlock(facts);
    assert.match(block, /## Corrected facts/);
    assert.match(block, /`jamroast`/);
    assert.match(block, /`https:\/\/jamroast\.com`/);
    assert.match(block, /`auth\.audience\.test\.ts`/);
    assert.doesNotMatch(block, /verify the current value in RESEARCH\.md/);
  });

  it("merges lists without duplicating a rejected value", () => {
    const merged = mergeCorrectedFacts(
      [{ rejected: "--bundle" }],
      [{ rejected: " --BUNDLE " }, { rejected: "--bundle", correction: "use esbuild" }],
      [{ rejected: "--packages=external", correction: "use targeted externals" }],
    );
    assert.deepEqual(merged, [
      { rejected: "--bundle", correction: "use esbuild" },
      { rejected: "--packages=external", correction: "use targeted externals" },
    ]);
  });

  it("renders nothing when there are no facts", () => {
    assert.equal(formatCorrectedFactsBlock([]), "");
    assert.equal(formatPriorDraftFeedbackBlock([]), "");
    assert.equal(formatPriorDraftFeedbackBlock(["gap"], []), formatPriorDraftFeedbackBlock(["gap"]));
  });

  it("renders the corrected-facts block into the prior-feedback + retry prompts", () => {
    const facts: CorrectedFact[] = [
      { rejected: "--packages=external", correction: "use targeted externals" },
    ];
    const block = formatCorrectedFactsBlock(facts);
    assert.match(block, /## Corrected facts/);
    assert.match(block, /`--packages=external`/);
    assert.match(block, /`use targeted externals`/);

    const feedback = formatPriorDraftFeedbackBlock(["gap one"], facts);
    assert.ok(feedback.startsWith(PRIOR_DRAFT_FEEDBACK_TITLE));
    assert.ok(feedback.includes("gap one"));
    assert.ok(feedback.includes(block));

    const prompt = phaseQualityRetryPrompt({
      canonicalPath: "/tmp/PHASE.md",
      intentBlock: "INTENT",
      description: "desc",
      research: "RESEARCH",
      judgeFeedback: "FEEDBACK",
      correctedFacts: facts,
    });
    assert.ok(prompt.includes("FEEDBACK"));
    assert.ok(prompt.includes(block));
    // Layout with no facts is unchanged (no stray blank-line drift).
    const plain = phaseQualityRetryPrompt({
      canonicalPath: "/tmp/PHASE.md",
      intentBlock: "INTENT",
      description: "desc",
      research: "RESEARCH",
      judgeFeedback: "FEEDBACK",
    });
    assert.ok(plain.includes("FEEDBACK\n\nRewrite the FULL PHASE.md"));
  });

  // The four corrections a draft-gate near-miss kept re-losing: exact constant,
  // exact check target, negated grep, route/scope decision.
  const PHASE_228_GAPS = [
    'Check 2 pins `aud = "jamroast"`, which the current config supersedes — RESEARCH requires `aud = "https://jamroast.com"`.',
    "Check 4 cites `me-dashboard-token.test.ts`, which does not exist — target `tests/integration/me-dashboard-audience.test.ts` instead.",
    "Check 3 greps `enforceMcpAudience: false` in `auth.audience.test.ts`, but that value must not be present in the config.",
    "Checks only cover `/api/me`; `/api/me/companies` must share the same flag (not GET /-only).",
  ];

  it("renders prior judge gaps as binding verbatim directives in the draft block", () => {
    // Wired path: the block `draftPhase` actually injects, not the helper alone.
    const block = formatPriorDraftFeedbackBlock(PHASE_228_GAPS);
    assert.ok(block.startsWith(PRIOR_DRAFT_FEEDBACK_TITLE));
    assert.match(block, /## Binding corrections/);

    // Exact constant value, verbatim.
    assert.ok(block.includes("https://jamroast.com"));
    assert.match(
      block,
      /MUST use `aud = "https:\/\/jamroast\.com"` verbatim/,
    );

    // Exact check target — and the superseded file is still named by the gap set.
    assert.ok(
      PHASE_228_GAPS.some((gap) =>
        gap.includes("me-dashboard-token.test.ts"),
      ),
    );
    assert.ok(block.includes("me-dashboard-token.test.ts"));
    assert.ok(block.includes("me-dashboard-audience.test.ts"));
    assert.match(
      block,
      /MUST target the exact file `tests\/integration\/me-dashboard-audience\.test\.ts` \(do not rename or substitute\)/,
    );

    // Negated grep stays negated.
    assert.ok(block.includes("enforceMcpAudience: false"));
    assert.match(
      block,
      /The grep for `enforceMcpAudience: false` in `auth\.audience\.test\.ts` MUST remain "must not be present"/,
    );

    // Route/scope decision is pinned.
    assert.match(
      block,
      /MUST keep `\/api\/me` and `\/api\/me\/companies`/,
    );

    // The advisory guidance pinned by the feedback harness is preserved.
    assert.match(block, /fix the cause, not the wording/);
    assert.match(block, /never re-assert the flagged token unchanged/);
  });

  it("mirrors the binding directives into the phase-quality retry prompt", () => {
    const withPrior = phaseQualityRetryPrompt({
      canonicalPath: "/tmp/PHASE.md",
      intentBlock: "INTENT",
      description: "desc",
      research: "RESEARCH",
      judgeFeedback: "FEEDBACK",
      priorJudgeIssues: PHASE_228_GAPS,
    });
    assert.ok(withPrior.includes("do NOT introduce new names/values"));
    assert.match(
      withPrior,
      /MUST use `aud = "https:\/\/jamroast\.com"` verbatim/,
    );
    assert.match(withPrior, /MUST keep `\/api\/me` and `\/api\/me\/companies`/);
    assert.ok(withPrior.includes("must not be present"));

    const withoutPrior = phaseQualityRetryPrompt({
      canonicalPath: "/tmp/PHASE.md",
      intentBlock: "INTENT",
      description: "desc",
      research: "RESEARCH",
      judgeFeedback: "FEEDBACK",
    });
    assert.ok(!withoutPrior.includes("do NOT introduce new names/values"));
    assert.ok(!withoutPrior.includes("## Binding corrections"));
    // No-gap layout is unchanged (no stray blank-line drift).
    assert.ok(withoutPrior.includes("FEEDBACK\n\nRewrite the FULL PHASE.md"));
  });

  it("omits binding text when there are no prior judge gaps", () => {
    assert.equal(bindingCorrectionsInstruction([]), "");
    assert.equal(verbatimDirectivesFromJudgeIssues([]), "");
    assert.equal(bindingCorrectionsInstruction(["  "]), "");
    assert.equal(formatPriorDraftFeedbackBlock([]), "");
  });

  it("gives an unrecognizable gap a generic binding directive", () => {
    const block = formatPriorDraftFeedbackBlock([
      "Success Criteria is still too vague to gate on.",
    ]);
    assert.match(block, /## Binding corrections/);
    assert.match(
      block,
      /MUST reproduce this judge correction's exact wording verbatim/,
    );
  });
});
