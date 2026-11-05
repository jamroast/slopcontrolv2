/** ChangeOrchestrator stage: develop-stage */
import {
  planningJudgeErrorDetail,
} from "./planning-pipeline.js";
import type {
  ChangeOrchestrator,
  } from "./index.js";
import {
  buildSupervisorEnrichPrompt,
  extractNextActionsSummary,
  isPromptTooLongError,
  priorNextActionsFromMemory,
  } from "../supervisor-enrich.js";
import {
  runAgent,
  withSessionCreateRetry,
  } from "./agent-run.js";
import {
  type DevelopJudgeVerdict,
  buildJudgeExtensionPrompt,
  shouldExtendDevelopmentForVerdict,
  buildJudgeSteeringCard,
  } from "./ask-investigate.js";
import {
  ensureChangeIntentAsync,
  } from "./change-intent-async.js";
import {
  buildDevelopCodingRetryPrompt,
  } from "./coding-retry-prompt.js";
import {
  runDevelopProductFailureInvestigation,
  shouldRunDevelopProductInvestigation,
  } from "./develop-failure-investigate.js";
import {
  attemptDevelopPhaseChecksSelfHeal,
  } from "./develop-phase-self-heal.js";
import {
  log,
  persistCheckOutput,
  } from "./orchestrator-log.js";
import {
  MAX_ITERATIONS,
  MAX_NO_PROGRESS,
  buildEnvSyncFailureDiagnosis,
  buildLibraryPublishFailureDiagnosis,
  defaultPublishComponentLibrary,
  hasToken,
  phaseTouchedEnvTemplates,
  resolveCodingTurnTimeoutMs,
  } from "./orchestrator-shared.js";
import {
  appendProjectKnowledge,
  } from "./project-knowledge.js";
import {
  clipPromptSection,
  } from "./prompt-clip.js";
import {
  type SuccessCheckResult,
  type SuccessCheckStep,
  buildCheckSummary,
  diagnoseVerifyFailureLlmFirst,
  isExit127CommandNotFoundFailure,
  mergeRecoveryIntoChecks,
  runSuccessChecks,
  verifyCwdForFailureStep,
  } from "./success-checks.js";
import {
  attemptVerifyRecovery,
  } from "./verify-recovery.js";
import {
  type FailureDiagnosis,
  type HandoffDiagnosisSnippet,
  type HandoffMergeInfo,
  appendAppendix,
  applyWorktreeComposeIsolation,
  applyWorktreeGreenPostMergeContext,
  buildDevelopmentHandoff,
  buildFailureDiagnosis,
  changeIntentIsBrandTheming,
  clearRunDiagnosis,
  clipBlueprintForPrompt,
  countErrors,
  deleteRunDiagnosis,
  developPhaseChecksSelfHealEligible,
  envModelFailureAppendix,
  evaluateApiRoutingCompleteGate,
  evaluatePlanProgress,
  fingerprintErrors,
  formatAcceptancePromptBlock,
  formatChangeIntentPromptBlock,
  formatDesignPackPromptBlock,
  formatDiagnosisCard,
  formatPlanProgressAppendix,
  freePublishedHostPorts,
  isDesignComplete,
  isUxPlacementKnowledge,
  listDesignAssetPaths,
  loadCanonicalRuntimeEnv,
  loadLearningsPromptBlock,
  packHasThemeModes,
  phaseNeedsDesign,
  promoteLearning,
  promotePhaseDocFromWorktree,
  readAppendix,
  readBlueprint,
  readLatestDiagnosisForPhase,
  readPhaseDesignAcceptance,
  readPhaseDesignPack,
  readPhaseDoc,
  readProjectConfig,
  readResearch,
  readRunHandoff,
  readRunMemory,
  readTokensCss,
  readUiSpec,
  readVerifyStepsReport,
  resolveLlmTestEnvWithProbe,
  resolveProjectEnv,
  resolveProjectToolchain,
  resolveTerminalPhaseStatus,
  restoreCanonicalRuntimeEnv,
  runToolchainCommand,
  snapshotCanonicalRuntimeEnv,
  stopComposeContainersUnderWorktrees,
  tearDownAllProjectWorktreeCompose,
  tearDownComposeInDir,
  upsertRoadmapEntry,
  verifyRecoveryExhausted,
  writeCheckReport,
  writeDevelopmentHandoff,
  writePhaseStatus,
  writeResolvedEnvToWorktree,
  writeRunMemory,
  MAX_DEVELOP_PHASE_CHECKS_SELF_HEAL,
  isDatabasePhase,
  } from "@slopcontrol/artifacts";
import {
  ensurePhaseWorktree,
  getCodingToolForProject,
  isCodingSessionTurnFault,
  isProductiveTurnTimeout,
  isSessionExpirySignal,
  isStallAbortReason,
  listWorktreeChangedFiles,
  mergePhaseWorktree,
  removePhaseWorktree,
  shouldBlockOnStallStrikes,
  shouldRecreateCodingSession,
  syncIgnoredArtifactsFromWorktree,
  syncLocalFilesFromWorktree,
  syncLocalFilesToWorktree,
  syncPhaseArtifactsToWorktree,
  } from "@slopcontrol/coding-tools";
