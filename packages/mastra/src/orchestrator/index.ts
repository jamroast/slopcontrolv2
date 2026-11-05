import type {
  Agent,
} from "@mastra/core/agent";
import type {
  Memory,
} from "@mastra/memory";
import {
  resolveProjectToolchain,
  resetProjectToPhaseZero,
  type ChangeIntent,
  type PlanningFaultLeg,
  writeDiagnosisWithLedger,
  type PersistedDiagnosis,
  type PlanningDeadlockReason,
  buildPlanningFailureDiagnosis,
  type PlanningSnapshot,
  type RevisionOutcome,
  type RevisionTarget,
  type RevisionArtifactOutcome,
  writePhaseStatus,
  buildCrossProjectCatalog,
  formatCrossProjectCatalogPromptBlock,
  formatDependencyIntentPromptBlock,
  formatAskDependencyTaskBriefNudge,
  type DependencyIntent,
  verifyDocRevisionApplied,
  findComposeFile,
  renderAutomatedChecksRules,
} from "@slopcontrol/artifacts";
import {
  classifyDependencyIntentViaLlm,
  classifyIntentResearchConflict,
  type LlmRegistry,
} from "@slopcontrol/llm";
import {
  type CorrectedFact,
  type PlanningBudget,
} from "./planning-pipeline.js";
import {
  type AskProgressCallback,
  type LiveProgressCallback,
} from "./ask-stream.js";
import {
  type DevelopJudgeVerdict,
} from "./ask-investigate.js";
import {
  join,
} from "node:path";
import {
  appendDiagnosisToMemory,
  recallDiagnosisHistory,
} from "./diagnosis-memory.js";
export {
  buildDevelopCodingRetryPrompt,
  resolveDevelopCodingRetryKind,
} from "./coding-retry-prompt.js";
export type {
  DevelopCodingRetryInput,
  DevelopCodingRetryKind,
} from "./coding-retry-prompt.js";
import {
  ASK_SUB_RESEARCH_MAX_TOPICS,
  log as slog,
  type Phase,
  type Project,
  type ProjectConfig,
  type Run,
  type RunStage,
} from "@slopcontrol/types";


import {
  log,
  persistCheckOutput,
} from "./orchestrator-log.js";

import {
  formatLlmErrorForLog,
  isProviderBadRequest,
  runAgent,
  EMPTY_LIVE_REPLY,
  runAgentLiveTurn,
  runAskAgentStream,
  resolveAskTurnTimeoutMs,
  withSessionCreateRetry,
  tryBindAskInvestigateEngineClassifier,
  resolvePlanningJudgeEndpoint,
  resolvePlanningJudgeFallback,
  refineIntentAlignmentIssues,
  tryBindResearchQualityJudge,
  planningGateFeedbackFromLatestDiagnosis,
  tryBindPhaseDocQualityJudge,
  tryBindPlanningGapMatcher,
  tryBindPlanningArbiter,
  type PlanningGapMemory,
  seedPlanningGapMemory,
  buildPlanningGapReconciler,
  refineResearchEngagementIssues,
} from "./agent-run.js";

import {
  type SuccessCheckStep,
  type SuccessCheckResult,
  buildCheckSummary,
  verifyCwdForFailureStep,
  mergeRecoveryIntoChecks,
  isExit127CommandNotFoundFailure,
  runSuccessChecks,
  diagnoseVerifyFailureLlmFirst,
  tryBindNarrationJudge,
  refineClaimProofGateIssues,
} from "./success-checks.js";

export {
  agentFinishReason,
  runAgent,
  runAgentLiveTurn,
  resolveAskTurnTimeoutMs,
  withSessionCreateRetry,
  planningGateFeedbackFromLatestDiagnosis,
} from "./agent-run.js";

export type {
  CommandRunner,
  SuccessCheckMode,
  SuccessCheckStep,
  SuccessCheckResult,
} from "./success-checks.js";

export {
  DEFAULT_CHECK_TIMEOUT_MS,
  resolveCheckTimeoutMs,
  runCommandWithTimeout,
  withCommandTimeout,
  runCommand,
  withEnvOverlay,
  runSuccessChecks,
} from "./success-checks.js";


