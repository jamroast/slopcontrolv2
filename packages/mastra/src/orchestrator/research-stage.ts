/** ChangeOrchestrator stage: research-stage */
import type {
  ChangeOrchestrator,
  StartResearchInput,
  } from "./index.js";
import {
  type PlanningGapMemory,
  buildPlanningGapReconciler,
  planningGateFeedbackFromLatestDiagnosis,
  refineResearchEngagementIssues,
  resolvePlanningJudgeEndpoint,
  resolvePlanningJudgeFallback,
  runAgent,
  seedPlanningGapMemory,
  tryBindPlanningArbiter,
  tryBindPlanningGapMatcher,
  tryBindResearchQualityJudge,
  } from "./agent-run.js";
import {
  ensureChangeIntentAsync,
  } from "./change-intent-async.js";
import {
  log,
  } from "./orchestrator-log.js";
import {
  type CorrectedFact,
  type PlanningBudget,
  callPlanningJudgeWithInfraRetry,
  correctedFactsFromDiagnosis,
  formatJudgeFeedbackBlock,
  isPlanningJudgeInfraIssue,
  mergeCorrectedFacts,
  planningAgentRunOpts,
  planningBudgetExhaustedDetail,
  planningGateIssueFingerprint,
  planningJudgeErrorDetail,
  researchQualityRetryPrompt,
  resolvePlanningBudget,
  runBoundedCriticLoop,
  shouldContinuePlanningSelfHeal,
  shouldReclassifyIntentForPlanningSelfHeal,
  } from "./planning-pipeline.js";
import {
  recallProjectKnowledge,
  } from "./project-knowledge.js";
import {
  clipPromptSection,
  clipSharedDoc,
  } from "./prompt-clip.js";
import {
  type PlanningFaultLeg,
  bootstrapFromResearch,
  buildAdjacentPhaseContextPack,
  buildPlanningFailureDiagnosis,
  buildSiblingBrandRefPack,
  changeIntentIsBrandTheming,
  collectProjectCapabilities,
  decidePlanningDeadlock,
  deleteRunDiagnosis,
  ensureSlopcontrolDir,
  formatAcceptancePromptBlock,
  formatAntiAuditThemeDeliveryNote,
  formatChangeIntentPromptBlock,
  formatDesignPackPromptBlock,
  formatPhaseBoundMockPromptBlock,
  formatPhaseBoundPlanPromptBlock,
  formatProjectCapabilitiesPrompt,
  isProjectEmpty,
  loadLearningsPromptBlock,
  packHasThemeModes,
  readBlueprint,
  readChangeIntent,
  readDiagnosis,
  readLatestDiagnosisForPhase,
  readPhaseDesignAcceptance,
  readPhaseDesignPack,
  readPhaseDoc,
  readPhasePlanPack,
  readProjectConventionsPromptBlock,
  readResearch,
  readRoadmap,
  reconcileChangeIntentFromResearch,
  recordPhasePlanningAttempt,
  researchDocWatchPaths,
  researchLooksSolid,
  resetPhasePlanningBudget,
  resetPhaseResearchReruns,
  resolveResearchFromAgentTurn,
  scaffoldResearch,
  sha256Hex,
  snapshotFileStats,
  writePhaseStatus,
  writeResearch,
  clipBlueprintForPrompt,
} from "@slopcontrol/artifacts";
import {
  type ResearchQualityVerdict,
} from "@slopcontrol/llm";
import {
  type Phase,
  type Project,
  type Run,
  type RunStage,
  log as slog,
} from "@slopcontrol/types";
import {
  join,
} from "node:path";

