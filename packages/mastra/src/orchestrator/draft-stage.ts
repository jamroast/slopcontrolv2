/** ChangeOrchestrator stage: draft-stage */
import type {
  ChangeOrchestrator,
  } from "./index.js";
import {
  type PlanningGapMemory,
  buildPlanningGapReconciler,
  formatLlmErrorForLog,
  isProviderBadRequest,
  refineIntentAlignmentIssues,
  resolvePlanningJudgeEndpoint,
  resolvePlanningJudgeFallback,
  runAgent,
  seedPlanningGapMemory,
  tryBindPhaseDocQualityJudge,
  tryBindPlanningArbiter,
  tryBindPlanningGapMatcher,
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
  bindingCorrectionsInstruction,
  brokenOutputReason,
  callPlanningJudgeWithInfraRetry,
  correctedFactsFromDiagnosis,
  faultLegFromPhaseQualityVerdict,
  faultSectionsFromVerdict,
  formatJudgeFeedbackBlock,
  formatPriorDraftFeedbackBlock,
  isPlanningJudgeInfraIssue,
  mergeCorrectedFacts,
  nextSelfHealDraftIssues,
  phaseQualityRetryPrompt,
  phaseQualitySectionRepairPrompt,
  planningAgentRunOpts,
  planningBudgetExhaustedDetail,
  priorDraftJudgeIssuesFromDiagnosis,
  resolvePlanningBudget,
  runBoundedCriticLoop,
  seedPriorQualityGaps,
  splicePhaseDocSections,
  planningJudgeErrorDetail,
} from "./planning-pipeline.js";
import {
  recallProjectKnowledge,
  } from "./project-knowledge.js";
import {
  clipPromptSection,
  clipSharedDoc,
  clipDraftResearch,
} from "./prompt-clip.js";
import {
  refineClaimProofGateIssues,
  } from "./success-checks.js";
import {
  type IntentAlignmentAsyncResult,
  type PlanningFaultLeg,
  type PlanningGapContradiction,
  applyGapIdentityMatches,
  buildAdjacentPhaseContextPack,
  buildPlanningFailureDiagnosis,
  changeIntentIsBrandTheming,
  changeIntentIsThemeWiringOnly,
  clearMisalignedPhaseDoc,
  collectProjectCapabilities,
  decidePlanningDeadlock,
  deleteRunDiagnosis,
  draftIssuesFingerprint,
  formatAcceptancePromptBlock,
  formatAntiAuditThemeDeliveryNote,
  formatChangeIntentPromptBlock,
  formatCheckTargetsPromptBlock,
  formatDesignPackPromptBlock,
  formatGrepTokenMismatchesBlock,
  formatPhaseBoundMockPromptBlock,
  formatPhaseBoundPlanPromptBlock,
  formatProjectCapabilitiesPrompt,
  formatResearchMandatedTokensBlock,
  formatVerifiedGrepTokensBlock,
  interactionProofKind,
  isPlannerRefusalOutput,
  loadLearningsPromptBlock,
  mergePlanningContradictions,
  mergePlanningIssueLedger,
  normalizeGap,
  packHasThemeModes,
  phaseDocAlignsWithResearch,
  phaseDocRejectsMissingThemeAudit,
  phaseDocWatchPaths,
  readBlueprint,
  readChangeIntent,
  readDiagnosis,
  readLatestDiagnosisForPhase,
  readPhaseDesignAcceptance,
  readPhaseDesignPack,
  readPhasePlanPack,
  readProjectConfig,
  readProjectConventionsPromptBlock,
  readResearch,
  recordPhasePlanningAttempt,
  researchLooksSolid,
  resetPhaseResearchReruns,
  resolvePhaseDocFromAgentTurn,
  selectDraftRetryIssueSet,
  semanticGapSetFingerprint,
  sha256Hex,
  snapshotFileStats,
  upsertRoadmapEntry,
  validatePhaseDocForDev,
  verifyCheckTargets,
  verifyGrepTokens,
  writePhaseDoc,
  writePhaseStatus,
  clipBlueprintForPrompt,
} from "@slopcontrol/artifacts";
import {
  type PhaseDocQualityVerdict,
} from "@slopcontrol/llm";
import {
  type Phase,
  type Project,
  type Run,
  type RunStage,
  log as slog,
} from "@slopcontrol/types";
import {
  existsSync,
  statSync,
} from "node:fs";
import {
  join,
} from "node:path";