import {
  reverseEngineerBlueprint,
  openProject,
  reinitProject,
} from "./open-stage.js";
import {
  askTurn,
  classifyAskInvestigateIntent,
  runAskJudge,
  runPlanInvestigateAndJudge,
  runDevelopJudge,
  runDevelopCompletionJudge,
  runPiAskInvestigate,
  runMastraAskPresenceTurn,
} from "./ask-stage.js";
import {
  designLoopGenerate,
} from "./design-loop-stage.js";
import {
  marketingLoopGenerate,
  planLoopGenerate,
  askSubResearch,
  agentTurn,
} from "./plan-stage.js";
import {
  ensureResearchQualityGate,
  rerunResearchLegForSelfHeal,
  runPlanningSelfHealLoop,
  startResearch,
} from "./research-stage.js";
import {
  draftPhase,
  retryDraft,
} from "./draft-stage.js";
import {
  submitReview,
  dropContradictedMustNots,
  validatePlanningArtifactsForReview,
  repairPhaseDocForPlanning,
  settlePlanningArtifactsOnDisk,
  finalizeReviewRevision,
  classifyRevisionTargets,
  bindDocRevisionJudge,
  verifyRevisionWithLog,
  reviseResearchDoc,
  revisePhaseDoc,
  reviseIntentDoc,
} from "./review-stage.js";
import {
  startDesign,
} from "./design-stage.js";
import {
  startDevelopment,
  retryVerify,
  retryRootVerify,
} from "./develop-stage.js";
import {
  buildEnvSyncFailureDiagnosis,
  buildLibraryPublishFailureDiagnosis,
  createIds,
  defaultPublishComponentLibrary,
  nowIso,
  phaseTouchedEnvTemplates,
  summarizeLibraryPublishResponse,
} from "./orchestrator-shared.js";
import type {
  ComponentLibraryPublishOutcome,
  OpenProjectResult,
} from "./orchestrator-shared.js";
export {
  summarizeLibraryPublishResponse,
  buildLibraryPublishFailureDiagnosis,
  phaseTouchedEnvTemplates,
  buildEnvSyncFailureDiagnosis,
  defaultPublishComponentLibrary,
  createIds,
  nowIso,
} from "./orchestrator-shared.js";
export type {
  ComponentLibraryPublishOutcome,
  OpenProjectResult,
} from "./orchestrator-shared.js";

export interface OrchestratorAgents {
  researchAgent: Agent;
  phasePlannerAgent: Agent;
  reviewAgent: Agent;
  designAgent: Agent;
  designLoopAgent: Agent;
  planLoopAgent: Agent;
  planLoopRepairAgent: Agent;
  devSupervisorAgent: Agent;
  blueprintAgent: Agent;
  askAgent: Agent;
  askSubResearchAgent: Agent;
  judgeAgent: Agent;
  agentChatAgent: Agent;
}

export interface OrchestratorContext {
  dataDir: string;
  registry: LlmRegistry;
  agents: OrchestratorAgents;
  /**
   * Shared Mastra Memory — used for the per-project diagnoses thread
   * (failure history recalled into retry prompts) and the project-knowledge
   * thread (handoff knowledge accumulated across phases).
   */
  memory?: Memory;
  /**
   * Auto-publish hook fired after a phase completes on a project whose
   * config sets `componentLibrary: true`. Defaults to an HTTP POST to the
   * server's design-library/publish endpoint (same boundary as the MCP
   * layer); inject a fake in tests.
   */
  publishComponentLibrary?: (opts: {
    projectId: string;
    projectRoot: string;
  }) => Promise<ComponentLibraryPublishOutcome>;
}


export interface AskTurnInput {
  project: Project;
  askId: string;
  message: string;
  /** Prior messages excluding the new user message (already appended by caller optionally) */
  history: Array<{ role: "user" | "assistant"; content: string }>;
  listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
  dataDir?: string;
  /** Live tool/text progress (SSE / MCP). */
  onProgress?: AskProgressCallback;
  abortSignal?: AbortSignal;
  /**
   * Per-turn investigate engine. Overrides project `askInvestigateTool`.
   * `auto` (and omit) uses message cues then the thorough heuristic.
   */
  investigateTool?: "auto" | "mastra" | "pi";
}

export interface AskSubResearchInput {
  project: Project;
  askId: string;
  topics: string[];
  history: Array<{ role: "user" | "assistant"; content: string }>;
}

