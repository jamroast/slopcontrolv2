import "./load-env.js";

import { existsSync, readFileSync, readdirSync, rmSync, openSync, readSync, closeSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import cors from "cors";
import express, { type Express } from "express";
import {
  readPhaseDoc,
  extractPhaseSuccessCriteria,
  readResearch,
  researchLooksSolid,
  readRunLog,
  appendRunLog,
  readDiagnosis,
  readLatestDiagnosisForPhase,
  decideDraftRetryGate,
  decidePlanningDeadlockRetryGate,
  DRAFT_RETRY_FINGERPRINT_LIMIT,
  recordPhaseDraftRetryAttempt,
  resetPhasePlanningBudget,
  selectDraftRetryIssueSet,
  type PersistedDiagnosis,
  diagnosisForRunStage,
  readVerifyStepsReport,
  probeMastraDbFile,
  phaseNeedsDesign,
  isDesignComplete,
  readProjectConfig,
  writeProjectConfig,
  resolveProjectToolchain,
  readUiSpec,
  readRunHandoff,
  readLatestHandoffForPhase,
  handoffSummary,
  collectHandoffFollowUpSuggestions,
  detectResearchConstraintNote,
  readResearchConclusionForPhase,
  readRevisionOutcome,
  composeReviewRevisionFeedback,
  validatePhaseDocForDev,
  buildAskTaskDescription,
  writeAskArtifacts,
  isAskAgentTimeoutError,
  ASK_TIMEOUT_RECOVERY_MESSAGE,
  writeAgentArtifacts,
  formatChangeIntentPromptBlock,
  readChangeIntent,
  reconcileProjectBlueprint,
  clipBlueprintForPrompt,
  isEngagementSymptom,
  createDesignLoopMeta,
  writeDesignLoopMeta,
  readDesignLoopMeta,
  readDesignLoopSelections,
  appendDesignLoopTranscript,
  writeDesignLoopVersion,
  readDesignLoopMockHtml,
  extractMockCustomProperties,
  readDesignLoopNotes,
  readDesignLoopTranscript,
  readDesignLoopRequest,
  readDesignLoopVersionMeta,
  setDesignLoopLastError,
  designLoopVersionExists,
  acceptDesignLoop,
  reopenDesignLoopForIterate,
  listDesignLoops,
  bindAcceptedDesignLoopToPhase,
  designLoopReadyForResearchRelaunch,
  markDesignLoopShipped,
  unbindUnshippedDesignLoop,
  seedDesignLoopAcceptanceFromHtml,
  readDesignLoopAcceptance,
  writeDesignLoopAcceptance,
  readDesignPackComponentStyles,
  applyAcceptanceFeatureTicks,
  writePhaseStatus,
  rewriteDesignLoopAssetUrls,
  listDesignLoopAssets,
  resolveDesignLoopAssetFile,
  readDesignLoopPack,
  buildDesignLoopConceptCatalog,
  refreshDesignLoopConcepts,
  getDesignLoopSelections,
  pinDesignLoopSelection,
  unpinDesignLoopSelection,
  replaceDesignLoopSelections,
  allocateNextDesignLoopVersion,
  assertActiveDesignLoopBase,
  buildDesignLoopVersionTree,
  invalidateDesignLoopVersion,
  abandonDesignLoop,
  resolveDesignLoopTip,
  getDesignLoopVersionNode,
  buildLiveSiteInventory,
  writeLiveSiteInventory,
  readLiveSiteInventory,
  summarizeLiveSiteInventory,
  resolveDesignShareSource,
  readShareableDesign,
  importDesignShareIntoLoop,
  readSharedDesignImport,
  formatSharedDesignPromptBlock,
  listProjectElements,
  listRegistryElements,
  resolveDesignElement,
  publishDesignElement,
  extractAndPublishDesignElementFromLoop,
  extractDesignElementFromMock,
  listExtractableDesignElementsFromLoop,
  importDesignElementIntoLoop,
  readDesignLoopElements,
  formatDesignElementsPromptBlock,
  projectElementsRoot,
  registryElementsRoot,
  removeDesignElement,
  removeElementFromProjectLibraryPackage,
  resyncElementToProjectLibraryPackage,
  ensureNpmRegistryLayout,
  ensureProjectNpmrc,
  listNpmRegistryPackages,
  npmRegistryEnvValues,
  npmRegistryPackageFreshness,
  writeProjectRegistryEnv,
  readNpmRegistryMeta,
  prepareDesignElementNpmPackage,
  recordDesignElementNpmPublish,
  jamPackageNameForElement,
  buildCrossProjectCatalog,
  resolveDependencyRecommendation,
  type DependencyIntent,
  DesignScopeSchema,
  conceptualModelFromLoop,
  defaultProductScope,
  checkThemeContractInProject,
  packHasThemeModes,
  createPlanLoopMeta,
  writePlanLoopMeta,
  readPlanLoopMeta,
  listPlanLoops,
  appendPlanLoopTranscript,
  writePlanLoopVersion,
  readPlanLoopPlanMd,
  selectPlanLoopRead,
  formatPlanWroteReply,
  readPlanLoopNotes,
  readPlanLoopRequest,
  readPlanLoopTranscript,
  readPlanLoopVersionMeta,
  setPlanLoopLastError,
  acceptPlanLoop,
  reopenPlanLoopForIterate,
  seedPlanLoopAcceptance,
  readPlanLoopAcceptance,
  writePlanLoopAcceptance,
  applyPlanAcceptanceTicks,
  bindAcceptedPlanLoopToPhase,
  assertPlanLoopVersionAcceptable,
  assertPlanLoopVersionsReconciled,
  PLAN_LOOP_SCAFFOLD_ACCEPT_ERROR,
  PLAN_LOOP_INVALID_VERSION_ACCEPT_ERROR,
  PLAN_LOOP_VERSION_DEFECT_ERROR,
  allocateNextPlanLoopVersion,
  assertActivePlanLoopBase,
  buildPlanLoopVersionTree,
  invalidatePlanLoopVersion,
  resolvePlanLoopTip,
  readPlanLoopPack,
  resolveTerminalPhaseStatus,
  summarizePlanConceptualModel,
  summarizePlanLoopProgress,
  phaseDescriptionFromPlanPack,
  defaultPlanScope,
  phaseDescriptionFromDesignAccept,
  resolveDesignImplementInScope,
  readLoopChatMessages,
  synthesizePlanContinueFeedback,
} from "@slopcontrol/artifacts";
import {
  checkoutProjectBranch,
  getProjectGitStatus,
  listConflicts,
  listPhaseWorktrees,
  mergePhaseWorktree,
  removePhaseWorktree,
  resolveConflicts,
  generateDesignImage,
  searchDesignImages,
  importDesignImageById,
  resolveServableDesignAsset,
  sniffImageFormat,
  extensionAgrees,
  contentTypeForFormat,
  potraceAvailability,
  vectorizeDesignAsset,
  vectorizeErrorCode,
  reviewDesignLoopLook,
  listCodingTools,
} from "@slopcontrol/coding-tools";
import {
  classifyBlockingOpenQuestionsViaLlm,
  classifyDependencyIntentViaLlm,
  loadEndpointsConfig,
  loadProvidersConfig,
  defaultProvidersPath,
  mergeProviderUpdate,
  resolveEndpointSecrets,
} from "@slopcontrol/llm";
import { getSlopcontrolRuntime, ensureChangeIntentAsync, previewChangeIntentAsync, previewIntentAlignmentAsync, askProgressLine, formatAskWorkingStub, isLiveTurnInterruptedError, ChatService, ConversationClosedError, ConversationNotFoundError, clearSlopcontrolRuntimeCache, waitForRun, formatWaitForRunResult, DEFAULT_WAIT_TIMEOUT_MS, DEFAULT_WAIT_INTERVAL_MS, HTTP_WAIT_MAX_MS, RunStageBroker } from "@slopcontrol/mastra";
import {
  attachIfRunningLiveTurn,
  bindLiveTurn,
  wantsLiveStream,
  workingStubFromBound,
} from "./live-turn-http.js";
import {
  handlePlanLoopRouteError,
  writePlanLoopTerminalJson,
} from "./plan-loop-route-guard.js";
import { createLoopChatTurn } from "./loop-chat-http.js";
import {
  advanceMarketingReleaseOnPhaseComplete,
  materializeMarketingLandingPhases,
  registerMarketingLoopRoutes,
} from "./marketing-loop-routes.js";
import { LIVE_TURN_KINDS, liveTurns, type LiveTurnKind } from "./live-turns.js";
import { startLiveTurnWatcher } from "./live-turn-watcher.js";
import {
  auditProjectBuildProcess,
  configureProjectBuildProcess,
  getProjectBuildProcessState,
  onboardProjectBuildProcess,
  updateProjectToolchain,
  verifyProjectBuildProcess,
} from "./build-process.js";
import { ObsidianSync } from "@slopcontrol/obsidian";
import { RunActionSchema, ASK_SUB_RESEARCH_MAX_TOPICS, formatDurationMs, log, recordStageTransition, unmetPhaseDependencies, AgentRoleSchema, AskInvestigateToolSchema, ProjectConfigSchema, type Run, type RunStage } from "@slopcontrol/types";
import { mountMcpHttp } from "./mcp-http.js";
import { createStore, defaultDataDir } from "./store.js";
import { splitPhase, resolveStartResearchPhase } from "./split-phase.js";
import { shouldNotifyRunStageChange } from "./run-settled.js";
import { DevelopLock } from "./develop-lock.js";
import { NO_ENV_SYNC_HINT, runProjectEnvSync } from "./env-sync.js";
import { compactProjectRuns, compactRuns, planCompaction } from "./run-compaction.js";
import {
  buildRunPayload as buildRunPayloadWithDeps,
  safeReadResearch,
} from "./run-payload.js";
import { startRunCompactionWatcher } from "./run-compaction-watcher.js";
import { startChatConversationWatcher } from "./chat-conversation-watcher.js";
import { dispatchSlopcontrolTool } from "./mcp-tools.js";

import { registerProjects } from "./routes/projects.js";
import { registerPlanLoops } from "./routes/plan-loops.js";
import { registerDesignLoops } from "./routes/design-loops.js";
import { registerGit } from "./routes/git.js";
import { registerRuns } from "./routes/runs.js";
import { registerConfig } from "./routes/config.js";
import { registerRunActions } from "./routes/run-actions.js";
import { registerChats } from "./routes/chats.js";

import {
  abortControllers,
  activeRuns,
  getChatService,
  runStageBroker,
  store,
  touchRunStage,
  updatePhaseStatus,
} from "./server-context.js";

const PORT = Number(process.env.SLOPCONTROL_PORT ?? 3020);
/**
 * Bind the port by default. Tests set SLOPCONTROL_NO_LISTEN=1 and import the
 * real app so route behaviour is exercised against production code rather than
 * a stubbed harness.
 */
const shouldListen = process.env.SLOPCONTROL_NO_LISTEN !== "1";
const app: Express = express();

app.use(cors());
app.use(express.json());
mountMcpHttp(app);

app.use((req, res, next) => {
  // Skip noisy polling endpoints at info; still log at debug.
  const quiet =
    req.path === "/health" ||
    req.path.endsWith("/stream") ||
    (req.method === "GET" &&
      (req.path.startsWith("/runs/") ||
        req.path.includes("/phases") ||
        req.path === "/runs" ||
        req.path === "/projects" ||
        req.path === "/config/endpoints"));

  const started = Date.now();
  if (!quiet) {
    log.info("http", `${req.method} ${req.path}`, {
      query: Object.keys(req.query).length ? req.query : undefined,
      action: typeof req.body?.action === "string" ? req.body.action : undefined,
      projectId:
        typeof req.body?.projectId === "string"
          ? req.body.projectId
          : typeof req.params?.id === "string"
            ? req.params.id
            : undefined,
    });
  } else {
    log.debug("http", `${req.method} ${req.path}`);
  }

  res.on("finish", () => {
    const meta = {
      status: res.statusCode,
      durationMs: Date.now() - started,
    };
    if (!quiet || res.statusCode >= 400) {
      const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
      log[level]("http", `${req.method} ${req.path} → ${res.statusCode}`, meta);
    } else {
      log.debug("http", `${req.method} ${req.path} → ${res.statusCode}`, meta);
    }
  });
  next();
});










registerProjects(app);
registerPlanLoops(app);
registerDesignLoops(app);
registerGit(app);
registerRuns(app);
registerConfig(app);
registerRunActions(app);
registerChats(app);

registerMarketingLoopRoutes(app, {
  store,
  activeRuns,
  abortControllers,
  touchRunStage,
  updatePhaseStatus,
});

if (shouldListen) {
  app.listen(PORT, () => {
  // Bound the event log before anything replays from it
  try {
    if (runStageBroker.compact()) {
      log.info("events", "event log compacted", {
        path: join(defaultDataDir(), "events.jsonl"),
      });
    }
  } catch (err) {
    log.warn("events", "event log compaction failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  startLiveTurnWatcher();
  // Crash-resume reconciliation: any run that died mid-flight in a busy stage
  // is orphaned (its in-memory loop is gone, `activeRuns` is empty). Close it
  // to `interrupted` before anything else observes the stale busy stage, so the
  // operator can retry_draft / rerun_research / retry_development.
  try {
    const reconciled = store.reconcileInterruptedRuns();
    if (reconciled.length > 0) {
      log.warn("run", "crash-resume reconciliation: busy runs marked interrupted", {
        count: reconciled.length,
        runs: reconciled.map((r) => ({
          runId: r.runId,
          projectId: r.projectId,
          phaseId: r.phaseId,
          previousStage: r.previousStage,
        })),
      });
    }
  } catch (err) {
    log.warn("run", "crash-resume reconciliation failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  startRunCompactionWatcher({
    store,
    isRunActive: (runId) => activeRuns.has(runId),
    projectBusy: (projectId) =>
      store
        .listRuns(projectId)
        .some((run) => activeRuns.has(run.id)),
  });
  startChatConversationWatcher(getChatService());
  // Recover any in-flight awaited runs that survived a server restart
  try {
    getChatService().recoverAwaitedRuns();
    getChatService().recoverAwaitedLiveTurns();
  } catch (err) {
    log.warn("chat", "recoverAwaitedRuns failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  // Replay the event log for awaited runs that settled while the server was
  // down — supplements the store-scan recovery above (fallback for rotation).
  void (async () => {
    try {
      const events = runStageBroker.replaySince(0);
      for (const event of events) {
        await getChatService().handleRunStageChanged({
          id: event.id,
          stage: event.stage,
          phaseId: event.phaseId,
          projectId: event.projectId,
        });
      }
      if (events.length > 0) {
        log.info("events", "replayed event log on startup", {
          count: events.length,
        });
      }
    } catch (err) {
      log.warn("events", "startup event replay failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
  const providers = loadProvidersConfig(defaultProvidersPath(defaultDataDir()));
  const providerKeys = Object.entries(providers.providers)
    .map(([name, p]) => `${name}=${p.apiKey ? "set" : "none"}`)
    .join(", ");
  log.info("server", `listening on http://localhost:${PORT}`, {
    dataDir: defaultDataDir(),
    logLevel: process.env.SLOPCONTROL_LOG_LEVEL ?? "info",
    providers: providerKeys || "(none configured)",
  });
  void import("./npm-registry.js")
    .then(({ autoStartNpmRegistry }) =>
      autoStartNpmRegistry(defaultDataDir()),
    )
    .then(() => {
      log.info("npm-registry", "auto-start attempted", {
        dataDir: defaultDataDir(),
      });
    })
    .catch((err) => {
      log.warn("npm-registry", "auto-start failed", {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  });
}

export { app, store };