export async function draftPhase(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    onStage?: (stage: RunStage) => void;
    listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
    /** When true, gate failures set planningGateOutcome without persisting diagnosis. */
    deferFailureDiagnosis?: boolean;
    selfHealRound?: number;
    /** Prior self-heal round's judge gaps, injected into the re-draft prompt. */
    priorJudgeIssues?: string[];
    /**
     * Values the operator's research / prior rejection already superseded,
     * injected into the re-draft prompt so the drafter stops reproducing them.
     * Derived from the phase ledger + Change Intent researchNote when omitted.
     */
    priorCorrectedFacts?: CorrectedFact[];
    /** Cumulative quality-judge convergence gaps carried across self-heal rounds. */
    priorQualityGapsSeed?: string[];
    /** Research re-runs already consumed for this phase (carried across rounds). */
    researchReruns?: number;
    /** Per-phase planning budget (defaults: env-resolved). */
    planningBudget?: PlanningBudget;
    /** Wall-clock deadline shared with the enclosing self-heal loop. */
    planningDeadlineMs?: number;
    /**
     * Count this entry as one cumulative planning attempt (cross-retry
     * deadlock budget). Set by top-level entries (retry_draft direct draft);
     * the self-heal loop counts once at ITS entry, so its per-round
     * draftPhase calls pass false.
     */
    countPlanningAttempt?: boolean;
    /**
     * Shared cross-leg gap memory (identities / contradictions / contested /
     * judge self-context). Created from the phase diagnosis when omitted —
     * the self-heal loop passes one instance so research + draft legs learn
     * from each other within an attempt.
     */
    gapMemory?: PlanningGapMemory;
  }
) : Promise<RunStage> {

    const {
      project,
      phase,
      run,
      onStage,
      deferFailureDiagnosis,
      priorJudgeIssues,
      priorQualityGapsSeed,
      researchReruns,
    } = input;
    const planningBudget = input.planningBudget ?? resolvePlanningBudget();
    const planningDeadlineMs =
      input.planningDeadlineMs ?? Date.now() + planningBudget.wallClockMs;
    onStage?.("drafting");
    log(project, run, "--- Drafting PHASE.md ---");

    // Cross-retry planning memory + cumulative deadlock budget. Per-attempt
    // budgets reset every retry_draft; this envelope spans retries and stops
    // a judgement impasse from looping for hours (the 228 incident: 13h56m).
    const priorPhaseDiagnosis = readLatestDiagnosisForPhase(
      project.rootPath,
      phase.id,
    );
    const gapMemory = input.gapMemory ?? seedPlanningGapMemory(priorPhaseDiagnosis);
    let planningAttempts = priorPhaseDiagnosis?.planningAttempts ?? 0;
    let planningStartedAt = priorPhaseDiagnosis?.planningStartedAt;
    if (input.countPlanningAttempt !== false) {
      const recorded = recordPhasePlanningAttempt(project.rootPath, phase.id);
      planningAttempts = recorded?.planningAttempts ?? planningAttempts + 1;
      planningStartedAt =
        recorded?.planningStartedAt ??
        planningStartedAt ??
        new Date().toISOString();
    }
    const entryDeadlock = decidePlanningDeadlock({
      planningAttempts,
      planningStartedAt,
      contradictionCount: gapMemory.contradictions.length,
      budget: planningBudget,
    });
    if (entryDeadlock.deadlocked) {
      return orch.persistPlanningDeadlockDiagnosis({
        project,
        phase,
        run,
        reason: entryDeadlock.reason,
        detail: entryDeadlock.detail,
        gapMemory,
        planningAttempts,
        planningStartedAt: planningStartedAt ?? new Date().toISOString(),
        openIssues:
          priorPhaseDiagnosis?.openIssues ?? priorPhaseDiagnosis?.issues ?? [],
        researchIssues: priorPhaseDiagnosis?.researchIssues ?? [],
        draftIssues: priorPhaseDiagnosis?.draftIssues ?? [],
      });
    }

    const research = readResearch(project.rootPath, phase.id);
    const researchExcerpt = clipSharedDoc(
      "RESEARCH.md",
      research,
      `.slopcontrol/phases/${phase.id}/RESEARCH.md`,
    );
    const blueprint = readBlueprint(project.rootPath);
    const config = readProjectConfig(project.rootPath);
    // Toolchain-rendered Automated Checks contract: the same rendered block
    // goes to the drafter (authoring) and the judge (judgment criteria), so
    // both sides apply one toolchain-appropriate contract.
    const { rules: automatedChecksRules, hasTestServices } =
      orch.planningCheckRules(project.rootPath, config);
    // The project's declared conventions (its own AGENTS.md / CI config),
    // cited generically — empty when the project declares none.
    const conventionsBlock = readProjectConventionsPromptBlock(project.rootPath);
    const canonicalPath = `.slopcontrol/phases/${phase.id}/PHASE.md`;
    const cleared = clearMisalignedPhaseDoc({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      research,
      description: phase.description,
    });
    if (cleared.cleared) {
      log(
        project,
        run,
        `--- Cleared prior PHASE.md that did not match RESEARCH (${cleared.issues.join("; ")}) ---`,
      );
    }
    const learningsBlock = loadLearningsPromptBlock(project.rootPath, {
      phaseDescription: phase.description,
      phaseDoc: research,
    });
    const planningKnowledge = await recallProjectKnowledge({
      memory: orch.ctx.memory,
      projectId: project.id,
    });
    const planningKnowledgeBlock = planningKnowledge.trim()
      ? `## Project knowledge (accumulated across phases)\n${planningKnowledge}`
      : "";
    const intent = await ensureChangeIntentAsync(
      project.rootPath,
      phase.id,
      phase.description,
      { registry: orch.ctx.registry },
    );
    const intentBlock = formatChangeIntentPromptBlock(intent);
    const adjacentPack = buildAdjacentPhaseContextPack(project.rootPath, 5);
    const brandDesignAsk = changeIntentIsBrandTheming(intent);
    const themeWiringOnly = changeIntentIsThemeWiringOnly(intent);
    const stockAdoptionAsk = intent.stockAdoption === true;
    const assetSwapAsk = intent.assetSwap === true;
    const designRoutingNote =
      intent.changeKind === "chrome-hide" ||
      intent.changeKind === "backend" ||
      intent.changeKind === "specification"
        ? brandDesignAsk
          ? `
Design routing (brand/theming ask — override backend mislabel):
- Near the top of PHASE.md include \`Requires design pass: yes\`.
- Include ## Brand and ## Assets (logo / wordmark / favicon briefs).
- Decide shell scope explicitly (palette-only vs shell/theme machinery vs full layout parity).
- Automated Checks must reject \`Status:** draft\` / tile+circle fallback SVGs under public/brand/.
`
          : `
Design routing (Change Intent changeKind=${intent.changeKind}):
- Near the top of PHASE.md include \`Requires design pass: no\`.
- Do NOT add ## Brand or ## Assets unless the operator explicitly asked for a visual/brand change.
- Put behaviour/state tables under Scope / Success Criteria — not as design-asset briefs.
`
        : stockAdoptionAsk
          ? `
Design routing (stock component-library adoption — design-by-reference, NOT a new design):
- Near the top of PHASE.md include \`Requires design pass: no\`.
- Do NOT add ## Brand or ## Assets — the design already exists in the component library; adoption is coding work (Scope / File Changes).
- Asset derivation from an EXISTING asset (e.g. alpha-channel icon pack from the pinned logo) is a deterministic implement-step task — list it under Scope/File Changes, never as a generative design brief.
- Automated Checks must prove stock components are mounted (grep imports from the library package) and stripped custom chrome is gone.
`
          : assetSwapAsk
          ? `
Design routing (existing-asset swap — pure coding, NOT a new design):
- Near the top of PHASE.md include \`Requires design pass: no\`.
- Do NOT add ## Brand or ## Assets — the named asset already exists on disk; this is a path/reference change in Scope / File Changes.
- IMPORTANT: existing tests asserting the SUPERSEDED asset path must be updated to the new path as part of the swap — list this explicitly under Automated Checks.
`
          : brandDesignAsk
          ? `
Design routing (brand/theming):
- Near the top of PHASE.md include \`Requires design pass: yes\`.
- Include ## Brand and ## Assets with concrete logo/wordmark/favicon briefs (not empty tables).
- Decide shell scope explicitly; do not freeze marketing/portal shells without stating palette-only.
- Automated Checks: no design-fallback SVGs in public/brand/; wordmarks must not glue words (e.g. JamLight); shells must reference the new lockup.
`
          : themeWiringOnly
            ? `
Design routing (theme toggle / data-theme wiring — not a brand identity pass):
- Near the top of PHASE.md include \`Requires design pass: no\`.
- If ## Brand / ## Assets appear, mark them Not applicable — do not invent logo briefs.
- Prove toggle → data-theme → token remaps with Automated Checks (unit tests / vite build), not a design-loop mock.
`
            : "";

    const hasDockerCompose =
      existsSync(join(project.rootPath, "docker-compose.yml")) ||
      existsSync(join(project.rootPath, "docker-compose.yaml"));
    const infraSmokeNote =
      intent.changeKind === "backend" && hasDockerCompose
        ? `
Infra / container smoke (mandatory — docker-compose.yml present):
- ## Automated Checks MUST include a finite runtime probe: \`docker compose up -d --build <svc>\` plus \`trap 'docker compose down' EXIT\`, then curl/wget the mapped port.
- Prove the container stays Up (not Restarting/exited) and returns a non-empty response — build-only checks alone are insufficient for backend infra phases.
`
        : "";

    const draftAcceptance = readPhaseDesignAcceptance(
      project.rootPath,
      phase.id,
    );
    const draftPhasePack = readPhaseDesignPack(project.rootPath, phase.id);
    const draftAcceptanceBlock = formatAcceptancePromptBlock(draftAcceptance, {
      inScopeIds: draftPhasePack?.inScope,
      alreadyAppliedIds: draftPhasePack?.alreadyApplied,
    });
    const draftPackBlock = formatDesignPackPromptBlock(draftPhasePack, {
      projectRoot: project.rootPath,
    });
    const draftPlanBlock = formatPhaseBoundPlanPromptBlock({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      maxPlanChars: 8_000,
    });
    const draftPlanNote = readPhasePlanPack(project.rootPath, phase.id)
      ? `
CRITICAL plan contract: Scope, File Changes, and Success Criteria MUST cover PLAN_PACK successCriteria and In scope; do NOT expand mustNot / Out of scope. Cite \`.slopcontrol/phases/${phase.id}/plan/PLAN.md\`.
${draftPlanBlock ? `\n${draftPlanBlock}\n` : ""}
`
      : draftPlanBlock
        ? `\n${draftPlanBlock}\n`
        : "";
    const draftThemeNote = (() => {
      const themeModes = packHasThemeModes(draftPhasePack);
      if (!themeModes) return "";
      return `\nCRITICAL theme_modes: Plan File Changes for html[data-theme] light remaps of semantic tokens; ThemeToggle must set data-theme; body/chrome on var(--background)/var(--foreground) — not hard-coded --color-dark-* alone.\n`;
    })();
    const draftAntiAuditThemeNote = formatAntiAuditThemeDeliveryNote({
      description: phase.description,
      projectRoot: project.rootPath,
      phaseId: phase.id,
      requestsMissingThemeControl: intent.requestsMissingThemeControl,
      designShellOrThemeAccepted: draftAcceptance?.features?.some(
        (f) =>
          f.accepted && (f.id === "theme_modes" || f.id === "applied_shell"),
      ),
    });
    const draftBoundMock = formatPhaseBoundMockPromptBlock({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      maxHtmlChars: 8_000,
    });
    const draftElementsNote = draftPhasePack?.elements?.length
      ? `
CRITICAL shared elements (DESIGN_PACK.elements):
${draftPhasePack.elements
  .map((e) => {
    const npm = e.npmPackage
      ? ` — \`pnpm add ${e.npmPackage}@${e.npmVersion ?? "*"}\` after npm_registry_ensure_rc (never npm link)`
      : e.hasCode
        ? ` from \`${e.codePath ?? "design/elements"}\``
        : "";
    return `- Mount ${e.id}@${e.version}${npm}`;
  })
  .join("\n")}
`
      : "";
    const draftCrossDepPack = await orch.buildCrossProjectDependencyPrompt({
      projectRoot: project.rootPath,
      message: phase.description,
      listProjects: input.listProjects,
    });
    const draftCapabilityNote = formatProjectCapabilitiesPrompt(
      collectProjectCapabilities(project.rootPath),
    );
    const draftAcceptanceNote = draftAcceptance?.features?.some((f) => f.accepted)
      ? `