export interface DesignLoopGenerateInput {
  project: Project;
  loopId: string;
  brief: string;
  /** Operator feedback for continue turns (omit on start). */
  message?: string;
  /** Prior mock HTML to revise (continue). */
  previousHtml?: string;
  version: number;
  /** Store lookups for chat auto design-share (registered project names). */
  listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
  findProjectByRootPath?: (
    rootPath: string,
  ) => { id: string; name: string; rootPath: string } | undefined;
  /** SlopControl data dir for global shared-elements registry (B). */
  dataDir?: string;
  onProgress?: LiveProgressCallback;
  abortSignal?: AbortSignal;
}

export interface MarketingLoopGenerateInput {
  project: Project;
  loopId: string;
  brief: string;
  message?: string;
  previousDoc?: string;
  previousFindings?: string;
  previousVerdict?: import("@slopcontrol/artifacts").MarketingQualityVerdict | null;
  version: number;
  listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
  dataDir?: string;
  onProgress?: LiveProgressCallback;
  abortSignal?: AbortSignal;
}

export interface PlanLoopGenerateInput {
  project: Project;
  loopId: string;
  brief: string;
  message?: string;
  previousPlan?: string;
  version: number;
  investigateTool?: "auto" | "mastra" | "pi";
  listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
  dataDir?: string;
  onProgress?: LiveProgressCallback;
  abortSignal?: AbortSignal;
}

export interface AgentTurnInput {
  project: Project;
  agentId: string;
  message: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
  dataDir?: string;
  onProgress?: LiveProgressCallback;
  abortSignal?: AbortSignal;
}

export interface StartResearchInput {
  project: Project;
  phase: Phase;
  run: Run;
  description: string;
  /** Advance run stage (e.g. researching → drafting) without guessing wall-clock in the HTTP layer. */
  onStage?: (stage: RunStage) => void;
  listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
  /** When true, re-run the research agent even if RESEARCH.md looks solid. */
  force?: boolean;
  /**
   * Prior planning-gate feedback (judge gaps / structural issues) to resolve in
   * the new RESEARCH.md. Defaults to the latest planning diagnosis for the
   * phase, so retries never silently drop the gaps that failed the last leg.
   */
  feedback?: string;
}

export interface ReviewInput {
  project: Project;
  phase: Phase;
  run: Run;
  decision: "approve" | "request_changes";
  feedback?: string;
}

export interface SubmitReviewResult {
  stage: RunStage;
  revision?: RevisionOutcome;
  /** Human-readable rejection reason when approve is refused (surfaced to the agent). */
  reason?: string;
  /** Revised phase contract when review moved rawDescription with the phase file. */
  description?: string;
}





export {
  depsInstallCommand,
  detectPackageManager,
  needsDepsInstall,
} from "./deps-install.js";
export type { PackageManager } from "./deps-install.js";
export {
  ASK_SYNTHESIS_PROMPT_PREFIX,
  askProgressFromStreamChunk,
  askProgressLine,
  clipAskProgress,
  decideNarrationSynthesis,
  formatAskWorkingStub,
  hasSubstantiveReplyMarkers,
  isAskNarrationOnlyReply,
  isLiveTurnInterruptedError,
  LiveTurnInterruptedError,
  summarizeToolArgs,
  summarizeToolResult,
  toolCallFingerprint,
} from "./ask-stream.js";
export type {
  AskProgressCallback,
  AskProgressEvent,
  LiveProgressCallback,
  LiveProgressEvent,
  NarrationJudgeFn,
  NarrationJudgeVerdict,
  NarrationSynthesisDecision,
} from "./ask-stream.js";
export {
  ensureChangeIntentAsync,
  previewChangeIntentAsync,
  previewIntentAlignmentAsync,
} from "./change-intent-async.js";
export type { EnsureChangeIntentAsyncOptions } from "./change-intent-async.js";






export class ChangeOrchestrator {
  constructor(readonly ctx: OrchestratorContext) {}

  /** Outcome of the last planning gate (self-heal fault routing). */
  planningGateOutcome: {
    faultLeg: PlanningFaultLeg;
    issues: string[];
    judgeInfraFailed?: boolean;
    openIssues?: string[];
    researchIssues?: string[];
    draftIssues?: string[];
    /** This verdict's attribution split (not cumulative) — drafter feedback. */
    latestResearchIssues?: string[];
    latestDraftIssues?: string[];
  } = { faultLeg: "none", issues: [] };