export async function ensureResearchQualityGate(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    description: string;
    intentBlock: string;
    allowLegRetry?: boolean;
    judgeFeedback?: string;
    /** Per-phase planning budget (defaults: env-resolved). */
    planningBudget?: PlanningBudget;
    /** Wall-clock deadline shared with the enclosing planning loop. */
    planningDeadlineMs?: number;
    /**
     * Shared cross-leg gap memory. When present, research-leg rejections get
     * the same semantic reconciliation (breaker identity + arbitration +
     * contradiction ledger) as the draft leg.
     */
    gapMemory?: PlanningGapMemory;
  }
) : Promise<{
    ok: boolean;
    judgeInfraFailed?: boolean;
    budgetExhausted?: boolean;
    gaps?: string[];
    /** Final rejection was contested away by arbitration (pass with note). */
    contested?: string[];
  }> {

    const { project, phase, run, description, intentBlock } = input;
    const planningBudget = input.planningBudget ?? resolvePlanningBudget();
    const primaryResolved = resolvePlanningJudgeEndpoint(orch.ctx.registry);
    const judge = tryBindResearchQualityJudge(orch.ctx.registry, primaryResolved ?? undefined);
    if (!judge) {
      slog.warn(
        "planning",
        "research-quality judge unbound; failing closed",
      );
      return {
        ok: false,
        judgeInfraFailed: true,
        gaps: ["Research quality could not be verified (no LLM judge bound)"],
      };
    }
    const fallbackResolved = resolvePlanningJudgeFallback(orch.ctx.registry);
    const fallbackJudge = fallbackResolved
      ? tryBindResearchQualityJudge(orch.ctx.registry, fallbackResolved)
      : null;
    // Research-leg reconciler: same semantic identity + arbitration machinery
    // as the draft leg. No deterministic ground truth exists for prose
    // research, so only judge self-consistency (prior fixes/resolved/open)
    // anchors contradiction detection.
    const researchReconcile = input.gapMemory
      ? buildPlanningGapReconciler({
          leg: "research",
          memory: input.gapMemory,
          matcher: tryBindPlanningGapMatcher(
            orch.ctx.registry,
            primaryResolved ?? undefined,
          ),
          arbiter: tryBindPlanningArbiter(
            orch.ctx.registry,
            fallbackResolved ?? undefined,
          ),
          docLabel: "RESEARCH.md",
          docExcerpt: () =>
            clipSharedDoc(
              "RESEARCH.md",
              readResearch(project.rootPath, phase.id),
              `.slopcontrol/phases/${phase.id}/RESEARCH.md`,
            ),
          groundTruthFacts: () => [],
          evidenceBlocks: () => [],
          log: (line) => log(project, run, line),
        })
      : undefined;

    const researchPath = `.slopcontrol/phases/${phase.id}/RESEARCH.md`;
    const researchDate = new Date().toISOString().slice(0, 10);
    // First repair leg may carry feedback supplied by the caller (self-heal);
    // afterwards the loop formats feedback from each verdict itself.
    let judgeFeedbackOverride = input.judgeFeedback;

    // Bounded critic loop (shared primitive) — the research judge now judges
    // with the same convergence ledger as the draft leg: accumulated prior
    // gaps passed back in, verified-resolved gaps subtracted, infra phrasing
    // never persisted.
    const outcome = await runBoundedCriticLoop<ResearchQualityVerdict>({
      initialPriorGaps: [],
      maxLegRetries: planningBudget.legRetries,
      deadlineMs: input.planningDeadlineMs,
      filterAccumulatedGaps: (gaps) =>
        gaps.filter((g) => !isPlanningJudgeInfraIssue(g)),
      judge: (judgePriorGaps) => {
        const researchDoc = readResearch(project.rootPath, phase.id);
        const judgeInput = {
          intentBlock,
          phaseDescription: description,
          researchExcerpt: clipSharedDoc(
            "RESEARCH.md",
            researchDoc,
            `.slopcontrol/phases/${phase.id}/RESEARCH.md`,
          ),
          priorGaps: judgePriorGaps,
          // Anti flip-flop: the judge sees its own prescribed fixes and the
          // findings it already verified as resolved.
          priorSuggestedFixes: input.gapMemory?.latestSuggestedFixes,
          priorResolvedGaps: input.gapMemory?.latestResolvedGaps,
        };
        return callPlanningJudgeWithInfraRetry(
          () => judge(judgeInput),
          (v) => v.gaps,
          undefined,
          {
            fallbackCall: fallbackJudge
              ? () => fallbackJudge(judgeInput)
              : undefined,
          },
        );
      },
      ...(researchReconcile
        ? {
            reconcileGaps: researchReconcile,
            onVerdict: (verdict: ResearchQualityVerdict) => {
              const memory = input.gapMemory;
              if (!memory) return;
              if (verdict.suggestedFixes?.length) {
                memory.latestSuggestedFixes = verdict.suggestedFixes;
              }
              if (verdict.resolvedGaps?.length) {
                memory.latestResolvedGaps = [
                  ...new Set([
                    ...memory.latestResolvedGaps,
                    ...verdict.resolvedGaps,
                  ]),
                ];
              }
            },
          }
        : {}),
      shouldEscalate: () =>
        !input.allowLegRetry ? "leg-retry-disabled" : null,
      onResolvedGaps: (resolvedGaps) =>
        log(
          project,
          run,
          `--- Research quality judge resolved prior gaps ---\n${resolvedGaps
            .map((gap) => `- ${gap}`)
            .join("\n")}`,
        ),
      repair: async (verdict, legRetry) => {
        const feedback =
          judgeFeedbackOverride ??
          formatJudgeFeedbackBlock({
            title: "Research quality judge rejected RESEARCH.md",
            gaps: verdict.gaps,
            suggestedFixes: verdict.suggestedFixes,
          });
        log(
          project,
          run,
          `--- Research quality judge failed (leg retry ${legRetry}/${planningBudget.legRetries}) ---\n${verdict.gaps.map((g) => `- ${g}`).join("\n")}`,
        );
        const retryPrompt = researchQualityRetryPrompt({
          intentBlock,
          description: clipPromptSection("change-request", description, 4_000),
          researchPath,
          researchDate,
          judgeFeedback: feedback,
        });
        const researchWatch = researchDocWatchPaths(project.rootPath, phase.id);
        const beforeStats = snapshotFileStats(researchWatch);
        const output = await runAgent(
          orch.ctx.agents.researchAgent,
          retryPrompt,
          project.id,
          `${phase.id}-research-quality-retry-${legRetry}`,
          planningAgentRunOpts(16),
        );
        log(project, run, output);
        const resolved = resolveResearchFromAgentTurn({
          projectRoot: project.rootPath,
          phaseId: phase.id,
          agentOutput: output,
          beforeStats,
        });
        if (resolved.source !== "none" && resolved.doc.trim()) {
          writeResearch(project.rootPath, phase.id, resolved.doc);
        }
        judgeFeedbackOverride = undefined;
      },
    });
    if (outcome.kind === "passed") {
      // Pass with note when arbitration contested the final rejection away —
      // logged by the caller path, never silent.
      if (outcome.contested?.length) {
        log(
          project,
          run,
          `--- Research quality judge passed after arbitration excluded ${outcome.contested.length} non-reproduced gap(s) ---\n${outcome.contested
            .map((gap) => `- ${gap}`)
            .join("\n")}`,
        );
      }
      return { ok: true, ...(outcome.contested?.length ? { contested: outcome.contested } : {}) };
    }
    if (outcome.kind === "judge-error") {
      return {
        ok: false,
        judgeInfraFailed: true,
        gaps: [planningJudgeErrorDetail(outcome.error)],
      };
    }
    if (outcome.kind === "infra-failed") {
      return { ok: false, judgeInfraFailed: true, gaps: outcome.gaps };
    }
    if (outcome.kind === "budget-exhausted") {
      return {
        ok: false,
        budgetExhausted: true,
        gaps: [
          planningBudgetExhaustedDetail({
            knob: "wall-clock",
            budget: planningBudget,
            phaseId: phase.id,
          }),
          ...outcome.priorGaps,
        ],
      };
    }
    if (outcome.kind === "repair-error") throw outcome.error;
    return { ok: false, gaps: outcome.verdict.gaps };
  
}