${draftAcceptanceBlock}
CRITICAL: Scope, File Changes, Success Criteria, and Automated Checks MUST cover every IN SCOPE feature above.
Do NOT plan OUT OF SCOPE features. Unticked items are mustNot for this phase.
Do NOT forbid a route or file listed under PROJECT CAPABILITIES — the product already serves it. A mustNot that contradicts an existing route or file is removed before review.
Do NOT claim theme/shell delivery (ThemeToggle, menubar chrome, day/night modes) in Scope or Success Criteria unless the acceptance above ticks theme_modes / applied_shell — PRESERVE mentions belong in mustNot, not in claims. Claiming out-of-scope theme work forces unprovable mount/visibility checks and the gate will reject the draft.
File Changes must reference DESIGN_PACK logos/tokens/scope/theme and \`.slopcontrol/phases/${phase.id}/design/mock.html\` — do not invent a competing mark.
${draftCapabilityNote ? `\n${draftCapabilityNote}\n` : ""}${draftPlanNote}${draftThemeNote}${draftElementsNote}${draftCrossDepPack ? `\n${draftCrossDepPack}\n` : ""}${draftPackBlock ? `\n${draftPackBlock}\n` : ""}${draftBoundMock ? `\n${draftBoundMock}\n` : ""}
`
      : [draftCapabilityNote, draftPlanNote, draftPackBlock, draftBoundMock, draftCrossDepPack].filter(Boolean).join("\n\n")
        ? `\n${draftCapabilityNote ? `${draftCapabilityNote}\n` : ""}${draftPlanNote}${draftThemeNote}${draftElementsNote}${[draftCrossDepPack, draftPackBlock, draftBoundMock].filter(Boolean).join("\n\n")}\n`
        : draftCrossDepPack
          ? `\n${draftCrossDepPack}\n`
            : "";

    const specRoutingNote =
      intent.changeKind === "specification"
        ? `
Specification phase (changeKind=specification):
- Deliver RESEARCH-backed decisions, Blueprint Deltas, and follow-on roadmap — not source implementation unless the operator explicitly asked to build this phase.
- ## Automated Checks may be doc/grep/structural only — do NOT invent fill+submit, Playwright, or runtime engagement proofs for work deferred to later phases.
`
        : "";

    // Corrected facts: values the operator's own research / a prior rejection
    // already superseded. Sourced from the phase ledger + Change Intent
    // researchNote (both classified upstream) — never a fresh generator call —
    // plus whatever the caller seeded from the in-loop verdict.
    const priorCorrectedFacts = mergeCorrectedFacts(
      input.priorCorrectedFacts ?? [],
      correctedFactsFromDiagnosis({
        diagnosis: readLatestDiagnosisForPhase(project.rootPath, phase.id),
        researchNote: intent.researchNote,
        researchHash: research.trim() ? sha256Hex(research) : undefined,
        researchBody: research.trim() ? research : undefined,
      }),
    );
    if (priorCorrectedFacts.length > 0) {
      log(
        project,
        run,
        `--- Drafting with ${priorCorrectedFacts.length} corrected fact(s) from research / prior rejection ---\n${priorCorrectedFacts
          .map((fact) => `- ${fact.rejected}${fact.correction ? ` → ${fact.correction}` : ""}`)
          .join("\n")}`,
      );
    }

    const priorFeedbackBlock = formatPriorDraftFeedbackBlock(
      priorJudgeIssues ?? [],
      priorCorrectedFacts,
    );

    const buildDraftPrompt = (slim: boolean) => {
      const pack = slim ? "" : adjacentPack ? `${adjacentPack}\n` : "";
      const blueprintClip = slim ? 2_500 : 6_000;
      const bindingCorrections = bindingCorrectionsInstruction(priorJudgeIssues ?? []);
      return `Draft PHASE.md for phase ${phase.id} only (single phase).
Phase id: ${phase.id}. Full context is in this message (description, Change Intent, RESEARCH.md, blueprint excerpt). Do NOT ask the operator for missing inputs — output the complete PHASE.md starting with \`# Phase …\`.
Description:
${clipPromptSection("change-request", phase.description, 4_000)}

${intentBlock}
${conventionsBlock ? `${conventionsBlock}\n` : ""}${priorFeedbackBlock}${draftAcceptanceNote}${designRoutingNote}${specRoutingNote}${infraSmokeNote}${draftAntiAuditThemeNote}${pack}CRITICAL: Scope and File Changes must implement THIS phase's RESEARCH.md below.
Do NOT reuse or retitle a prior phase plan (e.g. host.docker.internal / extra_hosts)
unless RESEARCH explicitly asks for that work. If RESEARCH is about model naming /
:cloud passthrough / model-resolver, the PHASE must plan that — not networking.
If Change Intent uiMount is set, Scope/File Changes/Blueprint Deltas MUST honour that mount
(composer vs bubble vs modal vs page). Do not supersede a mount BD against Change Intent.

Return the full PHASE.md content starting with # in your response.
If you use write_file, write ONLY to ${canonicalPath} (never project-root PHASE.md).
Include ## Blueprint Deltas for durable design changes.
MUST include ## Automated Checks with at least one runnable command in a \`\`\`bash fence.
Manual-only success criteria are not enough.
${automatedChecksRules}
When Change Intent interaction primaryAction is submit form, prove fill+submit at the locked mount with an EXECUTING check: a short Node one-shot that mounts the locked form component in jsdom (or invokes its submit handler with filled values) and asserts the submit path executes (bridge/handler called with the filled values, navigation/session asserted against mocks). Static greps alone do NOT satisfy an executing fill+submit gate; a live browser e2e is operator-run only, never a fenced check. Only chat mounts (composer/bubble) also need live AI SDK static tool-part proofs (type: "tool-<name>" / parseToolResult / extractActiveForm). When there is no interaction contract, do not invent fill+submit proofs (click-to-navigate / landing chrome: prove click / onClick / href / router.push). When primaryAction is click/navigate, prove those click proofs — not fill+submit.
When finished, include PHASE_COMPLETE on its own line.
Do NOT narrate that you wrote the file — output the document itself.
${learningsBlock ? `\n${learningsBlock}\n` : ""}${planningKnowledgeBlock ? `\n${planningKnowledgeBlock}\n` : ""}
Blueprint (excerpt — full at .slopcontrol/BLUEPRINT.md; prefer Live decisions):
${clipPromptSection("BLUEPRINT.md", clipBlueprintForPrompt(blueprint, blueprintClip), blueprintClip)}

Research:
${clipDraftResearch(research, `.slopcontrol/phases/${phase.id}/RESEARCH.md`, slim)}${bindingCorrections ? `\n\n${bindingCorrections}\n` : ""}`;
    };

    const watch = phaseDocWatchPaths(project.rootPath, phase.id);
    let beforeStats = snapshotFileStats(watch);

    const rejectDraftStructural = (
      reason: string,
      issues?: string[],
    ): RunStage => {
      if (intent.interaction && intent.interaction.mount !== "n/a") {
        log(
          project,
          run,
          `${reason}\n--- Engagement Change Intent: refusing Intent-breaking scaffold; fail closed (retry draft) ---`,
        );
        writePhaseStatus(project.rootPath, phase.id, "draft");
        orch.persistDiagnosis(
          project,
            run,
          buildPlanningFailureDiagnosis({
            stage: "draft",
            title: "Draft rejected: engagement Change Intent (no scaffold)",
            detail: `${reason}\nRefusing Intent-breaking scaffold for interaction mount=${intent.interaction.mount}.`,
            phaseId: phase.id,
            runId: run.id,
            kind: "change-intent-scaffold-refused",
            operatorActions:
              interactionProofKind(intent) === "click-navigate"
                ? [
                    "Call MCP retry_draft (research intact) to re-run draft only.",
                    "Retry draft so Success Criteria / Automated Checks prove click / onClick / href / router.push at the locked control.",
                    "Runtime proofs on dockerized apps must be finite: docker compose up -d <svc> + trap 'docker compose down' EXIT, then probe — never a bare compose up or dev server.",
                  ]
                : [
                    "Call MCP retry_draft (research intact) to re-run draft only.",
                    "Retry draft so Success Criteria / Automated Checks prove fill+submit at the locked mount (chat mounts also need live AI SDK static tool-part name resolution: type: tool-<name> / parseToolResult / extractActiveForm).",
                    "Runtime proofs on dockerized apps must be finite: docker compose up -d <svc> + trap 'docker compose down' EXIT, then probe — never a bare compose up or dev server.",
                    "Do not rely on summary-chip-only or tool-invocation+toolName fixtures.",
                  ],
          }),
          phase.id,
        );
        return "failed";
      }
      // The phase-quality judge rejects scaffold docs by construction
      // (generic Success Criteria / "BD: None (scaffold)" / clipped scope), so a
      // scaffold here only burns a judge round plus two leg retries. Treat the
      // structural failure as a draft fault and re-draft with this feedback.
      return recoverableDraftFail(reason, {
        title: "Draft rejected: invalid PHASE.md (structural)",
        kind: "draft-structural",
        faultLeg: "draft",
        ...(issues?.length ? { issues } : {}),
      });
    };

    const recoverableDraftFail = (
      detail: string,
      opts?: {
        title?: string;
        kind?: string;
        faultLeg?: PlanningFaultLeg;
        judgeInfraFailed?: boolean;
        /** Structured gaps (authoritative when a gap itself contains "; "). */
        issues?: string[];
        /** Judge verdict split — enables the cumulative open-issue ledger. */
        resolvedGaps?: string[];
        researchFaults?: string[];
        draftFaults?: string[];
      },
    ): RunStage => {
      log(
        project,
        run,
        `ERROR drafting PHASE.md (research intact). Handoff: retry draft.\n${detail}`,
      );
      writePhaseStatus(project.rootPath, phase.id, "draft");
      const kind =
        opts?.kind ??
        (opts?.judgeInfraFailed
          ? "planning-judge-infra"
          : /change intent|tool-<|parseToolResult|extractActiveForm|uiMount/i.test(
                detail,
              )
            ? "change-intent"
            : "draft-failed");
      const rawFaultLeg: PlanningFaultLeg = opts?.judgeInfraFailed
        ? "none"
        : (opts?.faultLeg ?? "draft");
      const outcomeFaultLeg: PlanningFaultLeg = opts?.judgeInfraFailed
        ? "none"
        : rawFaultLeg === "none"
          ? "draft"
          : rawFaultLeg;
      // Cumulative open-issue ledger: accumulate a judge verdict into the
      // prior phase ledger; a non-judge gate failure carries the prior ledger
      // forward so a structural wipe can never forget an unresolved judge gap.
      const prevDiagnosis = readLatestDiagnosisForPhase(
        project.rootPath,
        phase.id,
      );
      // Stamp the RESEARCH.md content hash so the next draftPhase seeding can
      // key staleness off content, not mtime (rewrites / agent timestamps).
      const priorResearch = readResearch(project.rootPath, phase.id);
      const researchHash = priorResearch.trim()
        ? sha256Hex(priorResearch)
        : undefined;
      const isJudgeVerdict =
        Array.isArray(opts?.resolvedGaps) ||
        Array.isArray(opts?.researchFaults) ||
        Array.isArray(opts?.draftFaults);
      // This verdict's attribution split — the actionable drafter feedback.
      // Persisted only when the judge returned an attribution (mirrors
      // mergePlanningIssueLedger's hasAttribution); an empty list then means
      // "the judge blamed the other leg entirely this verdict".
      const hasAttribution =
        (opts?.researchFaults?.length ?? 0) > 0 ||
        (opts?.draftFaults?.length ?? 0) > 0;
      const latestResearchIssues =
        isJudgeVerdict && hasAttribution ? (opts?.researchFaults ?? []) : undefined;
      const latestDraftIssues =
        isJudgeVerdict && hasAttribution ? (opts?.draftFaults ?? []) : undefined;
      const ledger = mergePlanningIssueLedger(
        prevDiagnosis
          ? {
              openIssues: prevDiagnosis.openIssues ?? prevDiagnosis.issues ?? [],
              researchIssues: prevDiagnosis.researchIssues ?? [],
              draftIssues: prevDiagnosis.draftIssues ?? [],
            }
          : null,
        {
          // Only judge verdicts may write into the ledger. Non-judge failures
          // (structural shell-validator findings, judge-infra transport text)
          // must carry the prior ledger forward untouched — folding them into
          // draftIssues would reopen the phase-197 anchoring vector (no
          // isPlanningJudgeInfraIssue filter on the consuming paths).
          gaps: isJudgeVerdict ? (opts?.issues ?? []) : [],
          resolvedGaps: isJudgeVerdict ? (opts?.resolvedGaps ?? []) : [],
          researchFaults: isJudgeVerdict ? (opts?.researchFaults ?? []) : [],
          draftFaults: isJudgeVerdict ? (opts?.draftFaults ?? []) : [],
        },
      );
      // Draft-gate retry circuit breaker: persist the SEMANTIC identity set
      // of DRAFT-attributed rejections this verdict produced. Reworded
      // rejections map to the same canonical gap ids, so judge phrasing
      // drift no longer resets the breaker (the 228 incident). An empty (or
      // research-only) split means a draft retry cannot converge, so the
      // breaker stays off. Never key off the cumulative ledger — it accretes
      // judge rewordings and would change the hash every round.
      const retryIssueSet =
        latestDraftIssues !== undefined
          ? latestDraftIssues
          : nextSelfHealDraftIssues(detail, opts?.issues);
      const retryFingerprint =
        Object.keys(gapMemory.identities).length > 0
          ? semanticGapSetFingerprint(retryIssueSet, gapMemory.identities)
          : draftIssuesFingerprint(retryIssueSet);
      // Deadlock recheck at failure time: contradictions accumulate DURING
      // the critic loop, so the entry check cannot see them. Surface the
      // impasse instead of writing yet another retryable failure diagnosis.
      if (!deferFailureDiagnosis) {
        const failDeadlock = decidePlanningDeadlock({
          planningAttempts,
          planningStartedAt,
          contradictionCount: gapMemory.contradictions.length,
          budget: planningBudget,
        });
        if (failDeadlock.deadlocked) {
          return orch.persistPlanningDeadlockDiagnosis({
            project,
            phase,
            run,
            reason: failDeadlock.reason,
            detail: failDeadlock.detail,
            gapMemory,
            planningAttempts,
            planningStartedAt:
              planningStartedAt ?? new Date().toISOString(),
            currentIssues: nextSelfHealDraftIssues(detail, opts?.issues),
            openIssues: ledger.openIssues,
            researchIssues: ledger.researchIssues,
            draftIssues: ledger.draftIssues,
          });
        }
      }
      if (deferFailureDiagnosis) {
        orch.planningGateOutcome = {
          faultLeg: outcomeFaultLeg,
          issues: nextSelfHealDraftIssues(detail, opts?.issues),
          judgeInfraFailed: opts?.judgeInfraFailed,
          openIssues: ledger.openIssues,
          researchIssues: ledger.researchIssues,
          draftIssues: ledger.draftIssues,
          ...(latestResearchIssues ? { latestResearchIssues } : {}),
          ...(latestDraftIssues ? { latestDraftIssues } : {}),
        };
        return "failed";
      }
      orch.persistDiagnosis(
        project,
        run,
        buildPlanningFailureDiagnosis({
          stage: "draft",
          title:
            opts?.title ??
            (opts?.judgeInfraFailed
              ? "Draft rejected: judge infra"
              : "Draft rejected"),
          detail,
          phaseId: phase.id,
          runId: run.id,
          kind,
          ...(opts?.issues?.length ? { issues: opts.issues } : {}),
          // Always persist the ledger arrays (even empty) so the funnel treats
          // this diagnosis as authoritative — an empty openIssues means the
          // judge resolved everything, NOT "carry the prior ledger forward".
          openIssues: ledger.openIssues,
          researchIssues: ledger.researchIssues,
          draftIssues: ledger.draftIssues,
          ...(latestResearchIssues ? { latestResearchIssues } : {}),
          ...(latestDraftIssues ? { latestDraftIssues } : {}),
          ...(typeof researchReruns === "number" ||
          typeof prevDiagnosis?.researchReruns === "number"
            ? { researchReruns: researchReruns ?? prevDiagnosis?.researchReruns ?? 0 }
            : {}),
          ...(researchHash ? { researchHash } : {}),
          ...(retryFingerprint
            ? { draftIssuesFingerprint: retryFingerprint }
            : {}),
          // Breaker continuity across failure rewrites: when this failure's
          // fingerprint matches the gate-recorded one, the builder carries
          // the accumulated retryCount forward (else every round resets to
          // 0 and the 2-strike breaker can never escalate).
          priorRetryFingerprint: prevDiagnosis?.retryFingerprint,
          priorRetryCount: prevDiagnosis?.retryCount,
          // Cross-retry planning memory: semantic gap identities (breaker),
          // contradiction + contested ledgers (deadlock / audit), the judge's
          // own fixes + resolved findings (anti flip-flop), and the
          // cumulative attempt budget.
          gapIdentities: gapMemory.identities,
          contradictions: gapMemory.contradictions,
          contestedRejections: gapMemory.contested,
          latestSuggestedFixes: gapMemory.latestSuggestedFixes,
          latestResolvedGaps: gapMemory.latestResolvedGaps,
          planningAttempts,
          ...(planningStartedAt ? { planningStartedAt } : {}),
          faultLeg:
            outcomeFaultLeg === "none" ? undefined : outcomeFaultLeg,
        }),
        phase.id,
      );
      return "failed";
    };

    const intentAlignForDoc = async (
      doc: string,
    ): Promise<IntentAlignmentAsyncResult> => {
      if (!doc?.trim()) {
        return { issues: [], warnings: [], faultLeg: "none" };
      }
      const refined = await refineIntentAlignmentIssues(
        orch.ctx.registry,
        doc,
        intent,
        { researchExcerpt },
      );
      for (const warning of refined.warnings) {
        log(project, run, `intent-alignment: ${warning}`);
      }
      return refined;
    };

    const engagementIntent =
      intent.interaction != null && intent.interaction.mount !== "n/a";

    const refuseIfPlannerChat = (
      agentOutput: string,
      context: string,
    ): RunStage | null => {
      if (!isPlannerRefusalOutput(agentOutput)) return null;
      if (!engagementIntent) return null;
      return recoverableDraftFail(
        `Planner refused (${context}): ${agentOutput.slice(0, 500)}`,
        {
          title: "Draft rejected: planner refused",
          kind: "planner-refusal",
        },
      );
    };

    // Fallback model for broken (empty / chat-preamble) draft output.
    const fallbackModel = orch.ctx.registry.resolveFallback("planning");

    const retryDraftWithFallback = async (
      prompt: string,
      threadSuffix: string,
      maxSteps: number,
    ): Promise<string | null> => {
      if (!fallbackModel) return null;
      log(
        project,
        run,
        `--- Retrying draft with fallback model ${fallbackModel.id} ---`,
      );
      try {
        return await runAgent(
          orch.ctx.agents.phasePlannerAgent,
          prompt,
          project.id,
          `${run.id}-${threadSuffix}`,
          { ...planningAgentRunOpts(maxSteps), model: fallbackModel },
        );
      } catch (error) {
        log(
          project,
          run,
          `ERROR: fallback draft failed — ${formatLlmErrorForLog(error)}`,
        );
        return null;
      }
    };

    let output: string | null = null;
    let phaseDocWritten = false;
    try {
      output = await runAgent(
        orch.ctx.agents.phasePlannerAgent,
        buildDraftPrompt(false),
        project.id,
        `${run.id}-draft`,
        planningAgentRunOpts(20),
      );
    } catch (error) {
      const detail = formatLlmErrorForLog(error);
      log(project, run, `ERROR: draft generate failed — ${detail}`);
      if (isProviderBadRequest(error)) {
        log(
          project,
          run,
          "--- Retrying draft once with slimmed prompt (no adjacent pack, smaller clips) ---",
        );
        try {
          beforeStats = snapshotFileStats(watch);
          output = await runAgent(
            orch.ctx.agents.phasePlannerAgent,
            buildDraftPrompt(true),
            project.id,
            `${run.id}-draft-slim`,
            planningAgentRunOpts(16),
          );
        } catch (retryError) {
          const retryDetail = formatLlmErrorForLog(retryError);
          log(project, run, `ERROR: slim draft retry failed — ${retryDetail}`);
          if (researchLooksSolid(research)) {
            const scaffolded = rejectDraftStructural(
              `Draft LLM threw after solid RESEARCH.md (${retryDetail}). Failing the draft so self-heal re-drafts with this feedback.`,
            );
            if (scaffolded === "failed") return scaffolded;
            phaseDocWritten = true;
          } else {
            return recoverableDraftFail(retryDetail);
          }
        }
      } else if (researchLooksSolid(research)) {
        const scaffolded = rejectDraftStructural(
          `Draft LLM threw after solid RESEARCH.md (${detail}). Failing the draft so self-heal re-drafts with this feedback.`,
        );
        if (scaffolded === "failed") return scaffolded;
        phaseDocWritten = true;
      } else {
        return recoverableDraftFail(detail);
      }
    }

    if (output != null && !phaseDocWritten) {
      log(project, run, output);

      const refusal = refuseIfPlannerChat(output, "initial draft");
      if (refusal) return refusal;

      let resolved = resolvePhaseDocFromAgentTurn({
        projectRoot: project.rootPath,
        phaseId: phase.id,
        agentOutput: output,
        beforeStats,
        description: phase.description,
        research,
      });

      // Broken (empty / chat-preamble) output with no harvested doc: retry the
      // SAME model once first (empty completions are usually transient), then
      // fall back to the fallback model. Harvest first so a tool-written
      // PHASE.md (write_file) is not treated as broken.
      const brokenReason = brokenOutputReason(output);
      if (resolved.source === "none" && brokenReason) {
        log(
          project,
          run,
          `--- Draft returned broken output (${brokenReason}) ---`,
        );
        try {
          beforeStats = snapshotFileStats(watch);
          const sameModelRetry = await runAgent(
            orch.ctx.agents.phasePlannerAgent,
            buildDraftPrompt(false),
            project.id,
            `${run.id}-draft-empty-retry`,
            planningAgentRunOpts(20),
          );
          if (sameModelRetry != null && !brokenOutputReason(sameModelRetry)) {
            output = sameModelRetry;
            log(project, run, sameModelRetry);
            resolved = resolvePhaseDocFromAgentTurn({
              projectRoot: project.rootPath,
              phaseId: phase.id,
              agentOutput: output,
              beforeStats,
              description: phase.description,
              research,
            });
          }
        } catch (retryErr) {
          log(
            project,
            run,
            `--- Same-model draft retry failed: ${formatLlmErrorForLog(retryErr)} ---`,
          );
        }
        if (resolved.source === "none") {
          beforeStats = snapshotFileStats(watch);
          const fallbackOutput = await retryDraftWithFallback(
            buildDraftPrompt(false),
            "draft-fallback",
            20,
          );
          if (fallbackOutput != null && !brokenOutputReason(fallbackOutput)) {
            output = fallbackOutput;
            log(project, run, fallbackOutput);
            resolved = resolvePhaseDocFromAgentTurn({
              projectRoot: project.rootPath,
              phaseId: phase.id,
              agentOutput: output,
              beforeStats,
              description: phase.description,
              research,
            });
          }
        }
      }

      let intentAlign: IntentAlignmentAsyncResult = {
        issues: [],
        warnings: [],
        faultLeg: "none",
      };
      if (resolved.source !== "none" && resolved.gate.ok) {
        intentAlign = await intentAlignForDoc(resolved.doc);
      }
      let intentIssues = intentAlign.issues;

      const needsRepair =
        !resolved.gate.ok ||
        resolved.source === "none" ||
        (resolved.alignIssues?.length ?? 0) > 0 ||
        intentIssues.length > 0;

      if (needsRepair) {
        const alignBlock =
          resolved.alignIssues && resolved.alignIssues.length > 0
            ? `Research alignment issues:\n${resolved.alignIssues.map((i) => `- ${i}`).join("\n")}\n`
            : "";
        const intentBlockRepair =
          intentIssues.length > 0
            ? `Change Intent alignment issues (MUST fix in ## Success Criteria and ## Automated Checks — not only File Changes / Known limitations):\n${intentIssues.map((i) => `- ${i}`).join("\n")}\n`
            : "";
        slog.warn("planning", "PHASE.md failed structure/alignment/intent gate; retrying once", {
          projectId: project.id,
          phaseId: phase.id,
          issues: resolved.gate.issues,
          alignIssues: resolved.alignIssues,
          intentIssues,
          source: resolved.source,
          path: resolved.path,
        });
        const repairPrompt = `Your previous PHASE.md was invalid (chat preamble, missing sections, wrong-phase content, or Change Intent misalignment).
Issues:
${resolved.gate.issues.map((i) => `- ${i}`).join("\n")}
${alignBlock}${intentBlockRepair}
${formatChangeIntentPromptBlock(intent)}
Rewrite the FULL PHASE.md starting with \`# Phase …\` — output ONLY the markdown document (no "here is what changed").
If you use write_file, path must be exactly: ${canonicalPath}
Required sections: ## Scope, ## File Changes, ## Success Criteria, ## Automated Checks (bash fence, no curl with API keys; one \`grep -q\` per token joined by \`&&\` — never same-line \`.*\` chains), ## Blueprint Deltas.
Base Scope/File Changes ONLY on the RESEARCH below — do not copy a prior phase's host-routing plan.
Obey Change Intent uiMount / interaction contract — do not substitute chips for a fillable mount.
When Change Intent interaction primaryAction is submit form: ## Success Criteria and ## Automated Checks MUST prove fill+submit at the locked mount. For chat mounts (composer/bubble) they MUST ALSO prove live AI SDK static tool-part name resolution (type: "tool-<name>" / parseToolResult / extractActiveForm) — not only tool-invocation + toolName fixtures. Put those proofs in Success Criteria / Automated Checks, not only in File Changes or Known limitations. When there is no interaction contract, do not invent fill+submit proofs. When primaryAction is click/navigate, prove click / onClick / href / router.push instead. Runtime proofs on dockerized apps must be finite: use \`docker compose up -d <svc>\` plus \`trap 'docker compose down' EXIT\`, then probe — never a bare \`docker compose up\` or dev server.
End with PHASE_COMPLETE.

Description:
${clipPromptSection("change-request", phase.description, 4_000)}
Research:
${clipSharedDoc("RESEARCH.md", research, `.slopcontrol/phases/${phase.id}/RESEARCH.md`)}`;
        let repairThrew = false;
        let finalBrokenReason: string | null = null;
        try {
          beforeStats = snapshotFileStats(watch);
          let repaired = await runAgent(
            orch.ctx.agents.phasePlannerAgent,
            repairPrompt,
            project.id,
            `${run.id}-draft-repair`,
            planningAgentRunOpts(16),
          );
          log(project, run, repaired);
          const repairRefusal = refuseIfPlannerChat(repaired, "draft repair");
          if (repairRefusal) return repairRefusal;

          resolved = resolvePhaseDocFromAgentTurn({
            projectRoot: project.rootPath,
            phaseId: phase.id,
            agentOutput: repaired,
            beforeStats,
            description: phase.description,
            research,
          });

          // Broken repair output with no harvested doc: retry once with a
          // fallback model. Harvest first so a tool-written PHASE.md is not
          // treated as broken.
          const repairBrokenReason = brokenOutputReason(repaired);
          if (resolved.source === "none" && repairBrokenReason) {
            log(
              project,
              run,
              `--- Draft repair returned broken output (${repairBrokenReason}) ---`,
            );
            beforeStats = snapshotFileStats(watch);
            const fallbackRepair = await retryDraftWithFallback(
              repairPrompt,
              "draft-repair-fallback",
              16,
            );
            if (
              fallbackRepair != null &&
              !brokenOutputReason(fallbackRepair)
            ) {
              repaired = fallbackRepair;
              log(project, run, fallbackRepair);
              resolved = resolvePhaseDocFromAgentTurn({
                projectRoot: project.rootPath,
                phaseId: phase.id,
                agentOutput: repaired,
                beforeStats,
                description: phase.description,
                research,
              });
            }
          }
          finalBrokenReason =
            resolved.source === "none" ? brokenOutputReason(repaired) : null;

          if (resolved.source !== "none" && resolved.gate.ok) {
            intentAlign = await intentAlignForDoc(resolved.doc);
          } else {
            intentAlign = { issues: [], warnings: [], faultLeg: "none" };
          }
          intentIssues = intentAlign.issues;
        } catch (repairError) {
          repairThrew = true;
          const repairDetail = formatLlmErrorForLog(repairError);
          log(project, run, `ERROR: draft repair failed — ${repairDetail}`);
          if (researchLooksSolid(research)) {
            const scaffolded = rejectDraftStructural(
              `Draft repair threw after solid RESEARCH.md (${repairDetail}). Failing the draft so self-heal re-drafts with this feedback.`,
            );
            if (scaffolded === "failed") return scaffolded;
            phaseDocWritten = true;
          } else {
            return recoverableDraftFail(repairDetail);
          }
        }

        if (!repairThrew) {
          const stillBad =
            !resolved.gate.ok ||
            resolved.source === "none" ||
            (resolved.alignIssues?.length ?? 0) > 0 ||
            intentIssues.length > 0;

          if (stillBad) {
            if (intentIssues.length > 0 && researchLooksSolid(research)) {
              // Prefer fail-closed with diagnosis over Intent-breaking scaffold.
              const intentFaultLeg =
                intentAlign.faultLeg && intentAlign.faultLeg !== "none"
                  ? intentAlign.faultLeg
                  : "draft";
              const intentGateIssues = [
                ...resolved.gate.issues,
                ...(resolved.alignIssues ?? []),
                ...intentIssues,
              ];
              // Semantic breaker for the Change Intent gate: the intent judge
              // rewords the same findings on every retry_draft (the phase-228
              // loop, one gate earlier than the quality judge), defeating the
              // literal-text breaker. Map the findings onto canonical gap
              // identities so the persisted fingerprint stays stable across
              // rewordings. Fail closed to the literal fingerprint when the
              // reconciler is unbound or errors — never silently skip.
              const intentGapMatcher = tryBindPlanningGapMatcher(
                orch.ctx.registry,
              );
              if (intentGapMatcher) {
                try {
                  // The intent findings embed a shifting "Suggested fix (LLM
                  // judge): …" prescription. The matcher must compare FAULT
                  // CORES (the suffix changes every round and drowns the
                  // match), while identity keys stay on the FULL texts so the
                  // server-side breaker fingerprint resolves them.
                  const stripEmbeddedFix = (s: string) =>
                    s.split(/\n\s*Suggested fix \(LLM judge\):/)[0]!.trim();
                  const embeddedFixes = intentIssues
                    .map((s) =>
                      s.match(/\n\s*Suggested fix \(LLM judge\):([\s\S]*)$/),
                    )
                    .filter((m): m is RegExpMatchArray => m !== null)
                    .map((m) => m[1]!.trim())
                    .filter(Boolean);
                  // Priors must be the prior failure's RAW issue texts (the
                  // identity map keys are punctuation-stripped normalizations
                  // — matching against them blurs the demanded-fix comparison
                  // and the reconciler mints duplicate ids for rewordings).
                  const intentPriors = selectDraftRetryIssueSet(
                    readLatestDiagnosisForPhase(project.rootPath, phase.id) ??
                      {},
                  );
                  const fullNewByCore = new Map<string, string>();
                  for (const full of intentGateIssues) {
                    const core = stripEmbeddedFix(full);
                    if (!fullNewByCore.has(core)) fullNewByCore.set(core, full);
                  }
                  const fullPriorByCore = new Map<string, string>();
                  for (const full of intentPriors) {
                    const core = stripEmbeddedFix(full);
                    if (!fullPriorByCore.has(core))
                      fullPriorByCore.set(core, full);
                  }
                  const match = await intentGapMatcher({
                    priorGaps: intentPriors.map(stripEmbeddedFix),
                    priorResolvedGaps: gapMemory.latestResolvedGaps,
                    priorSuggestedFixes: gapMemory.latestSuggestedFixes,
                    newGaps: intentGateIssues.map(stripEmbeddedFix),
                    docLabel: "PHASE.md (Change Intent gate)",
                  });
                  gapMemory.identities = applyGapIdentityMatches(
                    gapMemory.identities,
                    match.matches.map((m) => {
                      // matchesPrior.text is the STRIPPED core the matcher
                      // saw; map it back to the FULL prior text so the
                      // identity lookup hits the map's full-text keys.
                      const fullPrior = m.matchesPrior
                        ? (fullPriorByCore.get(m.matchesPrior.text) ??
                          m.matchesPrior.text)
                        : undefined;
                      return {
                        gap: fullNewByCore.get(m.gap) ?? m.gap,
                        ...(m.verdict !== "new" && fullPrior
                          ? { matchesGap: fullPrior }
                          : {}),
                      };
                    }),
                  );
                  // Flip-flop ledger: a finding that contradicts the judge's
                  // own prior prescription / a prior finding counts toward the
                  // planning deadlock (unarbitrated at this gate — the
                  // deterministic gate already failed the doc, so there is no
                  // binding set to exclude from).
                  const intentContradicted = match.matches.filter(
                    (m) => m.verdict === "contradicts",
                  );
                  if (intentContradicted.length > 0) {
                    const sourceByKind: Record<
                      string,
                      PlanningGapContradiction["source"]
                    > = {
                      resolved: "resolved-gap",
                      fix: "suggested-fix",
                      fact: "ground-truth",
                      open: "prior-gap",
                    };
                    gapMemory.contradictions = mergePlanningContradictions(
                      gapMemory.contradictions,
                      intentContradicted.map((m) => ({
                        gap: fullNewByCore.get(m.gap) ?? m.gap,
                        conflictsWith: m.matchesPrior
                          ? (fullPriorByCore.get(m.matchesPrior.text) ??
                            m.matchesPrior.text)
                          : "(unspecified)",
                        source:
                          sourceByKind[m.matchesPrior?.kind ?? "open"] ??
                          "prior-gap",
                        ...(m.note ? { note: m.note } : {}),
                        leg: "draft" as const,
                        at: new Date().toISOString(),
                      })),
                    );
                    log(
                      project,
                      run,
                      `--- Intent-gate self-contradiction(s) detected (${intentContradicted.length}) ---\n${intentContradicted
                        .map((m) => `- ${fullNewByCore.get(m.gap) ?? m.gap}`)
                        .join("\n")}`,
                    );
                  }
                  // The embedded prescriptions become the NEXT round's [fix]
                  // priors — rejecting what the judge itself prescribed is the
                  // flip-flop the deadlock ledger must be able to name.
                  if (embeddedFixes.length > 0) {
                    gapMemory.latestSuggestedFixes = embeddedFixes;
                  }
                } catch (error) {
                  log(
                    project,
                    run,
                    `--- Planning gap reconciler failed at the Change Intent gate; literal breaker fallback (${formatLlmErrorForLog(error)}) ---`,
                  );
                }
              }
              return recoverableDraftFail(intentGateIssues.join("; "), {
                title: "Draft rejected: Change Intent",
                kind: "change-intent",
                faultLeg: intentFaultLeg,
                judgeInfraFailed: intentAlign.judgeInfraFailed,
                issues: intentGateIssues,
              });
            }
            // Broken output (empty / chat-preamble) after primary + fallback:
            // fail closed instead of writing a placeholder scaffold that the
            // phase-quality judge will always reject.
            if (finalBrokenReason && researchLooksSolid(research)) {
              return recoverableDraftFail(
                `Draft returned broken output (${finalBrokenReason}) after primary and fallback models.`,
                {
                  title: "Draft rejected: broken model output",
                  kind: "draft-broken-output",
                },
              );
            }
            const structuralIssues = [
              ...resolved.gate.issues,
              ...(resolved.alignIssues ?? []),
              ...intentIssues,
            ];
            const scaffolded = rejectDraftStructural(
              `PHASE.md still invalid after repair (${structuralIssues.join("; ")}). Failing the draft so self-heal re-drafts with this feedback.`,
              structuralIssues,
            );
            if (scaffolded === "failed") return scaffolded;
          } else {
            if (resolved.source === "tool_write" && resolved.path) {
              log(
                project,
                run,
                `--- Harvested PHASE.md from ${resolved.path} (source=${resolved.source}) ---`,
              );
            }
            writePhaseDoc(project.rootPath, phase.id, resolved.doc);
          }
          phaseDocWritten = true;
        }
      } else {
        if (resolved.source === "tool_write" && resolved.path) {
          log(
            project,
            run,
            `--- Harvested PHASE.md from ${resolved.path} (source=${resolved.source}) ---`,
          );
        }
        writePhaseDoc(project.rootPath, phase.id, resolved.doc);
        phaseDocWritten = true;
      }
    }

    const capability = await orch.dropContradictedMustNots({
      project,
      phase,
      run,
    });
    if (capability.failed) {
      return recoverableDraftFail(capability.failed, {
        title: "Draft rejected: capability check",
        kind: "capability-contradiction",
        faultLeg: "draft",
        judgeInfraFailed: true,
      });
    }
    const phaseDoc = capability.phaseDoc;
    const gate = validatePhaseDocForDev(phaseDoc, {
      projectRoot: project.rootPath,
      phaseId: phase.id,
    });
    const claimRefined = await refineClaimProofGateIssues(
      orch.ctx.registry,
      phaseDoc,
      gate.issues,
      { projectRoot: project.rootPath, phaseId: phase.id },
    );
    for (const warning of claimRefined.warnings) {
      log(project, run, `claim-vs-proof: ${warning}`);
    }
    const gateIssues = claimRefined.issues;
    const align = phaseDocAlignsWithResearch(
      phaseDoc,
      research,
      phase.description,
    );
    const antiAudit = phaseDocRejectsMissingThemeAudit({
      description: phase.description,
      phaseDoc,
      projectRoot: project.rootPath,
      phaseId: phase.id,
      requestsMissingThemeControl: intent.requestsMissingThemeControl,
      designShellOrThemeAccepted: draftAcceptance?.features?.some(
        (f) =>
          f.accepted && (f.id === "theme_modes" || f.id === "applied_shell"),
      ),
    });
    if (gateIssues.length > 0) {
      log(
        project,
        run,
        `PHASE.md still invalid after scaffold:\n${gateIssues.join("\n")}`,
      );
      if (researchLooksSolid(research)) {
        return recoverableDraftFail(gateIssues.join("; "), {
          title: "Draft rejected: PHASE structure",
          kind: "phase-structure",
        });
      }
      writePhaseStatus(project.rootPath, phase.id, "blocked");
      orch.persistDiagnosis(
        project,
          run,
        buildPlanningFailureDiagnosis({
          stage: "draft",
          title: "Draft blocked: PHASE structure",
          detail: gateIssues.join("; "),
          phaseId: phase.id,
          runId: run.id,
          kind: "phase-structure-blocked",
        }),
        phase.id,
      );
      return "failed";
    }
    if (!align.ok) {
      log(
        project,
        run,
        `PHASE.md still misaligned with RESEARCH after scaffold:\n${align.issues.join("\n")}`,
      );
      if (researchLooksSolid(research)) {
        return recoverableDraftFail(align.issues.join("; "), {
          title: "Draft rejected: RESEARCH alignment",
          kind: "research-align",
        });
      }
      writePhaseStatus(project.rootPath, phase.id, "blocked");
      orch.persistDiagnosis(
        project,
          run,
        buildPlanningFailureDiagnosis({
          stage: "draft",
          title: "Draft blocked: RESEARCH alignment",
          detail: align.issues.join("; "),
          phaseId: phase.id,
          runId: run.id,
          kind: "research-align-blocked",
        }),
        phase.id,
      );
      return "failed";
    }
    if (!antiAudit.ok) {
      log(
        project,
        run,
        `PHASE.md review-only audit rejected for missing theme control:\n${antiAudit.issues.join("\n")}`,
      );
      if (researchLooksSolid(research)) {
        return recoverableDraftFail(antiAudit.issues.join("; "), {
          title: "Draft rejected: theme audit",
          kind: "theme-audit",
          faultLeg: "draft",
        });
      }
      writePhaseStatus(project.rootPath, phase.id, "blocked");
      orch.persistDiagnosis(
        project,
          run,
        buildPlanningFailureDiagnosis({
          stage: "draft",
          title: "Draft blocked: theme audit",
          detail: antiAudit.issues.join("; "),
          phaseId: phase.id,
          runId: run.id,
          kind: "theme-audit-blocked",
        }),
        phase.id,
      );
      return "failed";
    }

    const primaryResolved = resolvePlanningJudgeEndpoint(orch.ctx.registry);
    const phaseQualityJudge = tryBindPhaseDocQualityJudge(
      orch.ctx.registry,
      primaryResolved ?? undefined,
      {
        checkRulesBlock: automatedChecksRules,
        hasTestServices,
      },
    );
    if (!phaseQualityJudge) {
      slog.warn(
        "planning",
        "phase-doc-quality judge unbound; failing closed",
      );
      return recoverableDraftFail(
        "PHASE quality could not be verified (no LLM judge bound)",
        {
          title: "Draft rejected: phase quality judge",
          kind: "phase-quality",
          faultLeg: "draft",
          judgeInfraFailed: true,
        },
      );
    }
    const fallbackResolved = resolvePlanningJudgeFallback(orch.ctx.registry);
    const fallbackPhaseQualityJudge = fallbackResolved
      ? tryBindPhaseDocQualityJudge(orch.ctx.registry, fallbackResolved, {
          checkRulesBlock: automatedChecksRules,
          hasTestServices,
        })
      : null;

    let phaseDocForQuality = phaseDoc;
    // Semantic reconciler + independent arbiter: reworded rejections share one
    // canonical identity (breaker); contested/flip-flopped findings must be
    // reproduced by the fallback endpoint to stay binding. The deterministic
    // blocks computed per judgement are shared with the reconciler via these
    // closures (judge runs first, reconcile immediately after).
    const primaryResolvedForMatch = resolvePlanningJudgeEndpoint(orch.ctx.registry);
    const gapMatcher = tryBindPlanningGapMatcher(
      orch.ctx.registry,
      primaryResolvedForMatch ?? undefined,
    );
    const gapArbiter = tryBindPlanningArbiter(
      orch.ctx.registry,
      fallbackResolved ?? undefined,
    );
    if (!gapMatcher) {
      slog.warn("planning", "gap reconciler unbound; semantic breaker disabled", {
        projectId: project.id,
        phaseId: phase.id,
      });
    }
    if (!gapArbiter) {
      slog.warn(
        "planning",
        "rejection arbiter unbound (no fallback endpoint); contradictions count unarbitrated",
        { projectId: project.id, phaseId: phase.id },
      );
    }
    let lastGroundTruthFacts: string[] = [];
    let lastEvidenceBlocks: string[] = [];
    const reconcileGaps = buildPlanningGapReconciler({
      leg: "draft",
      memory: gapMemory,
      matcher: gapMatcher,
      arbiter: gapArbiter,
      docLabel: "PHASE.md",
      docExcerpt: () => phaseDocForQuality,
      groundTruthFacts: () => lastGroundTruthFacts,
      evidenceBlocks: () => lastEvidenceBlocks,
      log: (line) => log(project, run, line),
    });
    // Section-scoped repair: after two failed splice/gate attempts the loop
    // stops trying targeted repairs and goes straight to full rewrites.
    let sectionRepairFailures = 0;
    /**
     * One targeted section-repair attempt: the planner rewrites only the
     * faulted sections as reply text; a deterministic splice swaps exactly
     * those sections (everything else byte-frozen) and the structural gate
     * re-validates. Returns true when the spliced doc was accepted.
     */
    const attemptTargetedSectionRepair = async (
      verdict: PhaseDocQualityVerdict,
      sections: string[],
      legRetry: number,
    ): Promise<boolean> => {
      const feedback = formatJudgeFeedbackBlock({
        title: "Phase quality judge rejected PHASE.md",
        gaps: verdict.gaps,
        suggestedFixes: verdict.suggestedFixes,
      });
      const prompt = phaseQualitySectionRepairPrompt({
        intentBlock,
        description: clipPromptSection("change-request", phase.description, 4_000),
        research: clipSharedDoc(
          "RESEARCH.md",
          research,
          `.slopcontrol/phases/${phase.id}/RESEARCH.md`,
        ),
        judgeFeedback: feedback,
        sections,
        currentDoc: phaseDocForQuality,
        checkRules: automatedChecksRules,
        correctedFacts: priorCorrectedFacts,
        priorJudgeIssues: verdict.gaps,
      });
      log(
        project,
        run,
        `--- Targeted section repair (${sections.join(", ")}) — draft leg retry ${legRetry}/${planningBudget.legRetries} ---`,
      );
      const reply = await runAgent(
        orch.ctx.agents.phasePlannerAgent,
        prompt,
        project.id,
        `${run.id}-phase-section-repair-${legRetry}`,
        planningAgentRunOpts(8),
      );
      log(project, run, reply);
      // The contract is reply-text only: strip the completion marker and any
      // accidental whole-output fence before the deterministic splice.
      const replacementText = reply
        .replace(/PHASE_COMPLETE\s*$/, "")
        .replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/, "$1")
        .trim();
      const spliced = splicePhaseDocSections({
        currentDoc: phaseDocForQuality,
        replacementText,
        sections,
      });
      if (!spliced) {
        slog.warn(
          "planning",
          "targeted section repair missing a required replacement section",
          { projectId: project.id, phaseId: phase.id, sections },
        );
        return false;
      }
      const gate = validatePhaseDocForDev(spliced.doc, {
        projectRoot: project.rootPath,
        phaseId: phase.id,
      });
      if (!gate.ok) {
        slog.warn(
          "planning",
          "targeted section repair output rejected by structural gate",
          { projectId: project.id, phaseId: phase.id, issues: gate.issues },
        );
        return false;
      }
      writePhaseDoc(project.rootPath, phase.id, spliced.doc);
      phaseDocForQuality = spliced.doc;
      log(
        project,
        run,
        `--- Targeted section repair spliced: ${spliced.replaced.join(", ")} (other sections byte-frozen) ---`,
      );
      return true;
    };
    // Convergence memory: gaps the QUALITY judge already raised — seeded from
    // the persisted phase-quality diagnosis (never structural/shell findings,
    // which the quality judge never judged) and only while RESEARCH.md has not
    // been regenerated since that verdict. Each verdict then replaces the list
    // (minus gaps the judge verified as resolved).
    const researchMtimeMs = (() => {
      try {
        return statSync(
          join(project.rootPath, ".slopcontrol", "phases", phase.id, "RESEARCH.md"),
        ).mtimeMs;
      } catch {
        return undefined;
      }
    })();
    // Content hash of the RESEARCH.md this draft was built from — the
    // staleness key for research-attributed gaps (mtime falls false on
    // rewrite-same-content and agent timestamps).
    const draftResearch = readResearch(project.rootPath, phase.id);
    const researchHash = draftResearch.trim()
      ? sha256Hex(draftResearch)
      : undefined;
    let priorQualityGaps = seedPriorQualityGaps({
      diagnosis: readLatestDiagnosisForPhase(project.rootPath, phase.id),
      researchHash,
      researchMtimeMs,
    });
    // Union with the cumulative gaps carried across self-heal rounds so a
    // deferred round does not reset the judge's convergence memory.
    if (priorQualityGapsSeed?.length) {
      const seen = new Set(priorQualityGaps.map((g) => normalizeGap(g)));
      for (const g of priorQualityGapsSeed) {
        if (!seen.has(normalizeGap(g))) {
          seen.add(normalizeGap(g));
          priorQualityGaps.push(g);
        }
      }
    }
    // Bounded critic loop (shared primitive): judge with convergence ledger →
    // repair leg → re-judge, until pass / fault-routing escalation / exhausted
    // leg retries. Infra-phrased gaps never enter the accumulated ledger.
    const qualityOutcome = await runBoundedCriticLoop<PhaseDocQualityVerdict>({
      initialPriorGaps: priorQualityGaps,
      maxLegRetries: planningBudget.legRetries,
      deadlineMs: planningDeadlineMs,
      filterAccumulatedGaps: (gaps) =>
        gaps.filter((g) => !isPlanningJudgeInfraIssue(g)),
      judge: (judgePriorGaps) => {
        // Deterministic: which repo paths the Automated Checks target, and
        // whether they exist. Lets the judge distinguish a real missing file
        // from a target RESEARCH simply never mentioned.
        const checkTargets = verifyCheckTargets(
          project.rootPath,
          phaseDocForQuality,
        );
        const checkTargetsBlock = formatCheckTargetsPromptBlock(checkTargets);
        // One deterministic token pass feeds three judge blocks, partitioning
        // every grep token by grounding: verified-on-disk (positive grounding,
        // so the judge stops failing disk-real tokens RESEARCH never quoted —
        // the phase-29 loop), research-mandated (RESEARCH-quoted new content,
        // absent on disk because the phase creates it — the phase-202 loop),
        // and the unverifiable residual (real defects / missing grounding).
        const grepTokens = verifyGrepTokens(project.rootPath, phaseDocForQuality);
        const grepTokenMismatchesBlock = formatGrepTokenMismatchesBlock(
          grepTokens,
          research,
        );
        const verifiedGrepTokensBlock =
          formatVerifiedGrepTokensBlock(grepTokens);
        const researchMandatedTokensBlock = formatResearchMandatedTokensBlock(
          grepTokens,
          research,
        );
        // Share this round's deterministic ground truth with the reconciler:
        // a gap asserting settled fact (missing file that exists, absent
        // token that is on disk verbatim) is a contradiction, arbitrated
        // before it can stay binding.
        lastGroundTruthFacts = [
          ...checkTargets
            .filter((t) => t.exists)
            .map((t) => `check target exists on disk: ${t.path}`),
          ...grepTokens
            .filter((t) => t.found)
            .map(
              (t) =>
                `grep token verified verbatim on disk: ${JSON.stringify(t.token)} in ${t.path}`,
            ),
        ];
        lastEvidenceBlocks = [
          checkTargetsBlock,
          verifiedGrepTokensBlock,
          grepTokenMismatchesBlock,
        ].filter((block) => block.trim().length > 0);
        const judgeInput = {
          intentBlock,
          phaseDescription: phase.description,
          researchExcerpt: clipSharedDoc(
            "RESEARCH.md",
            research,
            `.slopcontrol/phases/${phase.id}/RESEARCH.md`,
          ),
          phaseDocExcerpt: clipSharedDoc(
            "PHASE.md",
            phaseDocForQuality,
            `.slopcontrol/phases/${phase.id}/PHASE.md`,
          ),
          checkTargetsBlock,
          grepTokenMismatchesBlock,
          verifiedGrepTokensBlock,
          researchMandatedTokensBlock,
          priorGaps: judgePriorGaps,
          // Anti flip-flop: the judge sees its own prescribed fixes and the
          // findings it already verified as resolved.
          priorSuggestedFixes: gapMemory.latestSuggestedFixes,
          priorResolvedGaps: gapMemory.latestResolvedGaps,
        };
        return callPlanningJudgeWithInfraRetry(
          () => phaseQualityJudge(judgeInput),
          (v) => v.gaps,
          undefined,
          {
            fallbackCall: fallbackPhaseQualityJudge
              ? () => fallbackPhaseQualityJudge(judgeInput)
              : undefined,
          },
        );
      },
      shouldEscalate: (verdict) => {
        const leg = faultLegFromPhaseQualityVerdict(verdict);
        return leg === "research" || leg === "both" ? leg : null;
      },
      reconcileGaps,
      onVerdict: (verdict) => {
        // Track the judge's own prescriptions + verified-resolved findings so
        // the next round's convergence block and the reconciler can catch the
        // judge contradicting itself.
        if (verdict.suggestedFixes?.length) {
          gapMemory.latestSuggestedFixes = verdict.suggestedFixes;
        }
        if (verdict.resolvedGaps?.length) {
          gapMemory.latestResolvedGaps = [
            ...new Set([
              ...gapMemory.latestResolvedGaps,
              ...verdict.resolvedGaps,
            ]),
          ];
        }
      },
      onReconciled: ({ kept, contested }) =>
        log(
          project,
          run,
          `--- Gap reconciliation: ${kept.length} binding, ${contested.length} contested-excluded ---`,
        ),
      onResolvedGaps: (resolvedGaps) =>
        log(
          project,
          run,
          `--- Phase quality judge resolved prior gaps ---\n${resolvedGaps
            .map((gap) => `- ${gap}`)
            .join("\n")}`,
        ),
      repair: async (verdict, legRetry) => {
        log(
          project,
          run,
          `--- Phase quality judge failed (draft leg retry ${legRetry}/${planningBudget.legRetries}) ---`,
        );
        // Targeted section repair first: rewrite only the faulted sections,
        // splice deterministically, keep judge-verified sections byte-frozen.
        // Falls back to a full rewrite when faults span the doc, the section
        // mapping is unclear, or targeted repair already failed twice.
        const faultSections = faultSectionsFromVerdict(verdict);
        if (faultSections && sectionRepairFailures < 2) {
          const repaired = await attemptTargetedSectionRepair(
            verdict,
            faultSections,
            legRetry,
          );
          if (repaired) return;
          sectionRepairFailures += 1;
          log(
            project,
            run,
            `--- Targeted section repair failed (${sectionRepairFailures}/2); falling back to full rewrite ---`,
          );
        }
        const feedback = formatJudgeFeedbackBlock({
          title: "Phase quality judge rejected PHASE.md",
          gaps: verdict.gaps,
          suggestedFixes: verdict.suggestedFixes,
        });
        const retryPrompt = phaseQualityRetryPrompt({
          canonicalPath,
          intentBlock,
          description: clipPromptSection("change-request", phase.description, 4_000),
          research: clipSharedDoc("RESEARCH.md", research, `.slopcontrol/phases/${phase.id}/RESEARCH.md`),
          judgeFeedback: feedback,
          checkRules: automatedChecksRules,
          correctedFacts: priorCorrectedFacts,
          priorJudgeIssues: verdict.gaps,
        });
        beforeStats = snapshotFileStats(watch);
        const retried = await runAgent(
          orch.ctx.agents.phasePlannerAgent,
          retryPrompt,
          project.id,
          `${run.id}-phase-quality-retry-${legRetry}`,
          planningAgentRunOpts(16),
        );
        log(project, run, retried);
        const resolved = resolvePhaseDocFromAgentTurn({
          projectRoot: project.rootPath,
          phaseId: phase.id,
          agentOutput: retried,
          beforeStats,
          description: phase.description,
          research,
        });
        if (resolved.source !== "none" && resolved.gate.ok) {
          writePhaseDoc(project.rootPath, phase.id, resolved.doc);
          phaseDocForQuality = resolved.doc;
        } else {
          slog.warn(
            "planning",
            "phase-quality retry output rejected by structural gate; re-judging prior draft",
            {
              projectId: project.id,
              phaseId: phase.id,
              source: resolved.source,
              issues: resolved.gate.issues,
            },
          );
        }
      },
    });
    if (
      qualityOutcome.kind === "passed" &&
      qualityOutcome.contested &&
      qualityOutcome.contested.length > 0
    ) {
      // Pass with note: the final rejection was not independently reproduced.
      // Never silent — the contested set is logged here and persisted on the
      // next failure/deadlock diagnosis via gapMemory.contested.
      log(
        project,
        run,
        `--- Phase quality judge passed after arbitration excluded ${qualityOutcome.contested.length} non-reproduced gap(s) ---\n${qualityOutcome.contested
          .map((gap) => `- ${gap}`)
          .join("\n")}`,
      );
    }
    if (qualityOutcome.kind === "budget-exhausted") {
      return recoverableDraftFail(
        planningBudgetExhaustedDetail({
          knob: "wall-clock",
          budget: planningBudget,
          phaseId: phase.id,
        }),
        {
          title: "Planning budget exhausted (wall-clock)",
          kind: "planning-budget",
          faultLeg: "draft",
          issues: qualityOutcome.priorGaps,
        },
      );
    }
    if (qualityOutcome.kind === "judge-error") {
      return recoverableDraftFail(
        `PHASE quality could not be verified (${planningJudgeErrorDetail(qualityOutcome.error)})`,
        {
          title: "Draft rejected: phase quality judge infra",
          kind: "phase-quality-infra",
          faultLeg: "draft",
          judgeInfraFailed: true,
        },
      );
    }
    if (qualityOutcome.kind === "infra-failed") {
      const infraGaps = qualityOutcome.gaps;
      return recoverableDraftFail(
        infraGaps.join("; ") ||
          "PHASE quality could not be verified (LLM judge failed)",
        {
          title: "Draft rejected: phase quality judge infra",
          kind: "phase-quality-infra",
          faultLeg: "draft",
          judgeInfraFailed: true,
          issues: infraGaps,
        },
      );
    }
    if (qualityOutcome.kind === "repair-error") {
      const retryDetail = formatLlmErrorForLog(qualityOutcome.error);
      return recoverableDraftFail(retryDetail, {
        title: "Draft rejected: phase quality retry failed",
        kind: "phase-quality",
        faultLeg: faultLegFromPhaseQualityVerdict(qualityOutcome.verdict),
      });
    }
    if (qualityOutcome.kind === "escalated") {
      const phaseQuality = qualityOutcome.verdict;
      const qualityFaultLeg = faultLegFromPhaseQualityVerdict(phaseQuality);
      log(
        project,
        run,
        `PHASE.md failed quality judge (faultLeg=${qualityFaultLeg}):\n${phaseQuality.gaps.join("\n")}`,
      );
      return recoverableDraftFail(phaseQuality.gaps.join("; "), {
        title: "Draft rejected: phase quality judge",
        kind: "phase-quality",
        faultLeg: qualityFaultLeg,
        issues: phaseQuality.gaps,
        resolvedGaps: phaseQuality.resolvedGaps,
        researchFaults: phaseQuality.researchFaults,
        draftFaults: phaseQuality.draftFaults,
      });
    }

    const intentAlign = await refineIntentAlignmentIssues(
      orch.ctx.registry,
      phaseDocForQuality,
      intent,
      { researchExcerpt },
    );
    for (const warning of intentAlign.warnings) {
      log(project, run, `intent-alignment: ${warning}`);
    }
    if (intentAlign.issues.length > 0) {
      log(
        project,
        run,
        `PHASE.md misaligned with Change Intent uiMount=${intent.uiMount}:\n${intentAlign.issues.join("\n")}`,
      );
      const intentFaultLeg =
        intentAlign.faultLeg && intentAlign.faultLeg !== "none"
          ? intentAlign.faultLeg
          : "draft";
      if (researchLooksSolid(research)) {
        return recoverableDraftFail(intentAlign.issues.join("; "), {
          title: "Draft rejected: Change Intent",
          kind: "change-intent",
          faultLeg: intentFaultLeg,
          judgeInfraFailed: intentAlign.judgeInfraFailed,
        });
      }
      writePhaseStatus(project.rootPath, phase.id, "blocked");
      orch.persistDiagnosis(
        project,
          run,
        buildPlanningFailureDiagnosis({
          stage: "draft",
          title: "Draft blocked: Change Intent",
          detail: intentAlign.issues.join("; "),
          phaseId: phase.id,
          runId: run.id,
          kind: "change-intent-blocked",
        }),
        phase.id,
      );
      return "failed";
    }

    writePhaseStatus(project.rootPath, phase.id, "in_review");
    upsertRoadmapEntry(
      project.rootPath,
      phase.id,
      phase.title ?? phase.description.slice(0, 80),
      "in_review",
      phase.dependsOn ?? [],
    );

    return "in_review";
  
}