  resetPlanningGateOutcome(): void {
    this.planningGateOutcome = { faultLeg: "none", issues: [] };
  }

  /**
   * Render the Automated Checks authoring contract for this project's
   * resolved toolchain (node defaults when unconfigured). hasTestServices is
   * true when verify brings up backing services (declared or compose file
   * present) — it selects the infra-restart ban vs self-contained probe rule.
   */
  planningCheckRules(
    projectRoot: string,
    config: ProjectConfig,
  ): { rules: string; hasTestServices: boolean } {
    const toolchain = resolveProjectToolchain({
      projectRoot,
      configured: config.toolchain,
    }).spec;
    const hasTestServices =
      (config.testServices?.length ?? 0) > 0 ||
      findComposeFile(projectRoot) !== null;
    return {
      rules: renderAutomatedChecksRules({ toolchain, hasTestServices }),
      hasTestServices,
    };
  }

  /**
   * Persist a diagnosis to disk (authoritative) and append it to the
   * per-project diagnoses memory thread (recall layer for retry prompts).
   * Memory write is fire-and-forget.
   */
  persistDiagnosis(
    project: Project,
    run: Run,
    diagnosis: PersistedDiagnosis,
    phaseId?: string,
  ): string {
    const path = writeDiagnosisWithLedger(
      project.rootPath,
      run.id,
      diagnosis,
      phaseId,
    );
    void appendDiagnosisToMemory({
      memory: this.ctx.memory,
      projectId: project.id,
      diagnosis: {
        ...diagnosis,
        runId: run.id,
        phaseId: phaseId ?? diagnosis.phaseId,
      },
    });
    return path;
  }

  /**
   * Planning deadlock escalation: persist a `planning-deadlock` diagnosis
   * (open ledger + contradiction set + contested audit trail + cumulative
   * budget state), mark the phase blocked, and return the blocked stage.
   * The operator surface for this kind steers AWAY from blind retry_draft —
   * see buildPlanningFailureDiagnosis' deadlock operatorActions.
   */
  persistPlanningDeadlockDiagnosis(input: {
    project: Project;
    phase: Phase;
    run: Run;
    reason: PlanningDeadlockReason;
    detail: string;
    gapMemory: PlanningGapMemory;
    planningAttempts: number;
    planningStartedAt: string;
    /**
     * The failure set that TRIGGERED this deadlock (authoritative `issues`
     * on the diagnosis). Without it an informed retry's reconciler sees an
     * empty prior set — every finding mints a fresh identity and the
     * semantic breaker restarts from zero across the deadlock boundary.
     */
    currentIssues?: string[];
    openIssues?: string[];
    researchIssues?: string[];
    draftIssues?: string[];
  }): RunStage {
    const { project, phase, run, gapMemory } = input;
    const contradictionLines = gapMemory.contradictions
      .slice(0, 12)
      .map(
        (c) =>
          `- JUDGE CONTRADICTION (${c.source}): ${c.gap} ⟂ conflicts with: ${c.conflictsWith}`,
      );
    const detail = [
      `PLANNING DEADLOCK (${input.reason}): ${input.detail}`,
      "The planning loop failed to learn from repeated judgements — surface the impasse to the operator instead of retrying.",
      ...(contradictionLines.length
        ? ["", "Judge contradiction set:", ...contradictionLines]
        : []),
      ...(gapMemory.contested.length
        ? [
            "",
            "Contested rejections (arbiter did not reproduce, latest verdict):",
            ...gapMemory.contested.slice(0, 12).map((g) => `- ${g}`),
          ]
        : []),
    ].join("\n");
    log(project, run, `--- ${detail.split("\n")[0]} ---`);
    writePhaseStatus(project.rootPath, phase.id, "blocked");
    this.persistDiagnosis(
      project,
      run,
      buildPlanningFailureDiagnosis({
        stage: "draft",
        title: `Planning deadlock (${input.reason})`,
        detail,
        phaseId: phase.id,
        runId: run.id,
        kind: "planning-deadlock",
        ...(input.currentIssues?.length
          ? { issues: input.currentIssues }
          : input.openIssues?.length
            ? { issues: input.openIssues }
            : {}),
        openIssues: input.openIssues ?? [],
        researchIssues: input.researchIssues ?? [],
        draftIssues: input.draftIssues ?? [],
        gapIdentities: gapMemory.identities,
        contradictions: gapMemory.contradictions,
        contestedRejections: gapMemory.contested,
        latestSuggestedFixes: gapMemory.latestSuggestedFixes,
        latestResolvedGaps: gapMemory.latestResolvedGaps,
        planningAttempts: input.planningAttempts,
        planningStartedAt: input.planningStartedAt,
      }),
      phase.id,
    );
    return "blocked";
  }