export async function rerunResearchLegForSelfHeal(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    description: string;
    feedback: string;
    /** Per-phase planning budget (defaults: env-resolved). */
    planningBudget?: PlanningBudget;
    /** Wall-clock deadline shared with the enclosing self-heal loop. */
    planningDeadlineMs?: number;
    /** Shared cross-leg gap memory from the enclosing self-heal loop. */
    gapMemory?: PlanningGapMemory;
  }
) : Promise<boolean> {

    const intent = await ensureChangeIntentAsync(
      input.project.rootPath,
      input.phase.id,
      input.description,
      { registry: orch.ctx.registry },
    );
    const intentBlock = formatChangeIntentPromptBlock(intent);
    const researchPath = `.slopcontrol/phases/${input.phase.id}/RESEARCH.md`;
    const researchDate = new Date().toISOString().slice(0, 10);
    // Regenerate with full context (blueprint/roadmap/learnings/knowledge),
    // not the condensed rewrite prompt, so a both-fault self-heal research
    // re-run is as strong as a fresh startResearch run.
    const blueprint = readBlueprint(input.project.rootPath);
    const roadmap = readRoadmap(input.project.rootPath);
    const learningsBlock = loadLearningsPromptBlock(input.project.rootPath, {
      phaseDescription: input.description,
    });
    const projectKnowledge = await recallProjectKnowledge({
      memory: orch.ctx.memory,
      projectId: input.project.id,
    });
    const knowledgeBlock = projectKnowledge.trim()
      ? `## Project knowledge (accumulated across phases)\n${projectKnowledge}`
      : "";
    const retryPrompt = `Regenerate the FULL RESEARCH.md from scratch — do not merely patch the prior doc. Fix these gaps:
${input.feedback}

When a gap says a check greps a string RESEARCH never quoted, verbatim-quote that exact string (with its file path) under \`## Check targets (verified)\` — that is the evidence the judge needs. Preserve every other quoted string and check-target entry from the prior doc while fixing the gaps; do not drop previously verified evidence.
When a gap asks you to verify something this repository cannot answer (behaviour of a third-party package whose source is not in the repo, an external service contract, operator-only environment), do NOT leave the gap unaddressed and do NOT assert it unverified: record an explicit negative finding in RESEARCH.md — what you checked, why it cannot be verified from this repo, and what the plan must do instead (e.g. prove the surface statically / with unit tests and mark the live end-to-end proof as an operator-run check outside the fenced Automated Checks). A documented negative finding closes the gap lawfully; silence re-opens it every round.

${intentBlock}

Existing blueprint (excerpt — full file at .slopcontrol/BLUEPRINT.md; prefer Live decisions):
${clipBlueprintForPrompt(blueprint || "", 6_000)}

Roadmap (excerpt — full file at .slopcontrol/ROADMAP.md):
${clipPromptSection("ROADMAP.md", roadmap || "", 2_000)}
${learningsBlock ? `\n${learningsBlock}` : ""}${knowledgeBlock ? `\n${knowledgeBlock}` : ""}
Research the project at ${input.project.rootPath}.
Use tools sparingly, then write RESEARCH.md via write_file to ${researchPath} AND return the same markdown in your final response (start with #).
Use Date: ${researchDate} near the top (authoritative).
End with RESEARCH_COMPLETE.
Do NOT only chat about investigating — the response body / written file must be the RESEARCH.md document.
Obey Change Intent uiMount over older contradictory Blueprint Deltas.
Obey prior learnings (especially infra blockers): do not propose coding-agent work to bring up missing local services.

Change request:
${clipPromptSection("change-request", input.description, 4_000)}
Phase id: ${input.phase.id}`;
    log(
      input.project,
      input.run,
      "--- Self-heal: re-running research agent ---",
    );
    const researchWatch = researchDocWatchPaths(
      input.project.rootPath,
      input.phase.id,
    );
    const beforeStats = snapshotFileStats(researchWatch);
    const output = await runAgent(
      orch.ctx.agents.researchAgent,
      retryPrompt,
      input.project.id,
      `${input.phase.id}-research-self-heal`,
      planningAgentRunOpts(16),
    );
    log(input.project, input.run, output);
    const resolved = resolveResearchFromAgentTurn({
      projectRoot: input.project.rootPath,
      phaseId: input.phase.id,
      agentOutput: output,
      beforeStats,
    });
    if (resolved.source !== "none" && resolved.doc.trim()) {
      writeResearch(input.project.rootPath, input.phase.id, resolved.doc);
    }
    const gate = await orch.ensureResearchQualityGate({
      project: input.project,
      phase: input.phase,
      run: input.run,
      description: input.description,
      intentBlock,
      allowLegRetry: true,
      planningBudget: input.planningBudget,
      planningDeadlineMs: input.planningDeadlineMs,
      ...(input.gapMemory ? { gapMemory: input.gapMemory } : {}),
    });
    if (!gate.ok) {
      orch.persistDiagnosis(
        input.project,
        input.run,
        buildPlanningFailureDiagnosis({
          stage: "research",
          title: gate.budgetExhausted
            ? "Research failed: planning budget (wall-clock)"
            : gate.judgeInfraFailed
              ? "Research failed: quality judge infra"
              : "Research failed: quality judge",
          detail: (gate.gaps ?? []).join("; "),
          issues: gate.gaps ?? [],
          phaseId: input.phase.id,
          runId: input.run.id,
          kind: gate.budgetExhausted
            ? "planning-budget"
            : gate.judgeInfraFailed
              ? "research-judge-infra"
              : "research-quality",
          faultLeg: "research",
          // Keep the cross-leg memory visible on research-leg failures too —
          // the next retry's seed + the breaker depend on it.
          ...(input.gapMemory
            ? {
                gapIdentities: input.gapMemory.identities,
                contradictions: input.gapMemory.contradictions,
                contestedRejections: input.gapMemory.contested,
                latestSuggestedFixes: input.gapMemory.latestSuggestedFixes,
                latestResolvedGaps: input.gapMemory.latestResolvedGaps,
              }
            : {}),
        }),
        input.phase.id,
      );
    }
    return gate.ok;
  
}