export async function retryDraft(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    onStage?: (stage: RunStage) => void;
    listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
  }
) : Promise<RunStage> {

    const { project, phase, run, onStage } = input;
    const research = readResearch(project.rootPath, phase.id);
    if (!researchLooksSolid(research)) {
      throw new Error(
        "retry_draft requires solid RESEARCH.md (RESEARCH_COMPLETE or substantial # heading)",
      );
    }
    const priorDiagnosis =
      readDiagnosis(project.rootPath, run.id) ??
      readLatestDiagnosisForPhase(project.rootPath, phase.id);
    // The research-rerun budget is the cross-run circuit breaker ("surface
    // the unresolved gaps to the operator rather than looping"). Resetting it
    // on every operator retry defeats the breaker — a fault-leg-both phase
    // then loops forever with identical failures. Reset only when the
    // operator is retrying a phase that already escalated with a
    // research-budget diagnosis (an informed retry, not a blind one).
    const wedgedBudget = (priorDiagnosis?.tags ?? []).includes("research-budget");
    if (wedgedBudget) {
      resetPhaseResearchReruns(project.rootPath, phase.id);
    }
    const openResearchGaps = (priorDiagnosis?.researchIssues ?? [])
      .map((gap) => gap.trim())
      .filter(Boolean);

    if (openResearchGaps.length > 0) {
      log(
        project,
        run,
        `--- retry_draft: ${openResearchGaps.length} research-attributed gap(s) open — resuming the planning loop (research leg first, budget-gated) ---`,
      );
      deleteRunDiagnosis(project.rootPath, run.id);
      return orch.runPlanningSelfHealLoop({
        project,
        phase,
        run,
        description: phase.description,
        onStage,
        listProjects: input.listProjects,
        resume: {
          faultLeg:
            (priorDiagnosis?.draftIssues?.length ?? 0) > 0 ? "both" : "research",
          issues: priorDiagnosis?.issues ?? [],
          openIssues: priorDiagnosis?.openIssues ?? [],
          researchIssues: openResearchGaps,
          draftIssues: priorDiagnosis?.draftIssues ?? [],
          ...(priorDiagnosis?.latestResearchIssues
            ? { latestResearchIssues: priorDiagnosis.latestResearchIssues }
            : {}),
          ...(priorDiagnosis?.latestDraftIssues
            ? { latestDraftIssues: priorDiagnosis.latestDraftIssues }
            : {}),
        },
      });
    }

    log(project, run, "--- retry_draft: re-running PHASE.md draft (research intact) ---");
    // Carry the last draft-gate judge gaps into this attempt. Without this the
    // retry regenerates the same check defects the judge already rejected.
    const priorJudgeIssues = priorDraftJudgeIssuesFromDiagnosis(priorDiagnosis);
    if (priorJudgeIssues.length > 0) {
      log(
        project,
        run,
        `--- retry_draft: carrying ${priorJudgeIssues.length} prior judge gap(s) into the draft ---\n${priorJudgeIssues
          .map((issue) => `- ${issue}`)
          .join("\n")}`,
      );
    }
    // Corrected facts: superseded values from the operator's own research /
    // prior rejection, so the re-draft stops reproducing them.
    const priorCorrectedFacts = correctedFactsFromDiagnosis({
      diagnosis: priorDiagnosis,
      researchNote: readChangeIntent(project.rootPath, phase.id)?.researchNote,
      researchHash: research.trim() ? sha256Hex(research) : undefined,
      researchBody: research.trim() ? research : undefined,
    });
    if (priorCorrectedFacts.length > 0) {
      log(
        project,
        run,
        `--- retry_draft: carrying ${priorCorrectedFacts.length} corrected fact(s) superseded by research / prior rejection ---\n${priorCorrectedFacts
          .map((fact) => `- ${fact.rejected}${fact.correction ? ` → ${fact.correction}` : ""}`)
          .join("\n")}`,
      );
    }
    deleteRunDiagnosis(project.rootPath, run.id);
    return orch.draftPhase({
      project,
      phase,
      run,
      onStage,
      listProjects: input.listProjects,
      priorJudgeIssues:
        priorJudgeIssues.length > 0 ? priorJudgeIssues : undefined,
      priorCorrectedFacts:
        priorCorrectedFacts.length > 0 ? priorCorrectedFacts : undefined,
    });
  
}