  /**
   * Recall recent diagnosis history for retry prompts (most recent first).
   * Empty on any failure — history is additive, never load-bearing.
   */
  async diagnosisHistory(projectId: string): Promise<string[]> {
    return recallDiagnosisHistory({ memory: this.ctx.memory, projectId });
  }

  /**
   * Shared CROSS-PROJECT DEPS + DEPENDENCY INTENT prompt blocks for ask/agent/plan/research.
   */
  /**
   * LLM-classify whether RESEARCH.md explicitly contradicts the phase's
   * Change Intent (never regex — the negation phrasing is judgement).
   * Returns null on any failure (no annotation, draft proceeds unmodified).
   */
  async detectIntentResearchConflict(
    intent: ChangeIntent,
    research: string,
  ): Promise<Array<{ rejectedWording: string; correction?: string }>> {
    if (!research.trim()) return [];
    try {
      const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole(
        "classification",
      );
      const conflict = await classifyIntentResearchConflict({
        endpoint,
        modelId,
        intentText: `${intent.title}\n${intent.goal}\n${intent.rawDescription}`,
        research,
        timeoutMs: 90_000,
      });
      return (conflict.conflicts ?? [])
        .filter((c) => c.rejectedWording?.trim())
        .map((c) => ({
          rejectedWording: c.rejectedWording.trim(),
          correction: c.correction?.trim(),
        }));
    } catch (err) {
      slog.warn("design-loop", "intent-research conflict classify failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      return [];
    }
  }

  async buildCrossProjectDependencyPrompt(opts: {
    projectRoot: string;
    message?: string;
    listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
    dataDir?: string;
    includeAskBriefNudge?: boolean;
  }): Promise<string> {
    const dataDir = opts.dataDir ?? this.ctx.dataDir;
    const catalog = buildCrossProjectCatalog({
      targetRoot: opts.projectRoot,
      dataDir,
      listProjects: opts.listProjects,
    });
    const catalogBlock = formatCrossProjectCatalogPromptBlock(catalog);
    const text = opts.message?.trim() ?? "";
    let intent: DependencyIntent | null = null;
    if (text) {
      try {
        const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole(
          "classification",
        );
        intent = await classifyDependencyIntentViaLlm({
          endpoint,
          modelId,
          message: text,
          timeoutMs: 90_000,
        });
      } catch (err) {
        slog.error("deps", "dependency intent LLM failed; no regex fallback", {
          error: err instanceof Error ? err.message : String(err),
        });
        intent = null;
      }
    }
    const intentBlock = formatDependencyIntentPromptBlock(intent);
    const briefNudge = opts.includeAskBriefNudge
      ? formatAskDependencyTaskBriefNudge(intent)
      : "";
    return [catalogBlock, intentBlock, briefNudge].filter(Boolean).join("\n\n");
  }

  /**
   * Inventory → structured reverse-engineer → validate → optional repair → write BP + ROADMAP.
   */
  async reverseEngineerBlueprint(input: {
    project: Project;
    reason: "open" | "reinit" | "validate_stale";
    operatorNotes?: string;
    forceRefresh?: boolean;
  }): Promise<{ doc: string; repaired: boolean; validationIssues: string[] }> {
    return reverseEngineerBlueprint(this, input);
  }

  /**
   * First-access / open_project: greenfield (empty), reverse-engineer, or validate.
   */
  async openProject(input: {
    project: Project;
    forceRefresh?: boolean;
    intent?: string;
  }): Promise<OpenProjectResult> {
    return openProject(this, input);
  }

  /**
   * Force reverse-engineer BLUEPRINT.md from source and reset planning to phase zero
   * (archive prior blueprint/phases/runs; next change will be 01-…).
   */
  async reinitProject(input: {
    project: Project;
    notes?: string;
  }): Promise<
    OpenProjectResult & {
      reset: ReturnType<typeof resetProjectToPhaseZero>;
    }
  > {
    return reinitProject(this, input);
  }

  /**
   * One turn of a project-scoped ask conversation (exploratory chat).
   * Does not create a phase — use promote_ask / start_research for that.
   * Streams tool progress via onProgress when provided.
   *
   * Investigate engine is project `askInvestigateTool` (auto|mastra|pi),
   * overridden by this turn's `investigateTool` or LLM engine intent
   * (thorough vs quick — classified, never keyword-matched). When nothing
   * picks an engine the fast mastra path runs; there is no regex fallback.
   * A no-tools judge pass always refines the findings.
   */
  async askTurn(input: AskTurnInput): Promise<{ reply: string }> {
    return askTurn(this, input);
  }

  async classifyAskInvestigateIntent(
    message: string,
  ): Promise<"auto" | "mastra" | "pi"> {
    return classifyAskInvestigateIntent(this, message);
  }

  async runAskJudge(
    input: AskTurnInput,
    findings: string,
    dirtyWarning: string | null,
  ): Promise<{ reply: string }> {
    return runAskJudge(this, input, findings, dirtyWarning);
  }

  async runPlanInvestigateAndJudge(input: {
    project: Project;
    loopId: string;
    message: string;
    investigateTool?: "auto" | "mastra" | "pi";
    engineIntent?: "auto" | "mastra" | "pi";
    listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
    dataDir?: string;
    onProgress?: LiveProgressCallback;
    abortSignal?: AbortSignal;
  }): Promise<string> {
    return runPlanInvestigateAndJudge(this, input);
  }

  async runDevelopJudge(input: {
    project: Project;
    run: Run;
    phase: Phase;
    phaseDoc: string;
    iteration: number;
    codingOutput: string;
    changedFiles: string[];
    abortSignal?: AbortSignal;
  }): Promise<DevelopJudgeVerdict | null> {
    return runDevelopJudge(this, input);
  }

  /**
   * Pre-merge judge pass over the worktree change set when checks pass —
   * runs BEFORE merge so off-track deliveries never land on main.
   * The build loop's counterpart of the Ask judge's operator-facing reply.
   * Returns null on judge failure (checks remain the hard gate).
   */
  async runDevelopCompletionJudge(input: {
    project: Project;
    run: Run;
    phase: Phase;
    phaseDoc: string;
    changedFiles: string[];
    checksSummary: string;
    abortSignal?: AbortSignal;
  }): Promise<DevelopJudgeVerdict | null> {
    return runDevelopCompletionJudge(this, input);
  }

  async runPiAskInvestigate(input: AskTurnInput): Promise<{
    findings: string;
    dirtyWarning: string | null;
  }> {
    return runPiAskInvestigate(this, input);
  }

  async runMastraAskPresenceTurn(
    input: AskTurnInput,
    historyBlock: string,
    depPack: string,
  ): Promise<{ reply: string }> {
    return runMastraAskPresenceTurn(this, input, historyBlock, depPack);
  }

  /**
   * Generate or revise a self-contained design-loop mock HTML (no product writes).
   */
  async designLoopGenerate(input: DesignLoopGenerateInput): Promise<{
    html: string;
    notes: string;
    usedScaffold: boolean;
    /** Operator-facing chat reply (not the HTML dump). */
    reply: string;
    /** True for review-only turns — caller must NOT write a new version. */
    noChange?: boolean;
  }> {
    return designLoopGenerate(this, input);
  }

  /**
   * Generate or revise a plan-loop PLAN.md (no product / phase writes).
   */
  async marketingLoopGenerate(input: MarketingLoopGenerateInput) {
    return marketingLoopGenerate(this, input);
  }

  async planLoopGenerate(input: PlanLoopGenerateInput): Promise<{
    plan: string;
    notes: string;
    usedScaffold: boolean;
    reply: string;
  }> {
    return planLoopGenerate(this, input);
  }

  /**
   * Run up to ASK_SUB_RESEARCH_MAX_TOPICS ephemeral investigations in parallel.
   * Findings are returned for the caller to append to the ask transcript.
   * Does not create phases or write RESEARCH.md.
   */
  async askSubResearch(input: AskSubResearchInput): Promise<{
    findings: Array<{ topic: string; content: string }>;
  }> {
    return askSubResearch(this, input);
  }

  /**
   * One turn of agent chat (inspect/verify with run_command). Not development.
   */
  async agentTurn(input: AgentTurnInput): Promise<{ reply: string }> {
    return agentTurn(this, input);
  }

  /**
   * Research quality judge + optional research-agent leg retries.
   * Returns false when research is still inadequate after bounded retries.
   */
  async ensureResearchQualityGate(input: {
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
  }): Promise<{
    ok: boolean;
    judgeInfraFailed?: boolean;
    budgetExhausted?: boolean;
    gaps?: string[];
    /** Final rejection was contested away by arbitration (pass with note). */
    contested?: string[];
  }> {
    return ensureResearchQualityGate(this, input);
  }

  /** Re-run research leg during planning self-heal (after intent/phase fault). */
  async rerunResearchLegForSelfHeal(input: {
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
  }): Promise<boolean> {
    return rerunResearchLegForSelfHeal(this, input);
  }

  /**
   * Outer planning self-heal: draft → intent gates; on fault route back to
   * research and/or draft legs (bounded).
   */
  async runPlanningSelfHealLoop(input: {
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
  }): Promise<RunStage> {
    return runPlanningSelfHealLoop(this, input);
  }

  async startResearch(input: StartResearchInput): Promise<RunStage> {
    return startResearch(this, input);
  }

  async draftPhase(input: {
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
  }): Promise<RunStage> {
    return draftPhase(this, input);
  }

  async submitReview(input: ReviewInput): Promise<SubmitReviewResult> {
    return submitReview(this, input);
  }

  /**
   * Drop mustNot / out-of-scope lines that forbid a route or file the project
   * already serves. Classification is LLM; applying the drop is exact-string.
   * A judge error fails closed.
   */
  async dropContradictedMustNots(input: {
    project: Project;
    phase: Phase;
    run: Run;
  }): Promise<{ phaseDoc: string; failed?: string }> {
    return dropContradictedMustNots(this, input);
  }

  async validatePlanningArtifactsForReview(input: {
    project: Project;
    phase: Phase;
    run: Run;
    research: string;
    intent: ChangeIntent;
  }): Promise<{ ok: boolean; issues: string[] }> {
    return validatePlanningArtifactsForReview(this, input);
  }

  async repairPhaseDocForPlanning(input: {
    project: Project;
    phase: Phase;
    run: Run;
    research: string;
    intentBlock: string;
    issues: string[];
    alignIssues?: string[];
    intentIssues?: string[];
    sessionSuffix: string;
    preamble?: string;
  }): Promise<{ ok: boolean; doc: string; issues: string[] }> {
    return repairPhaseDocForPlanning(this, input);
  }

  /** Same validation + repair path as draft finalize; never leave invalid PHASE on disk. */
  async settlePlanningArtifactsOnDisk(input: {
    project: Project;
    phase: Phase;
    run: Run;
    research: string;
    intent: ChangeIntent;
    intentBlock: string;
    snapshot: PlanningSnapshot;
  }): Promise<{
    ok: boolean;
    issues: string[];
    restored: boolean;
    repaired: boolean;
  }> {
    return settlePlanningArtifactsOnDisk(this, input);
  }

  async finalizeReviewRevision(
    project: Project,
    phase: Phase,
    run: Run,
    opts: {
      targets: RevisionTarget;
      feedback: string;
      planningSnapshot: PlanningSnapshot;
      research: RevisionArtifactOutcome;
      phase: RevisionArtifactOutcome;
      intent: RevisionArtifactOutcome;
    },
  ): Promise<SubmitReviewResult> {
    return finalizeReviewRevision(this, project, phase, run, opts);
  }

  /** Classify which artifact(s) review feedback should revise. LLM on the
   * classification role; falls back to "both" (safe) when unbound. */
  async classifyRevisionTargets(
    feedback: string,
    research: string,
    phaseDoc: string,
  ): Promise<{ targets: "research" | "phase" | "both"; intent: boolean }> {
    return classifyRevisionTargets(this, feedback, research, phaseDoc);
  }

  /** Bind the doc-revision judge; prefers judge role, falls back to classification. */
  bindDocRevisionJudge() {
    return bindDocRevisionJudge(this);
  }

  /**
   * verifyDocRevisionApplied + logging when the judge itself was unavailable
   * (the verdict then falls back to byte-identity instead of killing the run).
   */
  async verifyRevisionWithLog(input: {
    project: Project;
    run: Run;
    before: string;
    after: string;
    feedback: string;
    judge?: Parameters<typeof verifyDocRevisionApplied>[0]["judge"];
  }) {
    return verifyRevisionWithLog(this, input);
  }

  /** Surgical edit of RESEARCH.md from review feedback (research agent, not review agent). */
  async reviseResearchDoc(input: {
    project: Project;
    phase: Phase;
    run: Run;
    feedback: string;
    research: string;
    intentBlock: string;
  }): Promise<{ doc: string; harvested: boolean }> {
    return reviseResearchDoc(this, input);
  }

  /** Surgical edit of PHASE.md from review feedback (review agent). */
  async revisePhaseDoc(input: {
    project: Project;
    phase: Phase;
    run: Run;
    feedback: string;
    research: string;
    intentBlock: string;
    designRoutingNote: string;
  }): Promise<{ doc: string; harvested: boolean }> {
    return revisePhaseDoc(this, input);
  }

  /** Surgical edit of INTENT.json from review feedback (review agent). */
  async reviseIntentDoc(input: {
    project: Project;
    phase: Phase;
    run: Run;
    feedback: string;
    intent: ChangeIntent;
  }): Promise<{ intent: ChangeIntent; harvested: boolean }> {
    return reviseIntentDoc(this, input);
  }

  async startDesign(input: {
    project: Project;
    phase: Phase;
    run: Run;
    signal?: AbortSignal;
    /** When true, re-run design even if DESIGN_COMPLETE + UI-SPEC already exist. */
    force?: boolean;
  }): Promise<{ stage: RunStage; worktreePath?: string; worktreeBranch?: string }> {
    return startDesign(this, input);
  }

  async startDevelopment(input: {
    project: Project;
    phase: Phase;
    run: Run;
    signal?: AbortSignal;
    /** When true, run design first if the phase needs it and design is incomplete. */
    autoDesign?: boolean;
    listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
  }): Promise<{ stage: RunStage; worktreePath?: string; worktreeBranch?: string }> {
    return startDevelopment(this, input);
  }

  /**
   * Retry the failing planning leg(s) for a solid-RESEARCH phase. When the
   * persisted diagnosis carries open research-attributed gaps, a draft-only
   * retry cannot converge (the judge re-raises the research gap against an
   * unchanged RESEARCH.md — the phase-30 identical-failure loop), so the
   * retry resumes the planning self-heal loop: research leg first, bounded by
   * the research-rerun budget, then draft. With no open research gaps it
   * re-runs the draft only.
   */
  async retryDraft(input: {
    project: Project;
    phase: Phase;
    run: Run;
    onStage?: (stage: RunStage) => void;
    listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
  }): Promise<RunStage> {
    return retryDraft(this, input);
  }

  /**
   * Re-run the full success-check suite in the phase worktree (no coding, no merge).
   * Persists verify-steps.json + diagnosis on failure; clears diagnosis on success.
   */
  async retryVerify(input: {
    project: Project;
    phase: Phase;
    run: Run;
    signal?: AbortSignal;
  }): Promise<{
    stage: RunStage;
    ok: boolean;
    firstFailure?: {
      id?: string;
      name: string;
      command?: string;
      exitCode: number;
    };
    stepsSummary: string;
    worktreePath?: string;
    worktreeBranch?: string;
  }> {
    return retryVerify(this, input);
  }

  /**
   * Re-run post-merge success checks on the project root (no coding, no merge).
   * For runs that merged but failed root verify after auto-merge.
   */
  async retryRootVerify(input: {
    project: Project;
    phase: Phase;
    run: Run;
    signal?: AbortSignal;
  }): Promise<{
    stage: RunStage;
    ok: boolean;
    firstFailure?: {
      id?: string;
      name: string;
      command?: string;
      exitCode: number;
    };
    stepsSummary: string;
    worktreePath?: string;
    worktreeBranch?: string;
  }> {
    return retryRootVerify(this, input);
  }
}