export async function runPlanningSelfHealLoop(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    description: string;
    onStage?: (stage: RunStage) => void;
    listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
    /**
     * Operator retry resuming from a persisted planning diagnosis (retry_draft
     * with open research-attributed gaps). The loop starts at the fault-routing
     * branch — a research leg re-run first — instead of a blind re-draft that
     * the unchanged RESEARCH.md would doom to an identical rejection.
     */
    resume?: {
      faultLeg: PlanningFaultLeg;
      issues: string[];
      openIssues: string[];
      researchIssues: string[];
      draftIssues: string[];
      latestResearchIssues?: string[];
      latestDraftIssues?: string[];
    };
  }
) : Promise<RunStage> {

    const { project, phase, run, onStage, listProjects } = input;
    const planningBudget = resolvePlanningBudget();
    // Wall-clock budget for the whole phase loop, checked at round tops and
    // threaded into the quality critic loops (checked at their boundaries).
    const planningDeadlineMs = Date.now() + planningBudget.wallClockMs;
    // ONE cumulative planning attempt for the whole self-heal entry (per-round
    // draftPhase calls pass countPlanningAttempt:false), plus the shared
    // cross-leg gap memory: semantic breaker identities, the contradiction
    // ledger, and the judge's own prior fixes/resolved findings span legs
    // and rounds — this is what lets the loop LEARN from judgements.
    const loopGapMemory = seedPlanningGapMemory(
      readLatestDiagnosisForPhase(project.rootPath, phase.id),
    );
    const recorded = recordPhasePlanningAttempt(project.rootPath, phase.id);
    let loopPlanningAttempts =
      recorded?.planningAttempts ??
      (readLatestDiagnosisForPhase(project.rootPath, phase.id)
        ?.planningAttempts ?? 0) + 1;
    let loopPlanningStartedAt =
      recorded?.planningStartedAt ?? new Date().toISOString();
    {
      const loopEntryDeadlock = decidePlanningDeadlock({
        planningAttempts: loopPlanningAttempts,
        planningStartedAt: loopPlanningStartedAt,
        contradictionCount: loopGapMemory.contradictions.length,
        budget: planningBudget,
      });
      if (loopEntryDeadlock.deadlocked) {
        const prev = readLatestDiagnosisForPhase(project.rootPath, phase.id);
        return orch.persistPlanningDeadlockDiagnosis({
          project,
          phase,
          run,
          reason: loopEntryDeadlock.reason,
          detail: loopEntryDeadlock.detail,
          gapMemory: loopGapMemory,
          planningAttempts: loopPlanningAttempts,
          planningStartedAt: loopPlanningStartedAt,
          openIssues: prev?.openIssues ?? prev?.issues ?? [],
          researchIssues: prev?.researchIssues ?? [],
          draftIssues: prev?.draftIssues ?? [],
        });
      }
    }
    let faultLeg: PlanningFaultLeg = input.resume?.faultLeg ?? "none";
    let priorGateFingerprints: string[] = [];
    let intentReclassified = false;
    let priorJudgeIssues: string[] = [];
    let priorQualityGapsSeed: string[] = [];
    let priorCorrectedFacts: CorrectedFact[] = [];
    let researchReruns =
      readLatestDiagnosisForPhase(project.rootPath, phase.id)?.researchReruns ??
      0;
    // Resume: seed the gate outcome from the persisted diagnosis so the round-0
    // routing branch acts on it exactly as if the prior run's last round had
    // just failed in-loop.
    let resumeRouting = false;
    if (
      input.resume &&
      (input.resume.faultLeg === "research" || input.resume.faultLeg === "both")
    ) {
      orch.planningGateOutcome = {
        faultLeg: input.resume.faultLeg,
        issues: [...input.resume.issues],
        openIssues: [...input.resume.openIssues],
        researchIssues: [...input.resume.researchIssues],
        draftIssues: [...input.resume.draftIssues],
        ...(input.resume.latestResearchIssues
          ? { latestResearchIssues: [...input.resume.latestResearchIssues] }
          : {}),
        ...(input.resume.latestDraftIssues
          ? { latestDraftIssues: [...input.resume.latestDraftIssues] }
          : {}),
      };
      resumeRouting = true;
    }

    for (let round = 0; round < planningBudget.selfHealRounds; round++) {
      // Cumulative deadlock re-check at round tops: contradictions accrue
      // across legs/rounds (the entry check cannot see in-loop growth).
      const roundDeadlock = decidePlanningDeadlock({
        planningAttempts: loopPlanningAttempts,
        planningStartedAt: loopPlanningStartedAt,
        contradictionCount: loopGapMemory.contradictions.length,
        budget: planningBudget,
      });
      if (roundDeadlock.deadlocked) {
        return orch.persistPlanningDeadlockDiagnosis({
          project,
          phase,
          run,
          reason: roundDeadlock.reason,
          detail: roundDeadlock.detail,
          gapMemory: loopGapMemory,
          planningAttempts: loopPlanningAttempts,
          planningStartedAt: loopPlanningStartedAt,
          openIssues: orch.planningGateOutcome.openIssues ?? [],
          researchIssues: orch.planningGateOutcome.researchIssues ?? [],
          draftIssues: orch.planningGateOutcome.draftIssues ?? [],
        });
      }
      if (Date.now() >= planningDeadlineMs) {
        // Wall-clock exhausted — same unified shape as the research budget:
        // carry the accumulated ledger so the operator sees WHAT was
        // unresolved, not just that time ran out.
        const budgetOpenIssues = orch.planningGateOutcome.openIssues ?? [];
        const budgetIssues = orch.planningGateOutcome.issues ?? [];
        orch.persistDiagnosis(
          project,
          run,
          buildPlanningFailureDiagnosis({
            stage: "draft",
            title: "Planning budget exhausted (wall-clock)",
            detail: planningBudgetExhaustedDetail({
              knob: "wall-clock",
              budget: planningBudget,
              phaseId: phase.id,
            }),
            phaseId: phase.id,
            runId: run.id,
            kind: "planning-budget",
            ...(budgetIssues.length ? { issues: budgetIssues } : {}),
            ...(budgetOpenIssues.length
              ? { openIssues: budgetOpenIssues }
              : {}),
            researchIssues: orch.planningGateOutcome.researchIssues ?? [],
            draftIssues: orch.planningGateOutcome.draftIssues ?? [],
            ...(orch.planningGateOutcome.latestResearchIssues
              ? {
                  latestResearchIssues:
                    orch.planningGateOutcome.latestResearchIssues,
                }
              : {}),
            ...(orch.planningGateOutcome.latestDraftIssues
              ? { latestDraftIssues: orch.planningGateOutcome.latestDraftIssues }
              : {}),
          }),
          phase.id,
        );
        return "failed";
      }
      if (round > 0 || resumeRouting) {
        log(
          project,
          run,
          resumeRouting
            ? `--- Planning self-heal: resuming from persisted diagnosis (faultLeg=${faultLeg}) ---`
            : `--- Planning self-heal round ${round + 1}/${planningBudget.selfHealRounds} (faultLeg=${faultLeg}) ---`,
        );
        resumeRouting = false;
        deleteRunDiagnosis(project.rootPath, run.id, phase.id);

        // Drafter feedback: THIS verdict's draft-attributed faults when the
        // judge returned a split (an empty split means the judge blamed
        // research alone — the next draft learns from the new RESEARCH, not
        // from stale faults). Fall back to the raw verdict issues for
        // unattributed/structural failures.
        priorJudgeIssues = orch.planningGateOutcome.latestDraftIssues
          ? [...orch.planningGateOutcome.latestDraftIssues]
          : [...orch.planningGateOutcome.issues];
        priorQualityGapsSeed = [
          ...(orch.planningGateOutcome.openIssues ?? []),
        ];
        // Corrected facts for this re-draft: the in-loop verdict's draft-
        // attributed superseded values (the phase diagnosis was just deleted,
        // so the loop must seed them explicitly). researchNote-sourced facts
        // are added by draftPhase itself.
        const inLoopDraftIssues = orch.planningGateOutcome.latestDraftIssues
          ? orch.planningGateOutcome.latestDraftIssues
          : orch.planningGateOutcome.issues;
        // Read the CURRENT RESEARCH.md so the extractor can resolve
        // authoritative replacement values (e.g. a superseded constant → the
        // value RESEARCH.md actually states) when re-drafting this round.
        const researchBody = readResearch(project.rootPath, phase.id);
        priorCorrectedFacts = mergeCorrectedFacts(
          priorCorrectedFacts,
          correctedFactsFromDiagnosis({
            diagnosis: null,
            currentDraftIssues: inLoopDraftIssues,
            researchBody,
            researchHash: researchBody.trim() ? sha256Hex(researchBody) : undefined,
            researchNote: readChangeIntent(project.rootPath, phase.id)
              ?.researchNote,
          }),
        );

        if (faultLeg === "research" || faultLeg === "both") {
          if (researchReruns >= planningBudget.researchReruns) {
            // Carry the accumulated ledger + this round's gaps so the operator
            // sees WHAT was unresolved, not just that the budget ran out. The
            // routing branch already deleted the phase diagnosis, so the
            // attribution split must be passed explicitly — an escalated
            // diagnosis without researchIssues could not route the next
            // retry through the research leg.
            const budgetOpenIssues = orch.planningGateOutcome.openIssues ?? [];
            const budgetIssues = orch.planningGateOutcome.issues ?? [];
            const budgetResearchIssues =
              orch.planningGateOutcome.researchIssues ?? [];
            const budgetDraftIssues = orch.planningGateOutcome.draftIssues ?? [];
            orch.persistDiagnosis(
              project,
              run,
              buildPlanningFailureDiagnosis({
                stage: "research",
                title: "Research budget exhausted",
                detail: planningBudgetExhaustedDetail({
                  knob: "research-reruns",
                  budget: planningBudget,
                  phaseId: phase.id,
                }),
                phaseId: phase.id,
                runId: run.id,
                kind: "research-budget",
                faultLeg: "research",
                researchReruns,
                ...(budgetIssues.length ? { issues: budgetIssues } : {}),
                ...(budgetOpenIssues.length
                  ? { openIssues: budgetOpenIssues }
                  : {}),
                researchIssues: budgetResearchIssues,
                draftIssues: budgetDraftIssues,
                ...(orch.planningGateOutcome.latestResearchIssues
                  ? {
                      latestResearchIssues:
                        orch.planningGateOutcome.latestResearchIssues,
                    }
                  : {}),
                ...(orch.planningGateOutcome.latestDraftIssues
                  ? {
                      latestDraftIssues:
                        orch.planningGateOutcome.latestDraftIssues,
                    }
                  : {}),
              }),
              phase.id,
            );
            return "failed";
          }
          researchReruns++;
          onStage?.("researching");
          const feedback = formatJudgeFeedbackBlock({
            title: "Planning self-heal — re-run research",
            gaps: orch.planningGateOutcome.issues,
          });
          const researchOk = await orch.rerunResearchLegForSelfHeal({
            project,
            phase,
            run,
            description: input.description,
            feedback,
            planningBudget,
            planningDeadlineMs,
            gapMemory: loopGapMemory,
          });
          if (!researchOk) return "failed";
          const researchDoc = readResearch(project.rootPath, phase.id);
          const intentForReconcile = await ensureChangeIntentAsync(
            project.rootPath,
            phase.id,
            phase.description,
            { registry: orch.ctx.registry },
          );
          const reconciled = reconcileChangeIntentFromResearch(
            project.rootPath,
            phase.id,
            intentForReconcile,
            await orch.detectIntentResearchConflict(
              intentForReconcile,
              researchDoc,
            ),
          );
          if (reconciled.updated) {
            log(
              project,
              run,
              `--- Reconciled Change Intent after self-heal research ---\n${reconciled.patches.map((p) => `- ${p}`).join("\n")}`,
            );
          }
        }
      }

      orch.resetPlanningGateOutcome();
      onStage?.("drafting");
      const stage = await orch.draftPhase({
        project,
        phase,
        run,
        onStage,
        listProjects,
        deferFailureDiagnosis: round < planningBudget.selfHealRounds - 1,
        selfHealRound: round,
        priorJudgeIssues,
        priorQualityGapsSeed,
        priorCorrectedFacts,
        researchReruns,
        planningBudget,
        planningDeadlineMs,
        // One attempt was counted at loop entry; legs share the memory.
        countPlanningAttempt: false,
        gapMemory: loopGapMemory,
      });

      if (stage === "in_review") return "in_review";
      // Deadlock surfaced mid-loop (entry / failure-time recheck): the
      // phase is blocked with a planning-deadlock diagnosis — never re-loop.
      if (stage === "blocked") return "blocked";

      const outcome = orch.planningGateOutcome;
      const gateFp = planningGateIssueFingerprint(outcome.issues);
      const phaseDoc = readPhaseDoc(project.rootPath, phase.id);

      if (
        !intentReclassified &&
        shouldReclassifyIntentForPlanningSelfHeal({
          gateIssues: outcome.issues,
          phaseDocExcerpt: phaseDoc,
          description: phase.description,
          priorGateFingerprints,
          round,
        })
      ) {
        log(
          project,
          run,
          "--- Planning self-heal: re-classifying Change Intent (engagement/spec contradiction or repeated fill+submit fault) ---",
        );
        await ensureChangeIntentAsync(
          project.rootPath,
          phase.id,
          phase.description,
          { registry: orch.ctx.registry, force: true },
        );
        intentReclassified = true;
        priorGateFingerprints = [];
        deleteRunDiagnosis(project.rootPath, run.id, phase.id);
        faultLeg = "draft";
        round--;
        continue;
      }

      if (gateFp) priorGateFingerprints.push(gateFp);

      if (
        shouldContinuePlanningSelfHeal({
          stage,
          faultLeg: outcome.faultLeg,
          judgeInfraFailed: outcome.judgeInfraFailed,
          round,
          maxRounds: planningBudget.selfHealRounds,
        })
      ) {
        faultLeg = outcome.faultLeg;
        continue;
      }

      if (stage === "failed" && !readDiagnosis(project.rootPath, run.id)) {
        orch.persistDiagnosis(
          project,
          run,
          buildPlanningFailureDiagnosis({
            stage: "draft",
            title: outcome.judgeInfraFailed
              ? "Draft rejected: judge infra"
              : "Draft rejected: planning gates",
            detail: outcome.issues.join("; ") || "Planning gates failed",
            issues: outcome.issues,
            phaseId: phase.id,
            runId: run.id,
            kind: outcome.judgeInfraFailed
              ? "planning-judge-infra"
              : outcome.faultLeg === "research"
                ? "research-quality"
                : "change-intent",
            faultLeg:
              outcome.faultLeg === "none" ? undefined : outcome.faultLeg,
          }),
          phase.id,
        );
      }
      return stage;
    }

    return "failed";
  
}