import {
  COMPLETION_TOKENS,
  type Phase,
  type Project,
  type Run,
  type RunStage,
  log as slog,
  formatDurationMs,
  safeJsonForLog,
} from "@slopcontrol/types";
import {
  existsSync,
  readFileSync,
} from "node:fs";
import {
  join,
} from "node:path";

export async function startDevelopment(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    signal?: AbortSignal;
    /** When true, run design first if the phase needs it and design is incomplete. */
    autoDesign?: boolean;
    listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
  }
) : Promise<{ stage: RunStage; worktreePath?: string; worktreeBranch?: string }> {

    const { project, phase, run, signal, autoDesign } = input;
    const config = readProjectConfig(project.rootPath);

    if (
      autoDesign &&
      phaseNeedsDesign(project.rootPath, phase.id, config) &&
      !isDesignComplete(project.rootPath, phase.id)
    ) {
      log(project, run, "--- autoDesign: running design stage first ---");
      const designResult = await orch.startDesign({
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
      dataDir: orch.ctx.dataDir,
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
    const { endpoint, modelId } = orch.ctx.registry.resolveEndpointForRole(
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
      { registry: orch.ctx.registry },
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
    const developCrossDepPack = await orch.buildCrossProjectDependencyPrompt({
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
      orch.persistDiagnosis(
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
            memory: orch.ctx.memory,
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
            priorDiagnoses: await orch.diagnosisHistory(project.id),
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
            orch.persistDiagnosis(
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
            const judgeVerdict = await orch.runDevelopJudge({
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
          registry: orch.ctx.registry,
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
            registry: orch.ctx.registry,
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
                : await diagnoseVerifyFailureLlmFirst(orch.ctx.registry, {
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
              registry: orch.ctx.registry,
              deps: {
                revisePhaseDoc: (input) => orch.revisePhaseDoc(input),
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
                  : await diagnoseVerifyFailureLlmFirst(orch.ctx.registry, {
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
          const preMergeVerdict = await orch.runDevelopCompletionJudge({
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
              dataDir: orch.ctx.dataDir,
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
                    orch.persistDiagnosis(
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
                dataDir: orch.ctx.dataDir,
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
                dataDir: orch.ctx.dataDir,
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
                dataDir: orch.ctx.dataDir,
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
                  registry: orch.ctx.registry,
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
                    registry: orch.ctx.registry,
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
                dataDir: orch.ctx.dataDir,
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
              orch.ctx.publishComponentLibrary ??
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
              orch.persistDiagnosis(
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
          (await diagnoseVerifyFailureLlmFirst(orch.ctx.registry, {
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
            memory: orch.ctx.memory,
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
            registry: orch.ctx.registry,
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
                  registry: orch.ctx.registry,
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
            const history = await orch.diagnosisHistory(project.id);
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
              orch.ctx.registry.resolveEndpointForRole("coding");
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
            orch.ctx.agents.devSupervisorAgent,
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

export async function retryVerify(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    signal?: AbortSignal;
  }
) : Promise<{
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
      dataDir: orch.ctx.dataDir,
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
      registry: orch.ctx.registry,
    });
    if (!checks.ok && isExit127CommandNotFoundFailure(checks)) {
      log(project, run, "--- Auto deps-install after exit 127 (retry_verify) ---");
      checks = await runSuccessChecks(project, phaseDoc, worktree.path, {
        mode: "full",
        forceDepsInstall: true,
        phaseId: phase.id,
        registry: orch.ctx.registry,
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

    const diagnosis = await diagnoseVerifyFailureLlmFirst(orch.ctx.registry, {
      output: checks.summary || checks.output,
      firstFailure: checks.firstFailure,
      failingStepId: verifySteps?.firstFailure?.id,
      sourcePhaseId: phase.id,
      sourceRunId: run.id,
    });
    orch.persistDiagnosis(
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

export async function retryRootVerify(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    signal?: AbortSignal;
  }
) : Promise<{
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
      dataDir: orch.ctx.dataDir,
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
      registry: orch.ctx.registry,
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
        registry: orch.ctx.registry,
      });
    }

    // Harness-recoverable failure (e.g. stopped test database) — classify,
    // investigate, heal, re-run before declaring the retry failed.
    if (!checks.ok && checks.firstFailure) {
      const diagnosis = await diagnoseVerifyFailureLlmFirst(orch.ctx.registry, {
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
          registry: orch.ctx.registry,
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
              registry: orch.ctx.registry,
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
            dataDir: orch.ctx.dataDir,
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
          orch.ctx.publishComponentLibrary ?? defaultPublishComponentLibrary;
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

    const diagnosis = await diagnoseVerifyFailureLlmFirst(orch.ctx.registry, {
      output: checks.summary || checks.output,
      firstFailure: checks.firstFailure,
      failingStepId: verifySteps?.firstFailure?.id,
      sourcePhaseId: phase.id,
      sourceRunId: run.id,
    });
    orch.persistDiagnosis(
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
