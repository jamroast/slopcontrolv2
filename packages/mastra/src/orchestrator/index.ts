import { randomUUID } from "node:crypto";
import { exec, spawn } from "node:child_process";
import { promisify } from "node:util";
import type { Agent } from "@mastra/core/agent";
import type { Memory } from "@mastra/memory";
import {
  appendAppendix,
  appendRunLog,
  applyProposedRoadmap,
  archiveBlueprint,
  blueprintContractPromptBlock,
  bootstrapFromResearch,
  buildProjectInventory,
  synthesizeBlueprintFromInventory,
  applyWorktreeGreenPostMergeContext,
  buildFailureDiagnosis,
  buildFailureDiagnosisAsync,
  type BuildFailureDiagnosisInput,
  type ClassifyVerifyFailureFn,
  type FailureDiagnosis,
  buildDevelopmentHandoff,
  writeDevelopmentHandoff,
  readRunHandoff,
  formatDiagnosisCard,
  countErrors,
  type HandoffMergeInfo,
  type HandoffDiagnosisSnippet,
  ensureSlopcontrolDir,
  ensureDesignDir,
  evaluatePlanProgress,
  extractCheckCells,
  fileChangesDeclaresProductCode,
  createDefaultCheckRegistry,
  checkCellLabel,
  extractMarkdownDocument,
  extractSection,
  fingerprintErrors,
  formatPlanProgressAppendix,
  automatedCheckReportedFailure,
  harvestTokensCssFromAgentOutput,
  harvestUiSpecFromAgentOutput,
  isDatabasePhase,
  isDesignComplete,
  isProjectEmpty,
  loadLearningsPromptBlock,
  evaluateApiRoutingCompleteGate,
  listDesignAssetPaths,
  markDesignComplete,
  mergePhaseIntoBlueprint,
  envModelFailureAppendix,
  parseDesignAssetBriefs,
  isDerivativeAssetBrief,
  phaseDocWatchPaths,
  phaseNeedsDesign,
  promoteLearning,
  isMissingNodeBinFailure,
  verifyRecoveryExhausted,
  readAppendix,
  readBlueprint,
  readPhaseDoc,
  readProjectConfig,
  resolveProjectToolchain,
  runToolchainCommand,
  readResearch,
  researchLooksSolid,
  isPlannerRefusalOutput,
  readRoadmap,
  readRunMemory,
  readTokensCss,
  readUiSpec,
  researchDocWatchPaths,
  intentWatchPaths,
  resetProjectToPhaseZero,
  resolvePhaseDocFromAgentTurn,
  resolveResearchFromAgentTurn,
  resolveIntentFromAgentTurn,
  scaffoldResearch,
  scaffoldLlmTestHarness,
  snapshotFileStats,
  phaseDocAlignsWithResearch,
  clearMisalignedPhaseDoc,
  formatChangeIntentPromptBlock,
  type ChangeIntent,
  buildAdjacentPhaseContextPack,
  buildSiblingBrandRefPack,
  descriptionMentionsBrandTheming,
  changeIntentIsBrandTheming,
  changeIntentIsThemeWiringOnly,
  phaseHasUsableLogo,
  readChangeIntent,
  writeChangeIntent,
  collectProjectCapabilities,
  dropMustNotEntries,
  dropMustNotLinesFromPhaseDoc,
  formatProjectCapabilitiesPrompt,
  mustNotCandidatesFromPhaseDoc,
  ensureTestServices,
  phaseDocAlignsWithChangeIntentAsync,
  type IntentAlignmentJudgeFn,
  type IntentAlignmentAsyncResult,
  type PlanningFaultLeg,
  interactionProofKind,
  researchEngagementQualityAsync,
  type ResearchEngagementJudgeFn,
  formatAntiAuditThemeDeliveryNote,
  phaseDocRejectsMissingThemeAudit,
  clipBlueprintForPrompt,
  clipBlueprintForAskAlign,
  isUxPlacementKnowledge,
  upsertRoadmapEntry,
  validateBlueprintDocument,
  validatePhaseDocForDev,
  validateRuntimeClaimProofs,
  validateRuntimeClaimProofsAsync,
  type ClaimProofJudgeFn,
  verifyDatabaseArtifacts,
  verifyOllamaCloudChatAccess,
  verifyOllamaCloudModelIds,
  resolveLlmTestEnvWithProbe,
  mergeEnvOverlay,
  resolveProjectEnv,
  writeResolvedEnvToWorktree,
  writeDiagnosis,
  writeDiagnosisWithLedger,
  resetPhaseResearchReruns,
  recordPhasePlanningAttempt,
  resetPhasePlanningBudget,
  sha256Hex,
  type PersistedDiagnosis,
  type PlanningGapContradiction,
  type PlanningDeadlockReason,
  buildPlanningFailureDiagnosis,
  buildPlanningRevisionFailureDiagnosis,
  buildPlanningGateBlockedDiagnosis,
  buildReviewApprovalFailureDiagnosis,
  buildRevisionArtifactOutcome,
  buildPhaseDocRepairPrompt,
  type PlanningSnapshot,
  restorePhaseDocSnapshot,
  restoreResearchSnapshot,
  writeRevisionOutcome,
  summarizeRevisionOutcome,
  type RevisionOutcome,
  type RevisionTarget,
  type RevisionArtifactOutcome,
  readDiagnosis,
  readLatestDiagnosisForPhase,
  selectDraftRetryIssueSet,
  mergePlanningIssueLedger,
  normalizeGap,
  draftIssuesFingerprint,
  applyGapIdentityMatches,
  semanticGapSetFingerprint,
  mergePlanningContradictions,
  decidePlanningDeadlock,
  clearPhaseDiagnosis,
  clearRunDiagnosis,
  deleteRunDiagnosis,
  writeBlueprint,
  writeCheckReport,
  writeVerifyStepsReport,
  readVerifyStepsReport,
  tearDownComposeInDir,
  tearDownAllProjectWorktreeCompose,
  freePublishedHostPorts,
  applyWorktreeComposeIsolation,
  snapshotCanonicalRuntimeEnv,
  restoreCanonicalRuntimeEnv,
  loadCanonicalRuntimeEnv,
  applyHostVerifyEnvOverlay,
  stopComposeContainersUnderWorktrees,
  scrubIsolationKeysFromProcessEnv,
  scrubIsolationKeysFromEnvRecord,
  writePhaseDoc,
  writePhaseStatus,
  writeResearch,
  resolveTerminalPhaseStatus,
  writeRoadmap,
  writeRunMemory,
  writeTokensCss,
  writeUiSpec,
  runVerifyPreflight,
  promotePhaseDocFromWorktree,
  designMockHtmlIsComplete,
  extractHtmlDocument,
  scaffoldDesignLoopMock,
  readPhaseDesignAcceptance,
  formatAcceptancePromptBlock,
  formatDesignLoopReviseBlock,
  formatPhaseBoundMockPromptBlock,
  formatDesignPackPromptBlock,
  formatDesignLoopSelectionsPromptBlock,
  maybeAutoPinFromOperatorMessage,
  maybeAutoPinDominantLogoFromMock,
  refreshDesignLoopConcepts,
  readPhaseDesignPack,
  readDesignPackComponentStyles,
  collectImplementationStyleEvidence,
  componentStyleClassNames,
  resolveDesignLoopGenerateFallback,
  detectMockDrift,
  hardMockDriftIssues,
  softMockDriftIssues,
  composeDesignLoopVersionNotes,
  patchMockForAssetContinue,
  getDesignLoopSelections,
  readDesignLoopMeta,
  buildLiveSiteInventory,
  writeLiveSiteInventory,
  formatLiveSiteInventoryPromptBlock,
  patchMockNavFromInventory,
  CONTINUE_INTENT_DEFAULT,
  fallbackContinueIntentFromText,
  continueIntentAllowsLogoSwap,
  formatContinueIntentPromptBlock,
  readSharedDesignImport,
  formatSharedDesignPromptBlock,
  detectShareSourceFromText,
  resolveDesignShareSource,
  resolveShareSourceFromRegistryPackage,
  readShareableDesign,
  importDesignShareIntoLoop,
  pickProjectPriorDesign,
  importProjectPriorDesignIntoLoop,
  pickProjectBrandAssets,
  importProjectBrandAssetsIntoLoop,
  collectMarketingDesignBasis,
  formatMarketingDesignBasisBlock,
  seedMarketingDesignLoop,
  readProjectBrandAssetsImport,
  formatBrandAssetsPromptBlock,
  readProjectPriorDesignImport,
  formatProjectPriorDesignPromptBlock,
  extractSiblingProjectPaths,
  unpinDesignLoopSelection,
  pinDesignLoopLogoAsset,
  dominantMockLogoAsset,
  readDesignLoopElements,
  formatDesignElementsPromptBlock,
  resolveDesignElement,
  importDesignElementIntoLoop,
  unpinDesignElementsFromLoop,
  applyPinnedDesignElementsToMock,
  stripExtraThemeTogglesOutsideMenubar,
  extractElementBodyHtml,
  getDesignLoopScope,
  applyContinueIntentToScope,
  defaultProductScope,
  formatConceptualModelPromptBlock,
  extractThemeContractFromHtml,
  packHasThemeModes,
  withUpdatedScope,
  writeDesignLoopMeta,
  readDesignLoopMockHtml,
  readPlanLoopMeta,
  writePlanLoopMeta,
  defaultPlanScope,
  formatPlanLoopReviseBlock,
  formatPlanAcceptancePromptBlock,
  readPlanLoopAcceptance,
  clearPlanLoopAcceptanceLocks,
  extractPlanDocument,
  validatePlanDocument,
  mergePlanDocumentSections,
  planDocumentWorthMerging,
  planDocumentSuspiciousShrink,
  resolvePlanLoopGenerateFallback,
  scaffoldPlanDocument,
  failurePlanDocument,
  PLAN_CONTINUE_INTENT_DEFAULT,
  PLAN_CONTINUE_INTENT_FALLBACK,
  applyPlanContinueScope,
  normalizePlanContinueIntentStructured,
  formatPlanContinueIntentPromptBlock,
  buildSiblingInvestigationPack,
  briefWantsSiblingInvestigation,
  formatPhaseBoundPlanPromptBlock,
  readPhasePlanPack,
  buildCrossProjectCatalog,
  listElementsToAutoImport,
  formatCrossProjectCatalogPromptBlock,
  formatDependencyIntentPromptBlock,
  formatAskDependencyTaskBriefNudge,
  type ContinueIntent,
  type PlanContinueIntent,
  type DependencyIntent,
  reconcileChangeIntentFromResearch,
  verifyDocRevisionApplied,
  developPhaseChecksSelfHealEligible,
  MAX_DEVELOP_PHASE_CHECKS_SELF_HEAL,
  SLOPCONTROL_TEST_SERVICES_READY_ENV,
  SLOPCONTROL_TEST_SERVICES_ENV,
  formatCheckTargetsPromptBlock,
  verifyCheckTargets,
  formatGrepTokenMismatchesBlock,
  formatResearchMandatedTokensBlock,
  formatVerifiedGrepTokensBlock,
  verifyGrepTokens,
  findComposeFile,
  renderAutomatedChecksRules,
  readProjectConventionsPromptBlock,
} from "@slopcontrol/artifacts";
import { attemptDevelopPhaseChecksSelfHeal } from "./develop-phase-self-heal.js";
import {
  ensureGitInitialized,
  ensureSlopcontrolGitignore,
  ensurePhaseWorktree,
  getCodingTool,
  getCodingToolForProject,
  getDesignTool,
  formatInvestigateDirtyTree,
  isLogoAssetBrief,
  isStallAbortReason,
  isCodingSessionTurnFault,
  isSessionExpirySignal,
  listWorktreeChangedFiles,
  mergePhaseWorktree,
  removePhaseWorktree,
  shouldBlockOnStallStrikes,
  shouldRecreateCodingSession,
  isProductiveTurnTimeout,
  syncLocalFilesFromWorktree,
  syncLocalFilesToWorktree,
  syncPhaseArtifactsToWorktree,
  syncIgnoredArtifactsFromWorktree,
  deriveIconPackFromAsset,
  deriveFaviconPackFromAsset,
  assertBytesMatchExtension,
  worktreeAssetTarget,
  makeTransparentDesignAsset,
  vectorizeDesignAsset,
  vectorizeErrorCode,
  circularMaskDesignAsset,
  CodingSessionAckError,
} from "@slopcontrol/coding-tools";
import {
  chatWithImages,
  classifyContinueIntentViaLlm,
  classifyPlanContinueIntentViaLlm,
  classifyPlanStartIntentViaLlm,
  PLAN_START_INTENT_DEFAULT,
  type PlanStartIntent,
  classifyDependencyIntentViaLlm,
  classifyIntentResearchConflict,
  classifyElementHonorViaLlm,
  judgeImplementationHonorViaLlm,
  classifyVerifyFailureViaLlm,
  classifyHostVerifyEnvViaLlm,
  classifyRevisionTargetsViaLlm,
  classifyCapabilityContradictionsViaLlm,
  judgeDocRevisionViaLlm,
  classifyAskInvestigateEngineViaLlm,
  judgeClaimProofViaLlm,
  judgeIntentAlignmentViaLlm,
  judgeResearchEngagementViaLlm,
  judgeResearchQualityViaLlm,
  judgePhaseDocQualityViaLlm,
  matchPlanningGapsViaLlm,
  arbitratePlanningGapsViaLlm,
  judgeMarketingQualityViaLlm,
  classifyMarketingStartIntentViaLlm,
  classifyMarketingContinueIntentViaLlm,
  MARKETING_START_INTENT_DEFAULT,
  MARKETING_CONTINUE_INTENT_FALLBACK,
  type PhaseDocQualityVerdict,
  type ResearchQualityVerdict,
  judgeNarrationOnlyViaLlm,
  buildElementHonorSnippets,
  tryMenubarEmbedSimilarity,
  type LlmRegistry,
type MastraModelConfig,
} from "@slopcontrol/llm";
import {
  ensureChangeIntentAsync,
  previewChangeIntentAsync,
} from "./change-intent-async.js";
import { runMarketingLoopGenerate } from "./marketing-generate.js";
import {
  formatJudgeFeedbackBlock,
  isPlanningJudgeInfraIssue,
  PlanningJudgeInfraError,
  MAX_PLANNING_JUDGE_RETRIES,
  mergeFaultLegs,
  phaseQualityRetryPrompt,
  planningAgentRunOpts,
  researchQualityRetryPrompt,
  callPlanningJudgeWithInfraRetry,
  planningJudgeErrorDetail,
  faultLegFromPhaseQualityVerdict,
  shouldContinuePlanningSelfHeal,
  planningGateIssueFingerprint,
  formatPriorDraftFeedbackBlock,
  bindingCorrectionsInstruction,
  formatCorrectedFactsBlock,
  correctedFactsFromDiagnosis,
  mergeCorrectedFacts,
  nextSelfHealDraftIssues,
  priorDraftJudgeIssuesFromDiagnosis,
  seedPriorQualityGaps,
  shouldReclassifyIntentForPlanningSelfHeal,
  brokenOutputReason,
  runBoundedCriticLoop,
  resolvePlanningBudget,
  planningBudgetExhaustedDetail,
  faultSectionsFromVerdict,
  splicePhaseDocSections,
  phaseQualitySectionRepairPrompt,
  type CriticLoopReconcileResult,
  type CorrectedFact,
  type PlanningBudget,
} from "./planning-pipeline.js";
import {
  clipDraftResearch,
  clipPromptSection,
  clipSharedDoc,
  JUDGE_DOC_EXCERPT_MAX_CHARS,
} from "./prompt-clip.js";
import {
  classifyDerivativeOp,
  resolveVisionImagePaths,
} from "./design-assets.js";
import {
  ASK_SYNTHESIS_PROMPT_PREFIX,
  askProgressFromStreamChunk,
  clipAskProgress,
  decideNarrationSynthesis,
  LiveTurnInterruptedError,
  type AskProgressCallback,
  type LiveProgressCallback,
  type NarrationJudgeFn,
} from "./ask-stream.js";
import {
  buildAskAlignJudgePrompt,
  buildPlanInvestigateJudgePrompt,
  buildDevelopCompletionJudgePrompt,
  buildDevelopJudgePrompt,
  buildJudgeExtensionPrompt,
  buildJudgeSteeringCard,
  buildPiInvestigatePrompt,
  formatScreenSeed,
  parseAskInvestigateTool,
  parseDevelopJudgeVerdict,
  planningDocsPointerForPresence,
  resolveAskInvestigateEngine,
  seedScreensForAsk,
  shouldExtendDevelopmentForVerdict,
  type DevelopJudgeVerdict,
} from "./ask-investigate.js";
import {
  buildSupervisorEnrichPrompt,
  extractNextActionsSummary,
  isPromptTooLongError,
  priorNextActionsFromMemory,
  resolveAgentMemoryOption,
} from "../supervisor-enrich.js";
import { basename, dirname, extname, join } from "node:path";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  depsInstallCommand,
  needsDepsInstall,
} from "./deps-install.js";
import { attemptVerifyRecovery } from "./verify-recovery.js";
import {
  runDevelopProductFailureInvestigation,
  shouldRunDevelopProductInvestigation,
} from "./develop-failure-investigate.js";
import {
  appendDiagnosisToMemory,
  recallDiagnosisHistory,
} from "./diagnosis-memory.js";
import {
  appendProjectKnowledge,
  recallProjectKnowledge,
} from "./project-knowledge.js";
import { buildDevelopCodingRetryPrompt } from "./coding-retry-prompt.js";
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
  COMPLETION_TOKENS,
  formatDurationMs,
  log as slog,
  safeJsonForLog,
  type BlueprintStatus,
  type Phase,
  type Project,
  type ProjectConfig,
  type ProjectOpenMode,
  type Run,
  type RunStage,
} from "@slopcontrol/types";

const execAsync = promisify(exec);

const MAX_NO_PROGRESS = Number(process.env.SLOPCONTROL_MAX_NO_PROGRESS ?? 8);
const MAX_ITERATIONS = 50;
/** Default OpenCode coding turn wall-clock (overridable via config / env). */
const DEFAULT_CODING_TURN_MS = 600_000;

function resolveCodingTurnTimeoutMs(config: {
  codingTurnTimeoutMs?: number;
}): number {
  if (
    typeof config.codingTurnTimeoutMs === "number" &&
    Number.isFinite(config.codingTurnTimeoutMs) &&
    config.codingTurnTimeoutMs > 0
  ) {
    return Math.floor(config.codingTurnTimeoutMs);
  }
  const fromEnv = Number(process.env.SLOPCONTROL_CODING_TURN_MS);
  if (Number.isFinite(fromEnv) && fromEnv > 0) {
    return Math.floor(fromEnv);
  }
  return DEFAULT_CODING_TURN_MS;
}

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

export type ComponentLibraryPublishOutcome = {
  ok: boolean;
  summary: string;
};

/** Map the server's publish report to a run-log outcome (pure, testable). */
export function summarizeLibraryPublishResponse(
  httpStatus: number,
  body: {
    name?: string;
    version?: string;
    propagation?: Array<{ ok: boolean }>;
    error?: string;
  },
): ComponentLibraryPublishOutcome {
  if (httpStatus < 200 || httpStatus >= 300) {
    return { ok: false, summary: body.error ?? `HTTP ${httpStatus}` };
  }
  const consumers = body.propagation ?? [];
  const failed = consumers.filter((c) => !c.ok).length;
  const consumerPart = consumers.length
    ? `; ${consumers.length - failed}/${consumers.length} consumers updated`
    : "; no registered consumers";
  return {
    ok: true,
    summary: `${body.name}@${body.version} published${consumerPart}`,
  };
}

/**
 * Advisory diagnosis written when the post-completion auto-publish fails.
 * The phase is already complete — this exists so the failure is visible via
 * get_run / operator suggestions instead of only the run log. Pure/testable.
 */
export function buildLibraryPublishFailureDiagnosis(opts: {
  summary: string;
  phaseId: string;
  runId: string;
}): PersistedDiagnosis {
  return {
    audience: "operator",
    operatorActions: [
      `Component library auto-publish failed: ${opts.summary.slice(0, 300)}`,
      "Re-run via MCP design_library_publish (or POST /projects/:id/design-library/publish) — the registry freshness check will flag this library until then.",
    ],
    class: "process",
    confidence: "high",
    title: "Component library publish failed (phase complete)",
    rootCause: opts.summary.slice(0, 1_000),
    evidence: "Auto-publish hook after phase completion.",
    nextActions:
      "Re-run design_library_publish; the phase itself completed successfully.",
    fingerprint: "component-library-publish-failed",
    codingAgentShouldFix: false,
    phaseId: opts.phaseId,
    runId: opts.runId,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * True when a phase's changed files include env templates — the signal to
 * re-run the project-native env sync so gitignored runtime env files pick
 * up new template keys.
 */
export function phaseTouchedEnvTemplates(changedFiles: string[]): boolean {
  return changedFiles.some((f) => {
    const base = f.replace(/\\/g, "/").split("/").pop() ?? "";
    return (
      base === ".env.example" ||
      base === ".env.docker.example" ||
      base === ".env.test.example"
    );
  });
}

/**
 * Advisory diagnosis when the project-native env sync fails post-merge.
 * The phase is complete — this surfaces the drift so the operator can
 * re-run via POST /projects/:id/env/sync (or MCP project_env_sync).
 */
export function buildEnvSyncFailureDiagnosis(opts: {
  summary: string;
  phaseId: string;
  runId: string;
}): PersistedDiagnosis {
  return {
    audience: "operator",
    operatorActions: [
      `Project env sync failed: ${opts.summary.slice(0, 300)}`,
      "Re-run via MCP project_env_sync (or POST /projects/:id/env/sync) — runtime env files may be missing template keys until then.",
    ],
    class: "process",
    confidence: "high",
    title: "Project env sync failed (phase complete)",
    rootCause: opts.summary.slice(0, 1_000),
    evidence: "Post-merge env sync after env-template change.",
    nextActions:
      "Re-run project_env_sync; the phase itself completed successfully.",
    fingerprint: "project-env-sync-failed",
    codingAgentShouldFix: false,
    phaseId: opts.phaseId,
    runId: opts.runId,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Default auto-publish: server REST endpoint (orchestrator → server over
 * HTTP keeps packages/mastra decoupled from apps/server).
 */
export async function defaultPublishComponentLibrary(opts: {
  projectId: string;
  projectRoot: string;
}): Promise<ComponentLibraryPublishOutcome> {
  const base = `http://127.0.0.1:${process.env.SLOPCONTROL_PORT ?? 3020}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10 * 60_000);
  try {
    const res = await fetch(
      `${base}/projects/${encodeURIComponent(opts.projectId)}/design-library/publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: controller.signal,
      },
    );
    const body = (await res.json().catch(() => ({}))) as {
      name?: string;
      version?: string;
      propagation?: Array<{ ok: boolean }>;
      error?: string;
    };
    return summarizeLibraryPublishResponse(res.status, body);
  } finally {
    clearTimeout(timer);
  }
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

export interface OpenProjectResult {
  blueprintStatus: BlueprintStatus;
  mode: ProjectOpenMode;
  archivePath?: string | null;
  blueprintPreview: string;
  roadmapPreview: string;
  message?: string;
  suggestedNextChange?: string;
  durationMs?: number;
  duration?: string;
}

function emptyOpenResult(
  status: BlueprintStatus,
  mode: ProjectOpenMode,
  message?: string,
): OpenProjectResult {
  return {
    blueprintStatus: status,
    mode,
    archivePath: null,
    blueprintPreview: "",
    roadmapPreview: "",
    message,
  };
}

function log(project: Project, run: Run | null, line: string): void {
  const trimmed = line.trim();
  // Mirror short status lines to stderr; skip dumping full agent markdown.
  if (
    trimmed.startsWith("---") ||
    trimmed.startsWith("===") ||
    trimmed.startsWith("[timing]") ||
    trimmed.startsWith("ERROR:") ||
    trimmed.startsWith("SUCCESS CHECKS") ||
    trimmed.startsWith("Changed files:") ||
    trimmed === COMPLETION_TOKENS.DEV_COMPLETE ||
    trimmed === COMPLETION_TOKENS.DEV_BLOCKED
  ) {
    slog.info("orchestrator", trimmed.slice(0, 500), {
      projectId: project.id,
      runId: run?.id,
    });
  } else if (trimmed.startsWith("[opencode:")) {
    slog.debug("orchestrator", trimmed.slice(0, 240), {
      projectId: project.id,
      runId: run?.id,
    });
  }
  if (!run) return;
  appendRunLog(project.rootPath, run.id, line);
}

/** Write full check output to runs/<id>/checks/ and note the path in the run log. */
function persistCheckOutput(
  project: Project,
  run: Run,
  name: string,
  output: string,
  ok?: boolean,
  checks?: SuccessCheckResult,
): string {
  const path = writeCheckReport(project.rootPath, run.id, name, output);
  log(project, run, `--- Check report written: ${path} ---`);
  if (checks?.steps?.length) {
    const report = writeVerifyStepsReport(project.rootPath, run.id, checks);
    log(
      project,
      run,
      `--- Verify steps written (${report.steps.length} steps, ok=${report.ok})${
        report.firstFailure ? ` firstFailure=${report.firstFailure.id}` : ""
      } ---`,
    );
  }
  slog.info("orchestrator", `check report ${name}`, {
    projectId: project.id,
    runId: run.id,
    path,
    bytes: output.length,
    okHint:
      ok === undefined
        ? /SUCCESS CHECKS FAILED|FAILED:|chat smoke errored|printed FAIL|Merged OK .* but root tests/i.test(
            output,
          )
          ? "failed"
          : "ok"
        : ok
          ? "ok"
          : "failed",
  });
  return path;
}

const REVERSE_ENGINEER_MAX_STEPS = 50;


/** Media tools from structured ContinueIntent (no chat regex). */
function designLoopNeedsMediaTools(intent: ContinueIntent): boolean {
  return (
    intent.inventLogo ||
    intent.wantsAssetEdit ||
    (intent.assetOps?.length ?? 0) > 0 ||
    intent.targets.includes("logo") ||
    intent.scope === "assets_only" ||
    intent.scope === "logo_invent"
  );
}

/** Persist truncated provider/API detail — bare "Bad Request" is not actionable. */
function formatLlmErrorForLog(error: unknown, maxChars = 2_000): string {
  const chunks: string[] = [];
  const push = (label: string, value: unknown) => {
    if (value == null) return;
    const text =
      typeof value === "string"
        ? value
        : (() => {
            try {
              return JSON.stringify(value);
            } catch {
              return String(value);
            }
          })();
    if (!text.trim()) return;
    chunks.push(label ? `${label}=${text.slice(0, maxChars)}` : text.slice(0, maxChars));
  };

  const walk = (err: unknown, depth: number) => {
    if (err == null || depth > 4) return;
    if (typeof err === "string") {
      push("", err);
      return;
    }
    if (err instanceof Error) {
      push("", err.message);
      const any = err as Error & Record<string, unknown>;
      for (const key of [
        "statusCode",
        "status",
        "code",
        "url",
        "responseBody",
        "data",
        "body",
        "response",
      ]) {
        push(key, any[key]);
      }
      if (any.cause != null) walk(any.cause, depth + 1);
      return;
    }
    if (typeof err === "object") {
      push("detail", err);
    }
  };

  walk(error, 0);
  const out = chunks.filter(Boolean).join(" | ");
  return (out || "unknown error").slice(0, maxChars + 400);
}

function isProviderBadRequest(error: unknown): boolean {
  if (error == null) return false;
  const msg = error instanceof Error ? error.message : String(error);
  if (/bad\s*request/i.test(msg)) return true;
  const any = error as { statusCode?: number; status?: number; cause?: unknown };
  if (any.statusCode === 400 || any.status === 400) return true;
  if (any.cause != null) return isProviderBadRequest(any.cause);
  return false;
}

/** True when an LLM/agent error is transient and worth retrying (5xx, 429, network). */
function isTransientLlmError(error: unknown): boolean {
  if (error == null) return false;
  const any = error as { statusCode?: number; status?: number; cause?: unknown };
  const code = any.statusCode ?? any.status;
  if (code === 408 || code === 429 || (code != null && code >= 500)) {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (
    /internal server error|service unavailable|bad gateway|gateway timeout|rate limit|too many requests|ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|getaddrinfo|network error|socket hang up|fetch failed|connect timeout|UND_ERR_CONNECT_TIMEOUT|connection reset/i.test(
      msg,
    )
  ) {
    return true;
  }
  if (any.cause != null) return isTransientLlmError(any.cause);
  return false;
}

/** Finish reason from a Mastra generate result (top level or last step). */
export function agentFinishReason(result: unknown): string {
  const r = result as {
    finishReason?: unknown;
    steps?: Array<{ finishReason?: unknown }>;
  };
  if (typeof r.finishReason === "string") return r.finishReason;
  const steps = Array.isArray(r.steps) ? r.steps : [];
  const last = steps.length > 0 ? steps[steps.length - 1] : undefined;
  return typeof last?.finishReason === "string" ? last.finishReason : "";
}

/** Agent's configured completion budget (Mastra model defaultParams). */
function agentBaseMaxTokens(agent: Agent): number {
  const model = (
    agent as { model?: { defaultParams?: { maxTokens?: number } } }
  ).model;
  return model?.defaultParams?.maxTokens ?? 8_192;
}

const AGENT_TRUNCATION_MAX_TOKENS = 32_768;

export async function runAgent(
  agent: Agent,
  prompt: string,
  resourceId: string,
  threadId: string,
  opts?: {
    maxSteps?: number;
    timeoutMs?: number;
    /** Pass false to skip Mastra thread replay (supervisor enrich). */
    memory?: false | { resource: string; thread: string };
    /** Override the agent's model for this turn (fallback-model retry). */
    model?: MastraModelConfig;
    /** Retry once on finishReason=length with a larger token budget (default true). */
    truncationRetry?: boolean;
  },
): Promise<string> {
  const name =
    (agent as { name?: string }).name ??
    (agent as { id?: string }).id ??
    "agent";
  const maxSteps = opts?.maxSteps ?? 30;
  const timeoutMs = opts?.timeoutMs;
  const modelOverride = opts?.model;
  const memoryOpt = resolveAgentMemoryOption(
    resourceId,
    threadId,
    opts?.memory,
  );
  const started = Date.now();
  slog.info("agent", `start ${name}`, {
    resourceId,
    threadId,
    promptChars: prompt.length,
    maxSteps,
    timeoutMs,
    memory: memoryOpt ? "thread" : "none",
    modelOverride: modelOverride ? modelOverride.id : undefined,
  });

  // Timeouts abort the request (Mastra/AI SDK retries are native now) instead
  // of racing a timer and leaving the generation running.
  const controller = new AbortController();
  let timedOut = false;
  const timer =
    timeoutMs && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;

  const generate = (maxOutputTokens?: number) =>
    agent.generate(prompt, {
      maxSteps,
      ...(memoryOpt ? { memory: memoryOpt } : {}),
      ...(modelOverride ? { model: modelOverride } : {}),
      abortSignal: controller.signal,
      ...(maxOutputTokens ? { modelSettings: { maxOutputTokens } } : {}),
    });

  try {
    let result = await generate();
    if (
      agentFinishReason(result) === "length" &&
      opts?.truncationRetry !== false
    ) {
      const base = agentBaseMaxTokens(agent);
      const bumped = Math.min(
        AGENT_TRUNCATION_MAX_TOKENS,
        Math.max(base * 2, base + 2_048),
      );
      slog.warn(
        "agent",
        `truncated (finishReason=length); retrying ${name} with maxOutputTokens=${bumped}`,
        { resourceId, threadId, base },
      );
      result = await generate(bumped);
      if (agentFinishReason(result) === "length") {
        throw new Error(
          `agent_truncated: ${name} exceeded its token budget (finishReason=length at maxOutputTokens=${bumped})`,
        );
      }
    }
    const text = (result as { text?: string }).text ?? "";
    slog.info("agent", `done ${name}`, {
      resourceId,
      threadId,
      durationMs: Date.now() - started,
      duration: formatDurationMs(Date.now() - started),
      outputChars: text.length,
    });
    return text;
  } catch (error) {
    const detail = formatLlmErrorForLog(error);
    if (timedOut) {
      const timeoutError = new Error(
        `Agent ${name} timed out after ${timeoutMs}ms`,
        { cause: error },
      );
      slog.error("agent", `failed ${name}`, {
        resourceId,
        threadId,
        durationMs: Date.now() - started,
        error: timeoutError.message,
      });
      throw timeoutError;
    }
    slog.error("agent", `failed ${name}`, {
      resourceId,
      threadId,
      durationMs: Date.now() - started,
      error: detail,
      transient: isTransientLlmError(error) || undefined,
    });
    if (
      /memory|storage|libsql|observational/i.test(detail) &&
      !/requires a threadId|none was found in RequestContext/i.test(detail)
    ) {
      slog.error(
        "agent",
        "Mastra Memory/storage failure — check ~/.slopcontrol/mastra.db is writable and the supervisor LLM endpoint resolves for observationalMemory",
        {
          hint: "GET /health → mastraStorage; configure endpoints.json supervisor role",
        },
      );
    }
    if (/requires a threadId|ObservationalMemory.*threadId/i.test(detail)) {
      slog.error(
        "agent",
        "ObservationalMemory requires threadId — supervisor enrich must use memory:false without OM Memory on the agent",
        {
          hint: "createDevSupervisorAgent must not attach shared Memory with observationalMemory",
        },
      );
    }
    if (error instanceof Error) {
      if (detail !== error.message) {
        throw new Error(detail, { cause: error });
      }
      throw error;
    }
    throw new Error(detail, { cause: error });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Stream an agent live turn with progress + AbortSignal.
 * Optional narration→synthesis for ask-style turns.
 */
/**
 * Placeholder returned by runAgentLiveTurn when a stream succeeds but yields
 * no text. Judges must treat this as "no signal" and fail safe, the same as
 * a thrown turn.
 */
const EMPTY_LIVE_REPLY = "(empty reply)";

export async function runAgentLiveTurn(
  agent: Agent,
  prompt: string,
  resourceId: string,
  threadId: string,
  opts?: {
    maxSteps?: number;
    timeoutMs?: number;
    onProgress?: LiveProgressCallback;
    abortSignal?: AbortSignal;
    /** When true, narration-only + tools → synthesis pass */
    synthesizeIfNarration?: boolean;
    /** LLM judge confirming narration before a synthesis pass is burned. */
    narrationJudgeFn?: NarrationJudgeFn | null;
    statusLabel?: string;
  },
): Promise<{ reply: string; toolCallCount: number; synthesized: boolean }> {
  const name =
    (agent as { name?: string }).name ??
    (agent as { id?: string }).id ??
    "agent";
  const maxSteps = opts?.maxSteps ?? 12;
  const timeoutMs = opts?.timeoutMs ?? resolveAskTurnTimeoutMs();
  const onProgress = opts?.onProgress;
  const callerSignal = opts?.abortSignal;
  const timeoutSignal = AbortSignal.timeout(Math.max(1, timeoutMs));
  const combinedSignal = callerSignal
    ? AbortSignal.any([callerSignal, timeoutSignal])
    : timeoutSignal;
  const timedOut = () =>
    timeoutSignal.aborted && !(callerSignal?.aborted ?? false);
  const abortError = () =>
    timedOut()
      ? new Error(`Agent ${name} timed out after ${timeoutMs}ms`)
      : new LiveTurnInterruptedError("Live turn interrupted", textAccum.trim());
  const memoryOpt = resolveAgentMemoryOption(resourceId, threadId);
  const started = Date.now();
  let toolCallCount = 0;
  let textAccum = "";

  const throwIfAborted = () => {
    if (combinedSignal.aborted) throw abortError();
  };

  const emit = (event: Parameters<NonNullable<LiveProgressCallback>>[0]) => {
    try {
      onProgress?.(event);
    } catch {
      /* ignore listener errors */
    }
  };

  slog.info("agent", `start ${name} (stream)`, {
    resourceId,
    threadId,
    promptChars: prompt.length,
    maxSteps,
    timeoutMs,
  });
  emit({
    type: "status",
    summary: opts?.statusLabel ?? "turn started",
  });

  const runStream = async (): Promise<{ text: string; finishReason: string }> => {
    throwIfAborted();
    const defaultParams = (
      agent as {
        model?: { defaultParams?: MastraModelConfig["defaultParams"] };
      }
    ).model?.defaultParams;
    const modelSettings = defaultParams
      ? {
          ...(defaultParams.maxTokens !== undefined
            ? { maxTokens: defaultParams.maxTokens }
            : {}),
          ...(defaultParams.temperature !== undefined
            ? { temperature: defaultParams.temperature }
            : {}),
          ...(defaultParams.topP !== undefined
            ? { topP: defaultParams.topP }
            : {}),
        }
      : undefined;
    const streamResult = await agent.stream(prompt, {
      maxSteps,
      ...(modelSettings ? { modelSettings } : {}),
      ...(memoryOpt ? { memory: memoryOpt } : {}),
      abortSignal: combinedSignal,
    });
    const fullStream = (
      streamResult as { fullStream?: AsyncIterable<unknown> }
    ).fullStream;
    if (fullStream && typeof fullStream[Symbol.asyncIterator] === "function") {
      for await (const chunk of fullStream) {
        throwIfAborted();
        const events = askProgressFromStreamChunk(chunk);
        for (const ev of events) {
          if (ev.type === "tool_call") toolCallCount += 1;
          if (ev.type === "text") textAccum += ev.text;
          emit(ev);
        }
      }
    }
    throwIfAborted();
    const finalTextRaw = (streamResult as { text?: Promise<string> | string })
      .text;
    const finalText =
      typeof finalTextRaw === "string"
        ? finalTextRaw
        : finalTextRaw &&
            typeof (finalTextRaw as Promise<string>).then === "function"
          ? await finalTextRaw
          : textAccum;
    const finishReasonRaw = (streamResult as {
      finishReason?: string | Promise<string>;
    }).finishReason;
    const finishReason =
      typeof finishReasonRaw === "string"
        ? finishReasonRaw
        : finishReasonRaw &&
            typeof (finishReasonRaw as Promise<string>).then === "function"
          ? await finishReasonRaw
          : "";
    return {
      text: (finalText || textAccum || "").trim(),
      finishReason: finishReason ?? "",
    };
  };

  try {
    throwIfAborted();
    const streamed = await Promise.race([
      runStream(),
      new Promise<never>((_, reject) => {
        const onAbort = () => reject(abortError());
        if (combinedSignal.aborted) onAbort();
        else combinedSignal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
    if (streamed.finishReason === "length") {
      throw new Error(
        `agent_truncated: ${name} exceeded its token budget (streaming finishReason=length)`,
      );
    }

    let out = streamed.text;
    let synthesized = false;
    const narrationDecision = await decideNarrationSynthesis({
      reply: out,
      toolCallCount,
      synthesizeIfNarration: opts?.synthesizeIfNarration,
      judgeFn: opts?.narrationJudgeFn,
    });
    if (narrationDecision.judgeOverrode) {
      slog.info("agent", `${name} narration heuristic overridden by llm judge`, {
        toolCallCount,
        reason: narrationDecision.judgeReason ?? "",
      });
    }
    if (!narrationDecision.heuristicFlagged && narrationDecision.synthesize) {
      slog.info("agent", `${name} narration heuristic miss rescued by llm judge`, {
        toolCallCount,
        reason: narrationDecision.judgeReason ?? "",
      });
    }
    if (narrationDecision.synthesize) {
      throwIfAborted();
      emit({
        type: "status",
        summary: "synthesizing answer from tool findings",
      });
      slog.info("agent", `${name} narration-only; synthesis pass`, {
        toolCallCount,
        outputChars: out.length,
      });
      const synthPrompt = `${ASK_SYNTHESIS_PROMPT_PREFIX}

---
${prompt}

---
Draft / incomplete reply to replace:
${out.slice(0, 2_000) || "(empty)"}`;
      const remainingMs = Math.max(
        30_000,
        timeoutMs - (Date.now() - started),
      );
      const synthMemory = {
        resource: resourceId,
        thread: `${threadId}-synth`,
      };
      const synthSignal = callerSignal
        ? AbortSignal.any([
            callerSignal,
            AbortSignal.timeout(Math.max(1, remainingMs)),
          ])
        : AbortSignal.timeout(Math.max(1, remainingMs));
      const synthGenerate = () =>
        agent.generate(synthPrompt, {
          maxSteps: 1,
          activeTools: [],
          memory: synthMemory,
          abortSignal: synthSignal,
        });
      const synthResult = await Promise.race([
        synthGenerate(),
        new Promise<never>((_, reject) => {
          const onAbort = () => {
            reject(
              callerSignal?.aborted
                ? new LiveTurnInterruptedError("Live turn interrupted", out)
                : new Error(
                    `Agent ${name} synthesis timed out after ${remainingMs}ms`,
                  ),
            );
          };
          if (synthSignal.aborted) onAbort();
          else synthSignal.addEventListener("abort", onAbort, { once: true });
        }),
      ]);
      const synthText = (synthResult as { text?: Promise<string> | string })
        .text;
      out = String(
        typeof synthText === "string"
          ? synthText
          : synthText && typeof synthText.then === "function"
            ? await synthText
            : "",
      ).trim();
      synthesized = true;
      if (out) {
        emit({ type: "text", text: out });
      }
    }

    slog.info("agent", `done ${name} (stream)`, {
      resourceId,
      threadId,
      durationMs: Date.now() - started,
      duration: formatDurationMs(Date.now() - started),
      outputChars: out.length,
      toolCallCount,
      synthesized,
    });
    return {
      reply: out || EMPTY_LIVE_REPLY,
      toolCallCount,
      synthesized,
    };
  } catch (error) {
    if (error instanceof LiveTurnInterruptedError) {
      slog.info("agent", `interrupted ${name}`, {
        resourceId,
        threadId,
        durationMs: Date.now() - started,
        partialChars: error.partialReply.length,
      });
      throw error;
    }
    const detail = formatLlmErrorForLog(error);
    slog.error("agent", `failed ${name} (stream)`, {
      resourceId,
      threadId,
      durationMs: Date.now() - started,
      error: detail,
    });
    if (error instanceof Error) {
      if (detail !== error.message) {
        throw new Error(detail, { cause: error });
      }
      throw error;
    }
    throw new Error(detail, { cause: error });
  }
}

/** @deprecated Prefer runAgentLiveTurn */
async function runAskAgentStream(
  agent: Agent,
  prompt: string,
  resourceId: string,
  threadId: string,
  opts?: {
    maxSteps?: number;
    timeoutMs?: number;
    onProgress?: AskProgressCallback;
    abortSignal?: AbortSignal;
    narrationJudgeFn?: NarrationJudgeFn | null;
  },
): Promise<{ reply: string; toolCallCount: number; synthesized: boolean }> {
  return runAgentLiveTurn(agent, prompt, resourceId, threadId, {
    ...opts,
    synthesizeIfNarration: true,
    statusLabel: "ask started",
  });
}

function writeBlueprintAndRoadmap(projectRoot: string, rawOutput: string): string {
  // Prefer an already-structured document (e.g. inventory synthesis) as-is.
  const trimmed = rawOutput.replace(/\r\n/g, "\n").trim();
  const doc =
    /^#\s+Blueprint\b/im.test(trimmed) && /^##\s+/m.test(trimmed)
      ? trimmed.replace(/^(BLUEPRINT_COMPLETE)\s*$/gm, "").trim()
      : extractMarkdownDocument(rawOutput);
  writeBlueprint(projectRoot, doc);
  // Always extract ## Proposed Roadmap (works even when a ROADMAP stub already exists)
  if (!applyProposedRoadmap(projectRoot, doc)) {
    applyProposedRoadmap(projectRoot, rawOutput);
  }
  if (!readRoadmap(projectRoot).trim()) {
    writeRoadmap(
      projectRoot,
      "# Roadmap\n\n| Phase | Title | Status | Depends on |\n|-------|-------|--------|------------|\n",
    );
  }
  return readBlueprint(projectRoot);
}

function hasToken(output: string, token: string): boolean {
  return output.includes(token);
}

export type CommandRunner = (
  command: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
) => Promise<{ output: string; exitCode: number }>;

/**
 * Default wall-clock budget for verify/check commands (ms).
 *
 * A real workspace `testCommand` (this repo's own full suite) runs ~65s on a
 * warm machine, so the old 60s ceiling killed a passing suite with exit 124
 * (CHECK_TIMEOUT) and got misread as a hung check. 300s keeps checks bounded
 * while leaving headroom for cold caches/slow CI. Override per host with
 * `SLOPCONTROL_CHECK_MS`.
 */
export const DEFAULT_CHECK_TIMEOUT_MS = 300_000;

export function resolveCheckTimeoutMs(): number {
  const n = Number(process.env.SLOPCONTROL_CHECK_MS ?? DEFAULT_CHECK_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_CHECK_TIMEOUT_MS;
}

export function resolveAskTurnTimeoutMs(): number {
  const n = Number(process.env.SLOPCONTROL_ASK_TURN_MS ?? 240_000);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 240_000;
}

/**
 * Retry session creation when the ack turn stalls (provider wedge), with
 * stall-strike semantics. Returns null after maxStalls so callers can end
 * the run as blocked instead of failed. Non-ack errors propagate.
 */
export async function withSessionCreateRetry<T>(
  create: () => Promise<T>,
  opts?: {
    maxStalls?: number;
    onStall?: (
      err: CodingSessionAckError,
      attempt: number,
      maxStalls: number,
    ) => void;
  },
): Promise<T | null> {
  const maxStalls = opts?.maxStalls ?? 3;
  for (let attempt = 1; ; attempt++) {
    try {
      return await create();
    } catch (err) {
      if (!(err instanceof CodingSessionAckError)) throw err;
      if (attempt > maxStalls) return null;
      opts?.onStall?.(err, attempt, maxStalls);
    }
  }
}

/**
 * Run a shell command with a wall-clock budget. On timeout, kills the process
 * group (Unix) and returns exit 124 with a CHECK_TIMEOUT marker.
 */
export async function runCommandWithTimeout(
  command: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
  timeoutMs: number = resolveCheckTimeoutMs(),
): Promise<{ output: string; exitCode: number }> {
  if (!timeoutMs || timeoutMs <= 0) {
    return runCommand(command, cwd, env);
  }

  return new Promise((resolve) => {
    let settled = false;
    const chunks: Buffer[] = [];
    const child = spawn("/bin/sh", ["-c", command], {
      cwd,
      env: { ...process.env, ...(env ?? {}) },
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });

    const append = (d: Buffer) => {
      chunks.push(d);
    };
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);

    const finish = (exitCode: number, extra = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        output: Buffer.concat(chunks).toString("utf8") + extra,
        exitCode,
      });
    };

    const timer = setTimeout(() => {
      const pid = child.pid;
      if (pid != null) {
        try {
          if (process.platform !== "win32") {
            process.kill(-pid, "SIGKILL");
          } else {
            child.kill("SIGKILL");
          }
        } catch {
          try {
            child.kill("SIGKILL");
          } catch {
            /* ignore */
          }
        }
      }
      finish(124, `\nCHECK_TIMEOUT after ${timeoutMs}ms\n`);
    }, timeoutMs);

    child.on("error", (err) => {
      finish(1, `\n${err.message}\n`);
    });
    child.on("close", (code) => {
      finish(code ?? 1);
    });
  });
}

/** Wrap a runner with a wall-clock budget (process-group kill for default path). */
export function withCommandTimeout(
  runner: CommandRunner,
  timeoutMs: number = resolveCheckTimeoutMs(),
): CommandRunner {
  return async (command, cwd, env) => {
    if (!timeoutMs || timeoutMs <= 0) {
      return runner(command, cwd, env);
    }
    if (runner === runCommand) {
      return runCommandWithTimeout(command, cwd, env, timeoutMs);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        runner(command, cwd, env).finally(() => {
          if (timer) clearTimeout(timer);
        }),
        new Promise<{ output: string; exitCode: number }>((resolve) => {
          timer = setTimeout(() => {
            resolve({
              output: `CHECK_TIMEOUT after ${timeoutMs}ms\n`,
              exitCode: 124,
            });
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

export async function runCommand(
  command: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
): Promise<{ output: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execAsync(command, {
      cwd,
      maxBuffer: 10 * 1024 * 1024,
      env: env ?? process.env,
    });
    return { output: stdout + stderr, exitCode: 0 };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; code?: number };
    return {
      output: (err.stdout ?? "") + (err.stderr ?? ""),
      exitCode: err.code ?? 1,
    };
  }
}

/** Wrap a runner so every invocation gets the LLM test env overlay. */
export function withEnvOverlay(
  runner: CommandRunner,
  overlay: Record<string, string>,
): CommandRunner {
  return (command, cwd, env) =>
    runner(command, cwd, mergeEnvOverlay(env ?? process.env, overlay));
}

async function runBuild(
  project: Project,
  cwd: string,
  runner: CommandRunner = runCommand,
): Promise<{ output: string; exitCode: number }> {
  const config = readProjectConfig(project.rootPath);
  // Fast-fail precondition: a worktree that lost its manifest (e.g. only
  // .env*/phase docs survived) must not reach the build command, where it
  // surfaces as an opaque `npm` ENOENT / exit 254. Name the worktree path and
  // the missing manifest explicitly instead. `verify`-only paths never reach
  // runBuild (the build step runs for mode full/build only).
  if (!existsSync(join(cwd, "package.json"))) {
    return {
      output: [
        "Build precondition failed: no package.json in the worktree.",
        `worktree: ${cwd}`,
        "missing manifest: package.json",
        `buildCommand not run: ${config.buildCommand}`,
        "Re-provision the phase worktree so it contains the project manifest, then retry.",
        "(A worktree missing package.json cannot build — do not symlink or copy it from the main tree.)",
      ].join("\n"),
      exitCode: 1,
    };
  }
  return runner(config.buildCommand, cwd);
}

export type SuccessCheckMode = "full" | "verify" | "build";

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

export type SuccessCheckStep = {
  name: string;
  command?: string;
  exitCode: number;
  output: string;
};

export type SuccessCheckResult = {
  ok: boolean;
  /** Full concatenated log (for check dumps). */
  output: string;
  steps: SuccessCheckStep[];
  firstFailure?: SuccessCheckStep;
  /** Short card for agents: failing step + exit + last lines of that step only. */
  summary: string;
  /** Structural flag: harness recovery already ran this verify pass. */
  recoveryAttempted?: boolean;
};

function lastNLines(text: string, n: number): string {
  const lines = (text ?? "").replace(/\r\n/g, "\n").split("\n");
  return lines.slice(-n).join("\n");
}

function buildCheckSummary(
  ok: boolean,
  steps: SuccessCheckStep[],
  firstFailure?: SuccessCheckStep,
): string {
  if (ok) {
    return `Verify OK (${steps.length} steps).`;
  }
  if (!firstFailure) {
    return "Verify failed (no step detail).";
  }
  return [
    `FAILING STEP: ${firstFailure.name}`,
    firstFailure.command
      ? `command: ${firstFailure.command.slice(0, 200)}`
      : null,
    `exitCode: ${firstFailure.exitCode}`,
    "",
    lastNLines(firstFailure.output, 40),
  ]
    .filter((l) => l !== null)
    .join("\n");
}

function failResult(
  parts: string[],
  steps: SuccessCheckStep[],
  failure: SuccessCheckStep,
): SuccessCheckResult {
  const stepsWithFailure = [...steps, failure];
  const output = [...parts, `${failure.name}${failure.command ? ` (${failure.command})` : ""}:\n${failure.output}`].join(
    "\n\n",
  );
  return {
    ok: false,
    output,
    steps: stepsWithFailure,
    firstFailure: failure,
    summary: buildCheckSummary(false, stepsWithFailure, failure),
  };
}

/** Cwd where verify failed — root for post-merge steps, worktree otherwise. */
function verifyCwdForFailureStep(
  step: SuccessCheckStep,
  projectRoot: string,
  worktreePath: string,
): string {
  if (/^post-merge-root-verify/i.test(step.name)) return projectRoot;
  return worktreePath;
}

function mergeRecoveryIntoChecks(
  checks: SuccessCheckResult,
  recoveryLog: string,
): SuccessCheckResult {
  const mergedOutput = `${checks.output}\n\n${recoveryLog}`;
  const firstFailure = checks.firstFailure
    ? {
        ...checks.firstFailure,
        output: `${checks.firstFailure.output}\n\n${recoveryLog}`,
      }
    : checks.firstFailure;
  return {
    ...checks,
    recoveryAttempted: true,
    output: mergedOutput,
    firstFailure,
  };
}

function isExit127CommandNotFoundFailure(
  checks: SuccessCheckResult,
): boolean {
  const fail = checks.firstFailure;
  if (!fail) return false;
  // Only auto deps-install for missing package bins — not host utilities (timeout).
  return isMissingNodeBinFailure({
    name: fail.name,
    command: fail.command,
    exitCode: fail.exitCode,
    output: fail.output,
  });
}

/**
 * Gates for marking development complete.
 * - full: build + phase-doc validation + tests + automated checks + verify + DB
 * - build: build + phase-doc validation only (legacy / explicit callers)
 * - verify: tests + automated checks + verify + DB (project root after merge)
 */
export async function runSuccessChecks(
  project: Project,
  phaseDoc: string,
  cwd: string,
  opts?: {
    mode?: SuccessCheckMode;
    runner?: CommandRunner;
    /** Skip PHASE.md Automated Checks presence validation (default false) */
    skipPhaseDocValidation?: boolean;
    /**
     * Worktree full gate already passed — root verify is confirmatory only
     * (testCommand + env; skip duplicate PHASE automated checks / smoke).
     */
    confirmatory?: boolean;
    /**
     * Always run package-manager install before testCommand (e.g. post-merge
     * root verify — gitignored node_modules never arrives via merge).
     */
    forceDepsInstall?: boolean;
    /**
     * Verify mode only: run the project build before testCommand.
     *
     * Post-merge root confirmation needs this. Build output (`dist`) is
     * gitignored, so a merge never carries it: the root tree keeps whatever the
     * last local build produced, and tests that import sibling workspace
     * packages then fail on exports the merged sources already have ("does not
     * provide an export named ..."). Rebuilding on the root first makes the
     * confirmatory verify self-consistent instead of failing on stale,
     * merge-invisible artifacts.
     */
    rebuildBeforeTest?: boolean;
    /** When set, claim-vs-proof can read phase design ACCEPTANCE / mock. */
    phaseId?: string;
    /** When set, claim-vs-proof gate issues are refined by the LLM judge. */
    registry?: LlmRegistry;
    /** True after one verify-recovery re-run to prevent loops. */
    recoveryAttempted?: boolean;
  },
): Promise<SuccessCheckResult> {
  const mode = opts?.mode ?? "full";
  const config = readProjectConfig(project.rootPath);
  const parts: string[] = [];
  const steps: SuccessCheckStep[] = [];
  const runBuildStep = mode === "full" || mode === "build";
  const rebuildForVerify =
    mode === "verify" && opts?.rebuildBeforeTest === true;
  const runTestStep = mode === "full" || mode === "verify";

  // Resolve full project env + LLM test profile (technology-agnostic passthrough).
  let llmOverlay: Record<string, string> = {};
  let baseRunner = opts?.runner ?? runCommand;
  let runner = baseRunner;
  if (runTestStep) {
    const projectEnv = resolveProjectEnv({
      projectRoot: project.rootPath,
      config,
      processEnv:
        mode === "verify"
          ? scrubIsolationKeysFromProcessEnv(process.env)
          : process.env,
    });
    const llm = await resolveLlmTestEnvWithProbe({
      projectRoot: project.rootPath,
      config,
    });
    // LLM profile overlay wins for its keys; project env provides everything else
    llmOverlay = { ...projectEnv.env, ...llm.env };
    if (mode === "verify") {
      llmOverlay = scrubIsolationKeysFromEnvRecord(llmOverlay);
    }
    if (mode === "verify" || mode === "full") {
      // LLM evaluates which env values point at compose-internal services;
      // deterministic validation applies only accepted rewrites. Fail closed
      // (no overlay) when the classification role is unbound.
      const evaluateHostEnv = (() => {
        try {
          const { endpoint, modelId } =
            opts?.registry?.resolveEndpointForRole("classification") ?? {};
          if (!endpoint) return undefined;
          return (input: {
            env: Record<string, string>;
            services: string[];
            publishedPorts: Record<string, number>;
            canonicalDbPort: number;
          }) =>
            classifyHostVerifyEnvViaLlm({
              endpoint,
              modelId,
              env: input.env,
              services: input.services,
              publishedPorts: input.publishedPorts,
              canonicalDbPort: input.canonicalDbPort,
              timeoutMs: 90_000,
            });
        } catch {
          return undefined;
        }
      })();
      const hostOverlay = await applyHostVerifyEnvOverlay(
        project.rootPath,
        llmOverlay,
        evaluateHostEnv,
      );
      llmOverlay = hostOverlay.env;
      for (const note of hostOverlay.notes) {
        parts.push(`Env note: ${note}`);
      }
    }
    // Wall-clock budget for deps/test/Automated Checks (not build — that keeps baseRunner).
    const budgetMs = resolveCheckTimeoutMs();
    const budgetedBase: CommandRunner =
      baseRunner === runCommand
        ? (command, cwd, env) =>
            runCommandWithTimeout(command, cwd, env, budgetMs)
        : withCommandTimeout(baseRunner, budgetMs);
    runner = withEnvOverlay(budgetedBase, llmOverlay);
    parts.push(
      [
        `Project env: ${Object.keys(projectEnv.env).length} key(s) from [${projectEnv.fromFiles.join(", ") || "none"}]`,
        ...projectEnv.notes.map((n) => `Env note: ${n}`),
        `LLM test profile: ${llm.profile} (source=${llm.source})`,
        llm.probeOk
          ? `LLM probe: ${llm.probeDetail}`
          : `LLM probe failed → fixture fallback: ${llm.probeDetail}`,
        ...llm.notes.map((n) => `LLM note: ${n}`),
      ].join("\n"),
    );
    steps.push({
      name: "project-env",
      exitCode: 0,
      output: parts[parts.length - 1] ?? "",
    });
  }

  // Install when node_modules is missing/stale or forceDepsInstall — before
  // build (worktree build gate) and before tests (verify). At most once per pass.
  let depsInstalledThisPass = false;
  const tryDepsInstall = async (): Promise<SuccessCheckResult | null> => {
    if (depsInstalledThisPass) return null;
    if (
      !needsDepsInstall(cwd, { force: opts?.forceDepsInstall === true })
    ) {
      return null;
    }
    const installCmd = depsInstallCommand(cwd);
    const install = await runner(installCmd, cwd);
    const installStep: SuccessCheckStep = {
      name: "deps-install",
      command: installCmd,
      exitCode: install.exitCode,
      output: install.output,
    };
    parts.push(`deps-install (${installCmd}):\n${install.output.slice(-2000)}`);
    if (install.exitCode !== 0) {
      const failureStep: SuccessCheckStep = {
        ...installStep,
        output: `Dependency install failed.\n${install.output}`,
      };
      if (!opts?.recoveryAttempted && opts?.registry) {
        // Classify the install failure (LLM) to decide recovery eligibility —
        // never a step-name regex.
        const installDiagnosis = await diagnoseVerifyFailureLlmFirst(
          opts.registry,
          {
            output: failureStep.output,
            firstFailure: failureStep,
            sourcePhaseId: opts?.phaseId,
          },
        );
        const recovery = await attemptVerifyRecovery({
          projectRoot: project.rootPath,
          verifyCwd: cwd,
          step: failureStep,
          registry: opts.registry,
          diagnosis: installDiagnosis,
        });
        if (recovery.kind === "executed" && recovery.exitCode === 0) {
          return runSuccessChecks(project, phaseDoc, cwd, {
            ...opts,
            recoveryAttempted: true,
          });
        }
        if (recovery.kind === "executed" || recovery.kind === "rejected") {
          return {
            ...failResult(parts.slice(0, -1), steps, {
              ...failureStep,
              output: `${failureStep.output}\n\n${recovery.log}`,
            }),
            recoveryAttempted: true,
          };
        }
        // skipped / not_applicable / investigate_failed — surface the reason so
        // operator-facing suggestions can explain why recovery did not run.
        const reason =
          recovery.kind === "not_applicable"
            ? "not a harness-recoverable step"
            : recovery.reason;
        // NB: must not contain VERIFY_RECOVERY_MARKER — that string drives the
        // exhausted-recovery block path in the develop loop.
        return failResult(parts.slice(0, -1), steps, {
          ...failureStep,
          output: `${failureStep.output}\n\nVerify harness recovery skipped — ${reason}`,
        });
      }
      return failResult(parts.slice(0, -1), steps, failureStep);
    }
    steps.push(installStep);
    depsInstalledThisPass = true;
    return null;
  };

  if (runBuildStep || rebuildForVerify) {
    const installFail = await tryDepsInstall();
    if (installFail) return installFail;
    const build = await runBuild(project, cwd, baseRunner);
    const step: SuccessCheckStep = {
      name: "build",
      command: config.buildCommand,
      exitCode: build.exitCode,
      output: build.output,
    };
    if (build.exitCode !== 0) {
      return failResult(parts, steps, {
        ...step,
        output: `Build failed.\n${build.output}`,
      });
    }
    steps.push(step);
    parts.push(`Build OK.\n${build.output.slice(-500)}`);
  }

  if (!opts?.skipPhaseDocValidation) {
    const phaseGate = validatePhaseDocForDev(phaseDoc, {
      projectRoot: project.rootPath,
      phaseId: opts?.phaseId,
    });
    const refined = opts?.registry
      ? await refineClaimProofGateIssues(
          opts.registry,
          phaseDoc,
          phaseGate.issues,
          { projectRoot: project.rootPath, phaseId: opts?.phaseId },
        )
      : { issues: phaseGate.issues, warnings: [] as string[] };
    if (refined.issues.length > 0) {
      const msg = `PHASE.md validation failed:\n${refined.issues.map((i) => `- ${i}`).join("\n")}`;
      parts.push(msg);
      return failResult(parts, steps, {
        name: "phase-doc-validation",
        exitCode: 1,
        output: msg,
      });
    }
  }

  if (mode === "build") {
    parts.push(
      "Worktree build gate OK (tests deferred to project root after merge).",
    );
    return {
      ok: true,
      output: parts.join("\n\n"),
      steps,
      summary: buildCheckSummary(true, steps),
    };
  }

  if (runTestStep) {
    const preflight = await runVerifyPreflight(
      cwd,
      config.verifyPreflightCommand,
      runner,
    );
    parts.push(preflight.output);
    const pfStep: SuccessCheckStep = {
      name: "verify-preflight",
      command: config.verifyPreflightCommand,
      exitCode: preflight.ok ? 0 : 1,
      output: preflight.output,
    };
    steps.push(pfStep);
    if (!preflight.ok) {
      return failResult(parts.slice(0, -1), steps.slice(0, -1), pfStep);
    }
  }

  // Verify-only (no build): still install before test/checks.
  let testServicesEnv: Record<string, string> = {};
  if (runTestStep) {
    const installFail = await tryDepsInstall();
    if (installFail) return installFail;

    // Bring up declared/infra test backing services (db, redis, …) so a
    // stopped container does not fail tests with ECONNREFUSED.
    if (opts?.runner === undefined) {
      const svc = await ensureTestServices({
        projectRoot: project.rootPath,
        configured: config.testServices,
      });
      if (svc.attempted) {
        const step: SuccessCheckStep = {
          name: "test-services",
          command: `docker compose up -d --wait ${svc.services.join(" ")}`,
          exitCode: svc.ok ? 0 : 1,
          output: svc.detail,
        };
        parts.push(`test-services: ${svc.detail}`);
        steps.push(step);
        if (!svc.ok) {
          return failResult(parts.slice(0, -1), steps.slice(0, -1), step);
        }
        // Expose to PHASE Automated Checks: infra is already up — do not
        // `docker compose up` these services again inside check cells.
        testServicesEnv = {
          [SLOPCONTROL_TEST_SERVICES_READY_ENV]: "1",
          [SLOPCONTROL_TEST_SERVICES_ENV]: svc.services.join(","),
        };
      }
    }
  }

  if (
    runTestStep &&
    config.runTestsOnComplete !== false &&
    config.testCommand?.trim()
  ) {
    const tests = await runner(config.testCommand, cwd);
    const step: SuccessCheckStep = {
      name: "testCommand",
      command: config.testCommand,
      exitCode: tests.exitCode,
      output: tests.output,
    };
    parts.push(`testCommand (${config.testCommand}):\n${tests.output}`);
    if (tests.exitCode !== 0) {
      return failResult(
        parts.slice(0, -1),
        steps,
        step,
      );
    }
    steps.push(step);
  }

  if (runTestStep && opts?.confirmatory) {
    parts.push(
      "Confirmatory root verify — worktree full gate already passed; running testCommand with root env overlay (skipping duplicate PHASE Automated Checks / verifyCommand / LLM smoke).",
    );
    steps.push({
      name: "confirmatory-root-verify",
      exitCode: 0,
      output: parts[parts.length - 1] ?? "",
    });
  }

  if (runTestStep && !opts?.confirmatory) {
    const cells = extractCheckCells(phaseDoc);
    // Guard: zero check cells for a phase that declares product code = a
    // green verify that proves nothing (deliverables can ship unchecked).
    if (cells.length === 0 && fileChangesDeclaresProductCode(phaseDoc)) {
      const emptySuite: SuccessCheckStep = {
        name: "automatedCheck-empty-suite",
        command: "<none>",
        exitCode: 1,
        output:
          "Phase declares file changes in ## File Changes but ## Automated Checks has zero runnable cells — passing is vacuous. Add at least one finite automated check covering the declared change (per the phase check-authoring rules), or the revision must declare the phase code-free in ## File Changes.",
      };
      parts.push(
        "Automated Checks EMPTY-SUITE REJECTED: zero check cells with declared product changes.",
      );
      return failResult(parts, steps, emptySuite);
    }
    const checkRegistry = createDefaultCheckRegistry(runner);
    const checkEnv = {
      ...(Object.keys(llmOverlay).length > 0
        ? mergeEnvOverlay(process.env, llmOverlay)
        : process.env),
      ...testServicesEnv,
    } as NodeJS.ProcessEnv;
    for (const cell of cells) {
      const label = checkCellLabel(cell);
      const result = await checkRegistry.run(cell, {
        cwd,
        env: checkEnv,
      });
      // Attribution: multi-line cells must surface the FULL body on failure —
      // labeling by the first line alone misattributes the failing command
      // and sends the failure classifier chasing the wrong cause.
      const bodyLines = cell.body.split("\n").filter((l) => l.trim()).length;
      const fullBody = cell.body.trim().slice(0, 600);
      const stepCommand =
        bodyLines > 1 ? `${label}\n--- full check body ---\n${fullBody}` : label;
      const step: SuccessCheckStep = {
        name: "automatedCheck",
        command: stepCommand,
        exitCode: result.exitCode,
        output: result.output,
      };
      parts.push(`automatedCheck (${label}):\n${result.output}`);
      if (result.exitCode !== 0) {
        if (bodyLines > 1) {
          step.output = [
            result.output,
            `Check cell (${bodyLines} lines) exited ${result.exitCode}; the failing line is the LAST command before any || exit 1 / echo — full body above.`,
          ].join("\n");
        }
        return failResult(parts.slice(0, -1), steps, step);
      }
      if (automatedCheckReportedFailure(result.output)) {
        const soft: SuccessCheckStep = {
          name: "automatedCheck-soft-fail",
          command: label,
          exitCode: 1,
          output: [
            result.output,
            `Automated check printed FAIL (exit was ${result.exitCode}). Prefer \`|| exit 1\` instead of \`|| echo FAIL\`.`,
          ].join("\n"),
        };
        return failResult(parts.slice(0, -1), steps, soft);
      }
      steps.push(step);
    }
    if (cells.length > 0) {
      parts.push(`Automated Checks OK (${cells.length}).`);
    }

    // Post-implementation honor judge: design-bound phases whose pack carries
    // component styles get an LLM fidelity verdict after the deterministic
    // checks pass. Fails open when the judge/endpoint is unavailable.
    if (opts?.phaseId && opts.registry) {
      const honorPack = readPhaseDesignPack(project.rootPath, opts.phaseId);
      const honorStyles = readDesignPackComponentStyles(
        project.rootPath,
        honorPack,
      );
      if (honorPack && honorStyles.length > 0) {
        try {
          const { endpoint, modelId } =
            opts.registry.resolveEndpointForRole("classification") ?? {};
          if (endpoint) {
            const classes = [
              ...new Set(
                honorStyles.flatMap((s) => componentStyleClassNames(s.css)),
              ),
            ];
            const evidence = collectImplementationStyleEvidence({
              root: cwd,
              classes,
            });
            const verdict = await judgeImplementationHonorViaLlm({
              endpoint,
              modelId,
              elementIds: honorStyles.map((s) => s.elementId),
              mockSnippets: honorStyles
                .map(
                  (s) =>
                    `### ${s.elementId}@${s.version} (${s.cssPath})\n${s.css}`,
                )
                .join("\n\n"),
              implementationSnippets: evidence,
            });
            const honorOutput = [
              `fidelity=${verdict.fidelity} confidence=${verdict.confidence}`,
              verdict.notes.trim(),
              verdict.missingStyles.length
                ? `missing styles: ${verdict.missingStyles.join("; ")}`
                : "",
              verdict.missingTokens.length
                ? `missing tokens: ${verdict.missingTokens.join("; ")}`
                : "",
            ]
              .filter(Boolean)
              .join("\n");
            parts.push(`Implementation honor:\n${honorOutput}`);
            if (verdict.fidelity === "low" && verdict.confidence === "high") {
              return failResult(parts.slice(0, -1), steps, {
                name: "implementation-honor",
                exitCode: 1,
                output: [
                  honorOutput,
                  "The implementation does not carry the accepted mock's component styling. Port the element styles.css rules (listed above) into the consumer instead of approximating with generic utility classes.",
                ].join("\n"),
              });
            }
            steps.push({
              name: "implementation-honor",
              exitCode: 0,
              output: honorOutput,
            });
          }
        } catch (error) {
          // Fail open — deterministic checks remain the hard gate.
          parts.push(
            `Implementation honor judge skipped (${error instanceof Error ? error.message : String(error)}).`,
          );
        }
      }
    }

    if (config.verifyCommand?.trim()) {
      const verify = await runner(config.verifyCommand, cwd);
      const step: SuccessCheckStep = {
        name: "verifyCommand",
        command: config.verifyCommand,
        exitCode: verify.exitCode,
        output: verify.output,
      };
      parts.push(`verifyCommand:\n${verify.output}`);
      if (verify.exitCode !== 0) {
        return failResult(parts.slice(0, -1), steps, step);
      }
      steps.push(step);
    }

    const smokeMode = config.llmSmokeMode ?? "off";
    if (smokeMode === "off") {
      const msg =
        "LLM chat smoke skipped (llmSmokeMode=off). Tests use llmTestProfile overlay — not free-tier Ollama Cloud.";
      parts.push(msg);
      steps.push({ name: "ollama-chat-smoke", exitCode: 0, output: msg });
    } else if (smokeMode === "live") {
      const ollamaModels = verifyOllamaCloudModelIds(project.rootPath);
      parts.push(ollamaModels.output);
      if (!ollamaModels.ok) {
        return failResult(parts.slice(0, -1), steps, {
          name: "ollama-model-ids",
          exitCode: 1,
          output: ollamaModels.output,
        });
      }
      steps.push({
        name: "ollama-model-ids",
        exitCode: 0,
        output: ollamaModels.output,
      });

      const smoke = await verifyOllamaCloudChatAccess(project.rootPath, {
        label: "Ollama Cloud live smoke",
      });
      parts.push(smoke.output);
      if (!smoke.ok) {
        return failResult(parts.slice(0, -1), steps, {
          name: "ollama-chat-smoke",
          exitCode: 1,
          output: smoke.output,
        });
      }
      steps.push({
        name: "ollama-chat-smoke",
        exitCode: 0,
        output: smoke.output,
      });
    } else {
      // local smoke against resolved test env
      const smoke = await verifyOllamaCloudChatAccess(project.rootPath, {
        env: llmOverlay,
        label: "Ollama local test smoke",
      });
      parts.push(smoke.output);
      if (!smoke.ok) {
        return failResult(parts.slice(0, -1), steps, {
          name: "ollama-chat-smoke",
          exitCode: 1,
          output: smoke.output,
        });
      }
      steps.push({
        name: "ollama-chat-smoke",
        exitCode: 0,
        output: smoke.output,
      });
    }
  }

  if (runTestStep && opts?.confirmatory && isDatabasePhase(phaseDoc)) {
    parts.push(
      "Confirmatory root verify: database-artifacts check skipped (worktree full gate already passed).",
    );
    steps.push({
      name: "database-artifacts",
      exitCode: 0,
      output: parts[parts.length - 1] ?? "",
    });
  } else if (isDatabasePhase(phaseDoc)) {
    const db = verifyDatabaseArtifacts(cwd);
    parts.push(db.output);
    if (!db.ok) {
      const dbMain = verifyDatabaseArtifacts(project.rootPath);
      parts.push(`main tree: ${dbMain.output}`);
      if (!dbMain.ok) {
        return failResult(parts.slice(0, -2), steps, {
          name: "database-artifacts",
          exitCode: 1,
          output: `${db.output}\nmain tree: ${dbMain.output}`,
        });
      }
    }
    steps.push({
      name: "database-artifacts",
      exitCode: 0,
      output: db.output,
    });
  }

  return {
    ok: true,
    output: parts.join("\n\n"),
    steps,
    summary: buildCheckSummary(true, steps),
  };
}

/** Bind the LLM ask-engine classifier to the classification role; null when unbound. */
function tryBindAskInvestigateEngineClassifier(
  registry: LlmRegistry,
): ((message: string) => Promise<"auto" | "mastra" | "pi">) | null {
  try {
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    return async (message) => {
      const { decision } = await classifyAskInvestigateEngineViaLlm({
        endpoint,
        modelId,
        message,
        timeoutMs: 90_000,
      });
      return decision;
    };
  } catch {
    return null;
  }
}

/** Bind the LLM verify-failure classifier to the classification role; null when unbound. */
function tryBindVerifyFailureClassifier(
  registry: LlmRegistry,
): ClassifyVerifyFailureFn | null {
  try {
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    return (input) =>
      classifyVerifyFailureViaLlm({
        endpoint,
        modelId,
        output: input.output,
        stepName: input.stepName,
        command: input.command,
        exitCode: input.exitCode,
        signals: input.signals,
        timeoutMs: 90_000,
      });
  } catch {
    return null;
  }
}

/**
 * LLM-first failure diagnosis: deterministic fast-path → LLM classifier →
 * regex-tree fallback. Falls back to the fully sync path when no
 * classification endpoint is bound.
 */
async function diagnoseVerifyFailureLlmFirst(
  registry: LlmRegistry,
  input: BuildFailureDiagnosisInput,
): Promise<FailureDiagnosis> {
  const classifyFn = tryBindVerifyFailureClassifier(registry);
  if (!classifyFn) return buildFailureDiagnosis(input);
  const diagnosis = await buildFailureDiagnosisAsync(input, { classifyFn });
  const tags = diagnosis.tags ?? [];
  if (tags.includes("llm-fallback")) {
    slog.warn("verify", "failure classification LLM failed; regex fallback", {
      class: diagnosis.class,
      fingerprint: diagnosis.fingerprint,
    });
  } else if (tags.includes("llm")) {
    slog.info("verify", "failure classified via llm", {
      class: diagnosis.class,
      confidence: diagnosis.confidence,
      fingerprint: diagnosis.fingerprint,
    });
  }
  return diagnosis;
}

/** Bind the LLM claim-proof judge to the classification role; null when unbound. */
function tryBindClaimProofJudge(registry: LlmRegistry): ClaimProofJudgeFn | null {
  try {
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    return (input) =>
      judgeClaimProofViaLlm({
        endpoint,
        modelId,
        claim: input.claim,
        issue: input.issue,
        phaseDocExcerpt: input.phaseDocExcerpt,
        timeoutMs: 90_000,
      });
  } catch {
    return null;
  }
}

/** Bind the LLM narration judge to the classification role; null when unbound. */
function tryBindNarrationJudge(registry: LlmRegistry): NarrationJudgeFn | null {
  try {
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    return (input) =>
      judgeNarrationOnlyViaLlm({
        endpoint,
        modelId,
        reply: input.reply,
        toolCallCount: input.toolCallCount,
        timeoutMs: 90_000,
      });
  } catch {
    return null;
  }
}

/** Prefer judge role for planning JSON judges; fall back to classification. */
function resolvePlanningJudgeEndpoint(registry: LlmRegistry): {
  endpoint: import("@slopcontrol/types").LlmEndpoint;
  modelId?: string;
  role: "judge" | "classification";
} | null {
  for (const role of ["judge", "classification"] as const) {
    try {
      const { endpoint, modelId } = registry.resolveEndpointForRole(role);
      return { endpoint, modelId, role };
    } catch {
      /* try next */
    }
  }
  return null;
}

/** Fallback endpoint for planning JSON judges when the primary returns prose/parse failures. */
function resolvePlanningJudgeFallback(registry: LlmRegistry): {
  endpoint: import("@slopcontrol/types").LlmEndpoint;
  modelId: string;
} | null {
  const primary = resolvePlanningJudgeEndpoint(registry);
  if (!primary) return null;
  return registry.resolveFallbackEndpointForRole(primary.role);
}

/** Bind the LLM intent-alignment judge; null when unbound. */
function tryBindIntentAlignmentJudge(
  registry: LlmRegistry,
  resolved?: { endpoint: import("@slopcontrol/types").LlmEndpoint; modelId?: string },
): IntentAlignmentJudgeFn | null {
  const ep = resolved ?? resolvePlanningJudgeEndpoint(registry);
  if (!ep) return null;
  return (input) =>
    judgeIntentAlignmentViaLlm({
      endpoint: ep.endpoint,
      modelId: ep.modelId,
      intentBlock: input.intentBlock,
      phaseDocExcerpt: input.phaseDocExcerpt,
      researchExcerpt: input.researchExcerpt,
    });
}

/**
 * Pure-LLM Change Intent alignment: a single judge call returns a holistic
 * verdict. A missing endpoint or judge error fails closed (reject).
 */
async function refineIntentAlignmentIssues(
  registry: LlmRegistry,
  phaseDoc: string,
  intent: ChangeIntent,
  opts?: { researchExcerpt?: string },
): Promise<IntentAlignmentAsyncResult> {
  const primaryResolved = resolvePlanningJudgeEndpoint(registry);
  const judgeFn = tryBindIntentAlignmentJudge(
    registry,
    primaryResolved ?? undefined,
  );
  if (!judgeFn) {
    slog.warn(
      "planning",
      "intent-alignment judge unbound (judge/classification role missing); failing closed",
    );
  }
  const fallbackResolved = resolvePlanningJudgeFallback(registry);
  const fallbackJudgeFn = fallbackResolved
    ? tryBindIntentAlignmentJudge(registry, fallbackResolved)
    : null;
  let aligned: IntentAlignmentAsyncResult;
  let judgeInfraFailed: boolean;
  try {
    ({ result: aligned, judgeInfraFailed } = await callPlanningJudgeWithInfraRetry(
      () =>
        phaseDocAlignsWithChangeIntentAsync(phaseDoc, intent, {
          judgeFn: judgeFn ?? undefined,
          researchExcerpt: opts?.researchExcerpt,
        }),
      (r) => r.issues,
      undefined,
      {
        fallbackCall: fallbackJudgeFn
          ? () =>
              phaseDocAlignsWithChangeIntentAsync(phaseDoc, intent, {
                judgeFn: fallbackJudgeFn,
                researchExcerpt: opts?.researchExcerpt,
              })
          : undefined,
      },
    ));
  } catch (err) {
    slog.warn(
      "planning",
      `intent-alignment judge errored on every retry: ${planningJudgeErrorDetail(err)}`,
    );
    return {
      issues: [
        `Change Intent alignment could not be verified (${planningJudgeErrorDetail(err)})`,
      ],
      warnings: [],
      judgeInfraFailed: true,
    };
  }
  return judgeInfraFailed
    ? { ...aligned, judgeInfraFailed: true }
    : aligned;
}

function tryBindResearchQualityJudge(
  registry: LlmRegistry,
  resolved?: { endpoint: import("@slopcontrol/types").LlmEndpoint; modelId?: string },
): ((input: {
  intentBlock: string;
  phaseDescription: string;
  researchExcerpt: string;
  priorGaps?: string[];
  priorSuggestedFixes?: string[];
  priorResolvedGaps?: string[];
}) => ReturnType<typeof judgeResearchQualityViaLlm>) | null {
  const ep = resolved ?? resolvePlanningJudgeEndpoint(registry);
  if (!ep) return null;
  return (input) =>
    judgeResearchQualityViaLlm({
      endpoint: ep.endpoint,
      modelId: ep.modelId,
      intentBlock: input.intentBlock,
      phaseDescription: input.phaseDescription,
      researchExcerpt: input.researchExcerpt,
      priorGaps: input.priorGaps,
      priorSuggestedFixes: input.priorSuggestedFixes,
      priorResolvedGaps: input.priorResolvedGaps,
    });
}

/**
 * Latest planning-gate gaps for a phase (draft/judge/structural), rendered as a
 * numbered feedback list. Empty when the latest diagnosis is unrelated.
 */
export function planningGateFeedbackFromLatestDiagnosis(
  projectRoot: string,
  phaseId: string,
): string {
  const diagnosis = readLatestDiagnosisForPhase(projectRoot, phaseId);
  if (!diagnosis) return "";
  const tags = diagnosis.tags ?? [];
  const planning =
    tags.some((t) => t === "planning" || t === "draft" || t === "research") ||
    /draft|phase quality|planning/i.test(
      `${diagnosis.title ?? ""} ${diagnosis.class ?? ""}`,
    );
  if (!planning) return "";
  const gaps = (diagnosis.issues ?? []).filter(
    (g): g is string => typeof g === "string" && g.trim().length > 0,
  );
  const list = (gaps.length > 0 ? gaps : [diagnosis.rootCause]).filter(Boolean);
  return list
    .slice(0, 12)
    .map((gap, i) => `${i + 1}. ${gap}`)
    .join("\n");
}

function tryBindPhaseDocQualityJudge(
  registry: LlmRegistry,
  resolved?: { endpoint: import("@slopcontrol/types").LlmEndpoint; modelId?: string },
  opts?: { checkRulesBlock?: string; hasTestServices?: boolean },
): ((input: {
  intentBlock: string;
  phaseDescription: string;
  researchExcerpt: string;
  phaseDocExcerpt: string;
  checkTargetsBlock?: string;
  grepTokenMismatchesBlock?: string;
  verifiedGrepTokensBlock?: string;
  researchMandatedTokensBlock?: string;
  priorGaps?: string[];
  priorSuggestedFixes?: string[];
  priorResolvedGaps?: string[];
}) => ReturnType<typeof judgePhaseDocQualityViaLlm>) | null {
  const ep = resolved ?? resolvePlanningJudgeEndpoint(registry);
  if (!ep) return null;
  return (input) =>
    judgePhaseDocQualityViaLlm({
      endpoint: ep.endpoint,
      modelId: ep.modelId,
      intentBlock: input.intentBlock,
      phaseDescription: input.phaseDescription,
      researchExcerpt: input.researchExcerpt,
      phaseDocExcerpt: input.phaseDocExcerpt,
      checkTargetsBlock: input.checkTargetsBlock,
      grepTokenMismatchesBlock: input.grepTokenMismatchesBlock,
      verifiedGrepTokensBlock: input.verifiedGrepTokensBlock,
      researchMandatedTokensBlock: input.researchMandatedTokensBlock,
      checkRulesBlock: opts?.checkRulesBlock,
      hasTestServices: opts?.hasTestServices,
      priorGaps: input.priorGaps,
      priorSuggestedFixes: input.priorSuggestedFixes,
      priorResolvedGaps: input.priorResolvedGaps,
    });
}

/** Bind the planning gap reconciler (semantic identity classifier). */
function tryBindPlanningGapMatcher(
  registry: LlmRegistry,
  resolved?: { endpoint: import("@slopcontrol/types").LlmEndpoint; modelId?: string },
): ((input: {
  priorGaps: string[];
  priorResolvedGaps?: string[];
  priorSuggestedFixes?: string[];
  groundTruthFacts?: string[];
  newGaps: string[];
  docLabel?: string;
}) => ReturnType<typeof matchPlanningGapsViaLlm>) | null {
  const ep = resolved ?? resolvePlanningJudgeEndpoint(registry);
  if (!ep) return null;
  return (input) =>
    matchPlanningGapsViaLlm({
      endpoint: ep.endpoint,
      modelId: ep.modelId,
      priorGaps: input.priorGaps,
      priorResolvedGaps: input.priorResolvedGaps,
      priorSuggestedFixes: input.priorSuggestedFixes,
      groundTruthFacts: input.groundTruthFacts,
      newGaps: input.newGaps,
      docLabel: input.docLabel,
    });
}

/**
 * Bind the rejection arbiter to the FALLBACK endpoint — an independent second
 * judgement. Never the primary endpoint: arbitrating oneself is no arbiter.
 * Null when no fallback is configured (callers then keep everything binding
 * and count unarbitrated contradictions toward the planning deadlock).
 */
function tryBindPlanningArbiter(
  registry: LlmRegistry,
  resolved?: { endpoint: import("@slopcontrol/types").LlmEndpoint; modelId?: string },
): ((input: {
  docLabel?: string;
  docExcerpt: string;
  evidenceBlocks?: string[];
  contested: Array<{ gap: string; conflictsWith?: string }>;
}) => ReturnType<typeof arbitratePlanningGapsViaLlm>) | null {
  const ep = resolved ?? resolvePlanningJudgeFallback(registry);
  if (!ep) return null;
  return (input) =>
    arbitratePlanningGapsViaLlm({
      endpoint: ep.endpoint,
      modelId: ep.modelId,
      docLabel: input.docLabel,
      docExcerpt: input.docExcerpt,
      evidenceBlocks: input.evidenceBlocks,
      contested: input.contested,
    });
}

/**
 * Cross-leg planning gap memory for one phase: semantic identities (breaker),
 * the contradiction ledger (deadlock), the latest contested set (audit), and
 * the judge's own prior fixes/resolved findings (anti flip-flop context).
 * Seeded from the phase diagnosis; persisted back on failure diagnoses.
 */
interface PlanningGapMemory {
  identities: Record<string, string>;
  contradictions: PlanningGapContradiction[];
  contested: string[];
  latestSuggestedFixes: string[];
  latestResolvedGaps: string[];
}

function seedPlanningGapMemory(
  diagnosis: PersistedDiagnosis | null,
): PlanningGapMemory {
  return {
    identities: { ...(diagnosis?.gapIdentities ?? {}) },
    contradictions: [...(diagnosis?.contradictions ?? [])],
    contested: [...(diagnosis?.contestedRejections ?? [])],
    latestSuggestedFixes: [...(diagnosis?.latestSuggestedFixes ?? [])],
    latestResolvedGaps: [...(diagnosis?.latestResolvedGaps ?? [])],
  };
}

/** Max consecutive reconciler infra failures before failing closed. */
const PLANNING_GAP_MATCHER_MAX_INFRA_FAILURES = 2;

/**
 * Build the critic-loop `reconcileGaps` hook: semantic match of every new
 * verdict gap against the prior ledger + judge's own fixes/resolved findings
 * + deterministic ground truth, then arbitration of repeated/contradicted
 * findings by the independent endpoint. Reworded findings inherit one
 * canonical identity (breaker); non-reproduced findings are excluded from
 * the binding set (logged + persisted, never silent); unarbitrated
 * contradictions count toward the planning deadlock.
 */
function buildPlanningGapReconciler(input: {
  leg: "draft" | "research";
  memory: PlanningGapMemory;
  matcher: ReturnType<typeof tryBindPlanningGapMatcher>;
  arbiter: ReturnType<typeof tryBindPlanningArbiter>;
  docLabel: string;
  /** Current judged document (arbiter reads it). */
  docExcerpt: () => string;
  /** Deterministic ground-truth fact lines (check targets, verified tokens). */
  groundTruthFacts: () => string[];
  /** Deterministic evidence blocks for the arbiter. */
  evidenceBlocks: () => string[];
  log: (line: string) => void;
}): (priorGaps: string[], verdict: { gaps: string[] }) => Promise<CriticLoopReconcileResult> {
  let matcherInfraFailures = 0;
  return async (priorGaps, verdict) => {
    if (!input.matcher) {
      return { gaps: verdict.gaps };
    }
    let match: Awaited<ReturnType<typeof matchPlanningGapsViaLlm>>;
    try {
      match = await input.matcher({
        priorGaps,
        priorResolvedGaps: input.memory.latestResolvedGaps,
        priorSuggestedFixes: input.memory.latestSuggestedFixes,
        groundTruthFacts: input.groundTruthFacts(),
        newGaps: verdict.gaps,
        docLabel: input.docLabel,
      });
      matcherInfraFailures = 0;
    } catch (error) {
      // Fail closed, but bounded: a transient classifier failure degrades one
      // verdict to legacy behaviour; persistent failure surfaces as judge
      // infra (never a silent permanent "all gaps are new" fallback, which
      // would disable the breaker exactly when the loop needs it).
      matcherInfraFailures += 1;
      if (matcherInfraFailures >= PLANNING_GAP_MATCHER_MAX_INFRA_FAILURES) {
        throw new PlanningJudgeInfraError(error);
      }
      input.log(
        `--- Planning gap reconciler failed (${matcherInfraFailures}/${PLANNING_GAP_MATCHER_MAX_INFRA_FAILURES}); unreconciled verdict ---`,
      );
      return { gaps: verdict.gaps };
    }

    // Semantic identities: reworded duplicates share the matched prior's id.
    input.memory.identities = applyGapIdentityMatches(
      input.memory.identities,
      match.matches.map((m) => ({
        gap: m.gap,
        ...(m.verdict === "same" && m.matchesPrior
          ? { matchesGap: m.matchesPrior.text }
          : {}),
      })),
    );

    const contradicted = match.matches.filter((m) => m.verdict === "contradicts");
    const repeated =
      priorGaps.length > 0
        ? match.matches.filter((m) => m.verdict === "same")
        : [];
    const candidates = [...contradicted, ...repeated];
    let contestedOut: string[] = [];
    let arbitrationFailed = false;
    if (candidates.length > 0 && input.arbiter) {
      try {
        const result = await input.arbiter({
          docLabel: input.docLabel,
          docExcerpt: input.docExcerpt(),
          evidenceBlocks: input.evidenceBlocks(),
          contested: candidates.map((m) => ({
            gap: m.gap,
            ...(m.matchesPrior ? { conflictsWith: m.matchesPrior.text } : {}),
          })),
        });
        contestedOut = result.verdicts
          .filter((v) => !v.reproduced)
          .map((v) => v.gap);
        if (contestedOut.length > 0) {
          input.log(
            `--- Rejection arbiter excluded ${contestedOut.length} non-reproduced gap(s) ---\n${contestedOut
              .map((gap) => `- ${gap}`)
              .join("\n")}`,
          );
        }
      } catch (error) {
        // Fail closed: an unreadable arbiter excludes nothing — every
        // candidate stays binding and contradictions count as unarbitrated.
        arbitrationFailed = true;
        input.log(
          `--- Rejection arbiter failed; contested gaps stay binding (${formatLlmErrorForLog(error)}) ---`,
        );
      }
    }
    // Unarbitrated contradictions feed the deadlock ledger. Arbitrated-and-
    // reproduced contradictions are binding faults like any other; arbitrated-
    // and-excluded ones are already recorded in the contested audit trail.
    if (contradicted.length > 0 && (!input.arbiter || arbitrationFailed)) {
      const sourceByKind: Record<string, PlanningGapContradiction["source"]> = {
        resolved: "resolved-gap",
        fix: "suggested-fix",
        fact: "ground-truth",
        open: "prior-gap",
      };
      input.memory.contradictions = mergePlanningContradictions(
        input.memory.contradictions,
        contradicted.map((m) => ({
          gap: m.gap,
          conflictsWith: m.matchesPrior?.text ?? "(unspecified)",
          source: sourceByKind[m.matchesPrior?.kind ?? "open"] ?? "prior-gap",
          ...(m.note ? { note: m.note } : {}),
          leg: input.leg,
          at: new Date().toISOString(),
        })),
      );
      input.log(
        `--- Planning judge self-contradiction(s) detected (${contradicted.length}, unarbitrated) ---\n${contradicted
          .map((m) => `- ${m.gap}`)
          .join("\n")}`,
      );
    }
    input.memory.contested = contestedOut;
    const contestedSet = new Set(contestedOut);
    return {
      gaps: verdict.gaps.filter((gap) => !contestedSet.has(gap)),
      contested: contestedOut,
    };
  };
}
function tryBindResearchEngagementJudge(
  registry: LlmRegistry,
): ResearchEngagementJudgeFn | null {
  try {
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    return (input) =>
      judgeResearchEngagementViaLlm({
        endpoint,
        modelId,
        intentBlock: input.intentBlock,
        researchExcerpt: input.researchExcerpt,
        timeoutMs: 90_000,
      });
  } catch {
    return null;
  }
}

/**
 * Pure-LLM engagement-research overclaim check: a single judge call returns a
 * holistic verdict. A missing endpoint or judge error fails closed (reject).
 */
async function refineResearchEngagementIssues(
  registry: LlmRegistry,
  doc: string,
  intent: ChangeIntent,
): Promise<{ issues: string[]; warnings: string[] }> {
  const judgeFn = tryBindResearchEngagementJudge(registry);
  if (!judgeFn) {
    slog.warn(
      "research",
      "research-engagement judge unbound (classification role missing); failing closed",
    );
  }
  return researchEngagementQualityAsync(doc, intent, {
    judgeFn: judgeFn ?? undefined,
  });
}

/**
 * Refine the claim-vs-proof subset of phase-doc gate issues with the LLM
 * judge: deterministic validators flag, the judge arbitrates. Issues not
 * produced by validateRuntimeClaimProofs pass through untouched; a missing
 * endpoint keeps the deterministic set (fail closed).
 */
async function refineClaimProofGateIssues(
  registry: LlmRegistry,
  phaseDoc: string,
  issues: string[],
  opts?: { projectRoot?: string; phaseId?: string },
): Promise<{ issues: string[]; warnings: string[] }> {
  const deterministic = validateRuntimeClaimProofs(phaseDoc, opts);
  if (deterministic.length === 0) return { issues, warnings: [] };
  const judgeFn = tryBindClaimProofJudge(registry);
  if (!judgeFn) return { issues, warnings: [] };
  const refined = await validateRuntimeClaimProofsAsync(phaseDoc, {
    ...opts,
    judgeFn,
  });
  const claimSet = new Set(deterministic);
  const passthrough = issues.filter((i) => !claimSet.has(i));
  if (refined.warnings.length > 0) {
    slog.info("verify", "claim-vs-proof gap rejected by llm judge", {
      phaseId: opts?.phaseId,
      warnings: refined.warnings,
    });
  }
  return { issues: [...passthrough, ...refined.issues], warnings: refined.warnings };
}

export class ChangeOrchestrator {
  constructor(private readonly ctx: OrchestratorContext) {}

  /** Outcome of the last planning gate (self-heal fault routing). */
  private planningGateOutcome: {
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

  private resetPlanningGateOutcome(): void {
    this.planningGateOutcome = { faultLeg: "none", issues: [] };
  }

  /**
   * Render the Automated Checks authoring contract for this project's
   * resolved toolchain (node defaults when unconfigured). hasTestServices is
   * true when verify brings up backing services (declared or compose file
   * present) — it selects the infra-restart ban vs self-contained probe rule.
   */
  private planningCheckRules(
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
  private persistDiagnosis(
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
  private persistPlanningDeadlockDiagnosis(input: {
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
  private async diagnosisHistory(projectId: string): Promise<string[]> {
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
  private async detectIntentResearchConflict(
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

  private async buildCrossProjectDependencyPrompt(opts: {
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
  private async reverseEngineerBlueprint(input: {
    project: Project;
    reason: "open" | "reinit" | "validate_stale";
    operatorNotes?: string;
    forceRefresh?: boolean;
  }): Promise<{ doc: string; repaired: boolean; validationIssues: string[] }> {
    const { project, reason, operatorNotes, forceRefresh } = input;
    const inventory = buildProjectInventory(project.rootPath);
    slog.info("blueprint", "inventory ready", {
      projectId: project.id,
      reason,
      mustRead: inventory.mustReadPresent.length,
      apiRoutes: inventory.apiRoutes.length,
      dockerFiles: inventory.dockerFiles.length,
      treePaths: inventory.treePaths.length,
    });

    const basePrompt = `Reverse-engineer the EXISTING project at ${project.rootPath} into a complete living BLUEPRINT.md.

Reason: ${reason}${forceRefresh ? " (force refresh)" : ""}.
Ignore outdated mental models — ground every claim in files you read.

${operatorNotes?.trim()
  ? `## Operator notes / product intent (fold into Product summary; do not invent files)
${operatorNotes.trim()}
`
  : ""}
${blueprintContractPromptBlock()}

## Deterministic inventory (use this; still verify with tools)
${inventory.markdown}

## Required workflow
1. read_file each must-read path that exists (especially Docker/compose/SQL, package.json, schema, mastra, chat-tools, store).
2. Use grep_files / list_files for API routes, auth, tests, unused scaffolding.
3. Write the FULL structured BLUEPRINT (all required ## sections). Diagrams only inside Architecture.
4. End with BLUEPRINT_COMPLETE.

Output ONLY markdown starting with # Blueprint.`;

    const threadId = `${reason}-${project.id}-${Date.now()}`;
    let output = await runAgent(
      this.ctx.agents.blueprintAgent,
      basePrompt,
      project.id,
      threadId,
      { maxSteps: REVERSE_ENGINEER_MAX_STEPS },
    );

    let doc = extractMarkdownDocument(output);
    let validation = validateBlueprintDocument(doc);
    let repaired = false;

    if (!validation.ok) {
      slog.warn("blueprint", "validation failed; repair pass", {
        projectId: project.id,
        issues: validation.issues,
      });
      const repairPrompt = `Your previous BLUEPRINT failed the completeness check.

Issues:
${validation.issues.map((i) => `- ${i}`).join("\n")}
Missing headings: ${validation.missingHeadings.join(", ") || "(none)"}
Empty/thin sections: ${validation.emptySections.join(", ") || "(none)"}

Previous draft (fix it — do not leave thin sections):
${doc.slice(0, 12_000)}

Re-read must-read files from this inventory if needed:
Must-read present: ${inventory.mustReadPresent.join(", ")}
Docker files: ${inventory.dockerFiles.join(", ") || "(none)"}
SQL files: ${inventory.sqlFiles.join(", ") || "(none)"}
API routes: ${inventory.apiRoutes.join(", ") || "(none)"}

${blueprintContractPromptBlock()}

Output the FULL corrected BLUEPRINT starting with # Blueprint. End with BLUEPRINT_COMPLETE.`;

      output = await runAgent(
        this.ctx.agents.blueprintAgent,
        repairPrompt,
        project.id,
        `${threadId}-repair`,
        { maxSteps: REVERSE_ENGINEER_MAX_STEPS },
      );
      doc = extractMarkdownDocument(output);
      validation = validateBlueprintDocument(doc);
      repaired = true;
      if (!validation.ok) {
        slog.warn(
          "blueprint",
          "repair still incomplete; synthesizing structured blueprint from inventory",
          {
            projectId: project.id,
            issues: validation.issues,
          },
        );
        const synthesized = synthesizeBlueprintFromInventory({
          inventory,
          operatorNotes,
          llmDraft: doc,
        });
        writeBlueprintAndRoadmap(project.rootPath, synthesized);
        const after = validateBlueprintDocument(readBlueprint(project.rootPath));
        return {
          doc: readBlueprint(project.rootPath),
          repaired: true,
          validationIssues: after.ok ? [] : after.issues,
        };
      }
      slog.info("blueprint", "repair pass succeeded", { projectId: project.id });
    } else {
      slog.info("blueprint", "validation passed", { projectId: project.id });
    }

    writeBlueprintAndRoadmap(project.rootPath, output);
    return {
      doc: readBlueprint(project.rootPath),
      repaired,
      validationIssues: validation.ok ? [] : validation.issues,
    };
  }

  /**
   * First-access / open_project: greenfield (empty), reverse-engineer, or validate.
   */
  async openProject(input: {
    project: Project;
    forceRefresh?: boolean;
    intent?: string;
  }): Promise<OpenProjectResult> {
    const wallStart = Date.now();
    const { project, forceRefresh } = input;
    const intent = input.intent?.trim() ?? "";
    ensureSlopcontrolDir(project.rootPath);
    // Keep run artefacts on disk only: seeded before any `git add` on the
    // greenfield first commit and on every open of an existing repo.
    ensureSlopcontrolGitignore(project.rootPath);
    const harness = scaffoldLlmTestHarness(project.rootPath);
    if (harness.written.length > 0) {
      slog.info("open_project", "scaffolded LLM test harness", {
        projectId: project.id,
        written: harness.written,
      });
    }

    const empty = isProjectEmpty(project.rootPath);
    const existing = readBlueprint(project.rootPath);

    slog.info("open_project", "start", {
      projectId: project.id,
      rootPath: project.rootPath,
      empty,
      forceRefresh: Boolean(forceRefresh),
      hasBlueprint: Boolean(existing.trim()),
      hasIntent: Boolean(intent),
    });

    const withDuration = (
      result: OpenProjectResult,
    ): OpenProjectResult => {
      const durationMs = Date.now() - wallStart;
      slog.info("open_project", "done", {
        projectId: project.id,
        blueprintStatus: result.blueprintStatus,
        mode: result.mode,
        durationMs,
        duration: formatDurationMs(durationMs),
      });
      return {
        ...result,
        durationMs,
        duration: formatDurationMs(durationMs),
      };
    };

    // --- Greenfield: empty tree ---
    if (empty) {
      if (!intent && !forceRefresh) {
        return withDuration(
          emptyOpenResult(
            "needs_intent",
            "greenfield",
            "Project tree is empty. Provide intent (what to build) to create a greenfield BLUEPRINT.md.",
          ),
        );
      }
      if (!intent && forceRefresh && !existing.trim()) {
        return withDuration(
          emptyOpenResult(
            "needs_intent",
            "greenfield",
            "Force refresh on an empty project still requires intent.",
          ),
        );
      }

      ensureGitInitialized(project.rootPath);

      let archivePath: string | null = null;
      if (existing.trim()) {
        archivePath = archiveBlueprint(project.rootPath);
      }

      const prompt = `GREENFIELD open for an EMPTY project at ${project.rootPath}.

Product intent:
${intent || existing.slice(0, 500)}

There is no codebase to reverse-engineer. Design a living BLUEPRINT.md from the intent.

${blueprintContractPromptBlock()}

For greenfield, Phase 01 in ## Proposed Roadmap must be 01-scaffold (bootstrap repo, tooling, hello path).
Output ONLY markdown starting with # Blueprint. End with BLUEPRINT_COMPLETE.`;

      const output = await runAgent(
        this.ctx.agents.blueprintAgent,
        prompt,
        project.id,
        `greenfield-${project.id}-${Date.now()}`,
        { maxSteps: REVERSE_ENGINEER_MAX_STEPS },
      );

      writeBlueprintAndRoadmap(project.rootPath, output);
      if (!readRoadmap(project.rootPath).includes("01-scaffold")) {
        writeRoadmap(
          project.rootPath,
          `# Roadmap\n\n| Phase | Title | Status | Depends on |\n|-------|-------|--------|------------|\n| 01-scaffold | Scaffold project per BLUEPRINT | planned | |\n`,
        );
      }

      return withDuration({
        blueprintStatus: existing.trim() ? "updated" : "created",
        mode: "greenfield",
        archivePath,
        blueprintPreview: readBlueprint(project.rootPath).slice(0, 2000),
        roadmapPreview: readRoadmap(project.rootPath).slice(0, 1000),
        suggestedNextChange: "Scaffold the project per BLUEPRINT (01-scaffold)",
        message: "Greenfield blueprint created from intent.",
      });
    }

    // --- Existing codebase ---
    if (!existing.trim() || forceRefresh) {
      let archivePath: string | null = null;
      if (existing.trim()) {
        archivePath = archiveBlueprint(project.rootPath);
      }

      const { validationIssues } = await this.reverseEngineerBlueprint({
        project,
        reason: "open",
        operatorNotes: intent || undefined,
        forceRefresh,
      });

      return withDuration({
        blueprintStatus: existing.trim() ? "updated" : "created",
        mode: "existing",
        archivePath,
        blueprintPreview: readBlueprint(project.rootPath).slice(0, 2000),
        roadmapPreview: readRoadmap(project.rootPath).slice(0, 1000),
        message: validationIssues.length
          ? `Blueprint written with remaining gaps: ${validationIssues.join("; ")}`
          : undefined,
      });
    }

    // Validate existing blueprint against codebase + contract
    const existingValidation = validateBlueprintDocument(existing);
    const inventory = buildProjectInventory(project.rootPath);
    const prompt = `Validate this BLUEPRINT.md against the real codebase at ${project.rootPath}.

Existing BLUEPRINT.md:
${existing}

Contract check on existing doc: ${existingValidation.ok ? "PASS" : `FAIL — ${existingValidation.issues.join("; ")}`}

Deterministic inventory (partial):
- Must-read: ${inventory.mustReadPresent.join(", ")}
- Docker: ${inventory.dockerFiles.join(", ") || "(none)"}
- API routes: ${inventory.apiRoutes.slice(0, 30).join(", ") || "(none)"}

If the blueprint accurately covers architecture, stack, schema, infra/Docker, modules, skills/workflows, auth reality, and roadmap — AND passes the required sections — reply with FRESH on its own line then BLUEPRINT_COMPLETE (you may repeat the blueprint).
If it is outdated, incomplete, diagram-only, or missing required sections, reply with STALE on its own line, then the full corrected BLUEPRINT.md satisfying the contract, then BLUEPRINT_COMPLETE.

${blueprintContractPromptBlock()}`;

    const output = await runAgent(
      this.ctx.agents.blueprintAgent,
      prompt,
      project.id,
      `validate-${project.id}-${Date.now()}`,
      { maxSteps: REVERSE_ENGINEER_MAX_STEPS },
    );

    const isStale =
      !existingValidation.ok ||
      /^\s*STALE\s*$/m.test(output) ||
      (/\bSTALE\b/.test(output) && !/^\s*FRESH\s*$/m.test(output));

    if (isStale) {
      const archivePath = archiveBlueprint(project.rootPath);
      // If agent returned a full blueprint, prefer it; else run full reverse-engineer
      const candidate = extractMarkdownDocument(output);
      const candidateOk = validateBlueprintDocument(candidate).ok;
      if (candidateOk || candidate.length > existing.length) {
        writeBlueprintAndRoadmap(project.rootPath, output);
      } else {
        await this.reverseEngineerBlueprint({
          project,
          reason: "validate_stale",
          operatorNotes: intent || undefined,
        });
      }
      return withDuration({
        blueprintStatus: "updated",
        mode: "existing",
        archivePath,
        blueprintPreview: readBlueprint(project.rootPath).slice(0, 2000),
        roadmapPreview: readRoadmap(project.rootPath).slice(0, 1000),
      });
    }

    applyProposedRoadmap(project.rootPath, existing);
    return withDuration({
      blueprintStatus: "fresh",
      mode: "existing",
      archivePath: null,
      blueprintPreview: existing.slice(0, 2000),
      roadmapPreview: readRoadmap(project.rootPath).slice(0, 1000),
    });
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
    const wallStart = Date.now();
    const { project, notes } = input;

    if (isProjectEmpty(project.rootPath)) {
      throw new Error(
        "Cannot reinit an empty project from source. Use open_project with intent (greenfield) instead.",
      );
    }

    slog.info("reinit_project", "start", {
      projectId: project.id,
      rootPath: project.rootPath,
      hasNotes: Boolean(notes?.trim()),
    });

    ensureSlopcontrolDir(project.rootPath);
    ensureSlopcontrolGitignore(project.rootPath);
    const reset = resetProjectToPhaseZero(project.rootPath);
    slog.info("reinit_project", "archived prior planning", {
      projectId: project.id,
      archiveRoot: reset.archiveRoot,
      archivedBlueprint: reset.archivedBlueprint,
      archivedPhaseDirs: reset.archivedPhaseDirs,
      archivedRunDirs: reset.archivedRunDirs,
    });

    const { repaired, validationIssues } = await this.reverseEngineerBlueprint({
      project,
      reason: "reinit",
      operatorNotes: notes,
      forceRefresh: true,
    });

    const durationMs = Date.now() - wallStart;
    slog.info("reinit_project", "done", {
      projectId: project.id,
      durationMs,
      duration: formatDurationMs(durationMs),
      archiveRoot: reset.archiveRoot,
      repaired,
      validationIssues,
    });
    return {
      blueprintStatus: "updated",
      mode: "existing",
      archivePath: reset.archiveRoot,
      blueprintPreview: readBlueprint(project.rootPath).slice(0, 2000),
      roadmapPreview: readRoadmap(project.rootPath).slice(0, 1000),
      message: [
        `Project reinitialized. Archived prior planning to ${reset.archiveRoot}. Development reset to phase zero.`,
        repaired ? "Repair pass was applied after contract validation." : null,
        validationIssues.length
          ? `Remaining gaps: ${validationIssues.join("; ")}`
          : null,
      ]
        .filter(Boolean)
        .join(" "),
      suggestedNextChange:
        "Start the first phase from the new ROADMAP (will be 01-…)",
      durationMs,
      duration: formatDurationMs(durationMs),
      reset,
    };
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
    const { project, askId, message, history } = input;
    ensureSlopcontrolDir(project.rootPath);
    const historyBlock =
      history.length === 0
        ? "(no prior turns)"
        : history
            .slice(-12)
            .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 2_000)}`)
            .join("\n\n");

    const depPack = await this.buildCrossProjectDependencyPrompt({
      projectRoot: project.rootPath,
      message,
      listProjects: input.listProjects,
      dataDir: input.dataDir,
      includeAskBriefNudge: true,
    });

    const config = readProjectConfig(project.rootPath);
    const turnOverride = parseAskInvestigateTool(input.investigateTool);
    let intent: "auto" | "mastra" | "pi" = "auto";
    if (turnOverride !== "mastra" && turnOverride !== "pi") {
      intent = await this.classifyAskInvestigateIntent(message);
    }
    const engine = resolveAskInvestigateEngine({
      turnOverride,
      intent,
      projectPreference: config.askInvestigateTool ?? "auto",
    });
    input.onProgress?.({
      type: "status",
      summary: `ask investigating (${engine})`,
    });

    let findings = "";
    let dirtyWarning: string | null = null;
    if (engine === "pi") {
      try {
        const walked = await this.runPiAskInvestigate(input);
        findings = walked.findings;
        dirtyWarning = walked.dirtyWarning;
      } catch (error) {
        slog.warn("ask", "pi investigate failed; falling back to mastra tools", {
          askId,
          error: error instanceof Error ? error.message : String(error),
        });
        const mastra = await this.runMastraAskPresenceTurn(
          input,
          historyBlock,
          depPack,
        );
        findings = mastra.reply;
      }
    } else {
      const mastra = await this.runMastraAskPresenceTurn(
        input,
        historyBlock,
        depPack,
      );
      findings = mastra.reply;
    }

    return this.runAskJudge(input, findings, dirtyWarning);
  }

  private async classifyAskInvestigateIntent(
    message: string,
  ): Promise<"auto" | "mastra" | "pi"> {
    const classify = tryBindAskInvestigateEngineClassifier(this.ctx.registry);
    if (!classify || !message.trim()) return "auto";
    try {
      return await classify(message);
    } catch (error) {
      // Fail-closed to auto (→ project default → fast path). Never regex.
      slog.warn(
        "ask",
        "investigate-engine intent classification failed; using auto (no keyword fallback)",
        { error: error instanceof Error ? error.message : String(error) },
      );
      return "auto";
    }
  }

  private async runAskJudge(
    input: AskTurnInput,
    findings: string,
    dirtyWarning: string | null,
  ): Promise<{ reply: string }> {
    const { project, askId, message } = input;
    const productClip = clipBlueprintForAskAlign(
      readBlueprint(project.rootPath),
      4_000,
    );
    const judgePrompt = buildAskAlignJudgePrompt({
      operatorMessage: message,
      findings,
      productClip,
      dirtyWarning,
    });
    input.onProgress?.({
      type: "status",
      summary: "ask judging findings",
    });
    try {
      const judged = await runAgentLiveTurn(
        this.ctx.agents.judgeAgent,
        `Project ask conversation (askId=${askId}).\n\n${judgePrompt}`,
        project.id,
        `ask-judge-${askId}`,
        {
          maxSteps: 4,
          timeoutMs: 120_000,
          onProgress: input.onProgress,
          abortSignal: input.abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "ask judging findings",
        },
      );
      const judgedText = judged.reply.trim();
      return {
        reply:
          judgedText && judgedText !== EMPTY_LIVE_REPLY
            ? judgedText
            : findings.trim() || EMPTY_LIVE_REPLY,
      };
    } catch (error) {
      slog.warn("ask", "judge pass failed; returning investigation findings", {
        askId,
        error: error instanceof Error ? error.message : String(error),
      });
      return { reply: findings.trim() || EMPTY_LIVE_REPLY };
    }
  }

  private async runPlanInvestigateAndJudge(input: {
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
    const config = readProjectConfig(input.project.rootPath);
    const turnOverride = parseAskInvestigateTool(input.investigateTool);
    let intent: "auto" | "mastra" | "pi" = input.engineIntent ?? "auto";
    if (
      turnOverride !== "mastra" &&
      turnOverride !== "pi" &&
      intent === "auto"
    ) {
      intent = await this.classifyAskInvestigateIntent(input.message);
    }
    const engine = resolveAskInvestigateEngine({
      turnOverride,
      intent,
      projectPreference: config.askInvestigateTool ?? "auto",
    });
    input.onProgress?.({
      type: "status",
      summary: `plan investigating (${engine})`,
    });

    const askLike: AskTurnInput = {
      project: input.project,
      askId: input.loopId,
      message: input.message,
      history: [],
      onProgress: input.onProgress,
      abortSignal: input.abortSignal,
      listProjects: input.listProjects,
      dataDir: input.dataDir,
      investigateTool: input.investigateTool,
    };

    let findings = "";
    let dirtyWarning: string | null = null;
    const depPack = await this.buildCrossProjectDependencyPrompt({
      projectRoot: input.project.rootPath,
      message: input.message,
      listProjects: input.listProjects,
      dataDir: input.dataDir,
    });

    if (engine === "pi") {
      try {
        const walked = await this.runPiAskInvestigate(askLike);
        findings = walked.findings;
        dirtyWarning = walked.dirtyWarning;
      } catch (error) {
        slog.warn("plan-loop", "pi investigate failed; falling back to mastra", {
          loopId: input.loopId,
          error: error instanceof Error ? error.message : String(error),
        });
        const mastra = await this.runMastraAskPresenceTurn(
          askLike,
          "(plan loop — no prior turns)",
          depPack,
        );
        findings = mastra.reply;
      }
    } else {
      const mastra = await this.runMastraAskPresenceTurn(
        askLike,
        "(plan loop — no prior turns)",
        depPack,
      );
      findings = mastra.reply;
    }

    input.onProgress?.({
      type: "status",
      summary: "plan judging findings",
    });
    const productClip = clipBlueprintForAskAlign(
      readBlueprint(input.project.rootPath),
      4_000,
    );
    const judgePrompt = buildPlanInvestigateJudgePrompt({
      operatorMessage: input.message,
      findings,
      productClip,
      dirtyWarning,
    });
    try {
      const judged = await runAgentLiveTurn(
        this.ctx.agents.judgeAgent,
        `Plan loop investigate (loopId=${input.loopId}).\n\n${judgePrompt}`,
        input.project.id,
        `plan-judge-${input.loopId}-v`,
        {
          maxSteps: 4,
          timeoutMs: 120_000,
          onProgress: input.onProgress,
          abortSignal: input.abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "plan judging findings",
        },
      );
      const judgedText = judged.reply.trim();
      return judgedText && judgedText !== EMPTY_LIVE_REPLY
        ? judgedText
        : findings.trim();
    } catch (error) {
      slog.warn("plan-loop", "judge pass failed; using raw findings", {
        loopId: input.loopId,
        error: error instanceof Error ? error.message : String(error),
      });
      return findings.trim();
    }
  }

  private async runDevelopJudge(input: {
    project: Project;
    run: Run;
    phase: Phase;
    phaseDoc: string;
    iteration: number;
    codingOutput: string;
    changedFiles: string[];
    abortSignal?: AbortSignal;
  }): Promise<DevelopJudgeVerdict | null> {
    const {
      project,
      run,
      phase,
      phaseDoc,
      iteration,
      codingOutput,
      changedFiles,
      abortSignal,
    } = input;
    const prompt = buildDevelopJudgePrompt({
      phaseTitle: phase.title?.trim() || phase.description.slice(0, 80),
      brief: [phase.description, phaseDoc].filter(Boolean).join("\n\n"),
      codingOutput,
      changedFiles,
    });
    log(project, run, "--- Coding-turn judge ---");
    try {
      const judged = await runAgentLiveTurn(
        this.ctx.agents.judgeAgent,
        prompt,
        project.id,
        `dev-judge-${run.id}-${iteration}`,
        {
          maxSteps: 2,
          timeoutMs: 90_000,
          abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "coding-turn judge",
        },
      );
      const body = judged.reply.trim();
      if (!body || body === EMPTY_LIVE_REPLY) return null;
      appendAppendix(
        project.rootPath,
        phase.id,
        `## Iteration ${iteration} — coding-turn judge\n\n${body.slice(0, 4_000)}\n`,
      );
      log(project, run, body.slice(0, 2_000));
      return parseDevelopJudgeVerdict(body);
    } catch (error) {
      log(
        project,
        run,
        `--- Coding-turn judge skipped: ${error instanceof Error ? error.message : String(error)} ---`,
      );
      return null;
    }
  }

  /**
   * Pre-merge judge pass over the worktree change set when checks pass —
   * runs BEFORE merge so off-track deliveries never land on main.
   * The build loop's counterpart of the Ask judge's operator-facing reply.
   * Returns null on judge failure (checks remain the hard gate).
   */
  private async runDevelopCompletionJudge(input: {
    project: Project;
    run: Run;
    phase: Phase;
    phaseDoc: string;
    changedFiles: string[];
    checksSummary: string;
    abortSignal?: AbortSignal;
  }): Promise<DevelopJudgeVerdict | null> {
    const {
      project,
      run,
      phase,
      phaseDoc,
      changedFiles,
      checksSummary,
      abortSignal,
    } = input;
    const prompt = buildDevelopCompletionJudgePrompt({
      phaseTitle: phase.title?.trim() || phase.description.slice(0, 80),
      brief: [phase.description, phaseDoc].filter(Boolean).join("\n\n"),
      changedFiles,
      checksSummary,
    });
    log(project, run, "--- Pre-merge judge ---");
    try {
      const judged = await runAgentLiveTurn(
        this.ctx.agents.judgeAgent,
        prompt,
        project.id,
        `dev-judge-final-${run.id}`,
        {
          maxSteps: 2,
          timeoutMs: 90_000,
          abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "pre-merge judge",
        },
      );
      const body = judged.reply.trim();
      if (!body || body === EMPTY_LIVE_REPLY) return null;
      const verdict = parseDevelopJudgeVerdict(body);
      appendAppendix(
        project.rootPath,
        phase.id,
        `## Pre-merge judge — ${verdict.verdict ?? "unparsed"}\n\n${body.slice(0, 4_000)}\n`,
      );
      log(project, run, body.slice(0, 2_000));
      return verdict;
    } catch (error) {
      log(
        project,
        run,
        `--- Pre-merge judge skipped: ${error instanceof Error ? error.message : String(error)} ---`,
      );
      return null;
    }
  }

  private async runPiAskInvestigate(input: AskTurnInput): Promise<{
    findings: string;
    dirtyWarning: string | null;
  }> {
    const { project } = input;
    const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole("ask");
    const tool = getCodingTool("pi");
    input.onProgress?.({ type: "status", summary: "pi investigating" });
    const session = await tool.createSession({
      projectDir: project.rootPath,
      endpoint,
      modelId,
      mode: "investigate",
      onEvent: (event) => {
        if (event.type === "turn_start" || /tool/i.test(event.type)) {
          input.onProgress?.({
            type: "status",
            summary: clipAskProgress(`pi ${event.type}`, 160),
          });
        }
      },
    });
    try {
      const screens = seedScreensForAsk(project.rootPath, input.message);
      const prompt = buildPiInvestigatePrompt({
        operatorMessage: input.message,
        screenSeed: formatScreenSeed(screens),
      });
      const timeoutMs = resolveAskTurnTimeoutMs();
      const result = tool.runPromptWithSystem
        ? await tool.runPromptWithSystem(session, prompt, undefined, {
            timeoutMs,
          })
        : await tool.runPrompt(session, prompt, { timeoutMs });
      const changed = await tool.getChangedFiles(session);
      const dirtyWarning = formatInvestigateDirtyTree(changed);
      if (result.aborted && !result.output.trim()) {
        throw new Error(result.abortReason ?? "pi investigate aborted");
      }
      return {
        findings: result.output.trim() || "(empty pi findings)",
        dirtyWarning,
      };
    } finally {
      await tool.abort(session).catch(() => undefined);
    }
  }

  private async runMastraAskPresenceTurn(
    input: AskTurnInput,
    historyBlock: string,
    depPack: string,
  ): Promise<{ reply: string }> {
    const { project, askId, message } = input;
    const prompt = `Project ask conversation (askId=${askId}).
Investigate the operator question using the codebase. Return findings the judge will refine — cite paths. When shaping a change, include ## Task brief.

${planningDocsPointerForPresence()}
${depPack ? `\n${depPack}\n` : ""}
Recent conversation:
${historyBlock}

Operator message:
${message.trim()}`;

    const { reply } = await runAskAgentStream(
      this.ctx.agents.askAgent,
      prompt,
      project.id,
      `ask-${askId}`,
      {
        maxSteps: 12,
        timeoutMs: 240_000,
        onProgress: input.onProgress,
        abortSignal: input.abortSignal,
        narrationJudgeFn: tryBindNarrationJudge(this.ctx.registry),
      },
    );
    return { reply: reply.trim() || "(empty reply)" };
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
    const { project, loopId, brief, message, previousHtml, version } = input;
    ensureSlopcontrolDir(project.rootPath);
    const isContinue = version > 1 || Boolean(previousHtml?.trim());
    const desc = [brief, message ?? ""].filter(Boolean).join("\n");
    const continueText = message?.trim() || desc;
    const finishDesign = (opts: {
      html: string;
      notes: string;
      usedScaffold: boolean;
      reply?: string;
      noChange?: boolean;
    }) => ({
      html: opts.html,
      notes: opts.notes,
      usedScaffold: opts.usedScaffold,
      ...(opts.noChange ? { noChange: true as const } : {}),
      reply:
        (opts.reply ?? opts.notes).trim() ||
        `Design loop v${version} updated.`,
    });

    // Primary classification: LLM → structured ContinueIntent (start + continue).
    // Regex fallback only when registry/LLM unavailable.
    const classifyText = isContinue ? continueText : brief || desc;
    let continueIntent: ContinueIntent = CONTINUE_INTENT_DEFAULT;
    {
      const fallbackOnce = fallbackContinueIntentFromText(classifyText);
      const startFallback: ContinueIntent =
        !fallbackOnce.adoptTheme &&
        !fallbackOnce.reuseProjectDesign &&
        (fallbackOnce.scope === "sections" ||
          fallbackOnce.scope === "review") &&
        fallbackOnce.targets.length === 0
          ? {
              ...CONTINUE_INTENT_DEFAULT,
              scope: "full_revise",
              preserveChrome: false,
            }
          : { ...fallbackOnce, preserveChrome: false };
      try {
        const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole(
          "classification",
        );
        const classifyOnce = () =>
          classifyContinueIntentViaLlm({
            endpoint,
            modelId,
            message: classifyText,
            brief: isContinue ? brief : undefined,
            isStart: !isContinue,
            timeoutMs: 90_000,
          });
        try {
          continueIntent = await classifyOnce();
        } catch (firstErr) {
          const msg =
            firstErr instanceof Error ? firstErr.message : String(firstErr);
          if (/abort|timed out/i.test(msg)) {
            slog.warn("design-loop", "continue intent LLM aborted; retrying once", {
              loopId,
              isStart: !isContinue,
              error: msg,
            });
            continueIntent = await classifyOnce();
          } else {
            throw firstErr;
          }
        }
      } catch (err) {
        slog.warn("design-loop", "continue intent LLM failed; regex fallback", {
          loopId,
          isStart: !isContinue,
          error: err instanceof Error ? err.message : String(err),
        });
        continueIntent = isContinue ? fallbackOnce : startFallback;
      }
    }

    const marketingPlaceholder = /Landing placeholder opened by marketing loop/i.test(
      previousHtml ?? "",
    );
    const composeFromLibrary =
      readDesignLoopMeta(project.rootPath, loopId)?.composeFromLibrary === true;
    if (composeFromLibrary && marketingPlaceholder) {
      continueIntent = {
        ...continueIntent,
        scope: "full_revise",
        preserveChrome: false,
        inventLogo: false,
      };
    }

    // Review-only continue: the operator asked for analysis, not a revision
    // ("review the design", "does it meet requirements"). Do NOT regenerate —
    // return the current mock unchanged; the caller skips the version bump.
    // (A review once auto-bumped a new version whose regenerate saw a
    // truncated prior mock and rebuilt the missing half from stale memory.)
    if (isContinue && continueIntent.scope === "review") {
      const prior =
        previousHtml?.trim() ||
        readDesignLoopMockHtml(project.rootPath, loopId, version - 1) ||
        "";
      return finishDesign({
        html: prior,
        notes: "Review-only request — mock unchanged.",
        usedScaffold: false,
        reply:
          "Review-only request — the mock was not regenerated and no new version was created. " +
          "Review the current mock, then tell me the specific changes you want.",
        noChange: true,
      });
    }

    // Conceptual model scope from structured intent (no chat regex classify).
    {
      const metaNow = readDesignLoopMeta(project.rootPath, loopId);
      if (metaNow) {
        const priorScope = getDesignLoopScope(metaNow);
        const nextScope = isContinue
          ? applyContinueIntentToScope(
              priorScope,
              continueIntent,
              message?.trim() || desc,
            )
          : continueIntent.designScope?.kind ||
              continueIntent.designScope?.focus
            ? applyContinueIntentToScope(
                defaultProductScope("start"),
                continueIntent,
                brief || desc,
              )
            : defaultProductScope("start");
        if (
          nextScope.kind !== priorScope.kind ||
          nextScope.focus !== priorScope.focus ||
          !metaNow.scope
        ) {
          writeDesignLoopMeta(
            project.rootPath,
            withUpdatedScope(metaNow, nextScope),
          );
          slog.info("design-loop", "conceptual model scope updated", {
            loopId,
            kind: nextScope.kind,
            focus: nextScope.focus,
            preserve: nextScope.preserve,
          });
        }
      }
    }

    // Invent/replace: clear prior logo pin so generate_image + force-pin cannot
    // restore the superseded mark. Skip when asset recipe edits the existing pin.
    if (
      isContinue &&
      continueIntent.inventLogo &&
      !(continueIntent.assetOps?.length > 0)
    ) {
      try {
        unpinDesignLoopSelection({
          projectRoot: project.rootPath,
          loopId,
          slot: "logo",
        });
        slog.info("design-loop", "unpinned logo for invent continue", {
          loopId,
        });
      } catch {
        /* best-effort */
      }
    } else if (message?.trim()) {
      const pinnedByChat = maybeAutoPinFromOperatorMessage({
        projectRoot: project.rootPath,
        loopId,
        message,
      });
      if (pinnedByChat) {
        const logo = getDesignLoopSelections(pinnedByChat).find(
          (s) => s.slot === "logo",
        );
        slog.info("design-loop", "chat pinned selection", {
          loopId,
          slot: logo?.slot ?? "logo",
          asset: logo?.asset,
          conceptId: logo?.conceptId,
        });
      }
    }
    if (
      isContinue &&
      previousHtml?.trim() &&
      !continueIntent.inventLogo
    ) {
      maybeAutoPinDominantLogoFromMock({
        projectRoot: project.rootPath,
        loopId,
        previousHtml,
      });
    }
    try {
      refreshDesignLoopConcepts({
        projectRoot: project.rootPath,
        loopId,
        version: Math.max(1, version - (isContinue ? 1 : 0)),
      });
    } catch {
      /* catalog best-effort */
    }

    let pinnedLogo =
      getDesignLoopSelections(
        readDesignLoopMeta(project.rootPath, loopId),
      ).find((s) => s.slot === "logo")?.asset ?? null;

    // Live site inventory (nav/tokens/routes/assets) — authoritative for mocks.
    let siteInventory = buildLiveSiteInventory(project.rootPath);
    try {
      siteInventory = writeLiveSiteInventory(
        project.rootPath,
        loopId,
        siteInventory,
      );
    } catch {
      /* best-effort persist */
    }
    // siteInventoryBlock rebuilt after share import (authority depends on SHARED).
    let siteInventoryBlock = formatLiveSiteInventoryPromptBlock(siteInventory);

    // Facet carve-outs from the operator's intent: what is being REPLACED on
    // this loop. Everything else inherits by default.
    const excludeFacets = continueIntent.replaceDesignFacets;

    // Brand assets carry BY DEFAULT: pinned assets from the latest accepted/
    // implemented loop seed every fresh loop (strict — pins only, accepted
    // loops only). The intent's replaceDesignFacets carve out the logo pin
    // ("new logo") and/or non-logo graphics ("new graphics").
    if (composeFromLibrary) {
      try {
        seedMarketingDesignLoop({
          projectRoot: project.rootPath,
          loopId,
          projectId: project.id,
          dataDir: input.dataDir ?? this.ctx.dataDir,
          listProjects: input.listProjects,
        });
      } catch (err) {
        slog.warn("design-loop", "marketing design seed failed", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    let brandAssetsImport = readProjectBrandAssetsImport(
      project.rootPath,
      loopId,
    );
    if (!brandAssetsImport) {
      try {
        const brand = pickProjectBrandAssets(project.rootPath, {
          excludeLoopId: loopId,
        });
        if (brand) {
          brandAssetsImport = importProjectBrandAssetsIntoLoop({
            projectRoot: project.rootPath,
            loopId,
            brand,
            excludeFacets,
          });
          slog.info("design-loop", "carried pinned brand assets", {
            loopId,
            sourceLoopId: brand.sourceLoopId,
            assets: brandAssetsImport.assets,
            excluded: excludeFacets,
          });
        }
      } catch (err) {
        slog.warn("design-loop", "brand asset carry failed", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    const brandAssetsBlock = formatBrandAssetsPromptBlock(brandAssetsImport);

    // Deterministic icon-pack derive + patch before any agent rewrite.
    let workingPreviousHtml =
      composeFromLibrary && marketingPlaceholder ? "" : previousHtml;
    // Same-project prior design (theme tokens + mock + logos) inherits BY
    // DEFAULT on fresh loops — operators should not have to ask. Overrides:
    // freshDesign (clean slate) skips it entirely; replaceDesignFacets carve
    // out theme/layout/logo; an explicit sibling adoption takes precedence
    // (SHARED DESIGN outranks PRIOR DESIGN below).
    let priorDesignImport = readProjectPriorDesignImport(project.rootPath, loopId);
    const siblingIntent = Boolean(
      continueIntent.adoptTheme ||
        continueIntent.adoptChrome ||
        continueIntent.shareFrom?.trim(),
    );
    const wantsPriorDesign = !continueIntent.freshDesign && !siblingIntent;
    if (wantsPriorDesign && !priorDesignImport) {
      try {
        const prior = pickProjectPriorDesign(project.rootPath, {
          excludeLoopId: loopId,
        });
        if (prior) {
          priorDesignImport = importProjectPriorDesignIntoLoop({
            projectRoot: project.rootPath,
            loopId,
            prior,
            excludeFacets,
          });
          slog.info("design-loop", "seeded prior project design", {
            loopId,
            kind: prior.kind,
            sourceLoopId: prior.loopId,
            sourcePhaseId: prior.phaseId,
            hasMock: Boolean(priorDesignImport.mockHtml?.trim()),
            tokenChars: priorDesignImport.tokensCss.length,
            excluded: excludeFacets,
          });
        } else {
          slog.info("design-loop", "no prior design found to inherit", {
            loopId,
          });
        }
      } catch (err) {
        slog.warn("design-loop", "prior project design seed failed", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    // Facet filters can hollow out an import (e.g. only logos were available
    // and "logo" is being replaced) — treat an empty record as no import.
    if (
      priorDesignImport &&
      !priorDesignImport.tokensCss.trim() &&
      !priorDesignImport.mockHtml?.trim() &&
      !priorDesignImport.logoAssetPaths.length
    ) {
      priorDesignImport = null;
    }
    if (
      !composeFromLibrary &&
      !workingPreviousHtml?.trim() &&
      priorDesignImport?.mockHtml?.trim()
    ) {
      workingPreviousHtml = priorDesignImport.mockHtml;
    }
    let assetPatchNotes = "";
    // LLM-first: run only assetOps from classified intent (LLM success or
    // full regex fallback after classify failure). Never re-infer from chat.
    const assetOps =
      !continueIntent.inventLogo && continueIntent.assetOps?.length
        ? continueIntent.assetOps
        : [];
    if (isContinue && assetOps.length && workingPreviousHtml?.trim()) {
      let primaryLogo = pinnedLogo ?? undefined;
      for (const op of assetOps) {
        try {
          if (op === "make_transparent") {
            const source =
              primaryLogo ||
              dominantMockLogoAsset(workingPreviousHtml) ||
              undefined;
            if (!source) {
              slog.warn("design-loop", "make_transparent skipped; no logo asset", {
                loopId,
              });
              continue;
            }
            const result = await makeTransparentDesignAsset({
              projectRoot: project.rootPath,
              loopId,
              sourceFilename: source,
            });
            const outName = basename(result.relativePath);
            primaryLogo = outName;
            pinDesignLoopLogoAsset({
              projectRoot: project.rootPath,
              loopId,
              asset: outName,
              label: outName.replace(/\.[^.]+$/, ""),
            });
            workingPreviousHtml = patchMockForAssetContinue({
              previousHtml: workingPreviousHtml,
              loopId,
              primaryLogoAsset: outName,
            });
            const fallbackNote = result.usedCircularFallback
              ? " (circular fallback)"
              : "";
            assetPatchNotes = [
              assetPatchNotes,
              `Alpha ${outName} from ${result.sourceFilename}${fallbackNote}.`,
            ]
              .filter(Boolean)
              .join(" ");
            slog.info("design-loop", "asset recipe make_transparent", {
              loopId,
              source: result.sourceFilename,
              out: outName,
              usedCircularFallback: result.usedCircularFallback ?? false,
              keyRgb: result.keyRgb,
              threshold: result.threshold,
            });
          } else if (op === "circular_mask") {
            const source =
              primaryLogo ||
              dominantMockLogoAsset(workingPreviousHtml) ||
              undefined;
            if (!source) {
              slog.warn("design-loop", "circular_mask skipped; no logo asset", {
                loopId,
              });
              continue;
            }
            const result = await circularMaskDesignAsset({
              projectRoot: project.rootPath,
              loopId,
              sourceFilename: source,
            });
            const outName = basename(result.relativePath);
            primaryLogo = outName;
            pinDesignLoopLogoAsset({
              projectRoot: project.rootPath,
              loopId,
              asset: outName,
              label: outName.replace(/\.[^.]+$/, ""),
            });
            workingPreviousHtml = patchMockForAssetContinue({
              previousHtml: workingPreviousHtml,
              loopId,
              primaryLogoAsset: outName,
            });
            assetPatchNotes = [
              assetPatchNotes,
              `Circular cut-out ${outName} from ${result.sourceFilename}.`,
            ]
              .filter(Boolean)
              .join(" ");
            slog.info("design-loop", "asset recipe circular_mask", {
              loopId,
              source: result.sourceFilename,
              out: outName,
            });
          } else if (op === "derive_icon_pack") {
            const pack = await deriveIconPackFromAsset({
              projectRoot: project.rootPath,
              loopId,
              preferredFilename: primaryLogo ?? undefined,
              prefix: `icon-v${version}`,
            });
            primaryLogo = pack.sourceFilename || primaryLogo;
            workingPreviousHtml = patchMockForAssetContinue({
              previousHtml: workingPreviousHtml,
              loopId,
              primaryLogoAsset: pack.sourceFilename || primaryLogo,
              iconPackFiles: pack.files,
            });
            const redirectNote = pack.redirectedFrom
              ? ` (source redirected from ${pack.redirectedFrom} → ${pack.sourceFilename})`
              : "";
            assetPatchNotes = [
              assetPatchNotes,
              `Icon pack ${pack.files.length} sizes from ${pack.sourceFilename}${redirectNote}.`,
            ]
              .filter(Boolean)
              .join(" ");
            slog.info("design-loop", "asset recipe derive_icon_pack", {
              loopId,
              source: pack.sourceFilename,
              sizes: pack.files.length,
            });
          }
        } catch (err) {
          slog.warn("design-loop", `asset recipe ${op} failed; continuing`, {
            loopId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      // Refresh pin after recipe for later prompt / force-pin.
      pinnedLogo =
        getDesignLoopSelections(
          readDesignLoopMeta(project.rootPath, loopId),
        ).find((s) => s.slot === "logo")?.asset ?? pinnedLogo;
    }

    // Deterministic nav align from live inventory (no agent rewrite).
    if (
      isContinue &&
      continueIntent.navAlign &&
      workingPreviousHtml?.trim() &&
      siteInventory.nav.length > 0
    ) {
      workingPreviousHtml = patchMockNavFromInventory(
        workingPreviousHtml,
        siteInventory.nav,
      );
      const navNote = `Nav aligned to live site: ${siteInventory.nav
        .map((n) => n.label)
        .join(", ")}.`;
      assetPatchNotes = [assetPatchNotes, navNote].filter(Boolean).join(" ");
      const navHtml = pinnedLogo
        ? patchMockForAssetContinue({
            previousHtml: workingPreviousHtml,
            loopId,
            primaryLogoAsset: pinnedLogo,
          })
        : workingPreviousHtml;
      return finishDesign({
        html: navHtml,
        notes: `${assetPatchNotes} Prior layout/shell preserved.`,
        usedScaffold: false,
      });
    }

    // Skip agent rewrite when asset-only OR preserve-only (no nav-align left to do).
    if (
      isContinue &&
      workingPreviousHtml?.trim() &&
      (continueIntent.scope === "assets_only" ||
        (continueIntent.preserveChrome &&
          continueIntent.wantsAssetEdit &&
          (continueIntent.assetOps?.length > 0 ||
            /\bicon\s*pack|favicon|browser\s*pack|alpha|transparent\b/i.test(
              message ?? desc,
            )) &&
          !continueIntent.navAlign))
    ) {
      const assetHtml = pinnedLogo
        ? patchMockForAssetContinue({
            previousHtml: workingPreviousHtml,
            loopId,
            primaryLogoAsset: pinnedLogo,
          })
        : workingPreviousHtml;
      return finishDesign({
        html: assetHtml,
        notes: `Asset-only continue: ${assetPatchNotes || "prior mock preserved"}. Prior layout/nav/shell preserved.`,
        usedScaffold: false,
      });
    }

    const wantThemeExcerpts =
      !isContinue || descriptionMentionsBrandTheming(desc);
    // Project brand tokens/logos/landing are covered by LIVE SITE inventory.
    const siblingPack = buildSiblingBrandRefPack({
      projectRoot: project.rootPath,
      description: desc,
      includeTokenExcerpts: wantThemeExcerpts,
    });
    const blueprint =
      isContinue ? "" : readBlueprint(project.rootPath);
    const reviseBlock = workingPreviousHtml?.trim()
      ? formatDesignLoopReviseBlock({
          projectRoot: project.rootPath,
          projectId: project.id,
          loopId,
          previousHtml: workingPreviousHtml,
          maxHtmlChars: 96_000,
        })
      : "(no previous mock — create v1)";
    const selectionsBlock = formatDesignLoopSelectionsPromptBlock({
      projectRoot: project.rootPath,
      loopId,
      version: previousHtml ? Math.max(1, version - 1) : version,
      inventLogo: continueIntent.inventLogo,
    });
    const needsMedia = designLoopNeedsMediaTools(continueIntent);
    const needsEdit =
      continueIntent.wantsAssetEdit && !continueIntent.inventLogo;
    const modeBlock =
      isContinue ||
      continueIntent.reuseProjectDesign ||
      continueIntent.freshDesign ||
      continueIntent.replaceDesignFacets.length > 0 ||
      continueIntent.adoptTheme ||
      continueIntent.adoptChrome ||
      continueIntent.inventLogo
        ? formatContinueIntentPromptBlock(continueIntent)
        : "";

    // Sibling share: gated by structured adoptTheme / adoptChrome / shareFrom / absolute path.
    // Resolver may match registered names; intent is never inferred from palette alone.
    // (reuseProjectDesign no longer gates this out — same-project inherit is the
    // default, and an explicit sibling adoption takes precedence over it.)
    const shareText = (isContinue ? message : brief || desc)?.trim() ?? "";
    let siblingShareImported = false;
    if (shareText) {
      const mentionsPath = extractSiblingProjectPaths(shareText).length > 0;
      const wantsSharedDesign =
        continueIntent.adoptTheme ||
        continueIntent.adoptChrome ||
        Boolean(continueIntent.shareFrom?.trim()) ||
        mentionsPath;
      if (wantsSharedDesign) {
        const hint = continueIntent.shareFrom?.trim() ?? "";
        let detected =
          hint.length > 0
            ? resolveDesignShareSource({
                targetRoot: project.rootPath,
                fromName: hint.startsWith("/") ? undefined : hint,
                fromRootPath: hint.startsWith("/") ? hint : undefined,
                listProjects: input.listProjects,
                findProjectByRootPath: input.findProjectByRootPath,
              })
            : null;
        if (!detected) {
          // Registry package→project link (deterministic, authoritative).
          detected = resolveShareSourceFromRegistryPackage({
            targetRoot: project.rootPath,
            text: shareText,
            dataDir: input.dataDir ?? this.ctx.dataDir,
            listProjects: input.listProjects,
            findProjectByRootPath: input.findProjectByRootPath,
          });
        }
        if (!detected && !hint) {
          // Only regex-guess when the LLM produced no shareFrom. A set shareFrom
          // that fails exact resolution means the project isn't registered — do
          // NOT guess a different (wrong) project via regex.
          detected = detectShareSourceFromText({
            targetRoot: project.rootPath,
            text: shareText,
            listProjects: input.listProjects,
            findProjectByRootPath: input.findProjectByRootPath,
          });
        }
        if (detected) {
          try {
            const share = readShareableDesign(detected);
            if (share) {
              importDesignShareIntoLoop({
                targetRoot: project.rootPath,
                loopId,
                share,
              });
              siblingShareImported = true;
              slog.info("design-loop", "auto-imported shared design from chat", {
                loopId,
                from: detected.name ?? detected.rootPath,
              });
            } else {
              slog.warn("design-loop", "chat named a source with nothing shareable", {
                loopId,
                from: detected.name ?? detected.rootPath,
              });
            }
          } catch (err) {
            slog.warn("design-loop", "auto design-share import failed", {
              loopId,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        } else if (
          continueIntent.adoptTheme ||
          continueIntent.adoptChrome ||
          mentionsPath
        ) {
          slog.warn("design-loop", "adopt-theme intent but no resolvable source in message", {
            loopId,
            shareFrom: hint || undefined,
          });
        }
      }
    }

    // Cross-project SHARED DESIGN outranks LIVE SITE; PRIOR DESIGN same for same-project reuse.
    const sharedImport = readSharedDesignImport(project.rootPath, loopId);
    const sharedDesignBlock = formatSharedDesignPromptBlock(sharedImport);
    // When sibling was just imported, prefer SHARED; otherwise expose PRIOR DESIGN.
    const priorDesignBlock =
      siblingShareImported || sharedDesignBlock
        ? ""
        : formatProjectPriorDesignPromptBlock(priorDesignImport);
    const sharedDesignActive =
      Boolean(sharedDesignBlock) ||
      Boolean(priorDesignBlock) ||
      Boolean(brandAssetsImport?.assets.length) ||
      continueIntent.adoptTheme ||
      continueIntent.adoptChrome ||
      continueIntent.reuseProjectDesign;
    siteInventoryBlock = formatLiveSiteInventoryPromptBlock(siteInventory, 6_500, {
      sharedDesignActive,
    });
    if (sharedDesignBlock) {
      slog.info("design-loop", "shared design import active", {
        loopId,
        from: sharedImport?.source.name ?? sharedImport?.source.rootPath,
      });
    } else if (priorDesignBlock) {
      slog.info("design-loop", "prior project design active", {
        loopId,
        kind: priorDesignImport?.kind,
        sourceLoopId: priorDesignImport?.sourceLoopId,
      });
    }

    // Shared design elements: DependencyIntent (multi + import-all), not agent MCP.
    // adoptChrome also ensures theme-toggle from shareFrom when resolvable.
    {
      const elText = (isContinue ? message : brief || desc)?.trim() ?? "";
      if (elText || continueIntent.adoptChrome) {
        try {
          let depIntent: DependencyIntent | null = null;
          if (elText) {
            try {
              const { endpoint, modelId } =
                this.ctx.registry.resolveEndpointForRole("classification");
              depIntent = await classifyDependencyIntentViaLlm({
                endpoint,
                modelId,
                message: elText,
                timeoutMs: 90_000,
              });
            } catch (err) {
              slog.error(
                "design-loop",
                "dependency intent LLM failed; no regex fallback",
                { error: err instanceof Error ? err.message : String(err) },
              );
              depIntent = null;
            }
          }
          const catalog = buildCrossProjectCatalog({
            targetRoot: project.rootPath,
            dataDir: input.dataDir ?? this.ctx.dataDir,
            listProjects: input.listProjects,
          });
          const toImport = depIntent
            ? listElementsToAutoImport({
                intent: depIntent,
                catalog,
                message: elText,
              })
            : [];
          if (
            continueIntent.adoptChrome &&
            !toImport.some((e) => e.id === "theme-toggle")
          ) {
            toImport.push({
              id: "theme-toggle",
              fromProject:
                continueIntent.shareFrom?.trim() ||
                depIntent?.importAllElementsFrom ||
                undefined,
            });
          }
          if (
            continueIntent.adoptChrome &&
            !toImport.some((e) => e.id === "menubar") &&
            (depIntent?.importAllElementsFrom ||
              continueIntent.shareFrom?.trim())
          ) {
            toImport.push({
              id: "menubar",
              fromProject:
                continueIntent.shareFrom?.trim() ||
                depIntent?.importAllElementsFrom ||
                undefined,
            });
          }
          for (const item of toImport) {
            const from = item.fromProject?.trim();
            const elBundle = resolveDesignElement({
              elementId: item.id,
              targetRoot: project.rootPath,
              dataDir: input.dataDir ?? this.ctx.dataDir,
              listProjects: input.listProjects,
              origin: from
                ? from.toLowerCase() === "registry"
                  ? "registry"
                  : `project:${from}`
                : undefined,
            });
            if (elBundle) {
              importDesignElementIntoLoop({
                targetRoot: project.rootPath,
                loopId,
                bundle: elBundle,
                origin: elBundle.meta.sourceRootPath ? "project" : "registry",
                sourceName: elBundle.meta.sourceRootPath
                  ? basename(elBundle.meta.sourceRootPath)
                  : from || "registry",
                dataDir: input.dataDir ?? this.ctx.dataDir,
                consumerProjectId: project.id,
                listProjects: input.listProjects,
              });
              slog.info("design-loop", "auto-imported shared element from chat", {
                loopId,
                elementId: elBundle.meta.id,
                version: elBundle.meta.version,
                reason: depIntent?.importAllElementsFrom
                  ? "import_all"
                  : depIntent
                    ? "dependency_intent"
                    : "adopt_chrome",
              });
            } else {
              slog.warn(
                "design-loop",
                "shared element not found in sibling/registry (extract/publish first)",
                {
                  loopId,
                  elementId: item.id,
                  from: from || undefined,
                },
              );
            }
          }
          // Landing import-all: drop stale dashboard pins so apply/judge aren't poisoned.
          {
            const priorHtmlForDash =
              workingPreviousHtml ?? previousHtml ?? "";
            const priorHasDashboardEarly =
              /\b(?:dashboard-layout|dashboard-shell|dashboard-sidebar)\b/i.test(
                priorHtmlForDash,
              );
            if (
              depIntent?.importAllElementsFrom &&
              !priorHasDashboardEarly &&
              !/\bdashboard\b/i.test(elText)
            ) {
              const kept = unpinDesignElementsFromLoop({
                projectRoot: project.rootPath,
                loopId,
                elementIds: ["dashboard-shell", "dashboard-sidebar"],
              });
              slog.info(
                "design-loop",
                "pruned stale dashboard element pins for landing import-all",
                {
                  loopId,
                  remaining: kept.map((e) => e.id),
                },
              );
            }
          }
        } catch (err) {
          slog.warn("design-loop", "element auto-import failed", {
            loopId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
    const loopMetaForScope = readDesignLoopMeta(project.rootPath, loopId);
    const conceptualScope = getDesignLoopScope(loopMetaForScope);
    // A dashboard-surface loop (screen focus "dashboard" or a dashboard brief)
    // must apply the pinned dashboard-shell/dashboard-sidebar elements. The
    // element-merger otherwise only applies them when the agent's raw HTML
    // already contains a dashboard-* class token — which sections-only renders
    // (and v2/v3/v4 here) omit, so the shell/sidebar keep getting dropped.
    const isDashboardSurface =
      conceptualScope?.focus === "dashboard" ||
      /\bdashboard\b/i.test(conceptualScope?.focus ?? "") ||
      /\bdashboard\b/i.test(brief ?? "");
    const loopElements = readDesignLoopElements(project.rootPath, loopId);
    // Prompt: prefer landing chrome snippets; omit dashboard bodies unless the
    // loop is a dashboard surface (scope/brief) or the prior mock has them.
    const priorHasDashboard = /\b(?:dashboard-layout|dashboard-shell|dashboard-sidebar)\b/i.test(
      workingPreviousHtml ?? previousHtml ?? "",
    );
    const elementsForPrompt =
      isDashboardSurface || priorHasDashboard
        ? loopElements
        : loopElements.filter((e) => !/^dashboard-/i.test(e.id));
    const elementsBlock = formatDesignElementsPromptBlock(elementsForPrompt, {
      projectRoot: project.rootPath,
      loopId,
    });

    const inventCount = continueIntent.inventLogo
      ? Math.max(1, Math.min(12, continueIntent.inventLogoCount ?? 1))
      : 1;
    const htmlReturnRule = composeFromLibrary
      ? "Return a short rationale then a complete self-contained HTML document in a ```html fence. Embed every SHARED ELEMENTS snippet and the pinned logo file. Do not invent a replacement menubar, theme control, sign-in, or logo. Do not revise an older dashboard into this page."
      : continueIntent.scope === "assets_only" || continueIntent.scope === "nav_align"
        ? "Prefer MOCK_ASSETS_ONLY (no full HTML). If you return HTML, keep prior mock; only asset src / icon-pack / LIVE SITE nav updates."
        : continueIntent.inventLogo && inventCount > 1
          ? `Return a complete HTML document based on the prior mock — call generate_image (inventNew=true) exactly ${inventCount} times with distinct styles/filenames; embed a logo-card / Concept grid of all ${inventCount} variants; do NOT pin_logo. Nav must match LIVE SITE.`
          : continueIntent.inventLogo
            ? "Return a complete HTML document based on the prior mock — invent a NEW logo via generate_image (inventNew=true) + pin_logo; do not re-embed the superseded pin. Nav must match LIVE SITE."
          : continueIntent.scope === "full_revise"
            ? "Return a short rationale (1–3 sentences) then a complete self-contained HTML document in a ```html fence. Nav must match LIVE SITE inventory."
            : "Return a complete HTML document based on the prior mock — preserve hero, tokens, shell, and pinned logos; change only requested sections/targets. Nav must match LIVE SITE.";

    const priorMockForTheme =
      workingPreviousHtml?.trim() ||
      previousHtml?.trim() ||
      (version > 1
        ? readDesignLoopMockHtml(project.rootPath, loopId, version - 1)
        : null) ||
      "";
    const themeFromPrior = priorMockForTheme
      ? extractThemeContractFromHtml(priorMockForTheme, {
          request: brief,
          notes: message ?? "",
        })
      : extractThemeContractFromHtml("", {
          request: `${brief}\n${message ?? ""}`,
        });
    // Soft theme contract from ask text when mock not yet dual-mode
    const themeForPrompt =
      themeFromPrior ??
      (/\bdark\b/i.test(desc) && /\blight\b/i.test(desc)
        ? extractThemeContractFromHtml(
            `<html data-theme="dark"><style>:root{--background:#0A0A0A;--foreground:#F5F0E8}[data-theme="light"]{--background:#FDF8F3;--foreground:#1A1510}</style><button class="theme-toggle">Dark / Light</button></html>`,
            { request: desc },
          )
        : null);
    const conceptualModelBlock = formatConceptualModelPromptBlock({
      scope: conceptualScope,
      theme: themeForPrompt,
      forMock: true,
    });

    const authorityCritical = sharedDesignBlock
      ? "CRITICAL: SHARED DESIGN (or adopt-theme sibling excerpts) is authoritative for palette, tokens, dual theme, and logos. LIVE SITE is authoritative for nav labels/hrefs, routes, and extracted screen copy only — do not invent menu items or purple/cream palettes. For screens with extracted headings/columns/fields/buttons, use that copy verbatim."
      : priorDesignBlock
        ? "CRITICAL: PRIOR DESIGN (this project's existing theming / DESIGN_PACK) is authoritative for palette, tokens, dual theme, and logos. Revise from the prior mock when provided. LIVE SITE is authoritative for nav labels/hrefs, routes, and extracted screen copy only — do not invent a new purple/cream palette."
        : sharedDesignActive
          ? "CRITICAL: Shared/prior design authority applies for palette and tokens. LIVE SITE wins for nav/routes/screen copy only."
          : "CRITICAL: LIVE SITE inventory below is authoritative for nav labels/hrefs, routes, tokens, logos, and extracted screen copy / entity fields. Do not invent menu items. For screens with extracted headings/columns/fields/buttons, use that copy verbatim — do not lorem-ipsum. Invent content only for routes with no extraction. Sibling cues are secondary.";

    const prompt = `Design loop ${loopId} — produce version v${version} mock HTML.

${authorityCritical}
Current loopId (required for media tools): ${loopId}
${modeBlock ? `${modeBlock}\n` : ""}${conceptualModelBlock}

${needsEdit
  ? "Operator asked for an IMAGE EDIT (alpha/icon pack/resize). Call make_transparent / derive_icon_pack / resize_image — do NOT generate_image. Prefer pinned / true RGBA sources."
  : continueIntent.inventLogo && inventCount > 1
    ? `Operator asked for ${inventCount} NEW logo variants. Call generate_image with inventNew=true exactly ${inventCount} times (distinct styles/filenames), embed a logo-card / Concept grid of all of them, and do NOT pin_logo — operator will choose later.`
    : continueIntent.inventLogo
    ? "Operator asked for a NEW logo. Call generate_image with inventNew=true, embed the new relativePath, then pin_logo that filename. Do not reuse the superseded pin."
    : composeFromLibrary
      ? "This marketing landing composes from SHARED ELEMENTS and the pinned logo already in this loop. Reuse the existing palette. Do not invent a new brand system and do not turn an older dashboard mock into the page."
    : priorDesignImport || brandAssetsImport?.assets.length
      ? "This loop inherits the project's current design (PRIOR DESIGN / BRAND ASSETS above — no express reuse ask needed). Prefer those tokens/logos and revise from the prior mock — do not invent a new brand system. Replace ONLY what the operator's intent carved out."
      : "When inventing a new mark, call generate_image with inventNew=true if a logo was previously pinned. For stock photos use search_images / import_image. For look critique use review_look."}
Otherwise prefer writing the mock with few or zero tool calls.

${selectionsBlock}

${brandAssetsBlock ? `${brandAssetsBlock}\n` : ""}${sharedDesignBlock ? `${sharedDesignBlock}\n` : ""}${priorDesignBlock ? `${priorDesignBlock}\n` : ""}${elementsBlock ? `${elementsBlock}\n` : ""}${siteInventoryBlock ? `${siteInventoryBlock}\n` : ""}
Brief:
${clipPromptSection("brief", brief, 3_000)}

${message?.trim() ? `Operator feedback:\n${clipPromptSection("feedback", message, 3_000)}\n` : ""}
${reviseBlock}

${siblingPack ? `${siblingPack}\n` : ""}${
      isContinue
        ? ""
        : `BLUEPRINT (excerpt):\n${clipPromptSection("BLUEPRINT.md", blueprint, 3_000)}\n`
    }
${htmlReturnRule}
Inline CSS with :root tokens drawn from this project / sibling excerpts when present (or keep tokens from the previous mock). When the conceptual model includes theme modes, also include a [data-theme="light"] block remapping --background/--surface/--foreground. Prefer local .slopcontrol asset paths over remote hotlinks. End with MOCK_HTML_COMPLETE or MOCK_ASSETS_ONLY on its own line.`;

    let usedScaffold = false;
    let raw = "";
    try {
      const live = await runAgentLiveTurn(
        this.ctx.agents.designLoopAgent,
        prompt,
        project.id,
        `design-loop-${loopId}-v${version}`,
        {
          maxSteps: continueIntent.inventLogo
            ? Math.min(28, 8 + inventCount * 2)
            : continueIntent.scope === "assets_only"
              ? 8
              : needsMedia
                ? 12
                : 4,
          timeoutMs: 300_000,
          onProgress: input.onProgress,
          abortSignal: input.abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "design generate started",
        },
      );
      raw = live.reply;
    } catch (err) {
      if (err instanceof LiveTurnInterruptedError) throw err;
      const detail = err instanceof Error ? err.message : String(err);
      slog.warn("design-loop", `generate failed; preserving prior mock if any`, {
        loopId,
        error: detail,
      });
      return finishDesign({
        ...resolveDesignLoopGenerateFallback({
          brief,
          previousHtml: workingPreviousHtml ?? previousHtml,
          errorDetail: detail,
          scaffold: scaffoldDesignLoopMock,
        }),
      });
    }

    const baseHtml = workingPreviousHtml?.trim() || previousHtml?.trim() || "";
    const assetsOnly =
      /MOCK_ASSETS_ONLY/i.test(raw) && Boolean(baseHtml);
    const extracted = assetsOnly ? null : extractHtmlDocument(raw);

    if (!extracted && baseHtml && (assetsOnly || continueIntent.scope === "assets_only")) {
      const html = patchMockForAssetContinue({
        previousHtml: baseHtml,
        loopId,
        primaryLogoAsset: pinnedLogo,
      });
      return finishDesign({
        html,
        notes:
          [
            assetPatchNotes,
            raw
              .replace(/```[\s\S]*?```/g, "")
              .replace(/MOCK_ASSETS_ONLY/gi, "")
              .replace(/MOCK_HTML_COMPLETE/gi, "")
              .trim(),
          ]
            .filter(Boolean)
            .join(" ")
            .slice(0, 1_500) ||
          `Asset-only continue: prior mock preserved (v${version})`,
        usedScaffold: false,
      });
    }

    if (!extracted) {
      const fallback = resolveDesignLoopGenerateFallback({
        brief,
        previousHtml: workingPreviousHtml ?? previousHtml,
        errorDetail: "no HTML in agent output",
        scaffold: scaffoldDesignLoopMock,
      });
      usedScaffold = fallback.usedScaffold;
      return finishDesign({
        ...fallback,
        notes:
          fallback.notes ||
          (usedScaffold ? "Scaffold mock (no HTML in agent output)" : `v${version}`),
      });
    }

    // Truncation continue: clipped generations (token cap / timeout) drop the
    // document tail. The deterministic review guard catches it; ONE bounded
    // LLM continue in the same thread asks the agent to complete the doc.
    if (!designMockHtmlIsComplete(extracted)) {
      const tail = extracted.slice(-400);
      slog.warn("design-loop", "mock HTML truncated; asking agent to complete", {
        loopId,
        extractedChars: extracted.length,
      });
      try {
        const continued = await runAgentLiveTurn(
          this.ctx.agents.designLoopAgent,
          `Your mock HTML document was truncated before </html> (the tail you emitted ended with:\n\`\`\`\n${tail}\n\`\`\`).\nResume and complete the SAME design: emit the full self-contained HTML document again from the top (do not continue mid-tag), closing body/html, then the completion marker.`,
          project.id,
          `design-loop-${loopId}-v${version}`,
          {
            maxSteps: 2,
            timeoutMs: 300_000,
            onProgress: input.onProgress,
            abortSignal: input.abortSignal,
            synthesizeIfNarration: false,
            statusLabel: "design complete truncated mock",
          },
        );
        const reExtracted = extractHtmlDocument(continued.reply);
        if (reExtracted && designMockHtmlIsComplete(reExtracted)) {
          raw = continued.reply;
          slog.info("design-loop", "completed truncated mock via continue", {
            loopId,
            completedChars: reExtracted.length,
          });
        } else {
          slog.warn("design-loop", "continue still incomplete; keeping prior mock / scaffold", {
            loopId,
          });
          const base = workingPreviousHtml ?? previousHtml;
          if (base?.trim()) {
            return finishDesign({
              html: base,
              notes: `${assetPatchNotes} Mock generation truncated twice — kept prior mock; call design_loop_retry to try again.`.trim(),
              usedScaffold: false,
            });
          }
          return finishDesign({
            ...resolveDesignLoopGenerateFallback({
              brief,
              previousHtml: base,
              errorDetail: "mock HTML truncated (agent continue also incomplete)",
              scaffold: scaffoldDesignLoopMock,
            }),
          });
        }
      } catch (err) {
        if (err instanceof LiveTurnInterruptedError) throw err;
        const detail = err instanceof Error ? err.message : String(err);
        slog.warn("design-loop", "truncation continue failed; fallback", {
          loopId,
          error: detail,
        });
        return finishDesign({
          ...resolveDesignLoopGenerateFallback({
            brief,
            previousHtml: workingPreviousHtml ?? previousHtml,
            errorDetail: `mock HTML truncated; continue failed: ${detail}`,
            scaffold: scaffoldDesignLoopMock,
          }),
        });
      }
    }

    let html = extractHtmlDocument(raw) ?? extracted;
    let softDriftNotes = "";

    // Apply pinned SHARED ELEMENTS before drift so menubar/toggle cleanup
    // is scored, not the agent's messy intermediate HTML.
    let elementHonorNotes = "";
    {
      const pinnedEls = readDesignLoopElements(project.rootPath, loopId);
      if (pinnedEls.length && html?.trim()) {
        const logoSrc = pinnedLogo
          ? `.slopcontrol/design-loops/${loopId}/assets/${pinnedLogo}`
          : null;
        const before = html;
        html = applyPinnedDesignElementsToMock({
          html,
          elements: pinnedEls,
          projectRoot: project.rootPath,
          pinnedLogoSrc: logoSrc,
          brandName: project.name,
          includeDashboard: isDashboardSurface,
        });
        if (html !== before) {
          slog.info("design-loop", "applied pinned design elements to mock", {
            loopId,
            elementIds: pinnedEls.map((e) => e.id),
          });
        }

        // LLM honor judge (semantic). Never discard the applied mock on regex.
        try {
          const { endpoint, modelId } =
            this.ctx.registry.resolveEndpointForRole("classification");
          let menubarSimilarity: number | null = null;
          let embedSignal: "ok" | "skipped" = "skipped";
          const menubarRef = pinnedEls.find((e) => e.id === "menubar");
          if (menubarRef?.mockPath) {
            try {
              const pinnedMenubarAbs = join(
                project.rootPath,
                menubarRef.mockPath,
              );
              if (existsSync(pinnedMenubarAbs)) {
                const pinnedBody = extractElementBodyHtml(
                  readFileSync(pinnedMenubarAbs, "utf-8"),
                );
                const mockHeader =
                  html.match(
                    /<header\b[^>]*>[\s\S]{0,4000}?<\/header>/i,
                  )?.[0] ?? "";
                const sim = await tryMenubarEmbedSimilarity({
                  endpoint,
                  modelId,
                  pinnedMenubarHtml: pinnedBody,
                  mockHeaderHtml: mockHeader,
                });
                if (typeof sim === "number" && Number.isFinite(sim)) {
                  menubarSimilarity = sim;
                  embedSignal = "ok";
                }
              }
            } catch {
              embedSignal = "skipped";
            }
          }
          const elementBodies = pinnedEls
            .map((e) => {
              if (!e.mockPath) return null;
              const abs = join(project.rootPath, e.mockPath);
              if (!existsSync(abs)) return null;
              try {
                return {
                  elementId: e.id,
                  bodyHtml: extractElementBodyHtml(
                    readFileSync(abs, "utf-8"),
                  ),
                };
              } catch {
                return null;
              }
            })
            .filter(
              (b): b is { elementId: string; bodyHtml: string } => b != null,
            );
          const honor = await classifyElementHonorViaLlm({
            endpoint,
            modelId,
            pinnedElementIds: pinnedEls.map((e) => e.id),
            mockSnippets: buildElementHonorSnippets(html),
            elementBodies,
            operatorHints: [
              `adoptChrome=${continueIntent.adoptChrome}`,
              `scope=${continueIntent.scope}`,
              message?.slice(0, 400) ?? "",
            ]
              .filter(Boolean)
              .join("\n"),
            menubarSimilarity:
              menubarSimilarity == null ? undefined : menubarSimilarity,
            timeoutMs: 90_000,
          });
          slog.info("design-loop", "element honor judge", {
            loopId,
            honors: honor.honorsPinnedElements,
            competing: honor.competingThemeControl,
            confidence: honor.confidence,
            menubarSimilarity,
            embedSignal,
          });
          if (
            honor.competingThemeControl &&
            honor.confidence === "high"
          ) {
            const cleaned = stripExtraThemeTogglesOutsideMenubar(html);
            if (cleaned !== html) {
              html = cleaned;
              slog.info(
                "design-loop",
                "stripped extra theme toggles outside menubar after honor judge",
                { loopId },
              );
            }
          }
          elementHonorNotes = [
            `Element honor: honors=${honor.honorsPinnedElements} competing=${honor.competingThemeControl} missingMenubar=${honor.missingMenubar} missingToggle=${honor.missingThemeToggle} confidence=${honor.confidence}.`,
            honor.notes.trim(),
            honor.capabilityGaps.length
              ? `CAPABILITY GAPS (resolve before implement): ${honor.capabilityGaps
                  .map(
                    (g) =>
                      `${g.elementId} needs ${g.missingCapability}${g.note ? ` (${g.note})` : ""}`,
                  )
                  .join("; ")}`
              : "",
          ]
            .filter(Boolean)
            .join(" ")
            .slice(0, 800);
        } catch (err) {
          slog.warn("design-loop", "element honor judge skipped", {
            loopId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    if (isContinue && baseHtml && continueIntent.scope !== "full_revise") {
      const drift = detectMockDrift({
        previousHtml: baseHtml,
        nextHtml: html,
        intent: continueIntent,
        pinnedLogoAsset: pinnedLogo,
        pinnedElements: readDesignLoopElements(project.rootPath, loopId),
      });
      const hard = hardMockDriftIssues(drift);
      const soft = softMockDriftIssues(drift);
      const intentSummary = `intent={scope:${continueIntent.scope}, adoptTheme:${continueIntent.adoptTheme}, inventLogo:${continueIntent.inventLogo}, preserveChrome:${continueIntent.preserveChrome}, targets:[${continueIntent.targets.join(",")}]}`;
      if (hard.length) {
        slog.warn("design-loop", "rejecting drifted mock; keeping prior + asset patch", {
          loopId,
          version,
          issues: hard.map((d) => d.code),
          softIssues: soft.map((d) => d.code),
          intent: {
            scope: continueIntent.scope,
            adoptTheme: continueIntent.adoptTheme,
            inventLogo: continueIntent.inventLogo,
            preserveChrome: continueIntent.preserveChrome,
            targets: continueIntent.targets,
          },
        });
        html = patchMockForAssetContinue({
          previousHtml: baseHtml,
          loopId,
          primaryLogoAsset: pinnedLogo,
        });
        {
          const pinnedEls = readDesignLoopElements(project.rootPath, loopId);
          if (pinnedEls.length) {
            const logoSrc = pinnedLogo
              ? `.slopcontrol/design-loops/${loopId}/assets/${pinnedLogo}`
              : null;
            html = applyPinnedDesignElementsToMock({
              html,
              elements: pinnedEls,
              projectRoot: project.rootPath,
              pinnedLogoSrc: logoSrc,
              brandName: project.name,
              includeDashboard: isDashboardSurface,
            });
          }
        }
        const notes = [
          assetPatchNotes,
          elementHonorNotes,
          `Rejected layout/logo drift (${hard.map((d) => d.code).join(", ")}); kept prior mock.`,
          intentSummary,
          ...hard.map((d) => d.detail),
        ]
          .filter(Boolean)
          .join(" ")
          .slice(0, 1_500);
        return finishDesign({ html, notes, usedScaffold: false });
      }
      if (soft.length) {
        slog.warn("design-loop", "soft drift warning; keeping agent mock", {
          loopId,
          version,
          issues: soft.map((d) => d.code),
          intent: {
            scope: continueIntent.scope,
            targets: continueIntent.targets,
            preserveChrome: continueIntent.preserveChrome,
          },
        });
        softDriftNotes = [
          assetPatchNotes,
          `Soft drift warning (${soft.map((d) => d.code).join(", ")}); kept agent mock.`,
          intentSummary,
          ...soft.map((d) => d.detail),
        ]
          .filter(Boolean)
          .join(" ")
          .slice(0, 1_500);
      }
    }

    // Force pinned primary logo into the final mock — except invent/logo-swap
    // continues, where the agent (or share import) may introduce a new mark.
    const allowLogoSwap = continueIntentAllowsLogoSwap(continueIntent);
    if (pinnedLogo && html?.trim() && !continueIntent.inventLogo && !allowLogoSwap) {
      const before = html;
      html = patchMockForAssetContinue({
        previousHtml: html,
        loopId,
        primaryLogoAsset: pinnedLogo,
      });
      if (html !== before) {
        slog.info("design-loop", "applying pinned logo", {
          loopId,
          asset: pinnedLogo,
        });
      }
    } else if (
      continueIntent.inventLogo &&
      inventCount <= 1 &&
      html?.trim()
    ) {
      const newLogo = dominantMockLogoAsset(html);
      if (newLogo && newLogo !== pinnedLogo) {
        try {
          pinDesignLoopLogoAsset({
            projectRoot: project.rootPath,
            loopId,
            asset: newLogo,
            label: `Invented mark (${newLogo})`,
          });
          slog.info("design-loop", "re-pinned invented logo", {
            loopId,
            asset: newLogo,
          });
        } catch (err) {
          slog.warn("design-loop", "failed to re-pin invented logo", {
            loopId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    const notes = composeDesignLoopVersionNotes({
      elementHonorNotes,
      softDriftNotes,
      agentRaw: raw,
      version,
    });
    const chatProse = raw
      .replace(/```[\s\S]*?```/g, "")
      .replace(/MOCK_ASSETS_ONLY/gi, "")
      .replace(/MOCK_HTML_COMPLETE/gi, "")
      .trim()
      .slice(0, 2_000);
    return finishDesign({
      html,
      notes,
      usedScaffold: false,
      reply: chatProse || notes,
    });
  }

  /**
   * Generate or revise a plan-loop PLAN.md (no product / phase writes).
   */
  async marketingLoopGenerate(input: MarketingLoopGenerateInput) {
    const classifyWithRetry = async <T>(
      run: () => Promise<T>,
      fallback: T,
      label: string,
    ): Promise<T> => {
      try {
        return await run();
      } catch (err) {
        slog.warn("marketing-loop", `${label} failed; retrying once`, {
          loopId: input.loopId,
          error: err instanceof Error ? err.message : String(err),
        });
        try {
          return await run();
        } catch (retryErr) {
          slog.warn("marketing-loop", `${label} retry failed; using fallback`, {
            loopId: input.loopId,
            error: retryErr instanceof Error ? retryErr.message : String(retryErr),
          });
          return fallback;
        }
      }
    };
    const designBasis = formatMarketingDesignBasisBlock(
      collectMarketingDesignBasis({
        projectRoot: input.project.rootPath,
        dataDir: input.dataDir ?? this.ctx.dataDir,
        listProjects: input.listProjects,
      }),
    );
    return runMarketingLoopGenerate(
      {
        loopId: input.loopId,
        brief: input.brief,
        message: input.message,
        previousDoc: input.previousDoc,
        previousFindings: input.previousFindings,
        previousVerdict: input.previousVerdict,
        existingDesignBasis: designBasis,
        version: input.version,
        projectRoot: input.project.rootPath,
        onProgress: input.onProgress,
      },
      {
        classifyStart: (brief) =>
          classifyWithRetry(async () => {
            const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole(
              "classification",
            );
            return classifyMarketingStartIntentViaLlm({
              endpoint,
              modelId,
              brief,
              timeoutMs: 90_000,
            });
          }, MARKETING_START_INTENT_DEFAULT, "start intent"),
        classifyContinue: (message, brief) =>
          classifyWithRetry(async () => {
            const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole(
              "classification",
            );
            return classifyMarketingContinueIntentViaLlm({
              endpoint,
              modelId,
              message,
              brief,
              timeoutMs: 90_000,
            });
          }, MARKETING_CONTINUE_INTENT_FALLBACK, "continue intent"),
        runTurn: async (opts) => {
          const agent =
            opts.role === "judge"
              ? this.ctx.agents.judgeAgent
              : this.ctx.agents.planLoopAgent;
          const live = await runAgentLiveTurn(
            agent,
            opts.prompt,
            input.project.id,
            opts.sessionId,
            {
              maxSteps: opts.maxSteps,
              timeoutMs: opts.timeoutMs,
              onProgress: input.onProgress,
              abortSignal: input.abortSignal,
              synthesizeIfNarration: false,
              statusLabel: `marketing ${opts.role}`,
            },
          );
          return live.reply;
        },
        judgeQuality: async (doc, findings) => {
          const ep = resolvePlanningJudgeEndpoint(this.ctx.registry);
          if (!ep) {
            return {
              judgeInfraFailed: true,
              verdict: {
                ok: false,
                gaps: ["MARKETING quality judge unbound"],
                suggestedFixes: [],
                evidenceFaults: [],
                draftFaults: ["MARKETING quality judge unbound"],
                judgeInfraFailed: true,
              },
            };
          }
          const fallback = resolvePlanningJudgeFallback(this.ctx.registry);
          const judged = await callPlanningJudgeWithInfraRetry(
            () =>
              judgeMarketingQualityViaLlm({
                endpoint: ep.endpoint,
                modelId: ep.modelId,
                brief: input.brief,
                findings,
                doc,
              }),
            (v) => v.gaps,
            undefined,
            {
              fallbackCall: fallback
                ? () =>
                    judgeMarketingQualityViaLlm({
                      endpoint: fallback.endpoint,
                      modelId: fallback.modelId,
                      brief: input.brief,
                      findings,
                      doc,
                    })
                : undefined,
            },
          );
          return {
            judgeInfraFailed: judged.judgeInfraFailed,
            verdict: {
              ...judged.result,
              judgeInfraFailed: judged.judgeInfraFailed,
            },
          };
        },
      },
    );
  }

  async planLoopGenerate(input: PlanLoopGenerateInput): Promise<{
    plan: string;
    notes: string;
    usedScaffold: boolean;
    reply: string;
  }> {
    const { project, loopId, brief, message, previousPlan, version } = input;
    ensureSlopcontrolDir(project.rootPath);
    const isContinue = version > 1 || Boolean(previousPlan?.trim());
    const desc = [brief, message ?? ""].filter(Boolean).join("\n");
    const finishPlan = (opts: {
      plan: string;
      notes: string;
      usedScaffold: boolean;
      reply?: string;
    }) => ({
      plan: opts.plan,
      notes: opts.notes,
      usedScaffold: opts.usedScaffold,
      reply:
        (opts.reply ?? opts.notes).trim() || `Plan loop v${version} updated.`,
    });

    let continueIntent: PlanContinueIntent = PLAN_CONTINUE_INTENT_DEFAULT;
    let startIntent: PlanStartIntent = PLAN_START_INTENT_DEFAULT;
    if (isContinue) {
      try {
        const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole(
          "classification",
        );
        continueIntent = await classifyPlanContinueIntentViaLlm({
          endpoint,
          modelId,
          message: message?.trim() || desc,
          brief,
          timeoutMs: 90_000,
        });
      } catch (err) {
        slog.warn("plan-loop", "continue intent LLM failed; retrying once", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
        try {
          const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole(
            "classification",
          );
          continueIntent = await classifyPlanContinueIntentViaLlm({
            endpoint,
            modelId,
            message: message?.trim() || desc,
            brief,
            timeoutMs: 90_000,
          });
        } catch (retryErr) {
          // Neutral fallback: preserve PLAN.md — the operator steers the next
          // turn. Never guess an expensive investigate/regenerate from regex.
          slog.warn("plan-loop", "continue intent LLM retry failed; clarify_only", {
            loopId,
            error: retryErr instanceof Error ? retryErr.message : String(retryErr),
          });
          continueIntent = PLAN_CONTINUE_INTENT_FALLBACK;
        }
      }
    } else {
      continueIntent = {
        ...PLAN_CONTINUE_INTENT_DEFAULT,
        scope: "full_revise",
      };
      try {
        const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole(
          "classification",
        );
        startIntent = await classifyPlanStartIntentViaLlm({
          endpoint,
          modelId,
          brief,
          timeoutMs: 90_000,
        });
      } catch (err) {
        slog.warn("plan-loop", "start intent LLM failed; retrying once", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
        try {
          const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole(
            "classification",
          );
          startIntent = await classifyPlanStartIntentViaLlm({
            endpoint,
            modelId,
            brief,
            timeoutMs: 90_000,
          });
        } catch (retryErr) {
          // Neutral fallback: no investigation pass — the operator can ask
          // explicitly if the plan needs a repo walk.
          slog.warn("plan-loop", "start intent LLM retry failed; defaults", {
            loopId,
            error: retryErr instanceof Error ? retryErr.message : String(retryErr),
          });
          startIntent = {
            ...PLAN_START_INTENT_DEFAULT,
            needsInvestigation: false,
            siblingInvestigation: briefWantsSiblingInvestigation(brief),
          };
        }
      }
    }

    // Investigation is classifier-driven only — no regex overrides.
    const needsInvestigation = isContinue
      ? continueIntent.scope === "expand_scope" ||
        continueIntent.scope === "full_revise" ||
        continueIntent.needsInvestigation
      : startIntent.needsInvestigation;

    let investigationFindings = "";
    if (needsInvestigation) {
      investigationFindings = await this.runPlanInvestigateAndJudge({
        project,
        loopId,
        message: message?.trim() || brief,
        investigateTool: input.investigateTool,
        engineIntent: isContinue ? undefined : startIntent.investigateEngine,
        listProjects: input.listProjects,
        dataDir: input.dataDir,
        onProgress: input.onProgress,
        abortSignal: input.abortSignal,
      });
    }

    const reopenLocks =
      isContinue &&
      (continueIntent.scope === "expand_scope" ||
        continueIntent.scope === "full_revise");
    if (reopenLocks) {
      clearPlanLoopAcceptanceLocks({
        projectRoot: project.rootPath,
        loopId,
        version,
      });
    }

    const metaNow = readPlanLoopMeta(project.rootPath, loopId);
    if (metaNow) {
      let scope = metaNow.scope ?? defaultPlanScope(brief, "start");
      if (!isContinue) {
        if (startIntent.scopeKind) {
          scope = { ...scope, kind: startIntent.scopeKind, source: "start" };
        }
        if (startIntent.focus?.trim() && !/^(management|http|api)$/i.test(startIntent.focus)) {
          scope = { ...scope, focus: startIntent.focus.trim(), source: "start" };
        }
        if (startIntent.preserve?.length) {
          scope = {
            ...scope,
            preserve: startIntent.preserve,
            source: "start",
          };
        }
      }
      if (isContinue) {
        scope = applyPlanContinueScope({
          current: scope,
          intent: continueIntent,
        });
      }
      if (
        !metaNow.scope ||
        scope.focus !== metaNow.scope.focus ||
        scope.kind !== metaNow.scope.kind ||
        reopenLocks
      ) {
        writePlanLoopMeta(project.rootPath, {
          ...metaNow,
          scope,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    const scope =
      readPlanLoopMeta(project.rootPath, loopId)?.scope ??
      defaultPlanScope(brief, "start");
    const acceptance = readPlanLoopAcceptance(project.rootPath, loopId);
    const acceptanceBlock = formatPlanAcceptancePromptBlock(acceptance);
    const modeBlock = isContinue
      ? formatPlanContinueIntentPromptBlock(continueIntent)
      : "";
    const reviseBlock = previousPlan?.trim()
      ? formatPlanLoopReviseBlock({ previousPlan })
      : "(no previous plan — create v1)";
    const conceptual = [
      "CONCEPTUAL MODEL (authoritative for this turn):",
      `- kind: ${scope.kind}`,
      `- focus: ${scope.focus}`,
      `- preserve: ${scope.preserve.length ? scope.preserve.join(", ") : "(none)"}`,
    ].join("\n");

    const depPack = await this.buildCrossProjectDependencyPrompt({
      projectRoot: project.rootPath,
      message: [brief, message ?? ""].filter(Boolean).join("\n"),
      listProjects: input.listProjects,
      dataDir: input.dataDir,
    });

    const siblingPack = buildSiblingInvestigationPack({
      targetRoot: project.rootPath,
      brief: desc,
      listProjects: input.listProjects,
    });
    const investigate =
      Boolean(siblingPack.trim()) ||
      startIntent.siblingInvestigation ||
      briefWantsSiblingInvestigation(desc);

    const acceptanceLockNote = reopenLocks
      ? "(Acceptance locks CLEARED for expand/full_revise — Goal/In scope may change; retick before accept.)"
      : "(Ticked sections are locked unless the operator reopens them.)";
    const expandH2Note =
      continueIntent.scope === "expand_scope" ||
      continueIntent.scope === "full_revise"
        ? "CRITICAL: Emit ALL nine required H2 section titles even if some bodies are brief stubs. Rewrite Goal/In scope when expanding."
        : "";

    const prompt = `Plan loop ${loopId} — produce version v${version} PLAN.md.

${conceptual}
${modeBlock ? `\n${modeBlock}\n` : ""}
${acceptanceBlock ? `${acceptanceBlock}\n${acceptanceLockNote}\n` : ""}
${depPack ? `\n${depPack}\n` : ""}
${siblingPack ? `\n${siblingPack}\n` : ""}
Brief:
${clipPromptSection("brief", brief, 3_000)}

${message?.trim() ? `Operator feedback:\n${clipPromptSection("feedback", message, 3_000)}\n` : ""}
${investigationFindings.trim() ? `INVESTIGATION FINDINGS (authoritative — synthesize PLAN from these; do not re-walk the repo):\n${clipPromptSection("findings", investigationFindings, 6_000)}\n` : ""}
${reviseBlock}

Required H2 sections: Goal, Constraints, In scope, Out of scope, Approach, Likely areas, Success criteria, Risks & open questions, Handoff notes.
CRITICAL: Goal must be 1–3 sentences — never paste the operator brief.
${expandH2Note}
${investigate && !investigationFindings.trim() ? "CRITICAL: Investigate sibling absolute paths (read_file) before writing; cite them under Likely areas." : ""}
When CROSS-PROJECT DEPS / DEPENDENCY INTENT apply, record package/element refs under Likely areas and Handoff notes (e.g. deps: @acme/theme-toggle@1.0.0 from SiblingBrand). Never recommend npm link.
Return a short rationale then the full plan in a markdown fence. End with PLAN_COMPLETE.`;

    const maxSteps =
      investigationFindings.trim() ? 6 : investigate ? 16 : 10;
    let raw = "";
    try {
      const live = await runAgentLiveTurn(
        this.ctx.agents.planLoopAgent,
        prompt,
        project.id,
        `plan-loop-${loopId}-v${version}`,
        {
          maxSteps,
          timeoutMs: 240_000,
          onProgress: input.onProgress,
          abortSignal: input.abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "plan generate started",
        },
      );
      raw = live.reply;
    } catch (err) {
      if (err instanceof LiveTurnInterruptedError) throw err;
      const detail = err instanceof Error ? err.message : String(err);
      slog.warn("plan-loop", "generate failed; preserving prior plan if any", {
        loopId,
        error: detail,
      });
      return finishPlan({
        ...resolvePlanLoopGenerateFallback({
          brief,
          previousPlan,
          errorDetail: detail,
          scope,
        }),
      });
    }

    if (continueIntent.scope === "clarify_only" && previousPlan?.trim()) {
      const notes = raw
        .replace(/```[\s\S]*?```/g, "")
        .replace(/PLAN_COMPLETE/gi, "")
        .trim()
        .slice(0, 1_500);
      return finishPlan({
        plan: previousPlan.trim(),
        notes: notes || "Clarify-only continue; prior plan preserved.",
        usedScaffold: false,
      });
    }

    let plan = extractPlanDocument(raw);
    if (!plan?.trim()) {
      // One repair turn before fail-closed — text-only agent (no tools).
      const repairPrompt = `Your previous reply had no extractable PLAN.md. Output ONLY a markdown fence containing the full PLAN.md.

Required H2 titles (exact): Goal, Constraints, In scope, Out of scope, Approach, Likely areas, Success criteria, Risks & open questions, Handoff notes.
Goal: 1–3 sentences summarizing the operator intent (do not paste the brief).
${siblingPack ? `Cite sibling paths from SIBLING INVESTIGATION under Likely areas.\n\n${siblingPack.slice(0, 3_000)}\n` : ""}
Operator intent summary: ${clipPromptSection("brief", brief, 800)}
${message?.trim() ? `Feedback: ${message.trim().slice(0, 800)}\n` : ""}
End with PLAN_COMPLETE.`;
      try {
        raw = await runAgent(
          this.ctx.agents.planLoopRepairAgent,
          repairPrompt,
          project.id,
          `plan-loop-${loopId}-v${version}-repair`,
          { maxSteps: 2, timeoutMs: 180_000 },
        );
        plan = extractPlanDocument(raw);
      } catch (err) {
        slog.warn("plan-loop", "repair generate failed", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (!plan?.trim() && previousPlan?.trim()) {
      return finishPlan({
        plan: previousPlan.trim(),
        notes:
          "Agent returned empty plan; prior kept. Call plan_loop_retry.",
        usedScaffold: true,
      });
    }
    if (!plan?.trim()) {
      return finishPlan({
        plan: failurePlanDocument({
          brief,
          errorDetail: "empty agent plan after repair",
        }),
        notes:
          "Failure plan — empty agent output after repair. Call plan_loop_retry.",
        usedScaffold: true,
      });
    }

    let validation = validatePlanDocument(plan);
    let mergeNote = "";
    if (!validation.ok && planDocumentWorthMerging(plan)) {
      const merged = mergePlanDocumentSections({
        incoming: plan,
        prior: previousPlan,
        title: brief,
      });
      const mergedValidation = validatePlanDocument(merged.plan);
      if (mergedValidation.ok) {
        plan = merged.plan;
        validation = mergedValidation;
        const bits = [
          merged.filledFromPrior.length
            ? `from prior: ${merged.filledFromPrior.join(", ")}`
            : null,
          merged.filledStub.length
            ? `stubs: ${merged.filledStub.join(", ")}`
            : null,
        ].filter(Boolean);
        mergeNote = `Merged missing sections (${bits.join("; ") || "ok"}).`;
      }
    }
    if (!validation.ok && previousPlan?.trim()) {
      const priorOk = validatePlanDocument(previousPlan);
      if (priorOk.ok) {
        return finishPlan({
          plan: previousPlan.trim(),
          notes: `Rejected incomplete plan (missing: ${validation.missing.join(", ") || "—"}; empty: ${validation.empty.join(", ") || "—"}); kept prior.`,
          usedScaffold: true,
        });
      }
    }
    if (!validation.ok && !previousPlan?.trim()) {
      return finishPlan({
        plan: scaffoldPlanDocument({
          brief,
          scope,
          errorDetail: `incomplete: missing ${validation.missing.join(",")}`,
        }),
        notes: `Scaffold — incomplete plan sections`,
        usedScaffold: true,
      });
    }

    // Shrink guard: a surgical continue must not gut the plan. The revise
    // block once truncated the prior plan mid-section; the model abbreviated
    // what it couldn't see and the section-level merge + H2 validation let
    // the gutted plan pass (v3 78 lines → v4 37 lines on jamauth).
    const shrinkGuardedScope =
      continueIntent.scope === "sections" ||
      continueIntent.scope === "clarify_only";
    if (isContinue && shrinkGuardedScope && previousPlan?.trim()) {
      const shrink = planDocumentSuspiciousShrink({
        incoming: plan,
        prior: previousPlan,
      });
      if (shrink.shrunk) {
        slog.warn("plan-loop", "rejecting shrunken plan; keeping prior", {
          loopId,
          version,
          lineRatio: shrink.lineRatio.toFixed(2),
          byteRatio: shrink.byteRatio.toFixed(2),
          scope: continueIntent.scope,
        });
        return finishPlan({
          plan: previousPlan.trim(),
          notes:
            `Rejected shrunken plan (${Math.round(shrink.lineRatio * 100)}% of prior lines, ` +
            `${Math.round(shrink.byteRatio * 100)}% of prior bytes) on a ${continueIntent.scope} ` +
            `continue; kept prior. The model likely could not see the full prior plan — ` +
            `retry, or re-run with baseVersion pointing at an intact version.`,
          usedScaffold: true,
        });
      }
    }

    const chatProse = raw
      .replace(/```[\s\S]*?```/g, "")
      .replace(/^#\s+Plan[\s\S]*/im, "")
      .replace(/PLAN_COMPLETE/gi, "")
      .trim()
      .slice(0, 2_000);
    const notes = [mergeNote, chatProse].filter(Boolean).join(" ");

    return finishPlan({
      plan,
      notes: notes || `v${version}`,
      usedScaffold: false,
      reply: chatProse || notes || `Plan loop v${version} updated.`,
    });
  }

  /**
   * Run up to ASK_SUB_RESEARCH_MAX_TOPICS ephemeral investigations in parallel.
   * Findings are returned for the caller to append to the ask transcript.
   * Does not create phases or write RESEARCH.md.
   */
  async askSubResearch(input: AskSubResearchInput): Promise<{
    findings: Array<{ topic: string; content: string }>;
  }> {
    const { project, askId, topics, history } = input;
    const cleaned = topics.map((t) => t.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      throw new Error("topics must be a non-empty string array (max 4)");
    }
    if (cleaned.length > ASK_SUB_RESEARCH_MAX_TOPICS) {
      throw new Error(
        `At most ${ASK_SUB_RESEARCH_MAX_TOPICS} sub-research topics allowed per request`,
      );
    }

    ensureSlopcontrolDir(project.rootPath);
    const historyBlock =
      history.length === 0
        ? "(no prior turns)"
        : history
            .slice(-12)
            .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 1_500)}`)
            .join("\n\n");

    const findings = await Promise.all(
      cleaned.map(async (topic, index) => {
        const prompt = `Ask sub-research (askId=${askId}, topic ${index + 1}/${cleaned.length}).
Investigate ONLY this topic and return markdown findings (no file writes, no phases).

Topic:
${topic}

${planningDocsPointerForPresence()}

Ask conversation context:
${historyBlock}`;

        const content = await runAgent(
          this.ctx.agents.askSubResearchAgent,
          prompt,
          project.id,
          `ask-sub-${askId}-${index}`,
          { maxSteps: 16, timeoutMs: 120_000 },
        );
        const body = content.trim() || `(empty findings for: ${topic})`;
        return {
          topic,
          content: `## Sub-research: ${topic}\n\n${body}`,
        };
      }),
    );

    return { findings };
  }

  /**
   * One turn of agent chat (inspect/verify with run_command). Not development.
   */
  async agentTurn(input: AgentTurnInput): Promise<{ reply: string }> {
    const { project, agentId, message, history } = input;
    ensureSlopcontrolDir(project.rootPath);
    const blueprint = readBlueprint(project.rootPath);
    const roadmap = readRoadmap(project.rootPath);
    const historyBlock =
      history.length === 0
        ? "(no prior turns)"
        : history
            .slice(-12)
            .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 2_000)}`)
            .join("\n\n");

    const depPack = await this.buildCrossProjectDependencyPrompt({
      projectRoot: project.rootPath,
      message,
      listProjects: input.listProjects,
      dataDir: input.dataDir,
    });

    const prompt = `Project agent chat (agentId=${agentId}).
Inspect/verify using repo tools and run_command in the project root. Do not start development or phases.

BLUEPRINT (excerpt):
${clipPromptSection("BLUEPRINT.md", blueprint, 6_000)}

ROADMAP (excerpt):
${clipPromptSection("ROADMAP.md", roadmap, 3_000)}
${depPack ? `\n${depPack}\n` : ""}
Recent conversation:
${historyBlock}

Operator message:
${message.trim()}`;

    const reply = await runAgentLiveTurn(
      this.ctx.agents.agentChatAgent,
      prompt,
      project.id,
      `agent-${agentId}`,
      {
        maxSteps: 24,
        timeoutMs: 240_000,
        onProgress: input.onProgress,
        abortSignal: input.abortSignal,
        synthesizeIfNarration: true,
        narrationJudgeFn: tryBindNarrationJudge(this.ctx.registry),
        statusLabel: "agent started",
      },
    );
    return { reply: reply.reply.trim() || "(empty reply)" };
  }

  /**
   * Research quality judge + optional research-agent leg retries.
   * Returns false when research is still inadequate after bounded retries.
   */
  private async ensureResearchQualityGate(input: {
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
    const { project, phase, run, description, intentBlock } = input;
    const planningBudget = input.planningBudget ?? resolvePlanningBudget();
    const primaryResolved = resolvePlanningJudgeEndpoint(this.ctx.registry);
    const judge = tryBindResearchQualityJudge(this.ctx.registry, primaryResolved ?? undefined);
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
    const fallbackResolved = resolvePlanningJudgeFallback(this.ctx.registry);
    const fallbackJudge = fallbackResolved
      ? tryBindResearchQualityJudge(this.ctx.registry, fallbackResolved)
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
            this.ctx.registry,
            primaryResolved ?? undefined,
          ),
          arbiter: tryBindPlanningArbiter(
            this.ctx.registry,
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
          this.ctx.agents.researchAgent,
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

  /** Re-run research leg during planning self-heal (after intent/phase fault). */
  private async rerunResearchLegForSelfHeal(input: {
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
    const intent = await ensureChangeIntentAsync(
      input.project.rootPath,
      input.phase.id,
      input.description,
      { registry: this.ctx.registry },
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
      memory: this.ctx.memory,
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
      this.ctx.agents.researchAgent,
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
    const gate = await this.ensureResearchQualityGate({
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
      this.persistDiagnosis(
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

  /**
   * Outer planning self-heal: draft → intent gates; on fault route back to
   * research and/or draft legs (bounded).
   */
  private async runPlanningSelfHealLoop(input: {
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
        return this.persistPlanningDeadlockDiagnosis({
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
      this.planningGateOutcome = {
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
        return this.persistPlanningDeadlockDiagnosis({
          project,
          phase,
          run,
          reason: roundDeadlock.reason,
          detail: roundDeadlock.detail,
          gapMemory: loopGapMemory,
          planningAttempts: loopPlanningAttempts,
          planningStartedAt: loopPlanningStartedAt,
          openIssues: this.planningGateOutcome.openIssues ?? [],
          researchIssues: this.planningGateOutcome.researchIssues ?? [],
          draftIssues: this.planningGateOutcome.draftIssues ?? [],
        });
      }
      if (Date.now() >= planningDeadlineMs) {
        // Wall-clock exhausted — same unified shape as the research budget:
        // carry the accumulated ledger so the operator sees WHAT was
        // unresolved, not just that time ran out.
        const budgetOpenIssues = this.planningGateOutcome.openIssues ?? [];
        const budgetIssues = this.planningGateOutcome.issues ?? [];
        this.persistDiagnosis(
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
            researchIssues: this.planningGateOutcome.researchIssues ?? [],
            draftIssues: this.planningGateOutcome.draftIssues ?? [],
            ...(this.planningGateOutcome.latestResearchIssues
              ? {
                  latestResearchIssues:
                    this.planningGateOutcome.latestResearchIssues,
                }
              : {}),
            ...(this.planningGateOutcome.latestDraftIssues
              ? { latestDraftIssues: this.planningGateOutcome.latestDraftIssues }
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
        priorJudgeIssues = this.planningGateOutcome.latestDraftIssues
          ? [...this.planningGateOutcome.latestDraftIssues]
          : [...this.planningGateOutcome.issues];
        priorQualityGapsSeed = [
          ...(this.planningGateOutcome.openIssues ?? []),
        ];
        // Corrected facts for this re-draft: the in-loop verdict's draft-
        // attributed superseded values (the phase diagnosis was just deleted,
        // so the loop must seed them explicitly). researchNote-sourced facts
        // are added by draftPhase itself.
        const inLoopDraftIssues = this.planningGateOutcome.latestDraftIssues
          ? this.planningGateOutcome.latestDraftIssues
          : this.planningGateOutcome.issues;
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
            const budgetOpenIssues = this.planningGateOutcome.openIssues ?? [];
            const budgetIssues = this.planningGateOutcome.issues ?? [];
            const budgetResearchIssues =
              this.planningGateOutcome.researchIssues ?? [];
            const budgetDraftIssues = this.planningGateOutcome.draftIssues ?? [];
            this.persistDiagnosis(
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
                ...(this.planningGateOutcome.latestResearchIssues
                  ? {
                      latestResearchIssues:
                        this.planningGateOutcome.latestResearchIssues,
                    }
                  : {}),
                ...(this.planningGateOutcome.latestDraftIssues
                  ? {
                      latestDraftIssues:
                        this.planningGateOutcome.latestDraftIssues,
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
            gaps: this.planningGateOutcome.issues,
          });
          const researchOk = await this.rerunResearchLegForSelfHeal({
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
            { registry: this.ctx.registry },
          );
          const reconciled = reconcileChangeIntentFromResearch(
            project.rootPath,
            phase.id,
            intentForReconcile,
            await this.detectIntentResearchConflict(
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

      this.resetPlanningGateOutcome();
      onStage?.("drafting");
      const stage = await this.draftPhase({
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

      const outcome = this.planningGateOutcome;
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
          { registry: this.ctx.registry, force: true },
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
        this.persistDiagnosis(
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

  async startResearch(input: StartResearchInput): Promise<RunStage> {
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
        const opened = await this.openProject({
          project,
          intent: description,
        });
        if (opened.blueprintStatus === "needs_intent") {
          log(
            project,
            run,
            `ERROR: ${opened.message ?? "needs_intent — provide a non-empty description/intent"}`,
          );
          this.persistDiagnosis(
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
        const opened = await this.openProject({ project });
        if (opened.blueprintStatus === "needs_intent") {
          log(project, run, `ERROR: ${opened.message ?? "needs_intent"}`);
          this.persistDiagnosis(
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
        { registry: this.ctx.registry },
      );
      const gate = await this.ensureResearchQualityGate({
        project,
        phase,
        run,
        description,
        intentBlock: formatChangeIntentPromptBlock(intentForGate),
        allowLegRetry: true,
      });
      if (!gate.ok) {
        this.persistDiagnosis(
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
      return this.runPlanningSelfHealLoop({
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
      { registry: this.ctx.registry },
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
      memory: this.ctx.memory,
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
    const crossDepResearchPack = await this.buildCrossProjectDependencyPrompt({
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
      this.ctx.agents.researchAgent,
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
        this.ctx.agents.researchAgent,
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
      this.ctx.registry,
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
        this.ctx.agents.researchAgent,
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
        this.ctx.registry,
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
      this.persistDiagnosis(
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
      { registry: this.ctx.registry },
    );
    const reconciled = reconcileChangeIntentFromResearch(
      project.rootPath,
      phase.id,
      intentForReconcile,
      await this.detectIntentResearchConflict(intentForReconcile, researchDoc),
    );
    if (reconciled.updated) {
      log(
        project,
        run,
        `--- Reconciled Change Intent from research ---\n${reconciled.patches.map((p) => `- ${p}`).join("\n")}`,
      );
    }

    const gate = await this.ensureResearchQualityGate({
      project,
      phase,
      run,
      description,
      intentBlock: formatChangeIntentPromptBlock(reconciled.intent),
      allowLegRetry: true,
    });
    if (!gate.ok) {
      this.persistDiagnosis(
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

    return this.runPlanningSelfHealLoop({
      project,
      phase,
      run,
      description,
      onStage,
      listProjects: input.listProjects,
    });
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
      return this.persistPlanningDeadlockDiagnosis({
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
      this.planningCheckRules(project.rootPath, config);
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
      memory: this.ctx.memory,
      projectId: project.id,
    });
    const planningKnowledgeBlock = planningKnowledge.trim()
      ? `## Project knowledge (accumulated across phases)\n${planningKnowledge}`
      : "";
    const intent = await ensureChangeIntentAsync(
      project.rootPath,
      phase.id,
      phase.description,
      { registry: this.ctx.registry },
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
    const draftCrossDepPack = await this.buildCrossProjectDependencyPrompt({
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
        this.persistDiagnosis(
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
          return this.persistPlanningDeadlockDiagnosis({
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
        this.planningGateOutcome = {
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
      this.persistDiagnosis(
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
        this.ctx.registry,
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
    const fallbackModel = this.ctx.registry.resolveFallback("planning");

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
          this.ctx.agents.phasePlannerAgent,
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
        this.ctx.agents.phasePlannerAgent,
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
            this.ctx.agents.phasePlannerAgent,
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
            this.ctx.agents.phasePlannerAgent,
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
            this.ctx.agents.phasePlannerAgent,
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
                this.ctx.registry,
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

    const capability = await this.dropContradictedMustNots({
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
      this.ctx.registry,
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
      this.persistDiagnosis(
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
      this.persistDiagnosis(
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
      this.persistDiagnosis(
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

    const primaryResolved = resolvePlanningJudgeEndpoint(this.ctx.registry);
    const phaseQualityJudge = tryBindPhaseDocQualityJudge(
      this.ctx.registry,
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
    const fallbackResolved = resolvePlanningJudgeFallback(this.ctx.registry);
    const fallbackPhaseQualityJudge = fallbackResolved
      ? tryBindPhaseDocQualityJudge(this.ctx.registry, fallbackResolved, {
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
    const primaryResolvedForMatch = resolvePlanningJudgeEndpoint(this.ctx.registry);
    const gapMatcher = tryBindPlanningGapMatcher(
      this.ctx.registry,
      primaryResolvedForMatch ?? undefined,
    );
    const gapArbiter = tryBindPlanningArbiter(
      this.ctx.registry,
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
        this.ctx.agents.phasePlannerAgent,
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
          this.ctx.agents.phasePlannerAgent,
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
      this.ctx.registry,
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
      this.persistDiagnosis(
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

  async submitReview(input: ReviewInput): Promise<SubmitReviewResult> {
    const { project, phase, run, decision, feedback } = input;

    if (decision === "approve") {
      const refuseApprove = (reason: string): SubmitReviewResult => {
        this.persistDiagnosis(
          project,
          run,
          buildReviewApprovalFailureDiagnosis({
            reason,
            phaseId: phase.id,
            runId: run.id,
          }),
          phase.id,
        );
        writePhaseStatus(project.rootPath, phase.id, "in_review");
        return { stage: "in_review", reason };
      };

      const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
      const researchForIntent = readResearch(project.rootPath, phase.id);
      const gate = validatePhaseDocForDev(phaseDoc, {
        projectRoot: project.rootPath,
        phaseId: phase.id,
      });
      const claimRefined = await refineClaimProofGateIssues(
        this.ctx.registry,
        phaseDoc,
        gate.issues,
        { projectRoot: project.rootPath, phaseId: phase.id },
      );
      for (const warning of claimRefined.warnings) {
        log(project, run, `claim-vs-proof: ${warning}`);
      }
      if (claimRefined.issues.length > 0) {
        log(
          project,
          run,
          `--- Cannot approve: PHASE.md failed validation ---\n${claimRefined.issues.map((i) => `- ${i}`).join("\n")}`,
        );
        return refuseApprove(
          `PHASE.md failed validation: ${claimRefined.issues.join("; ")}`,
        );
      }
      const intent = await ensureChangeIntentAsync(
        project.rootPath,
        phase.id,
        phase.description,
        { registry: this.ctx.registry },
      );
      const intentAlign = await refineIntentAlignmentIssues(
        this.ctx.registry,
        phaseDoc,
        intent,
        {
          researchExcerpt: clipSharedDoc(
            "RESEARCH.md",
            researchForIntent,
            `.slopcontrol/phases/${phase.id}/RESEARCH.md`,
          ),
        },
      );
      for (const warning of intentAlign.warnings) {
        log(project, run, `intent-alignment: ${warning}`);
      }
      if (intentAlign.issues.length > 0) {
        log(
          project,
          run,
          `--- Cannot approve: PHASE.md misaligned with Change Intent ---\n${intentAlign.issues.map((i) => `- ${i}`).join("\n")}`,
        );
        return refuseApprove(
          `PHASE.md misaligned with Change Intent: ${intentAlign.issues.join("; ")}`,
        );
      }
      const antiAudit = phaseDocRejectsMissingThemeAudit({
        description: phase.description,
        phaseDoc,
        projectRoot: project.rootPath,
        phaseId: phase.id,
        requestsMissingThemeControl: intent.requestsMissingThemeControl,
      });
      if (!antiAudit.ok) {
        log(
          project,
          run,
          `--- Cannot approve: review-only PHASE rejected for missing theme control ---\n${antiAudit.issues.map((i) => `- ${i}`).join("\n")}`,
        );
        return refuseApprove(
          `PHASE.md rejected for missing theme control: ${antiAudit.issues.join("; ")}`,
        );
      }
      writePhaseStatus(project.rootPath, phase.id, "accepted");
      mergePhaseIntoBlueprint(
        project.rootPath,
        phase.id,
        phaseDoc,
        phase.description,
      );
      upsertRoadmapEntry(
        project.rootPath,
        phase.id,
        phase.title ?? phase.description.slice(0, 80),
        "accepted",
        phase.dependsOn ?? [],
      );
      // Approval supersedes any prior failure diagnosis — keep the run's
      // failure_summary truthful (stale "draft rejected" text must not
      // survive a successful approve).
      deleteRunDiagnosis(project.rootPath, run.id, phase.id);
      log(project, run, "--- Phase approved; ready for development ---");
      return { stage: "accepted" };
    }

    log(project, run, `--- Review feedback ---\n${feedback ?? ""}`);
    const research = readResearch(project.rootPath, phase.id);
    const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
    const planningSnapshot: PlanningSnapshot = { phaseDoc, research };
    let intent = await ensureChangeIntentAsync(
      project.rootPath,
      phase.id,
      phase.description,
      { registry: this.ctx.registry },
    );
    const reconciled = reconcileChangeIntentFromResearch(
      project.rootPath,
      phase.id,
      intent,
      await this.detectIntentResearchConflict(intent, research),
    );
    if (reconciled.updated) {
      log(
        project,
        run,
        `--- Reconciled Change Intent on review revise ---\n${reconciled.patches.map((p) => `- ${p}`).join("\n")}`,
      );
      intent = reconciled.intent;
    }
    const intentBlock = formatChangeIntentPromptBlock(intent);
    const brandAsk = changeIntentIsBrandTheming(intent);
    const themeWiringOnly = changeIntentIsThemeWiringOnly(intent);
    const stockAdoptionAsk = intent.stockAdoption === true;
    const assetSwapAsk = intent.assetSwap === true;
    const designRoutingNote =
      intent.changeKind === "chrome-hide" ||
      intent.changeKind === "backend" ||
      intent.changeKind === "specification"
        ? brandAsk
          ? `
Design routing (brand/theming ask — override backend mislabel):
- Keep or add \`Requires design pass: yes\` near the top of PHASE.md.
- Include ## Brand and ## Assets; do not drop them on revise.
`
          : `
Design routing (Change Intent changeKind=${intent.changeKind}):
- Keep or add \`Requires design pass: no\` near the top of PHASE.md.
- Do NOT add ## Brand or ## Assets unless the operator feedback explicitly asks for a visual/brand change.
- Behaviour/state tables belong under Scope / Success Criteria — not as design-asset briefs.
`
        : stockAdoptionAsk
          ? `
Design routing (stock component-library adoption — design-by-reference, NOT a new design):
- Keep or add \`Requires design pass: no\` near the top of PHASE.md.
- Remove ## Brand / ## Assets invented for a generative design pass; stock component adoption belongs in Scope / File Changes.
- Asset derivation from an EXISTING asset (e.g. alpha icon pack from the pinned logo) is a deterministic implement-step task — not a generative design brief.
`
          : assetSwapAsk
            ? `
Design routing (existing-asset swap — pure coding, NOT a new design):
- Keep or add \`Requires design pass: no\` near the top of PHASE.md.
- Remove ## Brand / ## Assets invented for a generative design pass; the named asset already exists on disk — this is a path/reference change in Scope / File Changes.
- IMPORTANT: existing tests asserting the SUPERSEDED asset path must be updated to the new path — state this under Automated Checks.
`
            : brandAsk
          ? `
Design routing (brand/theming):
- Keep \`Requires design pass: yes\` and ## Brand / ## Assets.
- Automated Checks must reject design-fallback SVGs under public/brand/.
`
          : themeWiringOnly
            ? `
Design routing (theme toggle / data-theme wiring — not a brand identity pass):
- Keep or add \`Requires design pass: no\` near the top of PHASE.md.
- If ## Brand / ## Assets appear, mark them Not applicable.
`
            : "";

    const classification = await this.classifyRevisionTargets(
      feedback ?? "",
      research,
      phaseDoc,
    );
    const targets = classification.targets;
    const reviseIntent = classification.intent;
    log(
      project,
      run,
      `--- Revision targets: ${targets}${reviseIntent ? " + intent" : ""} ---`,
    );
    const judge = this.bindDocRevisionJudge();

    const revisionState: {
      research?: RevisionArtifactOutcome;
      phase?: RevisionArtifactOutcome;
      intent?: RevisionArtifactOutcome;
    } = {};
    const finish = async (): Promise<SubmitReviewResult> =>
      this.finalizeReviewRevision(project, phase, run, {
        targets,
        feedback: feedback ?? "",
        planningSnapshot,
        research:
          revisionState.research ??
          buildRevisionArtifactOutcome({
            artifact: "research",
            attempted: false,
          }),
        phase:
          revisionState.phase ??
          buildRevisionArtifactOutcome({
            artifact: "phase",
            attempted: false,
          }),
        intent:
          revisionState.intent ??
          buildRevisionArtifactOutcome({
            artifact: "intent",
            attempted: false,
          }),
      });

    let researchAfter = research;
    if (targets === "research" || targets === "both") {
      const researchRev = await this.reviseResearchDoc({
        project,
        phase,
        run,
        feedback: feedback ?? "",
        research,
        intentBlock,
      });
      researchAfter = researchRev.doc;
      if (!researchRev.harvested) {
        log(
          project,
          run,
          "--- RESEARCH revision harvest failed; blocking (retry won't help a structural failure) ---",
        );
        revisionState.research = buildRevisionArtifactOutcome({
          artifact: "research",
          attempted: true,
          harvested: false,
          failReason: "harvest failed",
        });
        if (targets === "both") {
          revisionState.phase = buildRevisionArtifactOutcome({
            artifact: "phase",
            attempted: false,
            skipReason: "research revision failed",
          });
        }
        return await finish();
      }
      let verdict = await this.verifyRevisionWithLog({ project, run,
        before: research,
        after: researchAfter,
        feedback: feedback ?? "",
        judge,
      });
      if (!verdict.ok) {
        // Unfulfillable feedback (needs dev-stage capabilities) is never
        // winnable at plan-review — skip the auto-retry so the run surfaces
        // a routable verdict instead of looping on "missing feedback".
        if (verdict.unfulfillable?.length) {
          log(
            project,
            run,
            `--- RESEARCH revision: ${verdict.unfulfillable.length} feedback bullet(s) require the development stage — not retried at plan review ---`,
          );
          revisionState.research = buildRevisionArtifactOutcome({
            artifact: "research",
            attempted: true,
            before: research,
            after: researchAfter,
            harvested: true,
            verdict,
          });
          if (targets === "both") {
            revisionState.phase = buildRevisionArtifactOutcome({
              artifact: "phase",
              attempted: false,
              skipReason: "research feedback unfulfillable at plan review",
            });
          }
          return await finish();
        }
        log(
          project,
          run,
          `--- RESEARCH revision rejected: ${verdict.reason}; retrying once ---`,
        );
        const retryRev = await this.reviseResearchDoc({
          project,
          phase,
          run,
          feedback: `${feedback ?? ""}\n\nPrevious revision was rejected: ${verdict.reason}. Apply these edits verbatim.`,
          research: researchAfter,
          intentBlock,
        });
        researchAfter = retryRev.doc;
        if (!retryRev.harvested) {
          log(
            project,
            run,
            "--- RESEARCH revision retry harvest failed; blocking ---",
          );
          revisionState.research = buildRevisionArtifactOutcome({
            artifact: "research",
            attempted: true,
            harvested: false,
            failReason: "retry harvest failed",
          });
          if (targets === "both") {
            revisionState.phase = buildRevisionArtifactOutcome({
              artifact: "phase",
              attempted: false,
              skipReason: "research revision failed",
            });
          }
          return await finish();
        }
        verdict = await this.verifyRevisionWithLog({ project, run,
          before: research,
          after: researchAfter,
          feedback: feedback ?? "",
          judge,
        });
        if (!verdict.ok) {
          log(
            project,
            run,
            `--- RESEARCH revision still rejected after retry: ${verdict.reason} ---`,
          );
          revisionState.research = buildRevisionArtifactOutcome({
            artifact: "research",
            attempted: true,
            before: research,
            after: researchAfter,
            harvested: true,
            verdict,
          });
          if (targets === "both") {
            revisionState.phase = buildRevisionArtifactOutcome({
              artifact: "phase",
              attempted: false,
              skipReason: "research revision failed",
            });
          }
          return await finish();
        }
      }
      log(project, run, `--- RESEARCH revision applied (${verdict.reason}) ---`);
      revisionState.research = buildRevisionArtifactOutcome({
        artifact: "research",
        attempted: true,
        before: research,
        after: researchAfter,
        harvested: true,
        verdict,
      });
    }

    if (targets === "phase" || targets === "both") {
      const phaseRev = await this.revisePhaseDoc({
        project,
        phase,
        run,
        feedback: feedback ?? "",
        research: researchAfter,
        intentBlock,
        designRoutingNote,
      });
      const phaseAfter = phaseRev.doc;
      let phaseAfterDoc = phaseAfter;
      if (!phaseRev.harvested) {
        log(
          project,
          run,
          "--- PHASE revision harvest failed; blocking (retry won't help a structural failure) ---",
        );
        revisionState.phase = buildRevisionArtifactOutcome({
          artifact: "phase",
          attempted: true,
          harvested: false,
          failReason: "harvest failed",
        });
        return await finish();
      }
      let verdict = await this.verifyRevisionWithLog({ project, run,
        before: phaseDoc,
        after: phaseAfter,
        feedback: feedback ?? "",
        judge,
      });
      if (!verdict.ok) {
        // See research path: unfulfillable feedback is never retried here —
        // re-drafting cannot satisfy dev-stage demands from a plan document.
        if (verdict.unfulfillable?.length) {
          log(
            project,
            run,
            `--- PHASE revision: ${verdict.unfulfillable.length} feedback bullet(s) require the development stage — not retried at plan review ---`,
          );
          revisionState.phase = buildRevisionArtifactOutcome({
            artifact: "phase",
            attempted: true,
            before: phaseDoc,
            after: phaseAfter,
            harvested: true,
            verdict,
          });
          return await finish();
        }
        log(
          project,
          run,
          `--- PHASE revision rejected: ${verdict.reason}; retrying once ---`,
        );
        const retryRev = await this.revisePhaseDoc({
          project,
          phase,
          run,
          feedback: `${feedback ?? ""}\n\nPrevious revision was rejected: ${verdict.reason}. Apply these edits verbatim.`,
          research: researchAfter,
          intentBlock,
          designRoutingNote,
        });
        if (!retryRev.harvested) {
          log(
            project,
            run,
            "--- PHASE revision retry harvest failed; blocking ---",
          );
          revisionState.phase = buildRevisionArtifactOutcome({
            artifact: "phase",
            attempted: true,
            harvested: false,
            failReason: "retry harvest failed",
          });
          return await finish();
        }
        phaseAfterDoc = retryRev.doc;
        verdict = await this.verifyRevisionWithLog({ project, run,
          before: phaseDoc,
          after: phaseAfterDoc,
          feedback: feedback ?? "",
          judge,
        });
        if (!verdict.ok) {
          log(
            project,
            run,
            `--- PHASE revision still rejected after retry: ${verdict.reason} ---`,
          );
          revisionState.phase = buildRevisionArtifactOutcome({
            artifact: "phase",
            attempted: true,
            before: phaseDoc,
            after: phaseAfterDoc,
            harvested: true,
            verdict,
          });
          return await finish();
        }
      }
      log(project, run, `--- PHASE revision applied (${verdict.reason}) ---`);
      revisionState.phase = buildRevisionArtifactOutcome({
        artifact: "phase",
        attempted: true,
        before: phaseDoc,
        after: phaseAfterDoc,
        harvested: true,
        verdict,
      });
    }

    if (reviseIntent || revisionState.phase?.ok) {
      const intentRev = await this.reviseIntentDoc({
        project,
        phase,
        run,
        feedback: feedback ?? "",
        intent,
      });
      if (!intentRev.harvested) {
        log(project, run, "--- INTENT revision harvest failed; blocking ---");
        revisionState.intent = buildRevisionArtifactOutcome({
          artifact: "intent",
          attempted: true,
          harvested: false,
          failReason: "harvest failed",
        });
        return await finish();
      }
      const intentVerdict = await this.verifyRevisionWithLog({ project, run,
        before: JSON.stringify(intent, null, 2),
        after: JSON.stringify(intentRev.intent, null, 2),
        feedback: feedback ?? "",
        judge,
      });
      if (!intentVerdict.ok) {
        log(
          project,
          run,
          `--- INTENT revision rejected: ${intentVerdict.reason} ---`,
        );
        revisionState.intent = buildRevisionArtifactOutcome({
          artifact: "intent",
          attempted: true,
          before: JSON.stringify(intent, null, 2),
          after: JSON.stringify(intentRev.intent, null, 2),
          harvested: true,
          verdict: intentVerdict,
        });
        return await finish();
      }
      log(
        project,
        run,
        `--- INTENT revision applied (${intentVerdict.reason}) ---`,
      );
      const revisedContract = intentRev.intent.rawDescription.trim();
      if (revisedContract && revisedContract !== phase.description.trim()) {
        phase.description = revisedContract;
        log(
          project,
          run,
          "--- Phase description synced to the revised intent contract ---",
        );
      }
      revisionState.intent = buildRevisionArtifactOutcome({
        artifact: "intent",
        attempted: true,
        before: JSON.stringify(intent, null, 2),
        after: JSON.stringify(intentRev.intent, null, 2),
        harvested: true,
        verdict: intentVerdict,
      });
    }

    return await finish();
  }

  /**
   * Drop mustNot / out-of-scope lines that forbid a route or file the project
   * already serves. Classification is LLM; applying the drop is exact-string.
   * A judge error fails closed.
   */
  private async dropContradictedMustNots(input: {
    project: Project;
    phase: Phase;
    run: Run;
  }): Promise<{ phaseDoc: string; failed?: string }> {
    const phaseDoc = readPhaseDoc(input.project.rootPath, input.phase.id);
    const intent = readChangeIntent(input.project.rootPath, input.phase.id);
    const candidates = [
      ...new Set([
        ...(intent?.mustNot ?? []),
        ...mustNotCandidatesFromPhaseDoc(phaseDoc),
      ]),
    ];
    if (!candidates.length) return { phaseDoc };
    const capabilities = collectProjectCapabilities(input.project.rootPath);
    if (!capabilities.routes.length && !capabilities.files.length) {
      return { phaseDoc };
    }
    try {
      const { endpoint, modelId } =
        this.ctx.registry.resolveEndpointForRole("classification");
      const judged = await classifyCapabilityContradictionsViaLlm({
        endpoint,
        modelId,
        mustNot: candidates,
        routes: capabilities.routes,
        files: capabilities.files,
      });
      const allowed = new Set(candidates);
      const drop = judged.contradictions
        .map((row) => row.mustNot.trim())
        .filter((item) => allowed.has(item));
      if (!drop.length) return { phaseDoc };
      if (intent) {
        writeChangeIntent(input.project.rootPath, input.phase.id, {
          ...intent,
          mustNot: dropMustNotEntries(intent.mustNot, drop),
        });
      }
      const nextDoc = dropMustNotLinesFromPhaseDoc(phaseDoc, drop);
      if (nextDoc !== phaseDoc) {
        writePhaseDoc(input.project.rootPath, input.phase.id, nextDoc);
      }
      log(
        input.project,
        input.run,
        `--- Dropped prohibitions that contradict existing capabilities ---\n${drop.map((item) => `- ${item}`).join("\n")}`,
      );
      return { phaseDoc: nextDoc };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        phaseDoc,
        failed: `Capability check could not be verified (${detail})`,
      };
    }
  }

  private async validatePlanningArtifactsForReview(input: {
    project: Project;
    phase: Phase;
    run: Run;
    research: string;
    intent: ChangeIntent;
  }): Promise<{ ok: boolean; issues: string[] }> {
    const { project, phase, run, research, intent } = input;
    const capability = await this.dropContradictedMustNots({
      project,
      phase,
      run,
    });
    if (capability.failed) {
      return { ok: false, issues: [capability.failed] };
    }
    const phaseDoc = capability.phaseDoc;
    const gate = validatePhaseDocForDev(phaseDoc, {
      projectRoot: project.rootPath,
      phaseId: phase.id,
    });
    const claimRefined = await refineClaimProofGateIssues(
      this.ctx.registry,
      phaseDoc,
      gate.issues,
      { projectRoot: project.rootPath, phaseId: phase.id },
    );
    for (const warning of claimRefined.warnings) {
      log(project, run, `claim-vs-proof: ${warning}`);
    }
    if (claimRefined.issues.length > 0) {
      return { ok: false, issues: claimRefined.issues };
    }
    const align = phaseDocAlignsWithResearch(
      phaseDoc,
      research,
      phase.description,
    );
    if (!align.ok) {
      return { ok: false, issues: align.issues };
    }
    const antiAudit = phaseDocRejectsMissingThemeAudit({
      description: phase.description,
      phaseDoc,
      projectRoot: project.rootPath,
      phaseId: phase.id,
      requestsMissingThemeControl: intent.requestsMissingThemeControl,
    });
    if (!antiAudit.ok) {
      return { ok: false, issues: antiAudit.issues };
    }
    const intentAlign = await refineIntentAlignmentIssues(
      this.ctx.registry,
      phaseDoc,
      intent,
      {
        researchExcerpt: clipSharedDoc(
          "RESEARCH.md",
          research,
          `.slopcontrol/phases/${phase.id}/RESEARCH.md`,
        ),
      },
    );
    for (const warning of intentAlign.warnings) {
      log(project, run, `intent-alignment: ${warning}`);
    }
    if (intentAlign.issues.length > 0) {
      return { ok: false, issues: intentAlign.issues };
    }
    return { ok: true, issues: [] };
  }

  private async repairPhaseDocForPlanning(input: {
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
    const { project, phase, run, research, intentBlock } = input;
    const canonicalPath = `.slopcontrol/phases/${phase.id}/PHASE.md`;
    const watch = phaseDocWatchPaths(project.rootPath, phase.id);
    const priorDoc = readPhaseDoc(project.rootPath, phase.id);
    const repairPrompt = buildPhaseDocRepairPrompt({
      issues: input.issues,
      alignIssues: input.alignIssues,
      intentIssues: input.intentIssues,
      intentBlock,
      canonicalPath,
      phaseDescription: clipPromptSection(
        "change-request",
        phase.description,
        4_000,
      ),
      research: clipSharedDoc("RESEARCH.md", research, `.slopcontrol/phases/${phase.id}/RESEARCH.md`),
      preamble: input.preamble,
      checkRules: this.planningCheckRules(
        project.rootPath,
        readProjectConfig(project.rootPath),
      ).rules,
    });
    try {
      const beforeStats = snapshotFileStats(watch);
      const repaired = await runAgent(
        this.ctx.agents.phasePlannerAgent,
        repairPrompt,
        project.id,
        input.sessionSuffix,
        planningAgentRunOpts(16),
      );
      log(project, run, repaired);
      const resolved = resolvePhaseDocFromAgentTurn({
        projectRoot: project.rootPath,
        phaseId: phase.id,
        agentOutput: repaired,
        beforeStats,
        description: phase.description,
        research,
      });
      if (resolved.gate.ok && resolved.source !== "none") {
        writePhaseDoc(project.rootPath, phase.id, resolved.doc);
        return { ok: true, doc: resolved.doc, issues: [] };
      }
      restorePhaseDocSnapshot(project.rootPath, phase.id, priorDoc);
      return {
        ok: false,
        doc: priorDoc,
        issues: [
          ...resolved.gate.issues,
          ...(resolved.alignIssues ?? []),
        ],
      };
    } catch (repairError) {
      restorePhaseDocSnapshot(project.rootPath, phase.id, priorDoc);
      return {
        ok: false,
        doc: priorDoc,
        issues: [formatLlmErrorForLog(repairError)],
      };
    }
  }

  /** Same validation + repair path as draft finalize; never leave invalid PHASE on disk. */
  private async settlePlanningArtifactsOnDisk(input: {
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
    const { project, phase, run, research, intent, intentBlock, snapshot } =
      input;

    let validated = await this.validatePlanningArtifactsForReview({
      project,
      phase,
      run,
      research,
      intent,
    });
    if (validated.ok) {
      return { ok: true, issues: [], restored: false, repaired: false };
    }

    log(
      project,
      run,
      `--- Planning gate failed after revision; repairing once ---\n${validated.issues.map((i) => `- ${i}`).join("\n")}`,
    );
    const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
    const align = phaseDocAlignsWithResearch(
      phaseDoc,
      research,
      phase.description,
    );
    const repair = await this.repairPhaseDocForPlanning({
      project,
      phase,
      run,
      research,
      intentBlock,
      issues: validated.issues,
      alignIssues: align.ok ? [] : align.issues,
      sessionSuffix: `${run.id}-review-settle`,
      preamble:
        "PHASE.md failed the same validation gate used at draft and approve.",
    });

    validated = await this.validatePlanningArtifactsForReview({
      project,
      phase,
      run,
      research,
      intent,
    });
    if (validated.ok) {
      return { ok: true, issues: [], restored: false, repaired: repair.ok };
    }

    restorePhaseDocSnapshot(project.rootPath, phase.id, snapshot.phaseDoc);
    log(
      project,
      run,
      "--- Restored PHASE.md snapshot after failed planning settle ---",
    );
    validated = await this.validatePlanningArtifactsForReview({
      project,
      phase,
      run,
      research,
      intent,
    });
    return {
      ok: validated.ok,
      issues: validated.issues,
      restored: true,
      repaired: repair.ok,
    };
  }

  private async finalizeReviewRevision(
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
    const revisionOk =
      (!opts.research.attempted || opts.research.ok) &&
      (!opts.phase.attempted || opts.phase.ok) &&
      (!opts.intent.attempted || opts.intent.ok);

    const researchDoc = readResearch(project.rootPath, phase.id);
    const intent = await ensureChangeIntentAsync(
      project.rootPath,
      phase.id,
      phase.description,
      { registry: this.ctx.registry },
    );
    const intentBlock = formatChangeIntentPromptBlock(intent);
    const settle = await this.settlePlanningArtifactsOnDisk({
      project,
      phase,
      run,
      research: researchDoc,
      intent,
      intentBlock,
      snapshot: opts.planningSnapshot,
    });

    const ok = revisionOk && settle.ok;
    const outcome: RevisionOutcome = {
      targets: opts.targets,
      ok,
      updatedAt: new Date().toISOString(),
      research: opts.research,
      phase: opts.phase,
      intent: opts.intent,
    };
    writeRevisionOutcome(project.rootPath, run.id, outcome);
    log(
      project,
      run,
      `--- Revision outcome: ${summarizeRevisionOutcome(outcome)}; planning gate ${settle.ok ? "ok" : "blocked"} ---`,
    );

    if (!ok) {
      const diagnoses: PersistedDiagnosis[] = [];
      if (!revisionOk) {
        diagnoses.push(
          buildPlanningRevisionFailureDiagnosis({
            outcome,
            feedback: opts.feedback,
            phaseId: phase.id,
            runId: run.id,
          }),
        );
      }
      if (!settle.ok) {
        diagnoses.push(
          buildPlanningGateBlockedDiagnosis({
            issues: settle.issues,
            phaseId: phase.id,
            runId: run.id,
            restoredSnapshot: settle.restored,
          }),
        );
      }
      this.persistDiagnosis(
        project,
        run,
        diagnoses.length === 1
          ? diagnoses[0]!
          : {
              ...diagnoses[0]!,
              title: "Review revision incomplete — feedback or validation blocked",
              rootCause: diagnoses.map((d) => d.rootCause).join("\n\n"),
              evidence: diagnoses.map((d) => d.evidence).join("\n\n"),
              operatorActions: [
                ...new Set(diagnoses.flatMap((d) => d.operatorActions)),
              ],
              tags: ["planning", "review-revision", "planning-gate-blocked"],
            },
        phase.id,
      );
    } else {
      deleteRunDiagnosis(project.rootPath, run.id, phase.id);
    }

    if (!settle.ok) {
      writePhaseStatus(project.rootPath, phase.id, "in_review");
      return {
        stage: "in_review",
        revision: outcome,
        reason: settle.issues.join("; "),
        description: phase.description,
      };
    }

    writePhaseStatus(project.rootPath, phase.id, "in_review");
    return { stage: "in_review", revision: outcome, description: phase.description };
  }

  /** Classify which artifact(s) review feedback should revise. LLM on the
   * classification role; falls back to "both" (safe) when unbound. */
  private async classifyRevisionTargets(
    feedback: string,
    research: string,
    phaseDoc: string,
  ): Promise<{ targets: "research" | "phase" | "both"; intent: boolean }> {
    try {
      const { endpoint, modelId } =
        this.ctx.registry.resolveEndpointForRole("classification");
      const fallback = resolvePlanningJudgeFallback(this.ctx.registry);
      const result = await classifyRevisionTargetsViaLlm({
        endpoint,
        modelId,
        feedback,
        researchExcerpt: clipSharedDoc("RESEARCH.md", research),
        phaseExcerpt: clipSharedDoc("PHASE.md", phaseDoc),
        timeoutMs: 90_000,
        ...(fallback
          ? {
              fallback: {
                endpoint: fallback.endpoint,
                modelId: fallback.modelId,
              },
            }
          : {}),
      });
      return { targets: result.targets, intent: result.intent === true };
    } catch {
      // Fail-open on intent: if the classifier is unavailable, a cheap keyword
      // check still routes intent-only feedback to reviseIntentDoc rather than
      // silently dropping it (the same class of bug as the original gap).
      const intent = /\b(?:INTENT\.json|mustNot|researchNote|change intent|intent metadata)\b/i.test(
        feedback,
      );
      return { targets: "both", intent };
    }
  }

  /** Bind the doc-revision judge; prefers judge role, falls back to classification. */
  private bindDocRevisionJudge() {
    const resolved = resolvePlanningJudgeEndpoint(this.ctx.registry);
    if (!resolved) return undefined;
    const { endpoint, modelId } = resolved;
    const fallback = resolvePlanningJudgeFallback(this.ctx.registry);
    return (input: { feedback: string; before: string; after: string }) =>
      judgeDocRevisionViaLlm({
        endpoint,
        modelId,
        feedback: input.feedback,
        before: input.before,
        after: input.after,
        ...(fallback
          ? {
              fallback: {
                endpoint: fallback.endpoint,
                modelId: fallback.modelId,
              },
            }
          : {}),
      });
  }

  /**
   * verifyDocRevisionApplied + logging when the judge itself was unavailable
   * (the verdict then falls back to byte-identity instead of killing the run).
   */
  private async verifyRevisionWithLog(input: {
    project: Project;
    run: Run;
    before: string;
    after: string;
    feedback: string;
    judge?: Parameters<typeof verifyDocRevisionApplied>[0]["judge"];
  }) {
    const verdict: Awaited<ReturnType<typeof verifyDocRevisionApplied>> =
      await verifyDocRevisionApplied({
        before: input.before,
        after: input.after,
        feedback: input.feedback,
        judge: input.judge,
      });
    if (verdict.judgeError) {
      log(
        input.project,
        input.run,
        `--- Revision judge unavailable: ${verdict.judgeError.slice(0, 300)} (fell back to byte-identity) ---`,
      );
    }
    return verdict;
  }

  /** Surgical edit of RESEARCH.md from review feedback (research agent, not review agent). */
  private async reviseResearchDoc(input: {
    project: Project;
    phase: Phase;
    run: Run;
    feedback: string;
    research: string;
    intentBlock: string;
  }): Promise<{ doc: string; harvested: boolean }> {
    const { project, phase, run, feedback, research, intentBlock } = input;
    const priorResearch = research;
    const researchPath = `.slopcontrol/phases/${phase.id}/RESEARCH.md`;
    const prompt = `Revise RESEARCH.md based on this review feedback:\n${feedback ?? ""}

${intentBlock}
Apply surgical edits to the full RESEARCH.md:
- Do NOT return unchanged content.
- Preserve all sections not mentioned in the feedback.
- Keep codebase-evidence sections; only patch the deltas the feedback asks for.
- End with RESEARCH_COMPLETE on its own line.
If you use write_file, write ONLY to ${researchPath}.

Current RESEARCH.md:
${clipSharedDoc("RESEARCH.md", research, `.slopcontrol/phases/${phase.id}/RESEARCH.md`)}`;

    const watch = researchDocWatchPaths(project.rootPath, phase.id);
    const beforeStats = snapshotFileStats(watch);
    const output = await runAgent(
      this.ctx.agents.researchAgent,
      prompt,
      project.id,
      `${phase.id}-research-revise`,
      planningAgentRunOpts(16),
    );
    log(project, run, output);
    const resolved = resolveResearchFromAgentTurn({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      agentOutput: output,
      beforeStats,
    });
    if (resolved.source !== "none" && !resolved.thin) {
      log(
        project,
        run,
        `--- Harvested revised RESEARCH.md (source=${resolved.source}${resolved.path ? `, path=${resolved.path}` : ""}) ---`,
      );
      writeResearch(project.rootPath, phase.id, resolved.doc);
      return { doc: resolved.doc, harvested: true };
    }
    log(
      project,
      run,
      "--- RESEARCH revise harvest failed; restoring prior RESEARCH.md ---",
    );
    restoreResearchSnapshot(project.rootPath, phase.id, priorResearch);
    return { doc: priorResearch, harvested: false };
  }

  /** Surgical edit of PHASE.md from review feedback (review agent). */
  private async revisePhaseDoc(input: {
    project: Project;
    phase: Phase;
    run: Run;
    feedback: string;
    research: string;
    intentBlock: string;
    designRoutingNote: string;
  }): Promise<{ doc: string; harvested: boolean }> {
    const { project, phase, run, feedback, research, intentBlock, designRoutingNote } =
      input;
    const priorPhaseDoc = readPhaseDoc(project.rootPath, phase.id);
    const canonicalPath = `.slopcontrol/phases/${phase.id}/PHASE.md`;
    const { rules: automatedChecksRules } = this.planningCheckRules(
      project.rootPath,
      readProjectConfig(project.rootPath),
    );
    const prompt = `Revise PHASE.md based on this feedback:\n${feedback ?? ""}

${intentBlock}
${designRoutingNote}${automatedChecksRules}
Return the full revised PHASE.md content starting with # (document only, no chat).
If you use write_file, write ONLY to ${canonicalPath}.
Include "## Blueprint Deltas" for durable design changes.
Keep ## Automated Checks with a \`\`\`bash fence.
Keep Scope/File Changes aligned with RESEARCH for this phase — do not substitute a prior phase's plan.
Obey Change Intent uiMount / interaction — do not replace fillable mounts with chips only.
When finished, include PHASE_COMPLETE on its own line.

Current phase doc:
${priorPhaseDoc}

Research:
${clipSharedDoc("RESEARCH.md", research, `.slopcontrol/phases/${phase.id}/RESEARCH.md`)}`;

    const watch = phaseDocWatchPaths(project.rootPath, phase.id);
    const beforeStats = snapshotFileStats(watch);
    const output = await runAgent(
      this.ctx.agents.reviewAgent,
      prompt,
      project.id,
      `${phase.id}-review`,
      { maxSteps: 16 },
    );
    log(project, run, output);
    const resolved = resolvePhaseDocFromAgentTurn({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      agentOutput: output,
      beforeStats,
      description: phase.description,
      research,
    });
    if (resolved.gate.ok && resolved.source !== "none") {
      log(
        project,
        run,
        `--- Harvested revised PHASE.md (source=${resolved.source}${resolved.path ? `, path=${resolved.path}` : ""}) ---`,
      );
      writePhaseDoc(project.rootPath, phase.id, resolved.doc);
      return { doc: resolved.doc, harvested: true };
    }
    const issues = [
      ...resolved.gate.issues,
      ...(resolved.alignIssues ?? []),
    ];
    log(
      project,
      run,
      `--- PHASE harvest failed after review (source=${resolved.source}); restoring prior PHASE.md ---\n${issues.map((i) => `- ${i}`).join("\n") || "- no structure-valid candidate"}`,
    );
    restorePhaseDocSnapshot(project.rootPath, phase.id, priorPhaseDoc);

    if (issues.length > 0) {
      const repair = await this.repairPhaseDocForPlanning({
        project,
        phase,
        run,
        research,
        intentBlock,
        issues: resolved.gate.issues,
        alignIssues: resolved.alignIssues,
        sessionSuffix: `${run.id}-phase-revise-repair`,
        preamble: `Review revision wrote an invalid PHASE.md (tool write rejected) while applying this feedback:\n${feedback ?? ""}\n\nRepair PHASE.md to satisfy validation AND the feedback.`,
      });
      if (repair.ok) {
        log(project, run, "--- PHASE revision self-healed via repair pass ---");
        return { doc: repair.doc, harvested: true };
      }
    }

    return { doc: priorPhaseDoc, harvested: false };
  }

  /** Surgical edit of INTENT.json from review feedback (review agent). */
  private async reviseIntentDoc(input: {
    project: Project;
    phase: Phase;
    run: Run;
    feedback: string;
    intent: ChangeIntent;
  }): Promise<{ intent: ChangeIntent; harvested: boolean }> {
    const { project, phase, run, feedback, intent } = input;
    const priorIntent = intent;
    const intentPath = `.slopcontrol/phases/${phase.id}/INTENT.json`;
    const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
    const prompt = `Revise INTENT.json based on this review feedback:\n${feedback ?? ""}

INTENT.json is the change-intent metadata (title, goal, uiMount, mustNot, researchNote, etc.). Apply surgical edits:
- Preserve fields the feedback does not change.
- When the feedback changes what this phase must deliver or must not do, rewrite goal and rawDescription so they state that revised contract. Remove mustNot entries the feedback retracts. A retracted prohibition must not remain in rawDescription.
- When the feedback does not change the contract, keep goal and rawDescription, but still remove any mustNot or rawDescription sentence that contradicts the revised PHASE.md.
- Automated checks and file-edit mechanics stay in PHASE.md. Do not copy them into INTENT.
- Output ONLY a single JSON object (no prose, no markdown fences) that is the full revised INTENT.json.
If you use write_file, write ONLY to ${intentPath}.

Revised PHASE.md (the execution contract):
${clipPromptSection("PHASE.md", phaseDoc, 6_000)}

Current INTENT.json:
${JSON.stringify(intent, null, 2)}`;

    const watch = intentWatchPaths(project.rootPath, phase.id);
    const beforeStats = snapshotFileStats(watch);
    const output = await runAgent(
      this.ctx.agents.reviewAgent,
      prompt,
      project.id,
      `${phase.id}-intent-revise`,
      { maxSteps: 16 },
    );
    log(project, run, output);
    const resolved = resolveIntentFromAgentTurn({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      agentOutput: output,
      beforeStats,
    });
    if (resolved.intent) {
      log(
        project,
        run,
        `--- Harvested revised INTENT.json (source=${resolved.source}) ---`,
      );
      writeChangeIntent(project.rootPath, phase.id, resolved.intent);
      return { intent: resolved.intent, harvested: true };
    }
    log(
      project,
      run,
      "--- INTENT revise harvest failed; restoring prior INTENT.json ---",
    );
    writeChangeIntent(project.rootPath, phase.id, priorIntent);
    return { intent: priorIntent, harvested: false };
  }

  async startDesign(input: {
    project: Project;
    phase: Phase;
    run: Run;
    signal?: AbortSignal;
    /** When true, re-run design even if DESIGN_COMPLETE + UI-SPEC already exist. */
    force?: boolean;
  }): Promise<{ stage: RunStage; worktreePath?: string; worktreeBranch?: string }> {
    const { project, phase, run, signal, force } = input;
    const config = readProjectConfig(project.rootPath);

    if (
      !force &&
      isDesignComplete(project.rootPath, phase.id) &&
      readUiSpec(project.rootPath, phase.id).trim()
    ) {
      log(
        project,
        run,
        "--- Design already complete (UI-SPEC + DESIGN_COMPLETE); skipping (pass force to redo) ---",
      );
      writePhaseStatus(project.rootPath, phase.id, "design_complete");
      const existing = ensurePhaseWorktree({
        projectRoot: project.rootPath,
        projectId: project.id,
        phaseId: phase.id,
        dataDir: this.ctx.dataDir,
        syncPaths: config.worktreeSyncPaths,
      includeProductionEnv: config.envIncludeProduction === true,
      });
      return {
        stage: "design_complete",
        worktreePath: existing.path,
        worktreeBranch: existing.branch,
      };
    }

    writePhaseStatus(project.rootPath, phase.id, "designing");
    log(project, run, "--- Starting design stage ---");
    appendAppendix(project.rootPath, phase.id, "## Design pass started\n");

    const worktree = ensurePhaseWorktree({
      projectRoot: project.rootPath,
      projectId: project.id,
      phaseId: phase.id,
      dataDir: this.ctx.dataDir,
      syncPaths: config.worktreeSyncPaths,
      includeProductionEnv: config.envIncludeProduction === true,
    });
    log(
      project,
      run,
      `--- Worktree ready for design: ${worktree.path} (branch ${worktree.branch}) ---`,
    );

    if (signal?.aborted) {
      writePhaseStatus(project.rootPath, phase.id, "interrupted");
      return {
        stage: "interrupted",
        worktreePath: worktree.path,
        worktreeBranch: worktree.branch,
      };
    }

    const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
    const existingUiSpec = readUiSpec(project.rootPath, phase.id);
    const assetDirRel = config.designAssetDir || "public/brand";
    const canonicalUiSpecPath = `.slopcontrol/phases/${phase.id}/UI-SPEC.md`;
    const canonicalTokensPath = `.slopcontrol/phases/${phase.id}/design/tokens.css`;
    const existingMockPath = join(
      project.rootPath,
      ".slopcontrol",
      "phases",
      phase.id,
      "design",
      "mock.html",
    );
    const existingMock = existsSync(existingMockPath)
      ? readFileSync(existingMockPath, "utf-8")
      : "";
    const mockContractBlock = existingMock.trim()
      ? `\nAccepted design-loop mock (honor this visual contract — do not invent a competing shell):\n\`\`\`html\n${existingMock.trim().slice(0, 12_000)}\n\`\`\`\n`
      : "";

    const prompt = `Produce UI-SPEC.md and tokens.css for this phase.
${mockContractBlock}
Write UI-SPEC to ${canonicalUiSpecPath} (start with # UI-SPEC).
Write tokens.css to ${canonicalTokensPath}.
A .svg filename in ## Assets is produced by vectorizing a raster (the Source column, or a newly generated PNG). Never write SVG markup yourself.
Include ## Assets table (Name | Filename | Prompt | Source), max 3 assets.
The ## Assets table lists ONLY assets to produce. Reference/authority assets (pinned marks, files already on disk) belong in prose — never as table rows. If you document existing assets in a table, it MUST NOT use Name/Filename column headers (use e.g. Asset | Path | Status) — only the production table uses Name | Filename | Prompt | Source.
When no assets are produced, omit the production table entirely — do not emit a placeholder row of dashes.
Assets DERIVED from an existing file (icon pack, alpha cut-out, resize) MUST name the existing asset in the Source column — they are produced deterministically, never generated. Only genuinely new artwork leaves Source empty.
When the operator pinned a logo, derived assets (alpha/icon pack) use that pinned file as Source; do not brief a NEW logo.
End with UI_SPEC_COMPLETE.

Phase description: ${phase.description}

${clipPromptSection("PHASE.md", phaseDoc, 8_000)}

${existingUiSpec.trim() ? clipPromptSection("UI-SPEC.md (existing)", existingUiSpec, 4_000) : "(no existing UI-SPEC)"}

Worktree asset dir (for later coding): ${assetDirRel}
`;

    const output = await runAgent(
      this.ctx.agents.designAgent,
      prompt,
      project.id,
      `${phase.id}-design`,
      { maxSteps: 20 },
    );
    log(project, run, output);

    if (signal?.aborted) {
      writePhaseStatus(project.rootPath, phase.id, "interrupted");
      return {
        stage: "interrupted",
        worktreePath: worktree.path,
        worktreeBranch: worktree.branch,
      };
    }

    const harvestedUi = harvestUiSpecFromAgentOutput(output);
    if (harvestedUi.trim()) {
      writeUiSpec(project.rootPath, phase.id, harvestedUi);
      log(project, run, "--- Harvested UI-SPEC.md from design agent ---");
    } else if (existsSync(join(project.rootPath, canonicalUiSpecPath))) {
      // Agent wrote via tool; re-read
      const fromDisk = readUiSpec(project.rootPath, phase.id);
      if (fromDisk.trim()) {
        log(project, run, "--- Using tool-written UI-SPEC.md ---");
      }
    } else if (!existingUiSpec.trim()) {
      // Minimal scaffold so design can still produce assets from PHASE Brand/Assets
      const scaffold = `# UI-SPEC

## Palette
- Derived from PHASE Brand/Assets

## Typography
- System UI stack pending refine

## Layout
- See PHASE.md

## Logo brief
${extractSection(phaseDoc, /Brand/i)?.trim().slice(0, 400) || phase.description}

## Assets
| Name | Filename | Prompt |
| --- | --- | --- |
| logo | logo.png | ${phase.description.slice(0, 120)} brand mark |
`;
      writeUiSpec(project.rootPath, phase.id, scaffold);
      log(project, run, "--- Scaffolded minimal UI-SPEC.md ---");
    }

    const tokens = harvestTokensCssFromAgentOutput(output);
    if (tokens.trim()) {
      writeTokensCss(project.rootPath, phase.id, tokens);
      const wtTokensDir = join(worktree.path, assetDirRel);
      mkdirSync(wtTokensDir, { recursive: true });
      writeFileSync(join(wtTokensDir, "tokens.css"), tokens, "utf-8");
      log(project, run, `--- Wrote tokens.css (phase design/ + ${assetDirRel}/) ---`);
    }

    ensureDesignDir(project.rootPath, phase.id);
    const uiSpec = readUiSpec(project.rootPath, phase.id);
    const briefs = parseDesignAssetBriefs(
      `${uiSpec}\n${phaseDoc}`,
      3,
    );
    const designTool = getDesignTool(config.designToolId);
    const imageBinding = this.ctx.registry.tryResolveDesignImage(
      config.roleBindings,
    );
    const palette =
      extractSection(uiSpec, /Palette/i)
        ?.match(/#[0-9a-fA-F]{3,8}/g)
        ?.slice(0, 5) ?? undefined;
    const brandName =
      extractSection(phaseDoc, /Brand/i)?.split("\n")[0]?.replace(/^[#*\-\s]+/, "").trim() ||
      project.name;

    // Derivative briefs (icon pack / alpha cut-out) run deterministic ops on
    // an EXISTING asset — never the generative model, never fail-closed.
    const phaseAssetsRel = `.slopcontrol/phases/${phase.id}/design/assets`;
    const phaseAssetsAbs = join(project.rootPath, phaseAssetsRel);
    mkdirSync(phaseAssetsAbs, { recursive: true });
    const pinnedLogoAsset = (() => {
      try {
        const pack = readPhaseDesignPack(project.rootPath, phase.id);
        return (
          pack?.selections?.find((s) => s.slot === "logo" && s.asset)?.asset ??
          null
        );
      } catch {
        return null;
      }
    })();
    const resolveDerivativeSource = (brief: {
      name: string;
      filename: string;
      source?: string;
    }): string | null => {
      const candidates = [brief.source, pinnedLogoAsset].filter(
        (c): c is string => Boolean(c?.trim()),
      );
      for (const name of candidates) {
        const base = basename(name);
        for (const dir of [phaseAssetsAbs, join(project.rootPath, assetDirRel)]) {
          const abs = join(dir, base);
          if (existsSync(abs)) {
            if (dir !== phaseAssetsAbs) {
              copyFileSync(abs, join(phaseAssetsAbs, base));
            }
            return base;
          }
        }
      }
      return null;
    };

    const generatedPaths: string[] = [];
    const previewPaths: string[] = [];
    const logoBlockers: string[] = [];
    const vectorizeBlockers: string[] = [];
    const potraceBlockers: string[] = [];
    for (const brief of briefs) {
      if (signal?.aborted) break;
      const phaseOut = join(
        ensureDesignDir(project.rootPath, phase.id),
        brief.filename,
      );
      const wtOut = join(worktree.path, assetDirRel, brief.filename);
      mkdirSync(dirname(wtOut), { recursive: true });

      if (extname(brief.filename).toLowerCase() === ".svg") {
        const logoBrief = isLogoAssetBrief(brief);
        const tokensRel = `.slopcontrol/phases/${phase.id}/design/tokens.css`;
        const tokensCss = existsSync(join(project.rootPath, tokensRel))
          ? tokensRel
          : undefined;
        try {
          let sourceName = resolveDerivativeSource(brief);
          if (!sourceName) {
            const stem = brief.filename.replace(/\.svg$/i, "") || "mark";
            const pngName = `${stem}.png`;
            const generated = await designTool.generateImage({
              prompt: brief.prompt,
              outPath: join(phaseAssetsAbs, pngName),
              endpoint: imageBinding?.endpoint,
              modelId: imageBinding?.modelId,
              brandName,
              palette,
              logoFailClosed: logoBrief,
            });
            if (generated.reason === "logo_requires_designImage") {
              logoBlockers.push(brief.name);
              log(
                project,
                run,
                `--- Asset ${brief.name}: BLOCKED (logo requires designImage — bind openai-images endpoint, e.g. pull x/flux2-klein; do not accept svg_fallback) ---`,
              );
              continue;
            }
            sourceName = basename(generated.path);
            generatedPaths.push(generated.path);
          }
          const traced = await vectorizeDesignAsset({
            projectRoot: project.rootPath,
            assetsDir: phaseAssetsRel,
            sourceFilename: sourceName,
            filename: brief.filename,
            tokensCss,
            palette: tokensCss ? undefined : palette,
          });
          if (traced.status === "failed") {
            const failing = traced.report.outputs
              .flatMap((o) =>
                o.checks.filter((c) => !c.ok).map((c) => `${o.filename}:${c.id}`),
              )
              .join(", ");
            log(
              project,
              run,
              `--- Asset ${brief.name}: vectorize failed (${failing || traced.status}) ---`,
            );
            appendAppendix(
              project.rootPath,
              phase.id,
              `## Design note — vectorize failed\n\n${brief.name}: ${failing || traced.summary}\n`,
            );
            if (logoBrief) vectorizeBlockers.push(brief.name);
          } else {
            for (const file of traced.files) {
              if (file.kind === "svg" && file.filename.endsWith(".svg")) {
                const abs = join(project.rootPath, file.relativePath);
                copyFileSync(abs, join(worktree.path, assetDirRel, file.filename));
                generatedPaths.push(file.relativePath);
              } else if (file.kind === "preview" || file.kind === "sheet") {
                previewPaths.push(file.relativePath);
              }
            }
            log(project, run, `--- Asset ${brief.name}: ${traced.summary} ---`);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (vectorizeErrorCode(error) === "potrace_not_found" || message.includes("potrace_not_found")) {
            if (logoBrief) {
              potraceBlockers.push(brief.name);
              log(
                project,
                run,
                `--- Asset ${brief.name}: BLOCKED (potrace_not_found: install with "brew install potrace" or set SLOPCONTROL_POTRACE_BIN) ---`,
              );
            } else {
              log(
                project,
                run,
                `--- Asset ${brief.name}: potrace_not_found — skipped (non-blocking) ---`,
              );
            }
          } else {
            log(
              project,
              run,
              `--- Asset ${brief.name}: vectorize failed — skipped (${logoBrief ? "blocking" : "non-blocking"}): ${message} ---`,
            );
            if (logoBrief) vectorizeBlockers.push(brief.name);
          }
        }
        continue;
      }

      if (isDerivativeAssetBrief(brief)) {
        const sourceName = resolveDerivativeSource(brief);
        if (!sourceName) {
          log(
            project,
            run,
            `--- Asset ${brief.name}: derivative brief but no source asset found — skipped (non-blocking) ---`,
          );
          continue;
        }
        try {
          const derivativeOp = classifyDerivativeOp(brief);
          if (derivativeOp === "favicon_pack") {
            const pack = await deriveFaviconPackFromAsset({
              projectRoot: project.rootPath,
              assetsDir: phaseAssetsRel,
              sourceFilename: sourceName,
              preferredFilename: pinnedLogoAsset ?? undefined,
            });
            for (const f of pack.files) {
              const abs = join(phaseAssetsAbs, f.filename);
              copyFileSync(abs, join(worktree.path, assetDirRel, f.filename));
              generatedPaths.push(f.relativePath);
            }
            log(
              project,
              run,
              `--- Asset ${brief.name}: favicon pack from ${pack.sourceFilename} (${pack.icoFilename} + ${pack.files.length - 1} maskable) ---`,
            );
          } else if (derivativeOp === "icon_pack") {
            const pack = await deriveIconPackFromAsset({
              projectRoot: project.rootPath,
              assetsDir: phaseAssetsRel,
              sourceFilename: sourceName,
              preferredFilename: pinnedLogoAsset ?? undefined,
            });
            for (const f of pack.files) {
              const abs = join(phaseAssetsAbs, f.filename);
              copyFileSync(abs, join(worktree.path, assetDirRel, f.filename));
              generatedPaths.push(f.relativePath);
            }
            log(
              project,
              run,
              `--- Asset ${brief.name}: derived icon pack from ${pack.sourceFilename} (${pack.files.length} sizes) ---`,
            );
          } else if (derivativeOp === "circular_mask") {
            const masked = await circularMaskDesignAsset({
              projectRoot: project.rootPath,
              assetsDir: phaseAssetsRel,
              sourceFilename: sourceName,
              filename: brief.filename,
            });
            copyFileSync(masked.absolutePath, wtOut);
            generatedPaths.push(masked.relativePath);
            log(
              project,
              run,
              `--- Asset ${brief.name}: circular cut-out from ${masked.sourceFilename} → ${masked.relativePath} ---`,
            );
          } else {
            const derived = await makeTransparentDesignAsset({
              projectRoot: project.rootPath,
              assetsDir: phaseAssetsRel,
              sourceFilename: sourceName,
              filename: brief.filename,
            });
            copyFileSync(derived.absolutePath, wtOut);
            generatedPaths.push(derived.relativePath);
            log(
              project,
              run,
              `--- Asset ${brief.name}: derived alpha from ${derived.sourceFilename} → ${derived.relativePath} ---`,
            );
          }
        } catch (error) {
          log(
            project,
            run,
            `--- Asset ${brief.name}: derivative op failed — skipped (non-blocking): ${error instanceof Error ? error.message : String(error)} ---`,
          );
        }
        continue;
      }

      const logoFailClosed = isLogoAssetBrief(brief);
      const result = await designTool.generateImage({
        prompt: brief.prompt,
        outPath: phaseOut,
        endpoint: imageBinding?.endpoint,
        modelId: imageBinding?.modelId,
        brandName,
        palette,
        logoFailClosed,
      });

      if (result.reason === "logo_requires_designImage") {
        logoBlockers.push(brief.name);
        log(
          project,
          run,
          `--- Asset ${brief.name}: BLOCKED (logo requires designImage — bind openai-images endpoint, e.g. pull x/flux2-klein; do not accept svg_fallback) ---`,
        );
        continue;
      }

      generatedPaths.push(result.path);
      const wtTarget = worktreeAssetTarget(wtOut, result.path);
      try {
        assertBytesMatchExtension(result.path, readFileSync(result.path));
        mkdirSync(dirname(wtTarget), { recursive: true });
        copyFileSync(result.path, wtTarget);
      } catch (error) {
        log(
          project,
          run,
          `--- Failed to copy asset to worktree: ${error instanceof Error ? error.message : String(error)} ---`,
        );
      }
      log(
        project,
        run,
        `--- Asset ${brief.name}: ${result.path}${result.skipped ? ` (${result.reason ?? "fallback"})` : ""} ---`,
      );
    }

    if (previewPaths.length > 0) {
      log(
        project,
        run,
        `--- Vectorize previews (${previewPaths.length}): ${previewPaths.join(", ")} ---`,
      );
    }

    const markBlockers = [
      ...logoBlockers,
      ...vectorizeBlockers,
      ...potraceBlockers,
    ];
    if (markBlockers.length > 0) {
      // Fail soft whenever the project already has a usable mark (pinned
      // selection or brand asset on disk): an unbound generative model must
      // not kill a phase whose logo already exists. Fail closed only when
      // there is no mark anywhere — a genuine new-identity phase.
      const hasUsableLogo = phaseHasUsableLogo(project.rootPath, phase.id);
      if (hasUsableLogo) {
        const note = `Skipping logo brief(s) [${markBlockers.join(", ")}]: the pinned/existing mark is authoritative for this phase.`;
        log(project, run, `--- ${note} ---`);
        appendAppendix(
          project.rootPath,
          phase.id,
          `## Design note — generative logo skipped\n\n${note}\n`,
        );
      } else {
        const msg = [
          logoBlockers.length
            ? `logo/mark asset(s) [${logoBlockers.join(", ")}] require a bound designImage role (openai-images). Pull e.g. x/flux2-klein, add ollama-image endpoint, bind roles.designImage. svg_fallback is not accepted for logos.`
            : "",
          potraceBlockers.length
            ? `logo/mark asset(s) [${potraceBlockers.join(", ")}] need potrace. Install with "brew install potrace" or set SLOPCONTROL_POTRACE_BIN.`
            : "",
          vectorizeBlockers.length
            ? `logo/mark asset(s) [${vectorizeBlockers.join(", ")}] failed vectorize validation.`
            : "",
        ]
          .filter(Boolean)
          .join(" ");
        const full = `Design cannot complete: ${msg}`;
        log(project, run, `ERROR: ${full}`);
        appendAppendix(
          project.rootPath,
          phase.id,
          `## Design blocked — logo asset\n\n${full}\n`,
        );
        writePhaseStatus(project.rootPath, phase.id, "accepted");
        return {
          stage: "failed",
          worktreePath: worktree.path,
          worktreeBranch: worktree.branch,
        };
      }
    }

    const vision = this.ctx.registry.tryResolveDesignVision(config.roleBindings);
    const visionPaths = resolveVisionImagePaths({
      projectRoot: project.rootPath,
      generatedPaths,
      previewPaths,
    });
    if (vision && visionPaths.length > 0 && !signal?.aborted) {
      try {
        const critique = await chatWithImages({
          endpoint: vision.endpoint,
          modelId: vision.modelId,
          imagePaths: visionPaths,
          prompt: `Critique these design assets against the brief. Be concise (bullet points).\n\nThese PNGs may be previews of vector (SVG) variants, including 16px/32px renders. Judge silhouette, composition, and small-size legibility; call out unreadable small sizes.\n\nBrief:\n${clipPromptSection("UI-SPEC", uiSpec, 2_000)}`,
        });
        appendAppendix(
          project.rootPath,
          phase.id,
          `## Design vision review\n\n${critique.text}\n`,
        );
        log(project, run, "--- Design vision review appended to APPENDIX ---");
      } catch (error) {
        log(
          project,
          run,
          `--- Design vision review skipped: ${error instanceof Error ? error.message : String(error)} ---`,
        );
      }
    } else if (!vision) {
      log(
        project,
        run,
        "--- Design vision review skipped (designVision unbound or not vision-capable) ---",
      );
    } else if (generatedPaths.length > 0 || previewPaths.length > 0) {
      log(
        project,
        run,
        "--- Design vision review skipped (no raster asset or preview to review) ---",
      );
    }

    markDesignComplete(project.rootPath, phase.id);
    writePhaseStatus(project.rootPath, phase.id, "design_complete");
    appendAppendix(project.rootPath, phase.id, "## Design pass complete\n");
    log(project, run, "--- Design stage complete; ready for development ---");

    return {
      stage: "design_complete",
      worktreePath: worktree.path,
      worktreeBranch: worktree.branch,
    };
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
    const { project, phase, run, signal, autoDesign } = input;
    const config = readProjectConfig(project.rootPath);

    if (
      autoDesign &&
      phaseNeedsDesign(project.rootPath, phase.id, config) &&
      !isDesignComplete(project.rootPath, phase.id)
    ) {
      log(project, run, "--- autoDesign: running design stage first ---");
      const designResult = await this.startDesign({
        project,
        phase,
        run,
        signal,
      });
      if (designResult.stage !== "design_complete") {
        return designResult;
      }
    }

    writePhaseStatus(project.rootPath, phase.id, "developing");
    log(project, run, "--- Starting development ---");
    appendAppendix(
      project.rootPath,
      phase.id,
      "## Develop pass started\n",
    );

    const worktree = ensurePhaseWorktree({
      projectRoot: project.rootPath,
      projectId: project.id,
      phaseId: phase.id,
      dataDir: this.ctx.dataDir,
      syncPaths: config.worktreeSyncPaths,
      includeProductionEnv: config.envIncludeProduction === true,
    });
    log(
      project,
      run,
      `--- Worktree ready: ${worktree.path} (branch ${worktree.branch}) ---`,
    );
    if (worktree.syncedFiles?.length) {
      log(
        project,
        run,
        `--- Synced local files into worktree: ${worktree.syncedFiles.join(", ")} ---`,
      );
    }
    {
      const projectEnv = resolveProjectEnv({
        projectRoot: project.rootPath,
        config,
      });
      const llm = await resolveLlmTestEnvWithProbe({
        projectRoot: project.rootPath,
        config,
      });
      const written = writeResolvedEnvToWorktree({
        worktreePath: worktree.path,
        env: { ...projectEnv.env, ...llm.env },
      });
      const snap = snapshotCanonicalRuntimeEnv(project.rootPath);
      log(
        project,
        run,
        `--- Canonical runtime snapshot: DB_PORT=${snap.dbPort} ports=[${snap.publishedPorts.join(",")}] ---`,
      );
      const isolation = applyWorktreeComposeIsolation({
        worktreePath: worktree.path,
        phaseId: phase.id,
      });
      log(
        project,
        run,
        `--- Wrote ${written} (${Object.keys(projectEnv.env).length}+ LLM keys) for worktree/CI parity ---`,
      );
      log(
        project,
        run,
        `--- Worktree compose isolation: COMPOSE_PROJECT_NAME=${isolation.projectName} DB_PORT=${isolation.dbPort} ---`,
      );
    }
    let codingTool = getCodingToolForProject({
      toolId: config.codingToolId,
      projectId: project.id,
      projectRoot: project.rootPath,
    });

    // Re-resolve on every (re)create so an operator codingToolId switch
    // (e.g. opencode -> pi) applies to a running develop loop instead of
    // waiting for a brand-new run.
    let activeCodingToolId = codingTool.id;
    const resolveCodingTool = () => {
      let freshId = activeCodingToolId;
      try {
        freshId = readProjectConfig(project.rootPath).codingToolId ?? freshId;
      } catch {
        // keep current tool if config is momentarily unreadable
      }
      if (freshId !== activeCodingToolId) {
        codingTool = getCodingToolForProject({
          toolId: freshId,
          projectId: project.id,
          projectRoot: project.rootPath,
        });
        log(
          project,
          run,
          `--- Coding tool switched mid-run: ${activeCodingToolId} -> ${freshId} ---`,
        );
        slog.info("development", "coding tool switched mid-run", {
          projectId: project.id,
          phaseId: phase.id,
          runId: run.id,
          from: activeCodingToolId,
          to: freshId,
        });
        activeCodingToolId = freshId;
      }
      return codingTool;
    };
    const { endpoint, modelId } = this.ctx.registry.resolveEndpointForRole(
      "coding",
      config.roleBindings,
    );
    slog.info("development", "coding session", {
      projectId: project.id,
      phaseId: phase.id,
      runId: run.id,
      codingToolId: config.codingToolId,
      endpointId: endpoint.id,
      modelId,
      worktree: worktree.path,
    });

    // The session belongs to the tool that created it — prompt/abort calls
    // must route to that owner even after a mid-run tool switch.
    let sessionOwner = codingTool;
    const createCodingSession = async () => {
      const tool = resolveCodingTool();
      const created = await tool.createSession({
        projectDir: worktree.path,
        endpoint,
        modelId,
        onEvent: (event) => {
          log(
            project,
            run,
            `[${tool.id}:${event.type}] ${safeJsonForLog(event.payload, 500)}`,
          );
        },
      });
      sessionOwner = tool;
      return created;
    };

    // An ack-turn stall means the provider endpoint is wedged — recreate the
    // session and retry (stall-strike semantics) instead of failing the run.
    const MAX_SESSION_CREATE_STALLS = 3;
    const createCodingSessionWithRetry = () =>
      withSessionCreateRetry(createCodingSession, {
        maxStalls: MAX_SESSION_CREATE_STALLS,
        onStall: (err, attempt) => {
          log(
            project,
            run,
            `--- Session ack stalled (${err.abortReason}); recreating session (attempt ${attempt}/${MAX_SESSION_CREATE_STALLS}) ---`,
          );
          appendAppendix(
            project.rootPath,
            phase.id,
            `## Session create — ack turn ${err.abortReason}\n\n${err.message}\n\nCoding LLM endpoint did not finish the trivial ack turn; recreating session. Likely provider stall/rate-limit, not a product issue.`,
          );
        },
      });

    // Session is created lazily just before the develop loop (after
    // finishDevelop is in scope) — see createCodingSessionWithRetry below.
    let session: Awaited<ReturnType<typeof createCodingSession>> | null = null;

    const blueprint = readBlueprint(project.rootPath);
    let phaseDoc = readPhaseDoc(project.rootPath, phase.id);
    const intent = await ensureChangeIntentAsync(
      project.rootPath,
      phase.id,
      phase.description,
      { registry: this.ctx.registry },
    );
    const intentBlock = formatChangeIntentPromptBlock(intent);
    // Prefer Live decisions; keep blueprint excerpt small to reduce tool-wander.
    const blueprintExcerpt = blueprint.trim()
      ? clipBlueprintForPrompt(blueprint, 4_000)
      : "";
    const learningsBlock = loadLearningsPromptBlock(project.rootPath, {
      phaseDescription: phase.description,
      phaseDoc,
    });
    const uiSpecDoc = readUiSpec(project.rootPath, phase.id);
    const tokensCss = readTokensCss(project.rootPath, phase.id);
    const designAssetPaths = listDesignAssetPaths(project.rootPath, phase.id);
    const designMockPath = join(
      project.rootPath,
      ".slopcontrol",
      "phases",
      phase.id,
      "design",
      "mock.html",
    );
    const designMockHtml = existsSync(designMockPath)
      ? readFileSync(designMockPath, "utf-8")
      : "";
    const developAcceptance = readPhaseDesignAcceptance(
      project.rootPath,
      phase.id,
    );
    const developPhasePack = readPhaseDesignPack(project.rootPath, phase.id);
    const developAcceptanceBlock = formatAcceptancePromptBlock(
      developAcceptance,
      {
        inScopeIds: developPhasePack?.inScope,
        alreadyAppliedIds: developPhasePack?.alreadyApplied,
      },
    );
    const developPackBlock = formatDesignPackPromptBlock(developPhasePack, {
      projectRoot: project.rootPath,
    });
    const developThemeNote = packHasThemeModes(developPhasePack)
      ? `CRITICAL: Implement DESIGN_PACK.theme — html[data-theme] toggle, light token remaps for --background/--surface/--foreground, body/chrome on semantic vars (not hard-coded --color-dark-* alone).`
      : null;
    const developElementsNote = developPhasePack?.elements?.length
      ? `CRITICAL elements: ${developPhasePack.elements
          .map((e) =>
            e.npmPackage
              ? `${e.id} via pnpm add ${e.npmPackage}@${e.npmVersion ?? "*"} (never npm link)`
              : e.id,
          )
          .join("; ")}`
      : null;
    const developCrossDepPack = await this.buildCrossProjectDependencyPrompt({
      projectRoot: project.rootPath,
      message: phase.description,
      listProjects: input.listProjects,
    });
    const designContext = [
      developAcceptance?.features?.length ? developAcceptanceBlock : null,
      developThemeNote,
      developElementsNote,
      developCrossDepPack || null,
      developPackBlock || null,
      uiSpecDoc.trim()
        ? clipPromptSection("UI-SPEC.md", uiSpecDoc, 6_000)
        : null,
      tokensCss.trim()
        ? `tokens.css (from design pass)\n\n\`\`\`css\n${tokensCss.trim().slice(0, 3_000)}\n\`\`\``
        : null,
      designMockHtml.trim()
        ? `Accepted design-loop mock (visual source of truth for **accepted features only** — do not invent a competing shell):\n\`\`\`html\n${designMockHtml.trim().slice(0, 12_000)}\n\`\`\``
        : null,
      designAssetPaths.length
        ? `Design assets (use these paths; do not reinvent logos from scratch):\n${designAssetPaths.map((p) => `- ${p}`).join("\n")}\nPrefer project \`public/brand/\` copies when present.`
        : null,
    ]
      .filter(Boolean)
      .join("\n\n");
    const contextSystem = [
      `You are editing a git worktree at ${worktree.path} on branch ${worktree.branch}.`,
      `Project artifacts live in the main tree at ${project.rootPath}/.slopcontrol — follow them.`,
      intentBlock,
      phaseDoc.trim() ? `PHASE.md\n\n${phaseDoc}` : null,
      designContext.trim() ? designContext : null,
      blueprintExcerpt
        ? `BLUEPRINT.md (excerpt — prefer Live decisions)\n\n${blueprintExcerpt}`
        : null,
      learningsBlock.trim() ? learningsBlock : null,
      "Infra failures (ECONNREFUSED / unreachable runtime services) are NOT app bugs — do not invent bring-up scripts; stop and report.",
      "Obey Change Intent uiMount: do not move interactive forms away from the locked mount; do not replace fillable UI with chips only.",
    ]
      .filter(Boolean)
      .join("\n\n---\n\n");

    let iteration = 0;
    let noProgressCount = 0;
    let lastIterationHadFileChanges = false;
    let stallStrikeCount = 0;
    let infraStrikeCount = 0;
    let diagnosisStreak = 0;
    let codingSessionFaultRetryCount = 0;
    let lastDiagnosisFingerprint = "";
    let lastErrorHash = "";
    let lastErrorCount = Number.POSITIVE_INFINITY;
    let lastAbortWasProductiveTimeout = false;
    let lastFailWasPostMergeRootVerify = false;
    let worktreeFullGatePassed = false;
    let lastContinueWasJudgeExtension = false;
    let lastContinueWasSessionFaultRetry = false;
    let lastIterationZeroPlanProgress = false;
    let lastJudgeSteering: DevelopJudgeVerdict | null = null;
    let judgeExtensionCount = 0;
    // Bounded judge authority: the pre-merge judge may force at most one
    // extra iteration per develop run; further dissent is recorded, not looped.
    const MAX_JUDGE_EXTENSIONS = 1;
    const allChangedFiles = new Set<string>();
    const MAX_DIAGNOSIS_STREAK = 3;
    const MAX_STALL_STRIKES = 3;
    const MAX_CODING_SESSION_FAULT_RETRIES = 3;
    let phaseChecksSelfHealCount = 0;
    let pendingFailureDiagnosis: FailureDiagnosis | null = null;
    const developDesignRoutingNote =
      intent.changeKind === "chrome-hide" ||
      intent.changeKind === "backend" ||
      intent.changeKind === "specification"
        ? changeIntentIsBrandTheming(intent)
          ? "\nPreserve `Requires design pass: yes` and any ## Brand / ## Assets sections.\n"
          : "\nPreserve `Requires design pass: no`; do not add design sections unless the diagnosis requires it.\n"
        : "";
    const memory = readRunMemory(project.rootPath, run.id);
    let needsFreshSession = false;
    const investigatedFingerprints = new Set<string>();
    let investigationPendingRetry = false;
    let lastInvestigationFindings = "";
    let lastMissingPlannedPaths: string[] = [];
    let terminalStage: RunStage | null = null;
    let lastDiagnosisCard = "";
    let lastChecksOk: boolean | undefined;
    let lastChecksSummary = "";
    let lastMergeInfo: HandoffMergeInfo = {
      autoMerged: false,
      worktreePresent: true,
      branch: worktree.branch,
    };
    const priorDiagnosis = readLatestDiagnosisForPhase(
      project.rootPath,
      phase.id,
    );
    // Re-classify from stored evidence so older blocked diagnoses pick up
    // long-lived / host-utility tags after classifier updates.
    const priorRefreshed = priorDiagnosis
      ? buildFailureDiagnosis({
          output: priorDiagnosis.evidence || priorDiagnosis.title,
          firstFailure: priorDiagnosis.failingStep
            ? {
                name: priorDiagnosis.failingStep.name,
                command: priorDiagnosis.failingStep.command,
                exitCode: priorDiagnosis.failingStep.exitCode,
                output: priorDiagnosis.evidence,
              }
            : undefined,
          sourcePhaseId: phase.id,
          sourceRunId: run.id,
        })
      : null;
    let lastHandoffDiagnosis: HandoffDiagnosisSnippet | undefined =
      priorRefreshed
        ? {
            fingerprint: priorRefreshed.fingerprint,
            title: priorRefreshed.title,
            class: priorRefreshed.class,
            rootCause: priorRefreshed.rootCause,
            operatorActions: priorRefreshed.operatorActions,
            nextActions: priorRefreshed.nextActions,
            tags: priorRefreshed.tags,
          }
        : undefined;

    const recordVerifyFailureDiagnosis = (diagnosis: FailureDiagnosis): void => {
      this.persistDiagnosis(
        project,
        run,
        {
          audience: diagnosis.audience,
          operatorActions: diagnosis.operatorActions,
          class: diagnosis.class,
          confidence: diagnosis.confidence,
          title: diagnosis.title,
          rootCause: diagnosis.rootCause,
          evidence: diagnosis.evidence,
          nextActions: diagnosis.nextActions,
          fingerprint: diagnosis.fingerprint,
          codingAgentShouldFix: diagnosis.codingAgentShouldFix,
          harnessRecoverable: diagnosis.harnessRecoverable,
          tags: diagnosis.tags,
          failingStep: diagnosis.failingStep,
          phaseId: phase.id,
          runId: run.id,
          updatedAt: new Date().toISOString(),
        },
        phase.id,
      );
      lastHandoffDiagnosis = {
        fingerprint: diagnosis.fingerprint,
        title: diagnosis.title,
        class: diagnosis.class,
        rootCause: diagnosis.rootCause,
        operatorActions: diagnosis.operatorActions,
        nextActions: diagnosis.nextActions,
        tags: diagnosis.tags,
      };
      lastDiagnosisCard = formatDiagnosisCard(diagnosis);
    };

    const persistHandoff = (
      outcome: "complete" | "blocked" | "interrupted",
    ): void => {
      try {
        if (outcome === "complete") {
          lastHandoffDiagnosis = undefined;
        }
        const handoff = buildDevelopmentHandoff({
          outcome,
          phaseId: phase.id,
          runId: run.id,
          phaseDoc: readPhaseDoc(project.rootPath, phase.id) || phaseDoc,
          appendix: readAppendix(project.rootPath, phase.id),
          checksOk: lastChecksOk,
          checksSummary: lastChecksSummary,
          merge: lastMergeInfo,
          diagnosis:
            outcome === "complete" ? undefined : lastHandoffDiagnosis,
          worktreeBranch: worktree.branch,
        });
        writeDevelopmentHandoff(project.rootPath, {
          phaseId: phase.id,
          runId: run.id,
          handoff,
        });
        // Promote UX/placement knowledge into durable learnings for next research
        for (const k of handoff.knowledge ?? []) {
          if (!isUxPlacementKnowledge(k)) continue;
          promoteLearning(project.rootPath, {
            kind: "process",
            tags: ["ux-placement", "ui-mount"],
            title: k.slice(0, 120),
            lesson: k,
            severity: "warning",
            sourcePhaseId: phase.id,
            sourceRunId: run.id,
          });
        }
        // Accumulate handoff knowledge into the project knowledge memory
        // thread (OM summarizes; agents read the summary in prompts).
        if (outcome === "complete") {
          void appendProjectKnowledge({
            memory: this.ctx.memory,
            projectId: project.id,
            items: [
              ...(handoff.knowledge ?? []),
              ...(handoff.operatorRequirements ?? []).map(
                (r) => `Operator requirement: ${r}`,
              ),
            ],
          });
        }
        log(
          project,
          run,
          `--- Development handoff written (outcome=${outcome}, operatorRequirements=${handoff.operatorRequirements.length}) ---`,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log(project, run, `--- Development handoff write failed: ${message} ---`);
      }
    };

    const finishDevelop = (
      stage: "complete" | "blocked" | "interrupted",
      paths?: { worktreePath?: string; worktreeBranch?: string },
    ): {
      stage: RunStage;
      worktreePath?: string;
      worktreeBranch?: string;
    } => {
      persistHandoff(stage);
      // Single choke point for the orchestrator's status.json: every terminal
      // develop path funnels through finishDevelop, so status can never be left
      // at "developing" when the run has a terminal stage. The mapping is shared
      // with the dev-server store writer (resolveTerminalPhaseStatus).
      writePhaseStatus(
        project.rootPath,
        phase.id,
        resolveTerminalPhaseStatus(stage),
      );
      terminalStage = stage;
      return {
        stage,
        worktreePath: paths?.worktreePath,
        worktreeBranch: paths?.worktreeBranch ?? worktree.branch,
      };
    };

    const markInterrupted = (): {
      stage: RunStage;
      worktreePath?: string;
      worktreeBranch?: string;
    } => {
      log(project, run, "--- Development interrupted (stop/abort) ---");
      writePhaseStatus(project.rootPath, phase.id, "interrupted");
      return finishDevelop("interrupted", {
        worktreePath: worktree.path,
        worktreeBranch: worktree.branch,
      });
    };

    session = await createCodingSessionWithRetry();
    if (!session) {
      log(
        project,
        run,
        "--- Session ack stalled repeatedly — blocking for operator ---",
      );
      writePhaseStatus(project.rootPath, phase.id, "blocked");
      return finishDevelop("blocked", {
        worktreePath: worktree.path,
        worktreeBranch: worktree.branch,
      });
    }

    try {
      while (iteration < MAX_ITERATIONS) {
        if (signal?.aborted) {
          return markInterrupted();
        }

        iteration += 1;
        const iterationStarted = Date.now();
        log(project, run, `\n=== ITERATION ${iteration} ===`);

        if (
          iteration > 1 &&
          diagnosisStreak >= MAX_DIAGNOSIS_STREAK - 1 &&
          lastDiagnosisFingerprint
        ) {
          const deferBlockForPhaseChecksSelfHeal =
            lastHandoffDiagnosis &&
            developPhaseChecksSelfHealEligible(
              {
                class: lastHandoffDiagnosis.class ?? "process",
                audience: "coding",
                title: lastHandoffDiagnosis.title ?? "",
                rootCause: lastHandoffDiagnosis.rootCause ?? "",
                nextActions: lastHandoffDiagnosis.nextActions ?? "",
                tags: lastHandoffDiagnosis.tags,
                codingAgentShouldFix: true,
              },
              { attemptsUsed: phaseChecksSelfHealCount },
            );
          if (deferBlockForPhaseChecksSelfHeal) {
            log(
              project,
              run,
              `--- Same diagnosis ${diagnosisStreak}× (fp=${lastDiagnosisFingerprint}); deferring block — phase-checks self-heal may run after verify ---`,
            );
          } else {
            log(
              project,
              run,
              `--- Same diagnosis would repeat (${diagnosisStreak}×, fp=${lastDiagnosisFingerprint}); blocking before another coding turn ---`,
            );
            appendAppendix(
              project.rootPath,
              phase.id,
              [
                lastDiagnosisCard ||
                  `Repeated diagnosis fp=${lastDiagnosisFingerprint}`,
                "",
                `DEV_BLOCKED — same failure diagnosis repeated ${diagnosisStreak} times without progress.`,
                "Operator/coding must change approach before retry_development.",
              ].join("\n"),
            );
            log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
            writePhaseStatus(project.rootPath, phase.id, "blocked");
            return finishDevelop("blocked", {
              worktreePath: worktree.path,
              worktreeBranch: worktree.branch,
            });
          }
        }

        if (
          iteration > 1 &&
          !lastAbortWasProductiveTimeout &&
          !lastFailWasPostMergeRootVerify &&
          !lastContinueWasJudgeExtension &&
          !lastContinueWasSessionFaultRetry &&
          !investigationPendingRetry &&
          !lastIterationHadFileChanges &&
          lastErrorHash
        ) {
          log(
            project,
            run,
            "--- Skipping coding turn: prior iteration changed no files with same failure fingerprint ---",
          );
          noProgressCount += 1;
          if (noProgressCount >= MAX_NO_PROGRESS) {
            appendAppendix(
              project.rootPath,
              phase.id,
              `${lastDiagnosisCard || "No progress"}\n\nDEV_BLOCKED — no-progress streak exhausted.`,
            );
            log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
            writePhaseStatus(project.rootPath, phase.id, "blocked");
            return finishDevelop("blocked", {
              worktreePath: worktree.path,
              worktreeBranch: worktree.branch,
            });
          }
          continue;
        }

        if (lastContinueWasSessionFaultRetry) {
          lastContinueWasSessionFaultRetry = false;
        }

        // Re-sync gitignored env into worktree each iteration (keys live on root).
        const resynced = syncLocalFilesToWorktree({
          projectRoot: project.rootPath,
          worktreePath: worktree.path,
          relativePaths: config.worktreeSyncPaths,
          includeProductionEnv: config.envIncludeProduction === true,
        });
        const projectEnv = resolveProjectEnv({
          projectRoot: project.rootPath,
          config,
        });
        const llm = await resolveLlmTestEnvWithProbe({
          projectRoot: project.rootPath,
          config,
        });
        const resolvedEnv = { ...projectEnv.env, ...llm.env };
        const written = writeResolvedEnvToWorktree({
          worktreePath: worktree.path,
          env: resolvedEnv,
        });
        const phaseResynced = syncPhaseArtifactsToWorktree({
          projectRoot: project.rootPath,
          worktreePath: worktree.path,
          phaseId: phase.id,
          // After the first iter, keep agent edits to PHASE.md (e.g. fixed checks)
          preserveWorktreeEdits: iteration > 1,
        });
        if (resynced.length > 0 || written || phaseResynced.length > 0) {
          log(
            project,
            run,
            `--- Re-synced into worktree: ${[...resynced, written, ...phaseResynced].filter(Boolean).join(", ")} (${Object.keys(resolvedEnv).length} keys) ---`,
          );
        }
        const isolation = applyWorktreeComposeIsolation({
          worktreePath: worktree.path,
          phaseId: phase.id,
        });
        if (!loadCanonicalRuntimeEnv(project.rootPath)) {
          const snap = snapshotCanonicalRuntimeEnv(project.rootPath);
          log(
            project,
            run,
            `--- Canonical runtime snapshot (late): DB_PORT=${snap.dbPort} ---`,
          );
        }
        log(
          project,
          run,
          `--- Worktree compose isolation: COMPOSE_PROJECT_NAME=${isolation.projectName} DB_PORT=${isolation.dbPort} ---`,
        );

        if (needsFreshSession) {
          log(
            project,
            run,
            `--- Recreating ${sessionOwner.id} coding session (session-fault retry / prior abort) ---`,
          );
          await sessionOwner.abort(session).catch(() => undefined);
          const fresh = await createCodingSessionWithRetry();
          if (!fresh) {
            log(
              project,
              run,
              "--- Session ack stalled repeatedly on recreate — blocking for operator ---",
            );
            writePhaseStatus(project.rootPath, phase.id, "blocked");
            return finishDevelop("blocked", {
              worktreePath: worktree.path,
              worktreeBranch: worktree.branch,
            });
          }
          session = fresh;
          needsFreshSession = false;
        }

        const appendix = readAppendix(project.rootPath, phase.id);

        let prompt: string;
        let systemOverride: string | undefined;

        if (iteration === 1) {
          prompt = `Implement this phase following \`.slopcontrol/phases/${phase.id}/PHASE.md\` exactly (canonical phase doc — do NOT trust a stale repo-root \`PHASE.md\` from a prior phase).
Work only in this worktree checkout.
If UI-SPEC.md / tokens.css / design assets are in context, implement against them (do not invent a competing brand).
Implement the tests / commands listed under ## Automated Checks before claiming done.
Never spawn multi-word commands as a single binary (wrong: spawn("docker compose", args); correct: spawn("docker", ["compose", ...args])).
Do NOT probe live **cloud** APIs with curl/http using secrets from .env* files. Never print or echo API keys. Local Docker/Ollama auth diagnosis (127.0.0.1 / localhost / ollama: / host.docker.internal) is allowed without printing the key.
For Docker **401 Unauthorized** against embedded Ollama: inspect \`docker-compose.yml\` \`environment:\` vs \`env_file\` — \`VAR: \${VAR:-}\` with an empty host shell overrides \`env_file\` and empties the container key; prefer compose edits over PHASE-only churn.
Env layers: \`.env.slopcontrol\` is the SlopControl **test/develop overlay** (local Ollama / fixture). \`.env.docker\` / \`.env.local\` are **runtime/Docker**. Do NOT “fix tests” by rewriting \`.env.docker\` to free-tier cloud models or setting OLLAMA_TIER=free. If PHASE Automated Checks only grep \`.env.docker\`, edit that file as specified — do not curl cloud APIs. Naive \`grep ':cloud' .env.docker\` also matches comments — prefer assignment-only patterns (e.g. \`grep -E '^[^#]*:cloud'\`) or remove \`:cloud\` from comments. Gitignored \`.env*\` edits in the worktree are pushed back to the project root before root verify (except paid→free OLLAMA_TIER regressions, which are blocked); also tighten PHASE.md checks so comments cannot fail the gate.
For LLM/env failures: rely on SlopControl resolved project env (\`.env.slopcontrol\`) and llmTestProfile — do NOT invent worktree-only product fixes. If the operator configured paid tier (OLLAMA_TIER=paid, bare glm-5.2), keep that — 404/403 is operator key/catalog, not a cue to force :cloud.
If verify fails because a runtime dependency is down (connection refused, stopped containers, etc.), do NOT invent app-repo scripts to paper over it — leave that to the operator / verifyPreflightCommand / MCP get_operator_suggestions.
After implementing, ensure the project builds and Automated Checks / tests pass${
            isDatabasePhase(phaseDoc)
              ? " AND database DDL/tables are present (e.g. docker/init-db.sql with CREATE TABLE)"
              : ""
          }. Before printing DEV_COMPLETE, append to \`.slopcontrol/phases/${phase.id}/APPENDIX.md\` an \`## Operator handoff\` section with \`### Operator requirements\`, \`### Knowledge\`, and \`### Follow-ups\` (use bullet \`None\` when empty). Print DEV_COMPLETE only when success criteria and Automated Checks are met.`;
          systemOverride = contextSystem || undefined;
        } else if (lastAbortWasProductiveTimeout) {
          lastAbortWasProductiveTimeout = false;
          prompt = `Resume unfinished PHASE work — the previous coding turn hit the wall-clock budget but already changed files in the worktree.
Do NOT re-litigate prior infra stall / turn_timeout APPENDIX cards. Continue from \`.slopcontrol/phases/${phase.id}/PHASE.md\` File Changes and ## Automated Checks.
Honor UI-SPEC / tokens / design assets when present. Finish remaining work, run checks, append \`## Operator handoff\` to APPENDIX (Operator requirements / Knowledge / Follow-ups), then print DEV_COMPLETE when success criteria pass.`;
          systemOverride = [
            contextSystem || null,
            appendix.trim()
              ? `APPENDIX.md (latest only — prefer "budget exceeded — continue" over old stall diagnoses)\n\n${appendix.slice(-4_000)}`
              : null,
          ]
            .filter(Boolean)
            .join("\n\n---\n\n");
        } else if (lastFailWasPostMergeRootVerify) {
          lastFailWasPostMergeRootVerify = false;
          const postMergeInfra =
            lastHandoffDiagnosis?.class === "infra" ||
            lastHandoffDiagnosis?.tags?.some((t) =>
              /^(infra|runtime-dependency|db|postgres|redis)$/.test(t),
            );
          prompt = postMergeInfra
            ? `POST-MERGE ROOT VERIFY failed due to infrastructure/runtime — not missing product code.
Do NOT rewrite application code or invent bring-up scripts in the app repo.
Append/update \`## Operator handoff\` in APPENDIX with what the operator must restore (services, env, verifyPreflightCommand).
Do NOT print DEV_COMPLETE until project-root verify would pass (operator may use retry_root_verify after fixing the harness).`
            : `POST-MERGE ROOT CONFIRMATION failed — worktree already passed build + testCommand + Automated Checks before merge.
Root failure likely means env/sync/harness drift (gitignored artifacts, host-verify env, canonical DB ports), not a surprise product regression.
Fix gitignored outputs in the worktree so the next sync lands on root, or restore operator harness — do not rewrite product code unless the root-only assertion differs from worktree.
Append/update \`## Operator handoff\` in APPENDIX, then print DEV_COMPLETE only when confirmatory root verify would pass (retry_root_verify after env sync is OK).`;
          systemOverride = [
            contextSystem || null,
            designContext.trim() ? designContext.slice(0, 4_000) : null,
            learningsBlock.trim() ? learningsBlock : null,
            appendix.trim() ? `APPENDIX.md\n\n${appendix}` : null,
          ]
            .filter(Boolean)
            .join("\n\n---\n\n");
        } else if (lastContinueWasJudgeExtension) {
          lastContinueWasJudgeExtension = false;
          prompt = buildJudgeExtensionPrompt();
          systemOverride = [
            contextSystem || null,
            designContext.trim() ? designContext.slice(0, 4_000) : null,
            learningsBlock.trim() ? learningsBlock : null,
            appendix.trim() ? `APPENDIX.md\n\n${appendix}` : null,
          ]
            .filter(Boolean)
            .join("\n\n---\n\n");
        } else {
          // Prefer latest diagnosis over APPENDIX scrape (stale host-utility cards misroute).
          prompt = buildDevelopCodingRetryPrompt({
            phaseId: phase.id,
            title: lastHandoffDiagnosis?.title,
            nextActions: lastHandoffDiagnosis?.nextActions,
            class: lastHandoffDiagnosis?.class,
            tags: lastHandoffDiagnosis?.tags,
            appendixFallback: appendix,
            priorDiagnoses: await this.diagnosisHistory(project.id),
            investigationFindings: investigationPendingRetry
              ? lastInvestigationFindings
              : undefined,
            missingPlannedPaths:
              investigationPendingRetry && lastMissingPlannedPaths.length > 0
                ? lastMissingPlannedPaths
                : undefined,
          });
          if (appendix.trim()) {
            systemOverride = [
              contextSystem ? `PHASE.md context:\n${phaseDoc.slice(0, 3000)}` : null,
              designContext.trim()
                ? designContext.slice(0, 4_000)
                : null,
              learningsBlock.trim() ? learningsBlock : null,
              `APPENDIX.md\n\n${appendix}`,
            ]
              .filter(Boolean)
              .join("\n\n---\n\n");
          }
        }

        if (lastJudgeSteering) {
          const steering = lastJudgeSteering;
          lastJudgeSteering = null;
          prompt = `${prompt}\n\n${buildJudgeSteeringCard(steering)}`;
        }

        let codingResult;
        const codingTurnMs = resolveCodingTurnTimeoutMs(config);
        try {
          codingResult = await (sessionOwner.runPromptWithSystem
            ? sessionOwner.runPromptWithSystem(session, prompt, systemOverride, {
                timeoutMs: codingTurnMs,
              })
            : sessionOwner.runPrompt(session, prompt, {
                timeoutMs: codingTurnMs,
              }));
        } catch (error) {
          if (signal?.aborted) return markInterrupted();
          const message = error instanceof Error ? error.message : String(error);
          log(project, run, `Coding turn error: ${message}`);
          needsFreshSession = true;
          appendAppendix(
            project.rootPath,
            phase.id,
            `## Iteration ${iteration} — coding transport failure\n\n${message}\n\nDo not probe live APIs. Edit files from PHASE.md and run local Automated Checks.`,
          );
          noProgressCount += 1;
          if (noProgressCount >= MAX_NO_PROGRESS) {
            log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
            writePhaseStatus(project.rootPath, phase.id, "blocked");
            return finishDevelop("blocked", {
              worktreePath: worktree.path,
              worktreeBranch: worktree.branch,
            });
          }
          lastIterationHadFileChanges = false;
          continue;
        }

        if (signal?.aborted) return markInterrupted();

        log(project, run, codingResult.output);

        const earlyGitChanged = listWorktreeChangedFiles(worktree.path);
        const earlySessionChanged = await sessionOwner.getChangedFiles(session);
        const earlyChanged = [
          ...new Set([...earlySessionChanged, ...earlyGitChanged].filter(Boolean)),
        ];
        const earlyPlanProgress = evaluatePlanProgress(phaseDoc, earlyChanged);
        const touchedPlannedPath = earlyPlanProgress.covered.length > 0;

        // Expired coding-agent session or empty turn with no planned-path
        // edits — orchestrator/session fault, not a product failure. Recreate
        // session, retry without verify, and do not advance diagnosis streak.
        if (
          isCodingSessionTurnFault(codingResult.output, { touchedPlannedPath })
        ) {
          codingSessionFaultRetryCount += 1;
          const faultKind = isSessionExpirySignal(codingResult.output)
            ? "session expired"
            : "empty turn (no planned-path edits)";
          log(
            project,
            run,
            `--- Coding session fault: ${faultKind} (${codingSessionFaultRetryCount}/${MAX_CODING_SESSION_FAULT_RETRIES}); recreating and retrying ---`,
          );
          if (codingSessionFaultRetryCount >= MAX_CODING_SESSION_FAULT_RETRIES) {
            appendAppendix(
              project.rootPath,
              phase.id,
              `## Iteration ${iteration} — coding session fault repeatedly\n\n` +
                `The coding agent hit ${codingSessionFaultRetryCount} consecutive session faults (${faultKind}). ` +
                `The coding session is not surviving across turns. Check the coding provider / model endpoint, then retry_development.`,
            );
            log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
            writePhaseStatus(project.rootPath, phase.id, "blocked");
            return finishDevelop("blocked", {
              worktreePath: worktree.path,
              worktreeBranch: worktree.branch,
            });
          }
          needsFreshSession = true;
          lastContinueWasSessionFaultRetry = true;
          lastIterationHadFileChanges = false;
          continue;
        }

        const probe = codingResult.abortReason || null;
        if (codingResult.aborted || probe) {
          const reason = probe || codingResult.abortReason || "coding turn aborted";
          log(project, run, `--- Coding turn aborted: ${reason} ---`);
          const gitChanged = listWorktreeChangedFiles(worktree.path);
          needsFreshSession = shouldRecreateCodingSession(reason, gitChanged);
          if (!needsFreshSession) {
            log(
              project,
              run,
              `--- Keeping sticky OpenCode session ${session.id} (no recreate) ---`,
            );
          }
          const productiveTimeout = isProductiveTurnTimeout(reason, gitChanged);
          const stall =
            !productiveTimeout &&
            isStallAbortReason(codingResult.abortReason || reason);

          if (productiveTimeout) {
            stallStrikeCount = 0;
            noProgressCount = 0;
            lastAbortWasProductiveTimeout = true;
            appendAppendix(
              project.rootPath,
              phase.id,
              `## Iteration ${iteration} — coding turn budget exceeded — continue\n\n${reason}\n\n` +
                `Soft wall-clock budget hit but the worktree has changes (${gitChanged.length} paths). ` +
                `OpenCode session stays sticky (no recreate). Continue from PHASE.md. Do not print secrets.`,
            );
          } else if (stall) {
            lastAbortWasProductiveTimeout = false;
            stallStrikeCount += 1;
            appendAppendix(
              project.rootPath,
              phase.id,
              `## Iteration ${iteration} — coding LLM stall/throttle abort\n\n${reason}\n\n` +
                `OpenCode coding LLM stalled or was rate-limited (not a product curl). ` +
                `Stall strikes: ${stallStrikeCount}/${MAX_STALL_STRIKES}. ` +
                `Read \`.slopcontrol/phases/${phase.id}/PHASE.md\`. Do not print secrets.`,
            );
            noProgressCount += 1;
          } else {
            lastAbortWasProductiveTimeout = false;
            stallStrikeCount = 0;
            if (gitChanged.length === 0) {
              appendAppendix(
                project.rootPath,
                phase.id,
                `## Iteration ${iteration} — probe/timeout abort (no file changes)\n\n${reason}\n\nTurn produced no git changes. Shrink scope. Read \`.slopcontrol/phases/${phase.id}/PHASE.md\` (not a stale repo-root PHASE.md). For Docker 401s, inspect \`docker-compose.yml\` \`environment:\` vs \`env_file\` (\`\${VAR:-}\` empty override) and edit compose — do not curl cloud APIs or print secrets.`,
              );
              noProgressCount += 1;
            } else {
              appendAppendix(
                project.rootPath,
                phase.id,
                `## Iteration ${iteration} — probe/timeout abort\n\n${reason}\n\nStop curling **cloud** Ollama APIs. Prefer compose/\`env_file\` fixes for embedded-Ollama 401s. Read \`.slopcontrol/phases/${phase.id}/PHASE.md\` for phase intent. \`.env.slopcontrol\` = test overlay; \`.env.docker\` = runtime — do not switch runtime to free-tier to pass tests.`,
              );
              noProgressCount += 1;
            }
          }
          if (shouldBlockOnStallStrikes(stallStrikeCount, MAX_STALL_STRIKES)) {
            const stallRootCause = `${MAX_STALL_STRIKES} consecutive turn_idle / empty turn_timeout / provider_rate_limit aborts.`;
            const stallActions = [
              "Wait for Ollama Cloud quota or switch OpenCode coding model.",
              "Confirm OpenCode is healthy (`curl http://127.0.0.1:4096/global/health`).",
              "Retry development after provider recovers — do not keep recreating sessions under throttle.",
            ];
            appendAppendix(
              project.rootPath,
              phase.id,
              `## Failure diagnosis\n\n- **class:** infra (high)\n- **audience:** operator\n- **title:** OpenCode coding LLM stalled / rate-limited repeatedly\n\n### Root cause\n\n${stallRootCause}\n\n### Operator actions\n\n${stallActions.map((a, i) => `${i + 1}. ${a}`).join("\n")}\n`,
            );
            this.persistDiagnosis(
              project,
                run,
              {
                audience: "operator",
                operatorActions: stallActions,
                class: "infra",
                confidence: "high",
                title: "OpenCode coding LLM stalled / rate-limited repeatedly",
                rootCause: stallRootCause,
                evidence: reason,
                nextActions: stallActions.join(" "),
                fingerprint: `stall-strikes-${MAX_STALL_STRIKES}`,
                codingAgentShouldFix: false,
                phaseId: phase.id,
                runId: run.id,
                updatedAt: new Date().toISOString(),
              },
              phase.id,
            );
            lastHandoffDiagnosis = {
              fingerprint: `stall-strikes-${MAX_STALL_STRIKES}`,
              title: "OpenCode coding LLM stalled / rate-limited repeatedly",
              class: "infra",
              operatorActions: stallActions,
            };
            log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
            writePhaseStatus(project.rootPath, phase.id, "blocked");
            return finishDevelop("blocked", {
              worktreePath: worktree.path,
              worktreeBranch: worktree.branch,
            });
          }
          if (noProgressCount >= MAX_NO_PROGRESS) {
            log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
            writePhaseStatus(project.rootPath, phase.id, "blocked");
            return finishDevelop("blocked", {
              worktreePath: worktree.path,
              worktreeBranch: worktree.branch,
            });
          }
          lastIterationHadFileChanges = gitChanged.length > 0;
          continue;
        }

        stallStrikeCount = 0;
        codingSessionFaultRetryCount = 0;

        const sessionChanged = earlySessionChanged;
        const gitChanged = earlyGitChanged;
        const changed = earlyChanged;
        lastIterationHadFileChanges = changed.length > 0;
        if (investigationPendingRetry) {
          investigationPendingRetry = false;
        }
        if (changed.length > 0) {
          log(project, run, `Changed files: ${changed.join(", ")}`);
          for (const f of changed) allChangedFiles.add(f);
          if (!signal?.aborted) {
            const judgeVerdict = await this.runDevelopJudge({
              project,
              run,
              phase,
              phaseDoc,
              iteration,
              codingOutput: codingResult.output,
              changedFiles: changed,
              abortSignal: signal,
            });
            if (
              judgeVerdict?.verdict === "partial" ||
              judgeVerdict?.verdict === "off-track"
            ) {
              lastJudgeSteering = judgeVerdict;
              log(
                project,
                run,
                `--- Judge verdict: ${judgeVerdict.verdict} — steering next coding turn (${judgeVerdict.gaps.length} gaps) ---`,
              );
            }
          }
        }

        const planProgress = earlyPlanProgress;
        lastIterationZeroPlanProgress =
          planProgress.plannedPaths.length > 0 && planProgress.covered.length === 0;
        if (planProgress.plannedPaths.length > 0) {
          writeCheckReport(
            project.rootPath,
            run.id,
            `iter${iteration}-plan-progress`,
            planProgress.summary,
          );
          log(project, run, `--- Plan progress ---\n${planProgress.summary}`);
          if (planProgress.offTrack) {
            appendAppendix(
              project.rootPath,
              phase.id,
              formatPlanProgressAppendix(planProgress),
            );
          }
        }

        const promoted = promotePhaseDocFromWorktree({
          projectRoot: project.rootPath,
          worktreePath: worktree.path,
          phaseId: phase.id,
        });
        if (promoted.promoted) {
          log(
            project,
            run,
            "--- Promoted worktree PHASE.md fixes to project canonical ---",
          );
        }
        phaseDoc = readPhaseDoc(project.rootPath, phase.id);

        // When auto-merging: full gate in the worktree (build + tests + Automated
        // Checks), merge only when green, then confirmatory verify on project root.
        const autoMerge = config.autoMergeOnComplete !== false;
        let pushedEnv: string[] = [];
        worktreeFullGatePassed = false;
        let checks = await runSuccessChecks(project, phaseDoc, worktree.path, {
          mode: "full",
          phaseId: phase.id,
          registry: this.ctx.registry,
        });
        if (!checks.ok && isExit127CommandNotFoundFailure(checks)) {
          log(
            project,
            run,
            "--- Auto deps-install after exit 127 (force reinstall + recheck) ---",
          );
          checks = await runSuccessChecks(project, phaseDoc, worktree.path, {
            mode: "full",
            forceDepsInstall: true,
            phaseId: phase.id,
            registry: this.ctx.registry,
          });
          if (checks.ok) {
            log(
              project,
              run,
              "--- Auto deps-install recovered worktree gate ---",
            );
          }
        }

        pendingFailureDiagnosis = null;
        if (!checks.ok && checks.firstFailure) {
          const fastDiagnosis = buildFailureDiagnosis({
            output: checks.summary || checks.output,
            firstFailure: checks.firstFailure,
            sourcePhaseId: phase.id,
            sourceRunId: run.id,
          });
          if (
            developPhaseChecksSelfHealEligible(fastDiagnosis, {
              failingStepName: checks.firstFailure.name,
              attemptsUsed: phaseChecksSelfHealCount,
            })
          ) {
            const earlyDiagnosis =
              fastDiagnosis.confidence === "high"
                ? fastDiagnosis
                : await diagnoseVerifyFailureLlmFirst(this.ctx.registry, {
                    output: checks.summary || checks.output,
                    firstFailure: checks.firstFailure,
                    failingStepId: readVerifyStepsReport(project.rootPath, run.id)
                      ?.firstFailure?.id,
                    sourcePhaseId: phase.id,
                    sourceRunId: run.id,
                  });
            pendingFailureDiagnosis = earlyDiagnosis;
            const selfHeal = await attemptDevelopPhaseChecksSelfHeal({
              project,
              phase,
              run,
              worktreePath: worktree.path,
              phaseDoc,
              diagnosis: earlyDiagnosis,
              intentBlock,
              designRoutingNote: developDesignRoutingNote,
              attemptsUsed: phaseChecksSelfHealCount,
              failingStepName: checks.firstFailure.name,
              registry: this.ctx.registry,
              deps: {
                revisePhaseDoc: (input) => this.revisePhaseDoc(input),
                runSuccessChecks,
              },
              log,
            });
            if (selfHeal.kind !== "not_applicable") {
              phaseChecksSelfHealCount += 1;
              appendAppendix(
                project.rootPath,
                phase.id,
                [
                  `## Develop self-heal (faultLeg=phase-checks) — attempt ${phaseChecksSelfHealCount}/${MAX_DEVELOP_PHASE_CHECKS_SELF_HEAL}`,
                  "",
                  selfHeal.kind === "verify_passed"
                    ? "PHASE.md revised by review agent; worktree verify passed — proceeding to merge."
                    : selfHeal.kind === "phase_revised"
                      ? "PHASE.md revised; verify still failing — next iteration may coding-retry with updated checks."
                      : "PHASE revision did not land — fall through to coding retry.",
                ].join("\n"),
              );
            }
            if (
              selfHeal.kind === "verify_passed" ||
              selfHeal.kind === "phase_revised"
            ) {
              phaseDoc = selfHeal.phaseDoc;
              checks = selfHeal.checks as SuccessCheckResult;
            }
            if (selfHeal.kind === "phase_revised" && !checks.ok) {
              const postReviseFast = buildFailureDiagnosis({
                output: checks.summary || checks.output,
                firstFailure: checks.firstFailure,
                sourcePhaseId: phase.id,
                sourceRunId: run.id,
              });
              const postReviseDiagnosis =
                postReviseFast.confidence === "high"
                  ? postReviseFast
                  : await diagnoseVerifyFailureLlmFirst(this.ctx.registry, {
                      output: checks.summary || checks.output,
                      firstFailure: checks.firstFailure,
                      failingStepId: readVerifyStepsReport(
                        project.rootPath,
                        run.id,
                      )?.firstFailure?.id,
                      sourcePhaseId: phase.id,
                      sourceRunId: run.id,
                    });
              recordVerifyFailureDiagnosis(postReviseDiagnosis);
              pendingFailureDiagnosis = postReviseDiagnosis;
              log(
                project,
                run,
                `--- Failure diagnosis (post phase-checks self-heal): ${postReviseDiagnosis.class} (${postReviseDiagnosis.confidence}) — ${postReviseDiagnosis.title} [fp=${postReviseDiagnosis.fingerprint}] ---`,
              );
              appendAppendix(
                project.rootPath,
                phase.id,
                `## Iteration ${iteration} — after phase-checks self-heal\n\n${formatDiagnosisCard(postReviseDiagnosis)}`,
              );
              diagnosisStreak = 0;
              lastDiagnosisFingerprint = "";
              log(
                project,
                run,
                `[timing] iteration ${iteration} elapsed ${formatDurationMs(Date.now() - iterationStarted)} (phase-checks self-heal — skip merge)`,
              );
              continue;
            }
          }
        }

        log(
          project,
          run,
          `[timing] iteration ${iteration} elapsed ${formatDurationMs(Date.now() - iterationStarted)}`,
        );

        // Pre-merge judgement: the judge reviews the worktree change set
        // against the brief BEFORE merging. Off-track with concrete gaps
        // forces one bounded extra iteration without merging.
        // Judge failure fails open — checks are the hard gate.
        if (checks.ok && !signal?.aborted) {
          const preMergeVerdict = await this.runDevelopCompletionJudge({
            project,
            run,
            phase,
            phaseDoc,
            changedFiles: [...allChangedFiles],
            checksSummary: checks.summary || checks.output.slice(-1_500),
            abortSignal: signal,
          });
          if (
            preMergeVerdict &&
            shouldExtendDevelopmentForVerdict({
              verdict: preMergeVerdict,
              extensionCount: judgeExtensionCount,
              maxExtensions: MAX_JUDGE_EXTENSIONS,
              iteration,
              maxIterations: MAX_ITERATIONS,
            })
          ) {
            judgeExtensionCount += 1;
            lastContinueWasJudgeExtension = true;
            lastJudgeSteering = preMergeVerdict;
            log(
              project,
              run,
              `--- Pre-merge judge: off-track — extending development without merge (extension ${judgeExtensionCount}/${MAX_JUDGE_EXTENSIONS}) ---`,
            );
            appendAppendix(
              project.rootPath,
              phase.id,
              `## Iteration ${iteration} — pre-merge judge extended development\n\nThe judge ruled the delivery off-track before merge. Gaps:\n${preMergeVerdict.gaps.map((g) => `- ${g}`).join("\n")}\n`,
            );
            continue;
          }
          if (preMergeVerdict?.verdict === "off-track") {
            log(
              project,
              run,
              "--- Pre-merge judge dissent recorded (extension budget spent) — proceeding to merge on green checks ---",
            );
          }
        }

        if (checks.ok && autoMerge) {
          worktreeFullGatePassed = true;
          log(
            project,
            run,
            `--- Worktree full gate OK; merging ${worktree.branch} into project root before confirmatory root verify ---`,
          );
          try {
            const mergeResult = mergePhaseWorktree({
              projectRoot: project.rootPath,
              projectId: project.id,
              phaseId: phase.id,
              dataDir: this.ctx.dataDir,
              targetBranch: config.mergeTargetBranch,
              stashDirty: true,
              conflictStrategy: "prefer_phase",
              // Keep worktree until DEV_COMPLETE so a failed root verify can iterate
              removeWorktree: false,
            });
            log(project, run, mergeResult.message);
            const stashNotRestored =
              mergeResult.ok &&
              mergeResult.stashedRoot &&
              !mergeResult.stashRestored;
            if (mergeResult.ok && !stashNotRestored) {
              lastMergeInfo = {
                autoMerged: true,
                worktreePresent: true,
                branch: mergeResult.targetBranch,
                commit: mergeResult.mergeCommit ?? undefined,
                stashRestored: mergeResult.stashedRoot
                  ? mergeResult.stashRestored
                  : undefined,
                stashRef: mergeResult.stashRef,
              };
              log(
                project,
                run,
                `--- Project folder now on ${mergeResult.targetBranch} @ ${(mergeResult.mergeCommit ?? "").slice(0, 8)} ---`,
              );
            }
            if (!mergeResult.ok || stashNotRestored) {
              const overwriteBlocked =
                mergeResult.failureKind === "overwrite" ||
                /Merge blocked by dirty\/untracked|would be overwritten by merge/i.test(
                  mergeResult.message,
                );
              const mergeFail: SuccessCheckStep = {
                name: "auto-merge",
                exitCode: 1,
                output: [
                  stashNotRestored
                    ? `Auto-merge left unrestored pre-merge stash:\n${mergeResult.message}`
                    : `Auto-merge failed:\n${mergeResult.message}`,
                  mergeResult.conflicts?.length
                    ? `Conflicts: ${mergeResult.conflicts.join(", ")}`
                    : null,
                  mergeResult.clearedSlopcontrolPaths?.length
                    ? `Cleared .slopcontrol paths: ${mergeResult.clearedSlopcontrolPaths.join(", ")}`
                    : null,
                  mergeResult.stashRef
                    ? `Stash ref: ${mergeResult.stashRef}`
                    : null,
                  stashNotRestored
                    ? "Restore or drop the pre-merge stash (git stash pop / git stash drop), then continue."
                    : overwriteBlocked
                      ? "SlopControl clears .slopcontrol overwrite blockers before merge; retry the develop iteration (no product-code change required)."
                      : "Fix merge conflicts (resolve_conflicts) or worktree issues, then continue.",
                ]
                  .filter(Boolean)
                  .join("\n"),
              };
              if (stashNotRestored) {
                lastMergeInfo = {
                  autoMerged: true,
                  worktreePresent: true,
                  branch: mergeResult.targetBranch,
                  commit: mergeResult.mergeCommit ?? undefined,
                  stashRestored: false,
                  stashRef: mergeResult.stashRef,
                };
              }
              appendAppendix(
                project.rootPath,
                phase.id,
                [
                  `## Iteration ${iteration} — auto-merge`,
                  "",
                  mergeFail.output.slice(0, 2_500),
                  "",
                ].join("\n"),
              );
              checks = {
                ok: false,
                output: [checks.output, mergeFail.output].join("\n\n"),
                steps: [...(checks.steps ?? []), mergeFail],
                firstFailure: mergeFail,
                summary: buildCheckSummary(false, [...(checks.steps ?? []), mergeFail], mergeFail),
              };
            } else {
              const healed = restoreCanonicalRuntimeEnv(project.rootPath);
              if (healed.restored.length > 0 || healed.created) {
                log(
                  project,
                  run,
                  `--- Restored canonical runtime env (DB_PORT=${healed.dbPort}): ${healed.restored.join(", ") || "(snapshot refreshed)"} ---`,
                );
              }
              pushedEnv = syncLocalFilesFromWorktree({
                projectRoot: project.rootPath,
                worktreePath: worktree.path,
                relativePaths: config.worktreeSyncPaths,
                includeProductionEnv: config.envIncludeProduction === true,
              });
              if (pushedEnv.length > 0) {
                log(
                  project,
                  run,
                  `--- Pushed worktree env to project root: ${pushedEnv.join(", ")} ---`,
                );
              }
              // Project-native env sync: when the phase touched env
              // templates, refresh gitignored runtime env files via the
              // project's own envSyncCmd (merge semantics — preserves
              // existing values, adds new template keys).
              if (phaseTouchedEnvTemplates(listWorktreeChangedFiles(worktree.path))) {
                const envSyncSpec = resolveProjectToolchain({
                  projectRoot: project.rootPath,
                  configured: config.toolchain,
                }).spec;
                if (envSyncSpec?.envSyncCmd) {
                  const envSyncRun = await runToolchainCommand({
                    cmd: envSyncSpec.envSyncCmd,
                    cwd: project.rootPath,
                    timeoutMs: 120_000,
                  });
                  if (envSyncRun.code === 0) {
                    log(
                      project,
                      run,
                      `--- Ran project env sync (${envSyncSpec.envSyncCmd.join(" ")}) after env-template change ---`,
                    );
                  } else {
                    const detail = (
                      envSyncRun.stderr || envSyncRun.stdout
                    ).slice(0, 300);
                    log(
                      project,
                      run,
                      `--- Project env sync failed (${envSyncRun.code}) — runtime env files may be missing template keys: ${detail} ---`,
                    );
                    this.persistDiagnosis(
                      project,
                        run,
                      buildEnvSyncFailureDiagnosis({
                        summary: `env sync exited ${envSyncRun.code}: ${detail}`,
                        phaseId: phase.id,
                        runId: run.id,
                      }),
                      phase.id,
                    );
                  }
                }
              }
              // Sync may re-touch env files — force canonical ports again before verify
              const healedAfterSync = restoreCanonicalRuntimeEnv(
                project.rootPath,
              );
              if (healedAfterSync.restored.length > 0) {
                log(
                  project,
                  run,
                  `--- Re-applied canonical runtime env after sync: ${healedAfterSync.restored.join(", ")} ---`,
                );
              }
              const ignoredSync = syncIgnoredArtifactsFromWorktree({
                projectRoot: project.rootPath,
                worktreePath: worktree.path,
              });
              if (
                ignoredSync.copied.length > 0 ||
                ignoredSync.deleted.length > 0
              ) {
                const bits = [
                  ignoredSync.copied.length
                    ? `copied ${ignoredSync.copied.join(", ")}`
                    : null,
                  ignoredSync.deleted.length
                    ? `deleted stale ${ignoredSync.deleted.join(", ")}`
                    : null,
                ].filter(Boolean);
                log(
                  project,
                  run,
                  `--- Synced gitignored worktree artifacts to root: ${bits.join("; ")} ---`,
                );
              }
              log(
                project,
                run,
                `--- Tearing down worktree compose + freeing isolation ports before root verify ---`,
              );
              const allWtDown = tearDownAllProjectWorktreeCompose({
                dataDir: this.ctx.dataDir,
                projectId: project.id,
              });
              if (allWtDown.attempted) {
                log(
                  project,
                  run,
                  `--- All project worktree compose down (${allWtDown.ok ? "ok" : "warn"}) ---\n${allWtDown.output.slice(0, 1200)}`,
                );
              } else {
                const single = tearDownComposeInDir(worktree.path);
                if (single.attempted) {
                  log(
                    project,
                    run,
                    `--- Worktree compose down (${single.ok ? "ok" : "warn"}) ---\n${single.output.slice(0, 800)}`,
                  );
                }
              }
              const stoppedOrphans = stopComposeContainersUnderWorktrees({
                dataDir: this.ctx.dataDir,
                projectId: project.id,
              });
              if (stoppedOrphans.attempted) {
                log(
                  project,
                  run,
                  `--- Stopped worktree-path compose containers (${stoppedOrphans.ok ? "ok" : "warn"}) ---\n${stoppedOrphans.output.slice(0, 800)}`,
                );
              }
              const freed = freePublishedHostPorts(project.rootPath, {
                dataDir: this.ctx.dataDir,
                projectId: project.id,
              });
              if (freed.attempted) {
                log(
                  project,
                  run,
                  `--- Freed isolation ports + worktree-owned canonical ports (${freed.ok ? "ok" : "warn"}) ---\n${freed.output.slice(0, 800)}`,
                );
              }
              log(
                project,
                run,
                `--- Confirmatory root verify on project root (${project.rootPath}) ---`,
              );
              const rootChecks = await runSuccessChecks(
                project,
                phaseDoc,
                project.rootPath,
                {
                  mode: "verify",
                  confirmatory: worktreeFullGatePassed,
                  forceDepsInstall: true,
                  rebuildBeforeTest: true,
                  skipPhaseDocValidation: worktreeFullGatePassed,
                  phaseId: phase.id,
                  registry: this.ctx.registry,
                },
              );
              let rootVerify = rootChecks;
              if (!rootVerify.ok && isExit127CommandNotFoundFailure(rootVerify)) {
                log(
                  project,
                  run,
                  "--- Auto deps-install after exit 127 (project root) ---",
                );
                rootVerify = await runSuccessChecks(
                  project,
                  phaseDoc,
                  project.rootPath,
                  {
                    mode: "verify",
                    confirmatory: worktreeFullGatePassed,
                    forceDepsInstall: true,
                    rebuildBeforeTest: true,
                    skipPhaseDocValidation: worktreeFullGatePassed,
                    phaseId: phase.id,
                    registry: this.ctx.registry,
                  },
                );
              }
              persistCheckOutput(
                project,
                run,
                `iter${iteration}-root-verify`,
                rootVerify.output,
                rootVerify.ok,
                rootVerify,
              );
              log(
                project,
                run,
                `--- Post-merge root verify summary ---\n${rootVerify.summary}`,
              );
              if (!rootVerify.ok) {
                lastFailWasPostMergeRootVerify = true;
                const rootFail = rootVerify.firstFailure;
                const postMergeStep: SuccessCheckStep = {
                  name: rootFail?.name
                    ? `post-merge-root-verify:${rootFail.name}`
                    : "post-merge-root-verify",
                  command: rootFail?.command,
                  exitCode: rootFail?.exitCode ?? 1,
                  output: [
                    worktreeFullGatePassed
                      ? "POST-MERGE ROOT CONFIRMATION FAILED — worktree full gate (build + testCommand + Automated Checks) already passed before merge."
                      : "POST-MERGE ROOT VERIFY FAILED — worktree gate passed; phase branch merged.",
                    "Git merge does not copy gitignored files; SlopControl syncs ignored worktree artifacts before this step.",
                    worktreeFullGatePassed
                      ? "Treat this as env/sync/harness drift on the project root — retry_root_verify after project_env_sync or fix gitignored artifact sync from the worktree."
                      : "Do not claim DEV_COMPLETE from worktree-only green — fix so project-root tests pass.",
                    "",
                    rootFail?.output ?? rootVerify.output,
                  ].join("\n"),
                };
                appendAppendix(
                  project.rootPath,
                  phase.id,
                  [
                    `## Iteration ${iteration} — post-merge root verify`,
                    "",
                    postMergeStep.output.slice(0, 2_500),
                    "",
                  ].join("\n"),
                );
                checks = {
                  ok: false,
                  output: [
                    checks.output,
                    `Merged OK (${mergeResult.mergeCommit?.slice(0, 8) ?? "ok"}) but root tests/verify failed:`,
                    postMergeStep.output,
                    "Full output is under .slopcontrol/runs/<runId>/checks/.",
                  ].join("\n\n"),
                  steps: [...(checks.steps ?? []), ...(rootVerify.steps ?? []), postMergeStep],
                  firstFailure: postMergeStep,
                  summary: buildCheckSummary(
                    false,
                    [...(checks.steps ?? []), ...(rootVerify.steps ?? []), postMergeStep],
                    postMergeStep,
                  ),
                };
              } else {
                lastFailWasPostMergeRootVerify = false;
                checks = {
                  ok: true,
                  output: [
                    checks.output,
                    mergeResult.message,
                    rootVerify.output,
                  ].join("\n\n"),
                  steps: [...(checks.steps ?? []), ...(rootVerify.steps ?? [])],
                  summary: rootVerify.summary,
                };
              }
            }
          } catch (error) {
            const message =
              error instanceof Error ? error.message : String(error);
            // If the merge already landed (lastMergeInfo.autoMerged), a
            // post-merge step (stash restore / file sync / env overlay) threw.
            // Don't report the merge as failed — keep autoMerged so
            // retry_root_verify can proceed, and label the step post-merge.
            const mergeSucceeded = lastMergeInfo.autoMerged;
            const mergeThrow: SuccessCheckStep = {
              name: mergeSucceeded ? "post-merge" : "auto-merge",
              exitCode: 1,
              output: mergeSucceeded
                ? `Post-merge step threw after a successful merge (${(lastMergeInfo.commit ?? "").slice(0, 8)}): ${message}`
                : `Auto-merge threw: ${message}`,
            };
            if (mergeSucceeded) {
              log(
                project,
                run,
                `--- Merge succeeded but a post-merge step threw: ${message} ---`,
              );
            }
            checks = {
              ok: false,
              output: `${checks.output}\n\n${mergeThrow.output}`,
              steps: [...(checks.steps ?? []), mergeThrow],
              firstFailure: mergeThrow,
              summary: buildCheckSummary(false, [...(checks.steps ?? []), mergeThrow], mergeThrow),
            };
          }
        }

        const tryCompleteDevelopOnGreenChecks = async (
          greenChecks: SuccessCheckResult,
        ): Promise<
          | { kind: "complete"; result: Awaited<ReturnType<typeof finishDevelop>> }
          | { kind: "gate_failed"; checks: SuccessCheckResult }
        | null> => {
          if (!greenChecks.ok) return null;
          let okChecks = greenChecks;
          const appendixForGate = readAppendix(project.rootPath, phase.id);
          const researchForGate = readResearch(project.rootPath, phase.id);
          const apiGate = evaluateApiRoutingCompleteGate({
            appendix: appendixForGate,
            phaseDoc,
            researchDoc: researchForGate,
            changedFiles: changed,
            envTouchedPaths: pushedEnv,
          });
          if (!apiGate.allowComplete) {
            const gateStep: SuccessCheckStep = {
              name: "api-routing-complete-gate",
              exitCode: 1,
              output: apiGate.reason ?? "API-routing complete gate failed",
            };
            appendAppendix(
              project.rootPath,
              phase.id,
              [
                `## Iteration ${iteration} — API-routing complete gate`,
                "",
                gateStep.output,
                "",
              ].join("\n"),
            );
            okChecks = {
              ok: false,
              output: [okChecks.output, gateStep.output].join("\n\n"),
              steps: [...(okChecks.steps ?? []), gateStep],
              firstFailure: gateStep,
              summary: buildCheckSummary(
                false,
                [...(okChecks.steps ?? []), gateStep],
                gateStep,
              ),
            };
            log(project, run, `--- ${gateStep.output} ---`);
            return { kind: "gate_failed", checks: okChecks };
          }

          persistCheckOutput(
            project,
            run,
            `iter${iteration}-success`,
            okChecks.output,
            true,
            okChecks,
          );
          log(project, run, okChecks.output);

          if (autoMerge && config.removeWorktreeOnComplete !== false) {
            try {
              const removed = removePhaseWorktree({
                projectRoot: project.rootPath,
                projectId: project.id,
                phaseId: phase.id,
                dataDir: this.ctx.dataDir,
                deleteBranch: false,
              });
              log(project, run, `--- ${removed.message} ---`);
            } catch (error) {
              const message =
                error instanceof Error ? error.message : String(error);
              log(
                project,
                run,
                `--- Worktree cleanup skipped: ${message} ---`,
              );
            }
          }
          lastChecksOk = true;
          lastChecksSummary = okChecks.summary || okChecks.output.slice(-2000);
          if (autoMerge && config.removeWorktreeOnComplete !== false) {
            lastMergeInfo = {
              ...lastMergeInfo,
              autoMerged: lastMergeInfo.autoMerged,
              worktreePresent: false,
            };
          }
          log(project, run, COMPLETION_TOKENS.DEV_COMPLETE);
          writePhaseStatus(project.rootPath, phase.id, "complete");
          clearRunDiagnosis(project.rootPath, run.id, phase.id);
          upsertRoadmapEntry(
            project.rootPath,
            phase.id,
            phase.title ?? phase.description.slice(0, 80),
            "complete",
            phase.dependsOn ?? [],
          );
          if (config.componentLibrary) {
            const publish =
              this.ctx.publishComponentLibrary ??
              defaultPublishComponentLibrary;
            let publishFailure: string | null = null;
            try {
              const outcome = await publish({
                projectId: project.id,
                projectRoot: project.rootPath,
              });
              if (!outcome.ok) publishFailure = outcome.summary;
              log(
                project,
                run,
                outcome.ok
                  ? `--- Component library auto-publish: ${outcome.summary} ---`
                  : `--- Component library auto-publish failed (phase still complete): ${outcome.summary} ---`,
              );
            } catch (error) {
              publishFailure =
                error instanceof Error ? error.message : String(error);
              log(
                project,
                run,
                `--- Component library auto-publish failed (phase still complete): ${publishFailure} ---`,
              );
            }
            if (publishFailure) {
              this.persistDiagnosis(
                project,
                run,
                buildLibraryPublishFailureDiagnosis({
                  summary: publishFailure,
                  phaseId: phase.id,
                  runId: run.id,
                }),
                phase.id,
              );
            }
          }
          return {
            kind: "complete",
            result: finishDevelop("complete", {
              worktreePath:
                autoMerge && config.removeWorktreeOnComplete !== false
                  ? undefined
                  : worktree.path,
              worktreeBranch: worktree.branch,
            }),
          };
        };

        if (checks.ok) {
          const completion = await tryCompleteDevelopOnGreenChecks(checks);
          if (completion?.kind === "complete") return completion.result;
          if (completion?.kind === "gate_failed") checks = completion.checks;
        }

        lastChecksOk = false;
        lastChecksSummary = checks.summary || checks.output.slice(-2000);

        persistCheckOutput(
          project,
          run,
          `iter${iteration}-failed`,
          checks.output,
          false,
          checks,
        );
        log(
          project,
          run,
          `SUCCESS CHECKS FAILED — diagnosis summary:\n${checks.summary}`,
        );

        const verifySteps = readVerifyStepsReport(project.rootPath, run.id);
        let diagnosis =
          pendingFailureDiagnosis ??
          (await diagnoseVerifyFailureLlmFirst(this.ctx.registry, {
            output: checks.summary || checks.output,
            firstFailure: checks.firstFailure,
            failingStepId: verifySteps?.firstFailure?.id,
            sourcePhaseId: phase.id,
            sourceRunId: run.id,
          }));
        pendingFailureDiagnosis = null;
        if (
          worktreeFullGatePassed &&
          checks.firstFailure?.name?.startsWith("post-merge-root-verify")
        ) {
          diagnosis = applyWorktreeGreenPostMergeContext(diagnosis);
        }
        recordVerifyFailureDiagnosis(diagnosis);
        log(
          project,
          run,
          `--- Failure diagnosis: ${diagnosis.class} (${diagnosis.confidence}) audience=${diagnosis.audience} — ${diagnosis.title} [fp=${diagnosis.fingerprint}] ---`,
        );
        if (diagnosis.operatorActions.length > 0) {
          log(
            project,
            run,
            `--- Operator actions ---\n${diagnosis.operatorActions.map((a, i) => `${i + 1}. ${a}`).join("\n")}`,
          );
        }

        if (diagnosis.learning) {
          const recorded = promoteLearning(project.rootPath, diagnosis.learning);
          log(
            project,
            run,
            `--- Learning recorded: ${recorded.id} (hits=${recorded.hitCount}) ---`,
          );
          void appendProjectKnowledge({
            memory: this.ctx.memory,
            projectId: project.id,
            items: [
              `Learning: ${diagnosis.learning.title} — ${diagnosis.learning.lesson}`,
            ],
          });
        }

        appendAppendix(
          project.rootPath,
          phase.id,
          `## Iteration ${iteration}\n\n${lastDiagnosisCard}`,
        );

        if (
          /Ollama Cloud model IDs missing|model entitlement 403|chat smoke FAILED/i.test(
            checks.summary + checks.output,
          )
        ) {
          appendAppendix(
            project.rootPath,
            phase.id,
            envModelFailureAppendix(checks.firstFailure?.output ?? checks.output),
          );
        }

        // Overwrite-style auto-merge failures are recoverable by SlopControl
        // clearance on the next merge attempt — do not burn operator infra strikes.
        const overwriteMergeFailure =
          checks.firstFailure?.name === "auto-merge" &&
          /Merge blocked by dirty\/untracked|would be overwritten by merge|slopcontrol-overwrite/i.test(
            `${diagnosis.title}\n${diagnosis.evidence}\n${checks.firstFailure.output}`,
          );

        // Harness-recoverable failure and recovery not yet attempted this
        // pass → investigate + heal BEFORE counting an infra strike. The
        // classifier's harnessRecoverable flag is the eligibility gate.
        if (
          diagnosis.harnessRecoverable === true &&
          checks.recoveryAttempted !== true &&
          !verifyRecoveryExhausted(
            `${checks.output}\n${checks.firstFailure?.output ?? ""}`,
          ) &&
          checks.firstFailure != null
        ) {
          const verifyCwd = verifyCwdForFailureStep(
            checks.firstFailure,
            project.rootPath,
            worktree.path,
          );
          const recovery = await attemptVerifyRecovery({
            projectRoot: project.rootPath,
            verifyCwd,
            step: checks.firstFailure,
            registry: this.ctx.registry,
            diagnosis,
          });
          if (recovery.kind === "executed") {
            log(
              project,
              run,
              `--- Verify recovery executed (exit ${recovery.exitCode}) ---\n${recovery.log.slice(0, 600)}`,
            );
            checks = mergeRecoveryIntoChecks(checks, recovery.log);
            if (recovery.exitCode === 0) {
              const rerunMode =
                verifyCwd === project.rootPath ? "verify" : "full";
              const rerun = await runSuccessChecks(
                project,
                phaseDoc,
                verifyCwd,
                {
                  mode: rerunMode,
                  forceDepsInstall: verifyCwd === project.rootPath,
                  phaseId: phase.id,
                  recoveryAttempted: true,
                  registry: this.ctx.registry,
                  skipPhaseDocValidation: verifyCwd === project.rootPath,
                },
              );
              if (rerun.ok) {
                log(
                  project,
                  run,
                  "--- Verify passed after recovery ---",
                );
                checks = rerun;
              } else {
                checks = {
                  ...rerun,
                  recoveryAttempted: true,
                  output: `${checks.output}\n\n${rerun.output}`,
                };
              }
            }
          } else if (recovery.kind === "rejected") {
            log(
              project,
              run,
              `--- Verify recovery rejected ---\n${recovery.reason.slice(0, 400)}`,
            );
            checks = mergeRecoveryIntoChecks(checks, recovery.log);
          } else if (recovery.kind !== "not_applicable") {
            log(
              project,
              run,
              `--- Verify recovery ${recovery.kind} ---\n${("reason" in recovery ? recovery.reason : "").slice(0, 400)}`,
            );
          }
        }

        if (checks.ok) {
          const completion = await tryCompleteDevelopOnGreenChecks(checks);
          if (completion?.kind === "complete") return completion.result;
          if (completion?.kind === "gate_failed") checks = completion.checks;
        }

        // Structural flag from runSuccessChecks is authoritative; the output
        // marker is kept as a fallback for pre-flag result shapes. Recovery
        // eligibility came from the classifier's harnessRecoverable flag.
        const harnessRecoveryExhausted =
          (checks.recoveryAttempted === true ||
            verifyRecoveryExhausted(
              `${checks.output}\n${checks.firstFailure?.output ?? ""}`,
            )) &&
          checks.firstFailure != null &&
          diagnosis.harnessRecoverable === true;

        if (
          harnessRecoveryExhausted &&
          (diagnosis.class === "infra" || diagnosis.audience === "operator")
        ) {
          log(
            project,
            run,
            "--- Verify recovery exhausted for harness failure; blocking (retry_root_verify) ---",
          );
          appendAppendix(
            project.rootPath,
            phase.id,
            `${lastDiagnosisCard}\n\nDEV_BLOCKED — verify recovery exhausted. Use retry_root_verify after confirming the harness fix.`,
          );
          log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
          writePhaseStatus(project.rootPath, phase.id, "blocked");
          return finishDevelop("blocked", {
            worktreePath: worktree.path,
            worktreeBranch: worktree.branch,
          });
        }

        if (
          !overwriteMergeFailure &&
          !harnessRecoveryExhausted &&
          (diagnosis.class === "infra" || diagnosis.audience === "operator")
        ) {
          if (diagnosis.codingAgentShouldFix === false) {
            log(
              project,
              run,
              "--- Blocking: infra/operator failure (coding agent cannot fix) ---",
            );
            appendAppendix(
              project.rootPath,
              phase.id,
              [
                lastDiagnosisCard,
                "",
                lastMergeInfo.autoMerged && lastMergeInfo.commit
                  ? `DEV_BLOCKED — restore the dependency the diagnosis names (${diagnosis.rootCause.slice(0, 160)}), then retry_root_verify — do NOT retry_development.`
                  : `DEV_BLOCKED — restore runtime dependencies, then retry_root_verify or fix verifyPreflightCommand before retry_development.`,
              ].join("\n"),
            );
            log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
            writePhaseStatus(project.rootPath, phase.id, "blocked");
            return finishDevelop("blocked", {
              worktreePath: worktree.path,
              worktreeBranch: worktree.branch,
            });
          }
          infraStrikeCount += 1;
          if (infraStrikeCount >= 2) {
            log(
              project,
              run,
              "--- Operator/infra strikes exhausted; blocking (use MCP get_operator_suggestions) ---",
            );
            appendAppendix(
              project.rootPath,
              phase.id,
              `${lastDiagnosisCard}\n\nDEV_BLOCKED — infra strikes exhausted. Restore the dependency the diagnosis names (${diagnosis.rootCause.slice(0, 160)}), then retry_root_verify — retry_development re-runs the same failing command.`,
            );
            log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
            writePhaseStatus(project.rootPath, phase.id, "blocked");
            return finishDevelop("blocked", {
              worktreePath: worktree.path,
              worktreeBranch: worktree.branch,
            });
          }
        }

        if (lastIterationZeroPlanProgress) {
          log(
            project,
            run,
            "--- Verify failed with 0 planned paths touched — not advancing product diagnosis streak ---",
          );
        } else if (diagnosis.fingerprint === lastDiagnosisFingerprint) {
          diagnosisStreak += 1;
        } else {
          diagnosisStreak = 1;
          lastDiagnosisFingerprint = diagnosis.fingerprint;
        }

        if (!lastIterationZeroPlanProgress) {
          // Informational: how often has this fingerprint appeared across runs?
          // Does not change block behavior — the streak guard above owns that.
          {
            const history = await this.diagnosisHistory(project.id);
            const seenBefore = history.filter((line) =>
              line.includes(`[${diagnosis.fingerprint}]`),
            ).length;
            if (seenBefore > 0) {
              log(
                project,
                run,
                `--- Diagnosis fp=${diagnosis.fingerprint} seen ${seenBefore} time(s) before across runs ---`,
              );
            }
          }
        }

        if (diagnosisStreak >= MAX_DIAGNOSIS_STREAK) {
          log(
            project,
            run,
            `--- Same diagnosis ${diagnosisStreak}× (fp=${diagnosis.fingerprint}); blocking mindless loop ---`,
          );
          appendAppendix(
            project.rootPath,
            phase.id,
            [
              lastDiagnosisCard,
              "",
              `DEV_BLOCKED — same failure diagnosis repeated ${diagnosisStreak} times without progress.`,
              diagnosis.class === "infra" || diagnosis.audience === "operator"
                ? `Restore the dependency the diagnosis names (${diagnosis.rootCause.slice(0, 160)}), then retry_root_verify — do NOT retry_development; the same command will fail the same way.`
                : "Operator/coding must change approach (fix PHASE check or product code) before retry_development.",
            ].join("\n"),
          );
          log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
          writePhaseStatus(project.rootPath, phase.id, "blocked");
          return finishDevelop("blocked", {
            worktreePath: worktree.path,
            worktreeBranch: worktree.branch,
          });
        }

        if (planProgress.offTrack) {
          noProgressCount += 1;
        }

        const currentErrorHash = fingerprintErrors(checks.summary || checks.output);
        const currentErrorCount = countErrors(checks.summary || checks.output);

        if (
          currentErrorHash === lastErrorHash ||
          currentErrorCount >= lastErrorCount
        ) {
          noProgressCount += 1;
        } else {
          noProgressCount = 0;
          stallStrikeCount = 0;
        }

        const verifyExcerptForInvestigation = (
          checks.summary ||
          checks.output ||
          ""
        ).slice(-12_000);

        if (
          shouldRunDevelopProductInvestigation({
            diagnosis,
            lastIterationHadFileChanges,
            lastIterationZeroPlanProgress,
            alreadyInvestigated: investigatedFingerprints.has(
              diagnosis.fingerprint,
            ),
          })
        ) {
          investigatedFingerprints.add(diagnosis.fingerprint);
          const missingPlanned = planProgress.plannedPaths.filter(
            (p) => !planProgress.covered.includes(p),
          );
          try {
            const { endpoint, modelId } =
              this.ctx.registry.resolveEndpointForRole("coding");
            log(
              project,
              run,
              `--- Product verify failure with no coding progress — running Pi investigate (fp=${diagnosis.fingerprint}) ---`,
            );
            const inv = await runDevelopProductFailureInvestigation({
              worktreePath: worktree.path,
              phaseId: phase.id,
              diagnosis,
              verifyExcerpt: verifyExcerptForInvestigation,
              missingPlannedPaths:
                missingPlanned.length > 0 ? missingPlanned : undefined,
              endpoint,
              modelId,
            });
            if (inv.dirtyWarning) {
              log(
                project,
                run,
                `--- Develop investigate dirtied tree: ${inv.dirtyWarning} ---`,
              );
              appendAppendix(
                project.rootPath,
                phase.id,
                `## Iteration ${iteration} — investigate dirty tree\n\n${inv.dirtyWarning}`,
              );
            } else {
              log(
                project,
                run,
                `--- Develop product investigation (${inv.findings.length} chars) — retry with findings ---`,
              );
              appendAppendix(
                project.rootPath,
                phase.id,
                `## Iteration ${iteration} — investigation findings\n\n${inv.findings}`,
              );
              lastInvestigationFindings = inv.findings;
              lastMissingPlannedPaths = missingPlanned;
              investigationPendingRetry = true;
              needsFreshSession = true;
              noProgressCount = 0;
            }
          } catch (err) {
            log(
              project,
              run,
              `--- Develop product investigation failed: ${planningJudgeErrorDetail(err)} ---`,
            );
          }
        }

        if (noProgressCount >= MAX_NO_PROGRESS) {
          appendAppendix(
            project.rootPath,
            phase.id,
            `${lastDiagnosisCard}\n\nDEV_BLOCKED — no-progress streak exhausted.`,
          );
          log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
          writePhaseStatus(project.rootPath, phase.id, "blocked");
          return finishDevelop("blocked", {
            worktreePath: worktree.path,
            worktreeBranch: worktree.branch,
          });
        }

        memory.push({
          iteration,
          status: "build_failed",
          errorCount: currentErrorCount,
          errorHash: currentErrorHash,
          noProgressStreak: noProgressCount,
          timestamp: new Date().toISOString(),
          details: checks.summary.slice(-500),
        });
        writeRunMemory(project.rootPath, run.id, memory);

        // High-confidence deterministic diagnosis: skip supervisor enrichment.
        // Low confidence: short supervisor prompt with diagnosis card only (not full logs).
        if (diagnosis.confidence === "high") {
          log(
            project,
            run,
            "--- High-confidence diagnosis; skipping supervisor enrichment ---",
          );
          lastErrorHash = currentErrorHash;
          lastErrorCount = currentErrorCount;
          continue;
        }

        const learningsForSupervisor = loadLearningsPromptBlock(
          project.rootPath,
          {
            phaseDescription: phase.description,
            phaseDoc,
            failureText: checks.summary,
            limit: 8,
          },
        );

        const enrichBuilt = buildSupervisorEnrichPrompt({
          iteration,
          diagnosisStreak,
          maxDiagnosisStreak: MAX_DIAGNOSIS_STREAK,
          noProgressCount,
          maxNoProgress: MAX_NO_PROGRESS,
          infraStrikeCount,
          planCoverageSummary: planProgress.summary,
          diagnosisCard: lastDiagnosisCard,
          phaseExcerpt: phaseDoc,
          worktreePath: worktree.path,
          runId: run.id,
          phaseId: phase.id,
          checkSignal: lastChecksSummary || checks.summary || "",
          learningsBlock: learningsForSupervisor || undefined,
          priorNextActions: priorNextActionsFromMemory(memory),
        });
        const supervisorPrompt = enrichBuilt.prompt;
        if (enrichBuilt.clipped) {
          log(
            project,
            run,
            `--- Supervisor prompt clipped to budget (${enrichBuilt.charCount} chars) ---`,
          );
        }

        const supervisorTimeoutMs = Number(
          process.env.SLOPCONTROL_SUPERVISOR_MS ?? 90_000,
        );
        let supervisorOutput = "";
        try {
          // No Mastra thread replay — curated prompt carries continuity.
          supervisorOutput = await runAgent(
            this.ctx.agents.devSupervisorAgent,
            supervisorPrompt,
            project.id,
            run.id,
            {
              timeoutMs: supervisorTimeoutMs,
              maxSteps: 1,
              memory: false,
            },
          );
        } catch (error) {
          if (signal?.aborted) return markInterrupted();
          const message =
            error instanceof Error ? error.message : String(error);
          // Keep deterministic diagnosis — do not invent a conflicting retry narrative.
          const tooLong = isPromptTooLongError(error);
          log(
            project,
            run,
            tooLong
              ? `Supervisor prompt too long (keeping diagnosis): ${message}`
              : `Supervisor timed out/failed (keeping diagnosis): ${message}`,
          );
          lastErrorHash = currentErrorHash;
          lastErrorCount = currentErrorCount;
          continue;
        }

        log(project, run, supervisorOutput);

        if (hasToken(supervisorOutput, COMPLETION_TOKENS.DEV_BLOCKED)) {
          appendAppendix(
            project.rootPath,
            phase.id,
            `${lastDiagnosisCard}\n\n${supervisorOutput}`,
          );
          writePhaseStatus(project.rootPath, phase.id, "blocked");
          return finishDevelop("blocked", {
            worktreePath: worktree.path,
            worktreeBranch: worktree.branch,
          });
        }

        if (supervisorOutput.trim()) {
          appendAppendix(
            project.rootPath,
            phase.id,
            `## Iteration ${iteration} — supervisor enrichment\n\n${supervisorOutput}`,
          );
          const nextSummary = extractNextActionsSummary(supervisorOutput);
          const lastMem = memory[memory.length - 1];
          if (lastMem && nextSummary) {
            lastMem.nextActionsSummary = nextSummary;
            writeRunMemory(project.rootPath, run.id, memory);
          }
        }
        lastErrorHash = currentErrorHash;
        lastErrorCount = currentErrorCount;
      }
    } finally {
      await sessionOwner.abort(session).catch(() => undefined);
    }

    if (signal?.aborted) {
      return markInterrupted();
    }

    if (!terminalStage) {
      log(project, run, COMPLETION_TOKENS.DEV_BLOCKED);
      writePhaseStatus(project.rootPath, phase.id, "blocked");
    }
    return finishDevelop(
      terminalStage === "complete"
        ? "complete"
        : terminalStage === "interrupted"
          ? "interrupted"
          : "blocked",
      {
        worktreePath: worktree.path,
        worktreeBranch: worktree.branch,
      },
    );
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
      return this.runPlanningSelfHealLoop({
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
    return this.draftPhase({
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
    const { project, phase, run, signal } = input;
    const config = readProjectConfig(project.rootPath);

    log(project, run, "--- retry_verify: re-running success checks (no coding) ---");
    writePhaseStatus(project.rootPath, phase.id, "developing");

    const worktree = ensurePhaseWorktree({
      projectRoot: project.rootPath,
      projectId: project.id,
      phaseId: phase.id,
      dataDir: this.ctx.dataDir,
      syncPaths: config.worktreeSyncPaths,
      includeProductionEnv: config.envIncludeProduction === true,
    });
    log(
      project,
      run,
      `--- Worktree ready: ${worktree.path} (branch ${worktree.branch}) ---`,
    );

    {
      const projectEnv = resolveProjectEnv({
        projectRoot: project.rootPath,
        config,
      });
      const llm = await resolveLlmTestEnvWithProbe({
        projectRoot: project.rootPath,
        config,
      });
      writeResolvedEnvToWorktree({
        worktreePath: worktree.path,
        env: { ...projectEnv.env, ...llm.env },
      });
      applyWorktreeComposeIsolation({
        worktreePath: worktree.path,
        phaseId: phase.id,
      });
    }

    if (signal?.aborted) {
      writePhaseStatus(project.rootPath, phase.id, "interrupted");
      return {
        stage: "interrupted",
        ok: false,
        stepsSummary: "retry_verify aborted",
        worktreePath: worktree.path,
        worktreeBranch: worktree.branch,
      };
    }

    const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
    let checks = await runSuccessChecks(project, phaseDoc, worktree.path, {
      mode: "full",
      phaseId: phase.id,
      registry: this.ctx.registry,
    });
    if (!checks.ok && isExit127CommandNotFoundFailure(checks)) {
      log(project, run, "--- Auto deps-install after exit 127 (retry_verify) ---");
      checks = await runSuccessChecks(project, phaseDoc, worktree.path, {
        mode: "full",
        forceDepsInstall: true,
        phaseId: phase.id,
        registry: this.ctx.registry,
      });
    }

    persistCheckOutput(
      project,
      run,
      "retry-verify",
      checks.output,
      checks.ok,
      checks,
    );
    log(project, run, `--- retry_verify summary ---\n${checks.summary}`);

    const verifySteps = readVerifyStepsReport(project.rootPath, run.id);

    if (checks.ok) {
      deleteRunDiagnosis(project.rootPath, run.id, phase.id);
      log(
        project,
        run,
        "--- VERIFY_OK (retry_verify) — call retry_development to merge/complete ---",
      );
      writePhaseStatus(project.rootPath, phase.id, "interrupted");
      return {
        stage: "interrupted",
        ok: true,
        stepsSummary: checks.summary || "Verify OK",
        worktreePath: worktree.path,
        worktreeBranch: worktree.branch,
      };
    }

    const diagnosis = await diagnoseVerifyFailureLlmFirst(this.ctx.registry, {
      output: checks.summary || checks.output,
      firstFailure: checks.firstFailure,
      failingStepId: verifySteps?.firstFailure?.id,
      sourcePhaseId: phase.id,
      sourceRunId: run.id,
    });
    this.persistDiagnosis(
      project,
        run,
      {
        audience: diagnosis.audience,
        operatorActions: diagnosis.operatorActions,
        class: diagnosis.class,
        confidence: diagnosis.confidence,
        title: diagnosis.title,
        rootCause: diagnosis.rootCause,
        evidence: diagnosis.evidence,
        nextActions: diagnosis.nextActions,
        fingerprint: diagnosis.fingerprint,
        codingAgentShouldFix: diagnosis.codingAgentShouldFix,
        tags: diagnosis.tags,
        failingStep: diagnosis.failingStep,
        phaseId: phase.id,
        runId: run.id,
        updatedAt: new Date().toISOString(),
      },
      phase.id,
    );
    log(
      project,
      run,
      `--- Failure diagnosis: ${diagnosis.class} (${diagnosis.confidence}) — ${diagnosis.title} ---`,
    );
    writePhaseStatus(project.rootPath, phase.id, "blocked");
    return {
      stage: "blocked",
      ok: false,
      firstFailure: verifySteps?.firstFailure
        ? {
            id: verifySteps.firstFailure.id,
            name: verifySteps.firstFailure.name,
            command: verifySteps.firstFailure.command,
            exitCode: verifySteps.firstFailure.exitCode,
          }
        : checks.firstFailure
          ? {
              name: checks.firstFailure.name,
              command: checks.firstFailure.command,
              exitCode: checks.firstFailure.exitCode,
            }
          : undefined,
      stepsSummary: checks.summary || "Verify failed",
      worktreePath: worktree.path,
      worktreeBranch: worktree.branch,
    };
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
    const { project, phase, run, signal } = input;
    const config = readProjectConfig(project.rootPath);
    const handoff = readRunHandoff(project.rootPath, run.id);
    if (!handoff?.merge?.autoMerged && !handoff?.merge?.commit) {
      return {
        stage: run.stage,
        ok: false,
        stepsSummary:
          "retry_root_verify requires a merged phase (handoff.merge.autoMerged or merge.commit). Use retry_development instead.",
      };
    }

    log(
      project,
      run,
      "--- retry_root_verify: re-running post-merge root success checks (no coding) ---",
    );
    writePhaseStatus(project.rootPath, phase.id, "developing");

    const worktree = ensurePhaseWorktree({
      projectRoot: project.rootPath,
      projectId: project.id,
      phaseId: phase.id,
      dataDir: this.ctx.dataDir,
      syncPaths: config.worktreeSyncPaths,
      includeProductionEnv: config.envIncludeProduction === true,
    });
    log(
      project,
      run,
      `--- Worktree for sync: ${worktree.path} (branch ${worktree.branch}) ---`,
    );

    if (signal?.aborted) {
      writePhaseStatus(project.rootPath, phase.id, "interrupted");
      return {
        stage: "interrupted",
        ok: false,
        stepsSummary: "retry_root_verify aborted",
        worktreePath: worktree.path,
        worktreeBranch: worktree.branch,
      };
    }

    const ignoredSync = syncIgnoredArtifactsFromWorktree({
      projectRoot: project.rootPath,
      worktreePath: worktree.path,
    });
    if (ignoredSync.copied.length > 0 || ignoredSync.deleted.length > 0) {
      const bits = [
        ignoredSync.copied.length
          ? `copied ${ignoredSync.copied.join(", ")}`
          : null,
        ignoredSync.deleted.length
          ? `deleted stale ${ignoredSync.deleted.join(", ")}`
          : null,
      ].filter(Boolean);
      log(
        project,
        run,
        `--- Synced gitignored worktree artifacts to root: ${bits.join("; ")} ---`,
      );
    }

    const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
    let checks = await runSuccessChecks(project, phaseDoc, project.rootPath, {
      mode: "verify",
      forceDepsInstall: true,
      rebuildBeforeTest: true,
      skipPhaseDocValidation: true,
      phaseId: phase.id,
      registry: this.ctx.registry,
    });
    if (!checks.ok && isExit127CommandNotFoundFailure(checks)) {
      log(
        project,
        run,
        "--- Auto deps-install after exit 127 (retry_root_verify) ---",
      );
      checks = await runSuccessChecks(project, phaseDoc, project.rootPath, {
        mode: "verify",
        forceDepsInstall: true,
        rebuildBeforeTest: true,
        skipPhaseDocValidation: true,
        phaseId: phase.id,
        registry: this.ctx.registry,
      });
    }

    // Harness-recoverable failure (e.g. stopped test database) — classify,
    // investigate, heal, re-run before declaring the retry failed.
    if (!checks.ok && checks.firstFailure) {
      const diagnosis = await diagnoseVerifyFailureLlmFirst(this.ctx.registry, {
        output: checks.summary || checks.output,
        firstFailure: checks.firstFailure,
        sourcePhaseId: phase.id,
        sourceRunId: run.id,
      });
      if (diagnosis.harnessRecoverable === true) {
        const verifyCwd = verifyCwdForFailureStep(
          checks.firstFailure,
          project.rootPath,
          worktree.path,
        );
        const recovery = await attemptVerifyRecovery({
          projectRoot: project.rootPath,
          verifyCwd,
          step: checks.firstFailure,
          registry: this.ctx.registry,
          diagnosis,
        });
        if (recovery.kind === "executed") {
          if (recovery.exitCode === 0) {
            log(
              project,
              run,
              `--- Verify recovery executed on retry (exit 0); re-running checks ---`,
            );
            checks = await runSuccessChecks(project, phaseDoc, verifyCwd, {
              mode: verifyCwd === project.rootPath ? "verify" : "full",
              forceDepsInstall: verifyCwd === project.rootPath,
              skipPhaseDocValidation: verifyCwd === project.rootPath,
              phaseId: phase.id,
              recoveryAttempted: true,
              registry: this.ctx.registry,
            });
          } else {
            checks = mergeRecoveryIntoChecks(checks, recovery.log);
          }
        } else if (recovery.kind === "rejected") {
          checks = mergeRecoveryIntoChecks(checks, recovery.log);
        }
      }
    }

    if (checks.ok) {
      const appendixForGate = readAppendix(project.rootPath, phase.id);
      const researchForGate = readResearch(project.rootPath, phase.id);
      const apiGate = evaluateApiRoutingCompleteGate({
        appendix: appendixForGate,
        phaseDoc,
        researchDoc: researchForGate,
        changedFiles: [],
        envTouchedPaths: [],
      });
      if (!apiGate.allowComplete) {
        const gateStep: SuccessCheckStep = {
          name: "api-routing-complete-gate",
          exitCode: 1,
          output: apiGate.reason ?? "API-routing complete gate failed",
        };
        checks = {
          ok: false,
          output: [checks.output, gateStep.output].join("\n\n"),
          steps: [...(checks.steps ?? []), gateStep],
          firstFailure: gateStep,
          summary: buildCheckSummary(
            false,
            [...(checks.steps ?? []), gateStep],
            gateStep,
          ),
        };
      }
    }

    persistCheckOutput(
      project,
      run,
      "retry-root-verify",
      checks.output,
      checks.ok,
      checks,
    );
    log(project, run, `--- retry_root_verify summary ---\n${checks.summary}`);

    const verifySteps = readVerifyStepsReport(project.rootPath, run.id);
    const mergeInfo: HandoffMergeInfo = {
      autoMerged: handoff.merge.autoMerged,
      worktreePresent: true,
      branch: handoff.merge.branch ?? worktree.branch,
      commit: handoff.merge.commit,
      stashRestored: handoff.merge.stashRestored,
      stashRef: handoff.merge.stashRef,
    };

    if (checks.ok) {
      clearRunDiagnosis(project.rootPath, run.id, phase.id);
      log(project, run, COMPLETION_TOKENS.DEV_COMPLETE);
      writePhaseStatus(project.rootPath, phase.id, "complete");
      upsertRoadmapEntry(
        project.rootPath,
        phase.id,
        phase.title ?? phase.description.slice(0, 80),
        "complete",
        phase.dependsOn ?? [],
      );

      if (config.removeWorktreeOnComplete !== false) {
        try {
          const removed = removePhaseWorktree({
            projectRoot: project.rootPath,
            projectId: project.id,
            phaseId: phase.id,
            dataDir: this.ctx.dataDir,
            deleteBranch: false,
          });
          log(project, run, `--- ${removed.message} ---`);
          mergeInfo.worktreePresent = false;
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          log(
            project,
            run,
            `--- Worktree cleanup skipped: ${message} ---`,
          );
        }
      }

      if (config.componentLibrary) {
        const publish =
          this.ctx.publishComponentLibrary ?? defaultPublishComponentLibrary;
        try {
          const outcome = await publish({
            projectId: project.id,
            projectRoot: project.rootPath,
          });
          log(
            project,
            run,
            outcome.ok
              ? `--- Component library auto-publish: ${outcome.summary} ---`
              : `--- Component library auto-publish failed (phase still complete): ${outcome.summary} ---`,
          );
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          log(
            project,
            run,
            `--- Component library auto-publish failed (phase still complete): ${message} ---`,
          );
        }
      }

      const completeHandoff = buildDevelopmentHandoff({
        outcome: "complete",
        phaseId: phase.id,
        runId: run.id,
        phaseDoc,
        appendix: readAppendix(project.rootPath, phase.id),
        checksOk: true,
        checksSummary: checks.summary || checks.output.slice(-2000),
        merge: mergeInfo,
        worktreeBranch: worktree.branch,
      });
      writeDevelopmentHandoff(project.rootPath, {
        phaseId: phase.id,
        runId: run.id,
        handoff: completeHandoff,
      });

      return {
        stage: "complete",
        ok: true,
        stepsSummary: checks.summary || "Root verify OK — phase complete",
        worktreePath:
          mergeInfo.worktreePresent === false ? undefined : worktree.path,
        worktreeBranch: worktree.branch,
      };
    }

    const diagnosis = await diagnoseVerifyFailureLlmFirst(this.ctx.registry, {
      output: checks.summary || checks.output,
      firstFailure: checks.firstFailure,
      failingStepId: verifySteps?.firstFailure?.id,
      sourcePhaseId: phase.id,
      sourceRunId: run.id,
    });
    this.persistDiagnosis(
      project,
      run,
      {
        audience: diagnosis.audience,
        operatorActions: diagnosis.operatorActions,
        class: diagnosis.class,
        confidence: diagnosis.confidence,
        title: diagnosis.title,
        rootCause: diagnosis.rootCause,
        evidence: diagnosis.evidence,
        nextActions: diagnosis.nextActions,
        fingerprint: diagnosis.fingerprint,
        codingAgentShouldFix: diagnosis.codingAgentShouldFix,
        tags: diagnosis.tags,
        failingStep: diagnosis.failingStep,
        phaseId: phase.id,
        runId: run.id,
        updatedAt: new Date().toISOString(),
      },
      phase.id,
    );
    log(
      project,
      run,
      `--- Failure diagnosis: ${diagnosis.class} (${diagnosis.confidence}) — ${diagnosis.title} ---`,
    );

    const blockedHandoff = buildDevelopmentHandoff({
      outcome: "blocked",
      phaseId: phase.id,
      runId: run.id,
      phaseDoc,
      appendix: readAppendix(project.rootPath, phase.id),
      checksOk: false,
      checksSummary: checks.summary || checks.output.slice(-2000),
      merge: mergeInfo,
      diagnosis: {
        fingerprint: diagnosis.fingerprint,
        title: diagnosis.title,
        class: diagnosis.class,
        operatorActions: diagnosis.operatorActions,
        nextActions: diagnosis.nextActions,
        tags: diagnosis.tags,
      },
      worktreeBranch: worktree.branch,
    });
    writeDevelopmentHandoff(project.rootPath, {
      phaseId: phase.id,
      runId: run.id,
      handoff: blockedHandoff,
    });

    writePhaseStatus(project.rootPath, phase.id, "blocked");
    return {
      stage: "blocked",
      ok: false,
      firstFailure: verifySteps?.firstFailure
        ? {
            id: verifySteps.firstFailure.id,
            name: verifySteps.firstFailure.name,
            command: verifySteps.firstFailure.command,
            exitCode: verifySteps.firstFailure.exitCode,
          }
        : checks.firstFailure
          ? {
              name: checks.firstFailure.name,
              command: checks.firstFailure.command,
              exitCode: checks.firstFailure.exitCode,
            }
          : undefined,
      stepsSummary: checks.summary || "Root verify failed",
      worktreePath: worktree.path,
      worktreeBranch: worktree.branch,
    };
  }
}

export function createIds() {
  return {
    phaseId: randomUUID(),
    runId: randomUUID(),
  };
}

export function nowIso(): string {
  return new Date().toISOString();
}