export async function startResearch(
  orch: ChangeOrchestrator,
  input: StartResearchInput
) : Promise<RunStage> {

    const { project, phase, run, description, onStage } = input;
    ensureSlopcontrolDir(project.rootPath);
    // Fresh planning run start: reset the research-rerun budget (operator
    // intent). Self-heal internal rounds do NOT route through here.
    resetPhaseResearchReruns(project.rootPath, phase.id);
    // A fresh research run restarts planning from scratch — the cumulative
    // planning-deadlock budget (attempts/wall-clock) resets with it.
    resetPhasePlanningBudget(project.rootPath, phase.id);
    onStage?.("researching");
    slog.info("research", "start", {
      projectId: project.id,
      phaseId: phase.id,
      runId: run.id,
      description: description.slice(0, 120),
    });

    if (!readBlueprint(project.rootPath).trim()) {
      if (isProjectEmpty(project.rootPath)) {
        log(
          project,
          run,
          "--- Empty project has no BLUEPRINT.md; bootstrapping via open_project with change description as intent ---",
        );
        const opened = await orch.openProject({
          project,
          intent: description,
        });
        if (opened.blueprintStatus === "needs_intent") {
          log(
            project,
            run,
            `ERROR: ${opened.message ?? "needs_intent — provide a non-empty description/intent"}`,
          );
          orch.persistDiagnosis(
            project,
              run,
            buildPlanningFailureDiagnosis({
              stage: "research",
              title: "Research failed: needs intent",
              detail:
                opened.message ??
                "needs_intent — provide a non-empty description/intent",
              phaseId: phase.id,
              runId: run.id,
              kind: "needs-intent",
            }),
            phase.id,
          );
          return "failed";
        }
        log(
          project,
          run,
          `--- Greenfield BLUEPRINT ready (${opened.blueprintStatus}${opened.duration ? `, ${opened.duration}` : ""}) ---`,
        );
      } else {
        log(project, run, "--- No BLUEPRINT.md; running open_project bootstrap first ---");
        const opened = await orch.openProject({ project });
        if (opened.blueprintStatus === "needs_intent") {
          log(project, run, `ERROR: ${opened.message ?? "needs_intent"}`);
          orch.persistDiagnosis(
            project,
              run,
            buildPlanningFailureDiagnosis({
              stage: "research",
              title: "Research failed: needs intent",
              detail: opened.message ?? "needs_intent",
              phaseId: phase.id,
              runId: run.id,
              kind: "needs-intent",
            }),
            phase.id,
          );
          return "failed";
        }
      }
    }

    log(project, run, `--- Starting research for phase ${phase.id} ---`);

    const priorPlanningFeedback =
      input.feedback?.trim() ||
      planningGateFeedbackFromLatestDiagnosis(project.rootPath, phase.id);
    if (priorPlanningFeedback) {
      log(
        project,
        run,
        `--- Research carries prior planning-gate feedback ---\n${priorPlanningFeedback}`,
      );
    }

    const existingResearch = readResearch(project.rootPath, phase.id);
    if (!input.force && researchLooksSolid(existingResearch)) {
      log(
        project,
        run,
        "--- Solid RESEARCH.md present; skipping research agent ---",
      );
      const intentForGate = await ensureChangeIntentAsync(
        project.rootPath,
        phase.id,
        description,
        { registry: orch.ctx.registry },
      );
      const gate = await orch.ensureResearchQualityGate({
        project,
        phase,
        run,
        description,
        intentBlock: formatChangeIntentPromptBlock(intentForGate),
        allowLegRetry: true,
      });
      if (!gate.ok) {
        orch.persistDiagnosis(
          project,
          run,
          buildPlanningFailureDiagnosis({
            stage: "research",
            title: gate.budgetExhausted
              ? "Research failed: planning budget (wall-clock)"
              : gate.judgeInfraFailed
                ? "Research failed: quality judge infra"
                : "Research failed: quality judge",
            detail: (gate.gaps ?? []).join("; "),
            phaseId: phase.id,
            runId: run.id,
            kind: gate.budgetExhausted
              ? "planning-budget"
              : gate.judgeInfraFailed
                ? "research-judge-infra"
                : "research-quality",
            faultLeg: "research",
          }),
          phase.id,
        );
        return "failed";
      }
      return orch.runPlanningSelfHealLoop({
        project,
        phase,
        run,
        description,
        onStage,
        listProjects: input.listProjects,
      });
    }

    const intent = await ensureChangeIntentAsync(
      project.rootPath,
      phase.id,
      description,
      { registry: orch.ctx.registry },
    );
    const intentBlock = formatChangeIntentPromptBlock(intent);
    const adjacentPack = buildAdjacentPhaseContextPack(project.rootPath, 5);
    const siblingBrandPack = buildSiblingBrandRefPack({
      projectRoot: project.rootPath,
      description,
    });
    const blueprint = readBlueprint(project.rootPath);
    const roadmap = readRoadmap(project.rootPath);
    const learningsBlock = loadLearningsPromptBlock(project.rootPath, {
      phaseDescription: description,
    });
    const projectKnowledge = await recallProjectKnowledge({
      memory: orch.ctx.memory,
      projectId: project.id,
    });
    const knowledgeBlock = projectKnowledge.trim()
      ? `## Project knowledge (accumulated across phases)\n${projectKnowledge}`
      : "";
    const researchPath = `.slopcontrol/phases/${phase.id}/RESEARCH.md`;
    const researchDate = new Date().toISOString().slice(0, 10);
    const engagementHonesty = intent.interaction
      ? `
Form / engagement honesty (Change Intent has an interaction contract — mandatory):
- Put \`Date: ${researchDate}\` near the top of RESEARCH.md (authoritative; do not invent another date).
- Do NOT claim fill/submit "already works" (~90% done) solely because prior form phases are \`complete\`.
- Treat prior complete form/engagement phases as hypotheses; verify in code whether the actionable mount still fill+submits.
- Call out open engagement risks when code evidence supports them (e.g. AI SDK tool parts using \`type: "tool-<name>"\` without \`toolName\`, superseded classification, composer vs bubble mount).
- Residual gaps must still prove fill+submit at the locked mount; chip/taxonomy-only is insufficient.
`
      : `
Research date (authoritative): ${researchDate} — put \`Date: ${researchDate}\` near the top of RESEARCH.md.
`;
    const brandResearchNote =
      changeIntentIsBrandTheming(intent)
      ? `
Brand / theming research (mandatory when Change Intent is brand/theming):
- Prefer sibling **consumed** logo paths (Header / shell \`img\` / \`next/image\` → usually \`public/images/logo.svg\`).
- Do NOT treat \`public/brand/*-reuse.svg\` or other tiny tile+circle stubs as the sibling's real mark.
- Probe named sibling projects when the operator named them (absolute path or registered name) — do not assume a default brand family.
- Explicitly decide: palette-only vs palette+shell/theme machinery vs full layout parity — do not silently freeze shells if the operator asked to apply theming.
`
      : "";
    const planContractBlock = formatPhaseBoundPlanPromptBlock({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      maxPlanChars: 10_000,
    });
    const phasePlanPack = readPhasePlanPack(project.rootPath, phase.id);
    const planResearchNote = phasePlanPack
      ? `
PLAN CONTRACT (authoritative operator plan from plan_loop_promote):
${planContractBlock}
- RESEARCH must resolve every openQuestion with code evidence.
- RESEARCH must not invent a competing Goal; do not expand Out of scope / mustNot.
- RESEARCH must address every successCriteria (concrete verification notes).
- Cite \`.slopcontrol/phases/${phase.id}/plan/PLAN.md\` in findings.
`
      : planContractBlock
        ? `\n${planContractBlock}\n`
        : "";
    const capabilityNote = formatProjectCapabilitiesPrompt(
      collectProjectCapabilities(project.rootPath),
    );
    const designAcceptance = readPhaseDesignAcceptance(
      project.rootPath,
      phase.id,
    );
    const phasePackForResearch = readPhaseDesignPack(project.rootPath, phase.id);
    const acceptanceBlock = formatAcceptancePromptBlock(designAcceptance, {
      inScopeIds: phasePackForResearch?.inScope,
      alreadyAppliedIds: phasePackForResearch?.alreadyApplied,
    });
    const designPackBlock = formatDesignPackPromptBlock(phasePackForResearch, {
      projectRoot: project.rootPath,
    });
    const boundMockBlock = formatPhaseBoundMockPromptBlock({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      maxHtmlChars: 10_000,
    });
    const themeResearchNote =
      packHasThemeModes(phasePackForResearch) ||
      designAcceptance?.features?.some(
        (f) => f.id === "theme_modes" && f.accepted,
      )
        ? `
CRITICAL theme contract (theme_modes):
- Plan File Changes so product CSS remaps semantic tokens under html[data-theme="light"].
- ThemeToggle (or equivalent) must set documentElement data-theme — not only a .light class that never receives tokens.
- Body/chrome must use var(--background)/var(--foreground) (or equivalent semantic vars), not hard-coded --color-dark-* that ignore the toggle.
- Cite DESIGN_PACK.theme.requirements and lightTokensCss when present.
`
        : "";
    const antiAuditThemeNote = formatAntiAuditThemeDeliveryNote({
      description: phase.description,
      projectRoot: project.rootPath,
      phaseId: phase.id,
      requestsMissingThemeControl: intent.requestsMissingThemeControl,
      designShellOrThemeAccepted: designAcceptance?.features?.some(
        (f) =>
          f.accepted && (f.id === "theme_modes" || f.id === "applied_shell"),
      ),
    });
    const gapByElementId = new Map(
      (phasePackForResearch?.capabilityGaps ?? []).map((g) => [
        g.elementId,
        g,
      ]),
    );
    const elementsResearchNote = phasePackForResearch?.elements?.length
      ? `
CRITICAL shared elements (DESIGN_PACK.elements):
${phasePackForResearch.elements
  .map((e) => {
    const gap = gapByElementId.get(e.id);
    if (gap?.composeWith) {
      return `- COMPOSE ${gap.composeWith} inside ${e.id}@${e.version} (the accepted mock marks ${gap.composeWith} as a distinct sub-element) — mount ${gap.composeWith} inside the pinned ${e.id} shell; do NOT evolve ${e.id} or hand-roll the difference.`;
    }
    if (gap) {
      return `- EVOLVE ${e.id}@${e.version} (the accepted mock needs a capability it lacks) — extract ${e.id}@${e.version + 1}, publish, then consume the new version; do NOT mount the stale pinned version.`;
    }
    const npm = e.npmPackage
      ? ` — prefer \`pnpm add ${e.npmPackage}@${e.npmVersion ?? "*"}\` from SlopControl private registry (never npm link)`
      : e.hasCode
        ? ` from \`${e.codePath ?? "design/elements/.../src"}\` (prefer TS/JS)`
        : ` per \`${e.specPath ?? "SPEC.md"}\` + mock`;
    return `- Mount ${e.id}@${e.version}${npm} at ${(e.mountHints ?? ["host"]).join("/")}`;
  })
  .join("\n")}
- Do not invent a competing day/night (or other) control when an element id is listed.
`
      : "";
    const crossDepResearchPack = await orch.buildCrossProjectDependencyPrompt({
      projectRoot: project.rootPath,
      message: description,
      listProjects: input.listProjects,
    });
    const acceptanceResearchNote = designAcceptance?.features?.some((f) => f.accepted)
      ? `
Design-loop acceptance (authoritative scope for this phase):
${acceptanceBlock}
- RESEARCH must figure out HOW to implement every IN SCOPE feature (concrete files, mounts, token paths).
- Do NOT expand into OUT OF SCOPE features; treat them as mustNot.
- If applied_shell is in scope, plan portal/dashboard UI fidelity to the accepted mock frames — not palette-only.
- Obey DESIGN_PACK.json logos/tokens/contentPillars/scope/theme/elements; do not invent a competing mark or control.
- If conceptual model scope.kind is component/flow, File Changes must stay within focusPaths/focus — do not expand to full site shell.
${themeResearchNote}${elementsResearchNote}${crossDepResearchPack ? `\n${crossDepResearchPack}\n` : ""}${designPackBlock ? `\n${designPackBlock}\n` : ""}${boundMockBlock ? `\n${boundMockBlock}\n` : ""}
`
      : [designPackBlock, boundMockBlock, crossDepResearchPack].filter(Boolean).join("\n\n")
        ? `\n${themeResearchNote}${elementsResearchNote}${[crossDepResearchPack, designPackBlock, boundMockBlock].filter(Boolean).join("\n\n")}\n`
        : crossDepResearchPack
          ? `\n${crossDepResearchPack}\n`
          : "";
    // The project's declared conventions (its own AGENTS.md / CI config),
    // cited generically — empty when the project declares none.
    const conventionsBlock = readProjectConventionsPromptBlock(project.rootPath);
    const prompt = `${priorPlanningFeedback ? `PRIOR PLANNING GATE FEEDBACK (the last draft/judge rejected these; resolve each with code evidence in RESEARCH.md and do not repeat them):\n${priorPlanningFeedback}\n\n` : ""}Change request:
${clipPromptSection("change-request", description, 4_000)}

${intentBlock}
${planResearchNote}${capabilityNote ? `\n${capabilityNote}\n` : ""}${acceptanceResearchNote}${adjacentPack ? `${adjacentPack}\n` : ""}${siblingBrandPack ? `${siblingBrandPack}\n` : ""}Phase id: ${phase.id}
${engagementHonesty}${brandResearchNote}${antiAuditThemeNote}
Existing blueprint (excerpt — full file at .slopcontrol/BLUEPRINT.md; prefer Live decisions):
${clipBlueprintForPrompt(blueprint || "", 6_000)}

Roadmap (excerpt — full file at .slopcontrol/ROADMAP.md):
${clipPromptSection("ROADMAP.md", roadmap || "", 2_000)}
${learningsBlock ? `\n${learningsBlock}` : ""}${knowledgeBlock ? `\n${knowledgeBlock}` : ""}
Research the project at ${project.rootPath}.
${conventionsBlock ? `${conventionsBlock}\n` : ""}Use tools sparingly, then write RESEARCH.md via write_file to ${researchPath} AND return the same markdown in your final response (start with #).
End with RESEARCH_COMPLETE.
If the blueprint is still thin, include ## Proposed Blueprint and ## Proposed Roadmap.
Do NOT only chat about investigating — the response body / written file must be the RESEARCH.md document.
Obey Change Intent uiMount over older contradictory Blueprint Deltas.
Obey prior learnings (especially infra blockers): do not propose coding-agent work to bring up missing local services.
Include a \`## Check targets (verified)\` section listing the exact repo paths/commands PHASE.md Automated Checks may use (test files, scripts, doc/config files) — verify each exists with tools first, and quote exact doc strings for any grep-based doc check.`;

    const researchWatch = researchDocWatchPaths(project.rootPath, phase.id);
    let beforeStats = snapshotFileStats(researchWatch);
    let output = await runAgent(
      orch.ctx.agents.researchAgent,
      prompt,
      project.id,
      `${phase.id}-research`,
      planningAgentRunOpts(20),
    );

    log(project, run, output);
    let resolved = resolveResearchFromAgentTurn({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      agentOutput: output,
      beforeStats,
    });

    if (resolved.thin) {
      slog.warn("research", "thin research output; retrying once", {
        projectId: project.id,
        phaseId: phase.id,
        source: resolved.source,
        chars: resolved.doc.length,
        preview: resolved.doc.slice(0, 200),
      });
      const retryPrompt = `Your previous research was empty or chat-only (${resolved.doc.length} chars).
Do NOT continue investigating with tools. Immediately write the FULL RESEARCH.md.

write_file path: ${researchPath}
Also return the same markdown in your final response starting with #.
Cover: problem summary, relevant files/modules, root-cause hypotheses, risks.
Use Date: ${researchDate} near the top (authoritative).
${intent.interaction ? "If this is a form/engagement change: do not claim fill/submit already works just because prior phases are complete; note open mount/engagement risks from code." : ""}
End with RESEARCH_COMPLETE.

Change request:
${clipPromptSection("change-request", description, 4_000)}
Phase id: ${phase.id}
${intentBlock}`;
      beforeStats = snapshotFileStats(researchWatch);
      output = await runAgent(
        orch.ctx.agents.researchAgent,
        retryPrompt,
        project.id,
        `${phase.id}-research-retry`,
        planningAgentRunOpts(12),
      );
      log(project, run, output);
      resolved = resolveResearchFromAgentTurn({
        projectRoot: project.rootPath,
        phaseId: phase.id,
        agentOutput: output,
        beforeStats,
      });
    }

    const engagementQuality = await refineResearchEngagementIssues(
      orch.ctx.registry,
      resolved.doc,
      intent,
    );
    for (const warning of engagementQuality.warnings) {
      log(project, run, `research-engagement: ${warning}`);
    }
    if (!resolved.thin && engagementQuality.issues.length > 0) {
      slog.warn("research", "engagement overclaim; retrying once", {
        projectId: project.id,
        phaseId: phase.id,
        issues: engagementQuality.issues,
      });
      log(
        project,
        run,
        `--- Research overclaim for engagement Intent; retrying once ---\n${engagementQuality.issues.map((i) => `- ${i}`).join("\n")}`,
      );
      const honestyRetry = `Your previous RESEARCH.md overclaimed that fill/submit / dynamic forms already work without residual engagement risks.
Rewrite the FULL RESEARCH.md. Rules:
- Use Date: ${researchDate} near the top (authoritative).
- Do NOT claim ~90% / "already exists" / "already works" unless you also document residual risks with code evidence (e.g. live AI SDK type: tool-<name> without toolName, parseToolResult, blocking gaps).
- Prefer open engagement risks over "prior phases are complete ⇒ proven".
write_file path: ${researchPath}
Also return the same markdown starting with #.
End with RESEARCH_COMPLETE.

${intentBlock}

Change request:
${clipPromptSection("change-request", description, 4_000)}
Phase id: ${phase.id}`;
      beforeStats = snapshotFileStats(researchWatch);
      output = await runAgent(
        orch.ctx.agents.researchAgent,
        honestyRetry,
        project.id,
        `${phase.id}-research-honesty-retry`,
        planningAgentRunOpts(12),
      );
      log(project, run, output);
      resolved = resolveResearchFromAgentTurn({
        projectRoot: project.rootPath,
        phaseId: phase.id,
        agentOutput: output,
        beforeStats,
      });
      const again = await refineResearchEngagementIssues(
        orch.ctx.registry,
        resolved.doc,
        intent,
      );
      for (const warning of again.warnings) {
        log(project, run, `research-engagement: ${warning}`);
      }
      if (again.issues.length > 0) {
        log(
          project,
          run,
          `--- Research still overclaims after honesty retry; proceeding with caveats ---\n${again.issues.map((i) => `- ${i}`).join("\n")}`,
        );
      }
    }

    if (resolved.thin) {
      const scaffolded = scaffoldResearch({
        phaseId: phase.id,
        description,
      });
      log(
        project,
        run,
        "--- Research still thin; writing scaffold RESEARCH.md so planning can continue ---",
      );
      writeResearch(project.rootPath, phase.id, scaffolded);
    } else {
      if (resolved.source === "tool_write" && resolved.path) {
        log(
          project,
          run,
          `--- Harvested RESEARCH.md from tool write: ${resolved.path} ---`,
        );
      }
      writeResearch(project.rootPath, phase.id, resolved.doc);
    }

    writePhaseStatus(project.rootPath, phase.id, "draft");

    const researchDoc = readResearch(project.rootPath, phase.id);
    if (!readBlueprint(project.rootPath).trim()) {
      bootstrapFromResearch(project.rootPath, researchDoc, {
        archiveExisting: false,
      });
    }

    if (!researchDoc.trim()) {
      slog.warn("research", "empty research after resolve", {
        projectId: project.id,
        phaseId: phase.id,
        runId: run.id,
      });
      orch.persistDiagnosis(
        project,
          run,
        buildPlanningFailureDiagnosis({
          stage: "research",
          title: "Research failed: empty RESEARCH.md",
          detail: "Research resolve produced an empty document.",
          phaseId: phase.id,
          runId: run.id,
          kind: "empty-research",
        }),
        phase.id,
      );
      return "failed";
    }

    const intentForReconcile = await ensureChangeIntentAsync(
      project.rootPath,
      phase.id,
      phase.description,
      { registry: orch.ctx.registry },
    );
    const reconciled = reconcileChangeIntentFromResearch(
      project.rootPath,
      phase.id,
      intentForReconcile,
      await orch.detectIntentResearchConflict(intentForReconcile, researchDoc),
    );
    if (reconciled.updated) {
      log(
        project,
        run,
        `--- Reconciled Change Intent from research ---\n${reconciled.patches.map((p) => `- ${p}`).join("\n")}`,
      );
    }

    const gate = await orch.ensureResearchQualityGate({
      project,
      phase,
      run,
      description,
      intentBlock: formatChangeIntentPromptBlock(reconciled.intent),
      allowLegRetry: true,
    });
    if (!gate.ok) {
      orch.persistDiagnosis(
        project,
        run,
        buildPlanningFailureDiagnosis({
          stage: "research",
          title: gate.budgetExhausted
            ? "Research failed: planning budget (wall-clock)"
            : gate.judgeInfraFailed
              ? "Research failed: quality judge infra"
              : "Research failed: quality judge",
          detail: (gate.gaps ?? []).join("; "),
          issues: gate.gaps ?? [],
          phaseId: phase.id,
          runId: run.id,
          kind: gate.budgetExhausted
            ? "planning-budget"
            : gate.judgeInfraFailed
              ? "research-judge-infra"
              : "research-quality",
          faultLeg: "research",
        }),
        phase.id,
      );
      return "failed";
    }

    return orch.runPlanningSelfHealLoop({
      project,
      phase,
      run,
      description,
      onStage,
      listProjects: input.listProjects,
    });
  
}
