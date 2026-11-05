/** Shared server state and run helpers used by route modules. */
import {
  DevelopLock,
} from "./develop-lock.js";
import {
  liveTurns,
} from "./live-turns.js";
import {
  advanceMarketingReleaseOnPhaseComplete,
} from "./marketing-loop-routes.js";
import {
  dispatchSlopcontrolTool,
} from "./mcp-tools.js";
import {
  shouldNotifyRunStageChange,
} from "./run-settled.js";
import {
  createStore,
  defaultDataDir,
} from "./store.js";
import {
  DRAFT_RETRY_FINGERPRINT_LIMIT,
  PLAN_LOOP_INVALID_VERSION_ACCEPT_ERROR,
  PLAN_LOOP_VERSION_DEFECT_ERROR,
  type PersistedDiagnosis,
  appendRunLog,
  bindAcceptedDesignLoopToPhase,
  decideDraftRetryGate,
  decidePlanningDeadlockRetryGate,
  designLoopReadyForResearchRelaunch,
  listDesignLoops,
  markDesignLoopShipped,
  phaseDescriptionFromDesignAccept,
  readDesignLoopAcceptance,
  readDesignLoopMeta,
  readDesignLoopRequest,
  readLatestDiagnosisForPhase,
  readResearch,
  readRunHandoff,
  readVerifyStepsReport,
  recordPhaseDraftRetryAttempt,
  researchLooksSolid,
  resetPhasePlanningBudget,
  resolveDesignImplementInScope,
  resolveTerminalPhaseStatus,
  selectDraftRetryIssueSet,
  writePhaseStatus,
} from "@slopcontrol/artifacts";
import {
  ChatService,
  RunStageBroker,
  clearSlopcontrolRuntimeCache,
  getSlopcontrolRuntime,
} from "@slopcontrol/mastra";
import {
  type RunStage,
  formatDurationMs,
  log,
  recordStageTransition,
  unmetPhaseDependencies,
} from "@slopcontrol/types";
import {
  existsSync,
  readFileSync,
} from "node:fs";
import {
  join,
} from "node:path";

export const store = createStore();
export const activeRuns = new Set<string>();
export const abortControllers = new Map<string, AbortController>();
/** One live develop (design→develop / retry) job per project. */
export const developLock = new DevelopLock((runId) => activeRuns.has(runId));
export const runStageBroker = new RunStageBroker({
  logPath: join(defaultDataDir(), "events.jsonl"),
});

export let chatServiceInstance: ChatService | null = null;
export function getChatService(): ChatService {
  if (!chatServiceInstance) {
    const dataDir = defaultDataDir();
    chatServiceInstance = new ChatService({
      store,
      getMemory: () => getSlopcontrolRuntime(dataDir, dataDir).memory,
      dispatch: (name, args) => dispatchSlopcontrolTool(name, args),
      context: {
        listProjects: () => store.listProjects(),
        listPhases: (projectId) => store.listPhases(projectId),
        listRuns: (projectId) => store.listRuns(projectId),
        getProject: (id) => store.getProject(id),
        getAsk: (id) => {
          const ask = store.getAsk(id);
          return ask
            ? {
                id: ask.id,
                status: ask.status,
                title: ask.title,
                projectId: ask.projectId,
              }
            : undefined;
        },
      },
      endpointsPath: join(dataDir, "endpoints.json"),
      skillsDir: join(dataDir, "skills"),
      onEndpointsChanged: () => clearSlopcontrolRuntimeCache(),
      subscribeRunUpdates: (runId, listener) =>
        runStageBroker.subscribe(runId, listener),
      subscribeLiveTurnUpdates: (listener) =>
        liveTurns.subscribe((event, turn) =>
          listener(
            {
              type: event.type,
              summary: "summary" in event ? event.summary : undefined,
              tool: "tool" in event ? event.tool : undefined,
            },
            {
              turnId: turn.turnId,
              kind: turn.kind,
              sessionId: turn.sessionId,
              projectId: turn.projectId,
              status: turn.status,
            },
          ),
        ),
    });
  }
  return chatServiceInstance;
}

export function getRuntime(projectRoot: string) {
  return getSlopcontrolRuntime(defaultDataDir(), projectRoot);
}

/**
 * True when a store-side gate refused an invalid / unreconciled plan version.
 * Recoverable: answer 409 with the `plan_loop_retry` hint (retry or revise)
 * rather than re-running the same invalid accept/promote. Malformed feature
 * input is a 400 — it is caller input, not a discarded version.
 */
export function isPlanLoopVersionGateError(errMsg: string): boolean {
  return (
    errMsg.includes(PLAN_LOOP_INVALID_VERSION_ACCEPT_ERROR) ||
    errMsg.includes(PLAN_LOOP_VERSION_DEFECT_ERROR)
  );
}

export function touchRunStage(runId: string, stage: RunStage, iterationCount?: number): void {
  const run = store.getRun(runId);
  if (!run) return;

  const previous = run.stage;
  recordStageTransition(run, stage);

  if (typeof iterationCount === "number") {
    run.iterationCount = iterationCount;
  }
  store.updateRun(run);

  runStageBroker.emit({
    id: run.id,
    stage: run.stage,
    phaseId: run.phaseId,
    projectId: run.projectId,
    previousStage: previous,
  });

  // Choke point for run-settled push notifications: every research/design/
  // develop stage transition flows through here, so gate + terminal stages
  // notify awaiting chat conversations regardless of which loop produced them.
  if (shouldNotifyRunStageChange(previous, stage)) {
    void getChatService()
      .handleRunStageChanged(run)
      .catch((err) => {
        log.warn("chat", "handleRunStageChanged failed", {
          runId: run.id,
          error: err instanceof Error ? err.message : String(err),
        });
      });
  }

  if (previous !== stage) {
    log.info("run", `stage ${previous} → ${stage}`, {
      runId,
      projectId: run.projectId,
      phaseId: run.phaseId,
      iterationCount: run.iterationCount,
    });
  }

  const project = store.getProject(run.projectId);
  if (!project || previous === stage) return;

  const timings = run.stageTimings ?? [];
  for (let i = timings.length - 1; i >= 0; i--) {
    const t = timings[i];
    if (t && t.stage === previous && t.endedAt != null && t.durationMs != null) {
      appendRunLog(
        project.rootPath,
        runId,
        `[timing] ${previous} → ${stage} (${formatDurationMs(t.durationMs)})`,
      );
      break;
    }
  }

  if (run.finishedAt && run.totalDurationMs != null) {
    appendRunLog(
      project.rootPath,
      runId,
      `[timing] run finished in ${formatDurationMs(run.totalDurationMs)} (stage=${stage})`,
    );
    log.info("run", "finished", {
      runId,
      stage,
      duration: formatDurationMs(run.totalDurationMs),
    });
  }
}

export function updatePhaseStatus(phaseId: string, status: string): void {
  const phase = store.getPhase(phaseId);
  if (!phase) return;
  phase.status = status as typeof phase.status;
  phase.updatedAt = new Date().toISOString();
  store.updatePhase(phase);
  if (status === "complete") {
    advanceMarketingReleaseOnPhaseComplete(
      { store, activeRuns, abortControllers, touchRunStage, updatePhaseStatus },
      phase,
    );
    const project = store.getProject(phase.projectId);
    if (project) {
      markDesignLoopShipped({
        projectRoot: project.rootPath,
        phaseId,
      });
    }
  }
}

/** True when a phase was split into narrower phases and is no longer active. */
export function isSupersededPhase(phaseId: string): boolean {
  return store.getPhase(phaseId)?.status === "superseded";
}

/**
 * Resolve a design loop for relaunch_design_research.
 * Prefer loopId; else match meta.phaseId or design/STATUS.md Source line.
 */
export function resolveDesignLoopForRelaunchResearch(
  project: { id: string; rootPath: string },
  opts: { loopId?: string; phaseId?: string },
):
  | { ok: true; meta: NonNullable<ReturnType<typeof readDesignLoopMeta>> }
  | { ok: false; status: number; error: string; hint?: string } {
  const loopId = opts.loopId?.trim() || "";
  const phaseId = opts.phaseId?.trim() || "";
  if (!loopId && !phaseId) {
    return {
      ok: false,
      status: 400,
      error: "Provide loopId and/or phaseId",
      hint: "relaunch_design_research",
    };
  }

  if (loopId) {
    const meta = readDesignLoopMeta(project.rootPath, loopId);
    if (!meta || meta.projectId !== project.id) {
      return { ok: false, status: 404, error: "Design loop not found" };
    }
    return { ok: true, meta };
  }

  const byPhase = listDesignLoops(project.rootPath).filter(
    (l) => l.projectId === project.id && l.phaseId === phaseId,
  );
  if (byPhase.length === 1) {
    return { ok: true, meta: byPhase[0]! };
  }
  if (byPhase.length > 1) {
    byPhase.sort((a, b) =>
      (b.updatedAt || "").localeCompare(a.updatedAt || ""),
    );
    return { ok: true, meta: byPhase[0]! };
  }

  const statusPath = join(
    project.rootPath,
    ".slopcontrol",
    "phases",
    phaseId,
    "design",
    "STATUS.md",
  );
  if (existsSync(statusPath)) {
    try {
      const status = readFileSync(statusPath, "utf-8");
      const m = status.match(
        /Source:\s*design-loop\s+([0-9a-f-]{36})\s+v\d+/i,
      );
      if (m?.[1]) {
        const meta = readDesignLoopMeta(project.rootPath, m[1]);
        if (meta && meta.projectId === project.id) {
          return { ok: true, meta };
        }
      }
    } catch {
      /* ignore */
    }
  }

  return {
    ok: false,
    status: 404,
    error: `No design loop found for phaseId=${phaseId}`,
    hint: "Pass loopId from list_design_loops, or ensure the phase has design/STATUS.md from implement_design",
  };
}

/**
 * Always create a new phase, bind the accepted/implemented design contract,
 * and start research. Used by relaunch_design_research (and recoverable
 * stuck design_complete phases).
 */
export function startFreshDesignResearchFromLoop(opts: {
  project: NonNullable<ReturnType<typeof store.getProject>>;
  meta: NonNullable<ReturnType<typeof readDesignLoopMeta>>;
  dependsOn?: string[];
}): {
  phase: ReturnType<typeof store.createPhase>;
  bound: ReturnType<typeof bindAcceptedDesignLoopToPhase>;
  run: ReturnType<typeof store.createRun>;
} {
  const { project, meta } = opts;
  if (meta.status !== "accepted" && meta.status !== "implemented") {
    throw new Error(
      `Design loop must be accepted or implemented before relaunch research (status=${meta.status}). Call design_loop_accept first.`,
    );
  }
  if (!designLoopReadyForResearchRelaunch(meta)) {
    throw new Error(
      `relaunch_design_research is only valid after implement_design has bound this loop (status=${meta.status}). Call implement_design.`,
    );
  }

  const acceptance = readDesignLoopAcceptance(project.rootPath, meta.id);
  const acceptedIds =
    acceptance?.features.filter((f) => f.accepted).map((f) => f.id) ?? [];
  if (acceptedIds.length < 1) {
    throw new Error(
      `Design loop ${meta.id} has no accepted features — call design_loop_accept with at least one feature ticked`,
    );
  }

  const { inScope } = resolveDesignImplementInScope({
    acceptedFeatureIds: acceptedIds,
    lastImplementedFeatureIds: meta.lastImplementedFeatureIds,
  });
  const version = meta.acceptedVersion ?? meta.currentVersion;
  const request = readDesignLoopRequest(project.rootPath, meta.id, version);
  const isExtensionImplement = Boolean(
    meta.lastImplementedVersion != null ||
      (meta.lastImplementedFeatureIds?.length ?? 0) > 0,
  );
  const description = phaseDescriptionFromDesignAccept({
    request,
    briefFallback: meta.brief,
    inScopeIds: inScope,
    features: acceptance?.features,
    isExtensionImplement,
  });

  const phase = store.createPhase({
    projectId: project.id,
    description,
    rootPath: project.rootPath,
    dependsOn: opts.dependsOn,
  });

  const bound = bindAcceptedDesignLoopToPhase({
    projectRoot: project.rootPath,
    loopId: meta.id,
    phaseId: phase.id,
  });

  const run = store.createRun({ phaseId: phase.id, projectId: project.id });
  touchRunStage(run.id, "researching");
  activeRuns.add(run.id);
  const ac = new AbortController();
  abortControllers.set(run.id, ac);
  const { orchestrator } = getRuntime(project.rootPath);
  const researchDescription = phase.description;
  void (async () => {
    try {
      const stage = await orchestrator.startResearch({
        project,
        phase: store.getPhase(phase.id) ?? phase,
        run: store.getRun(run.id) ?? run,
        description: researchDescription,
        listProjects: () => store.listProjects(),
        onStage: (s) => touchRunStage(run.id, s),
      });
      touchRunStage(run.id, stage);
      updatePhaseStatus(
        phase.id,
        stage === "in_review" ? "in_review" : "draft",
      );
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      log.error("design-loop", "relaunch design research failed", {
        projectId: project.id,
        loopId: meta.id,
        runId: run.id,
        error: errMsg,
      });
      appendRunLog(
        project.rootPath,
        run.id,
        `relaunch_design_research failed: ${errMsg}`,
      );
      touchRunStage(run.id, "failed");
      updatePhaseStatus(phase.id, "draft");
    } finally {
      activeRuns.delete(run.id);
      abortControllers.delete(run.id);
    }
  })();

  return { phase, bound, run };
}

export function formatBgErrorDetail(error: unknown, maxChars = 2_000): string {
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
      ]) {
        push(key, any[key]);
      }
      if (any.cause != null) walk(any.cause, depth + 1);
      return;
    }
    if (typeof err === "object") push("detail", err);
  };
  walk(error, 0);
  return (chunks.filter(Boolean).join(" | ") || "unknown error").slice(0, maxChars + 400);
}

/**
 * Fire-and-forget background job. HTTP returns immediately so SSE can stream.
 * Pass developProjectId when this job holds the per-project develop lock.
 */
export function runInBackground(
  runId: string,
  work: (signal: AbortSignal) => Promise<void>,
  opts?: { developProjectId?: string },
): void {
  const controller = new AbortController();
  abortControllers.set(runId, controller);
  activeRuns.add(runId);
  const started = Date.now();
  log.info("bg", "job started", { runId, activeRuns: activeRuns.size });

  void (async () => {
    try {
      if (controller.signal.aborted) {
        log.warn("bg", "job aborted before start", { runId });
        touchRunStage(runId, "interrupted");
        const run = store.getRun(runId);
        if (run) updatePhaseStatus(run.phaseId, "interrupted");
        return;
      }
      await work(controller.signal);
      log.info("bg", "job finished", {
        runId,
        durationMs: Date.now() - started,
        duration: formatDurationMs(Date.now() - started),
      });
    } catch (error) {
      const message = formatBgErrorDetail(error);
      const aborted = controller.signal.aborted;
      log.error("bg", "job failed", {
        runId,
        durationMs: Date.now() - started,
        error: message,
        aborted,
      });
      const run = store.getRun(runId);
      if (run) {
        const project = store.getProject(run.projectId);
        if (project) {
          const { appendRunLog } = await import("@slopcontrol/artifacts");
          appendRunLog(project.rootPath, runId, `ERROR: ${message}`);
          // If it's a fetch error, add troubleshooting context
          if (message.includes("fetch") || message.includes("ECONNREFUSED") || message.includes("[object Request]")) {
            appendRunLog(project.rootPath, runId,
              `This likely means OpenCode or the LLM endpoint is unreachable (or a broken custom fetch). ` +
              `Check: 1) OpenCode at the URL in the ERROR line (shared :4096 or per-project :4100+), 2) Ollama Cloud authenticated, 3) endpoints.json roles.coding. ` +
              `If the error is "Failed to parse URL from [object Request]", rebuild @slopcontrol/coding-tools (use setGlobalDispatcher, not a custom SDK fetch).`);
          }
        }
        if (aborted) {
          touchRunStage(runId, "interrupted");
          updatePhaseStatus(run.phaseId, "interrupted");
        } else {
          touchRunStage(runId, "failed");
        }
      } else {
        touchRunStage(runId, aborted ? "interrupted" : "failed");
      }
    } finally {
      activeRuns.delete(runId);
      abortControllers.delete(runId);
      if (opts?.developProjectId) {
        developLock.release(opts.developProjectId, runId);
      }
      log.debug("bg", "job cleaned up", { runId, activeRuns: activeRuns.size });
    }
  })();
}

export function rejectIfDevelopInProgress(
  res: { status: (code: number) => { json: (body: unknown) => void } },
  projectId: string,
): boolean {
  const blockingRunId = developLock.getLiveClaim(projectId);
  if (!blockingRunId) return false;
  const blocking = store.getRun(blockingRunId);
  res.status(409).json({
    error: "development_in_progress",
    message:
      "Another develop job is already running for this project. Wait for it to finish or stop_run, then retry.",
    blockingRunId,
    blockingPhaseId: blocking?.phaseId,
    blockingStage: blocking?.stage,
  });
  return true;
}

export const RETRY_VERIFY_STAGES = new Set(["blocked", "failed", "interrupted"]);

/** Re-run develop verify suite only (no coding / merge). Awaits completion. */
export async function executeRetryVerify(
  runId: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const run = store.getRun(runId);
  if (!run) {
    return { status: 404, body: { error: "Run not found" } };
  }
  const project = store.getProject(run.projectId);
  const phase = store.getPhase(run.phaseId);
  if (!project || !phase) {
    return { status: 404, body: { error: "Project or phase not found" } };
  }
  if (isSupersededPhase(phase.id)) {
    return {
      status: 409,
      body: { error: "Phase is superseded — it was split into narrower phases" },
    };
  }
  if (!RETRY_VERIFY_STAGES.has(run.stage)) {
    return {
      status: 409,
      body: {
        error: "retry_verify_not_allowed",
        message:
          "retry_verify is only allowed when the run stage is blocked, failed, or interrupted.",
        stage: run.stage,
      },
    };
  }
  const unmet = unmetPhaseDependencies(phase, store.listPhases(project.id));
  if (unmet.length > 0) {
    return {
      status: 409,
      body: {
        error: "Phase dependencies are not complete",
        unmet,
        dependsOn: phase.dependsOn ?? [],
      },
    };
  }
  const blockingRunId = developLock.getLiveClaim(project.id);
  if (blockingRunId) {
    const blocking = store.getRun(blockingRunId);
    return {
      status: 409,
      body: {
        error: "development_in_progress",
        message:
          "Another develop job is already running for this project. Wait for it to finish or stop_run, then retry.",
        blockingRunId,
        blockingPhaseId: blocking?.phaseId,
        blockingStage: blocking?.stage,
      },
    };
  }
  const claim = developLock.tryClaim(project.id, run.id);
  if (!claim.ok) {
    const blocking = store.getRun(claim.blockingRunId);
    return {
      status: 409,
      body: {
        error: "development_in_progress",
        message:
          "Another develop job is already running for this project. Wait for it to finish or stop_run, then retry.",
        blockingRunId: claim.blockingRunId,
        blockingPhaseId: blocking?.phaseId,
        blockingStage: blocking?.stage,
      },
    };
  }

  touchRunStage(run.id, "developing");
  updatePhaseStatus(phase.id, "developing");
  activeRuns.add(run.id);
  const ac = new AbortController();
  abortControllers.set(run.id, ac);

  try {
    const { orchestrator } = getRuntime(project.rootPath);
    const result = await orchestrator.retryVerify({
      project,
      phase: store.getPhase(phase.id) ?? phase,
      run: store.getRun(run.id) ?? run,
      signal: ac.signal,
    });
    const latestPhase = store.getPhase(phase.id);
    if (latestPhase) {
      latestPhase.worktreePath = result.worktreePath;
      latestPhase.worktreeBranch = result.worktreeBranch;
      latestPhase.updatedAt = new Date().toISOString();
      store.updatePhase(latestPhase);
    }
    touchRunStage(run.id, result.stage);
    // Single shared mapping with the orchestrator status.json writer
    // (resolveTerminalPhaseStatus). A green retryVerify reports "interrupted"
    // on purpose: it does not merge/complete the phase — retry_development is
    // still required to merge and stamp "complete".
    updatePhaseStatus(phase.id, resolveTerminalPhaseStatus(result.stage));
    const steps = readVerifyStepsReport(project.rootPath, run.id);
    return {
      status: 200,
      body: {
        runId: run.id,
        ok: result.ok,
        stage: result.stage,
        firstFailure: result.firstFailure ?? null,
        stepsSummary: result.stepsSummary,
        steps: steps?.steps ?? null,
        accepted: true,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    touchRunStage(run.id, "failed");
    updatePhaseStatus(phase.id, "failed");
    return {
      status: 500,
      body: { error: "retry_verify_failed", message, runId: run.id },
    };
  } finally {
    activeRuns.delete(run.id);
    abortControllers.delete(run.id);
    developLock.release(project.id, run.id);
  }
}

/** Re-run post-merge root verify only (no coding / merge). Awaits completion. */
export async function executeRetryRootVerify(
  runId: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const run = store.getRun(runId);
  if (!run) {
    return { status: 404, body: { error: "Run not found" } };
  }
  const project = store.getProject(run.projectId);
  const phase = store.getPhase(run.phaseId);
  if (!project || !phase) {
    return { status: 404, body: { error: "Project or phase not found" } };
  }
  if (isSupersededPhase(phase.id)) {
    return {
      status: 409,
      body: { error: "Phase is superseded — it was split into narrower phases" },
    };
  }
  if (!RETRY_VERIFY_STAGES.has(run.stage)) {
    return {
      status: 409,
      body: {
        error: "retry_root_verify_not_allowed",
        message:
          "retry_root_verify is only allowed when the run stage is blocked, failed, or interrupted.",
        stage: run.stage,
      },
    };
  }
  const handoff = readRunHandoff(project.rootPath, run.id);
  if (!handoff?.merge?.autoMerged && !handoff?.merge?.commit) {
    return {
      status: 409,
      body: {
        error: "retry_root_verify_not_allowed",
        message:
          "retry_root_verify requires a merged phase (handoff.merge.autoMerged or merge.commit). Use retry_development instead.",
      },
    };
  }
  const unmet = unmetPhaseDependencies(phase, store.listPhases(project.id));
  if (unmet.length > 0) {
    return {
      status: 409,
      body: {
        error: "Phase dependencies are not complete",
        unmet,
        dependsOn: phase.dependsOn ?? [],
      },
    };
  }
  const blockingRunId = developLock.getLiveClaim(project.id);
  if (blockingRunId) {
    const blocking = store.getRun(blockingRunId);
    return {
      status: 409,
      body: {
        error: "development_in_progress",
        message:
          "Another develop job is already running for this project. Wait for it to finish or stop_run, then retry.",
        blockingRunId,
        blockingPhaseId: blocking?.phaseId,
        blockingStage: blocking?.stage,
      },
    };
  }
  const claim = developLock.tryClaim(project.id, run.id);
  if (!claim.ok) {
    const blocking = store.getRun(claim.blockingRunId);
    return {
      status: 409,
      body: {
        error: "development_in_progress",
        message:
          "Another develop job is already running for this project. Wait for it to finish or stop_run, then retry.",
        blockingRunId: claim.blockingRunId,
        blockingPhaseId: blocking?.phaseId,
        blockingStage: blocking?.stage,
      },
    };
  }

  touchRunStage(run.id, "developing");
  updatePhaseStatus(phase.id, "developing");
  activeRuns.add(run.id);
  const ac = new AbortController();
  abortControllers.set(run.id, ac);

  try {
    const { orchestrator } = getRuntime(project.rootPath);
    const result = await orchestrator.retryRootVerify({
      project,
      phase: store.getPhase(phase.id) ?? phase,
      run: store.getRun(run.id) ?? run,
      signal: ac.signal,
    });
    const latestPhase = store.getPhase(phase.id);
    if (latestPhase) {
      latestPhase.worktreePath = result.worktreePath;
      latestPhase.worktreeBranch = result.worktreeBranch;
      latestPhase.updatedAt = new Date().toISOString();
      store.updatePhase(latestPhase);
    }
    touchRunStage(run.id, result.stage);
    updatePhaseStatus(phase.id, resolveTerminalPhaseStatus(result.stage));
    const steps = readVerifyStepsReport(project.rootPath, run.id);
    return {
      status: 200,
      body: {
        runId: run.id,
        ok: result.ok,
        stage: result.stage,
        firstFailure: result.firstFailure ?? null,
        stepsSummary: result.stepsSummary,
        steps: steps?.steps ?? null,
        accepted: true,
      },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    touchRunStage(run.id, "failed");
    updatePhaseStatus(phase.id, "failed");
    return {
      status: 500,
      body: { error: "retry_root_verify_failed", message, runId: run.id },
    };
  } finally {
    activeRuns.delete(run.id);
    abortControllers.delete(run.id);
    developLock.release(project.id, run.id);
  }
}

export const RETRY_DRAFT_STAGES = new Set(["failed", "interrupted"]);

/**
 * True for a persisted phase diagnosis produced by the draft gate. Only those
 * failures may be retried with `retry_draft` once the run is `blocked` — a
 * develop/verify-blocked run is not a PHASE.md drafting problem.
 */
export function isDraftGateDiagnosis(diagnosis: PersistedDiagnosis | null): boolean {
  if (!diagnosis) return false;
  const tags = diagnosis.tags ?? [];
  return (
    tags.includes("draft") ||
    (Array.isArray(diagnosis.latestDraftIssues) &&
      diagnosis.latestDraftIssues.length > 0) ||
    /^planning-draft/.test(diagnosis.fingerprint ?? "")
  );
}

/**
 * The draft-gate rejection set the last verdict produced. The cumulative
 * ledger is deliberately NOT used: it accretes judge rewordings of the same
 * underlying fault, so its fingerprint would drift every round and the
 * circuit breaker would never trip.
 */
export function persistedDraftIssueSet(
  diagnosis: PersistedDiagnosis | null,
): string[] {
  return diagnosis ? selectDraftRetryIssueSet(diagnosis) : [];
}

/** Re-run draft only when RESEARCH.md is solid (no research agent). Background job. */
export async function executeRetryDraft(
  runId: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const run = store.getRun(runId);
  if (!run) {
    return { status: 404, body: { error: "Run not found" } };
  }
  const project = store.getProject(run.projectId);
  const phase = store.getPhase(run.phaseId);
  if (!project || !phase) {
    return { status: 404, body: { error: "Project or phase not found" } };
  }
  if (isSupersededPhase(phase.id)) {
    return {
      status: 409,
      body: { error: "Phase is superseded — it was split into narrower phases" },
    };
  }
  const priorDiagnosis = readLatestDiagnosisForPhase(project.rootPath, phase.id);
  // Planning deadlock: the loop failed to learn from repeated judgements
  // (cumulative attempts/wall-clock exhausted, or an unarbitrated judge
  // contradiction set). A blind retry_draft (chat auto-retry on failed/
  // interrupted) is refused — the operator must break the deadlock by
  // changing an input first. An explicit retry from the blocked surface is
  // an INFORMED retry: it clears the deadlock budget + breaker.
  const deadlockGate = decidePlanningDeadlockRetryGate({
    stage: run.stage,
    diagnosis: priorDiagnosis,
  });
  const operatorInformedDeadlockRetry =
    deadlockGate.action === "allow" && deadlockGate.informedReset;
  if (deadlockGate.action === "refuse") {
    appendRunLog(
      project.rootPath,
      run.id,
      `retry_draft refused: planning deadlock stands (${priorDiagnosis?.title ?? "planning-deadlock"}) — change an input (rerun_research / revise intent), then retry from the blocked surface.`,
    );
    return {
      status: 409,
      body: { ...deadlockGate.refusal, stage: run.stage },
    };
  }
  // `blocked` is the escalation target of the draft-gate circuit breaker, so an
  // explicit operator retry_draft there is an INFORMED retry: it clears the
  // breaker instead of being re-blocked by the same fingerprint.
  const operatorInformedRetry =
    run.stage === "blocked" && isDraftGateDiagnosis(priorDiagnosis);
  if (!RETRY_DRAFT_STAGES.has(run.stage) && !operatorInformedRetry) {
    return {
      status: 409,
      body: {
        error: "retry_draft_not_allowed",
        message:
          run.stage === "in_review"
            ? "retry_draft is not allowed at in_review. Use submit_review(request_changes) to revise PHASE.md (e.g. fix ## Automated Checks), then submit_review(approve) or advance_run."
            : "retry_draft is only allowed when the run stage is failed or interrupted (or blocked by a draft-gate rejection).",
        stage: run.stage,
      },
    };
  }
  if (!researchLooksSolid(readResearch(project.rootPath, phase.id))) {
    return {
      status: 409,
      body: {
        error: "retry_draft_not_allowed",
        message:
          "retry_draft requires solid RESEARCH.md (RESEARCH_COMPLETE or substantial heading). Use rerun_research instead.",
      },
    };
  }
  const busyPlanning = store
    .listRuns(project.id)
    .filter(
      (r) =>
        r.phaseId === phase.id &&
        r.id !== run.id &&
        (r.stage === "researching" || r.stage === "drafting"),
    );
  if (busyPlanning.length > 0) {
    return {
      status: 409,
      body: {
        error: "planning_in_progress",
        message:
          "Another planning run is already researching/drafting for this phase.",
        blockingRunId: busyPlanning[0]!.id,
      },
    };
  }
  if (activeRuns.has(run.id)) {
    return {
      status: 409,
      body: {
        error: "run_already_active",
        message: "This run is already active.",
      },
    };
  }

  // An informed retry after a planning deadlock clears the cumulative budget
  // (attempts / wall-clock anchor / contradiction ledger) so the retry is not
  // instantly re-deadlocked by the impasse the operator has now seen.
  if (operatorInformedDeadlockRetry) {
    resetPhasePlanningBudget(project.rootPath, phase.id);
    appendRunLog(
      project.rootPath,
      run.id,
      "retry_draft: operator-informed retry after planning deadlock — cumulative planning budget + contradiction ledger reset.",
    );
  }

  // Draft-gate circuit breaker: two automatic re-drafts that produced the SAME
  // normalized rejection set stop the loop and escalate to the existing
  // `blocked` operator surface (get_operator_suggestions / blockedReason stop
  // text) — no new RunStage or advance-matrix cell. A distinct rejection set
  // resets the counter, so a genuinely different fault still retries. When the
  // semantic gap-identity ledger is present, reworded rejections share one
  // canonical identity and the breaker keys off THAT (judge phrasing drift no
  // longer resets it).
  const retryGate = decideDraftRetryGate({
    draftIssues: persistedDraftIssueSet(priorDiagnosis),
    priorFingerprint: priorDiagnosis?.retryFingerprint,
    priorRetryCount: priorDiagnosis?.retryCount,
    operatorInformed: operatorInformedRetry,
    gapIdentities: priorDiagnosis?.gapIdentities,
  });
  const retryFingerprint = retryGate.fingerprint;
  const priorRetryCount = retryGate.retryCount;
  if (retryGate.action === "escalate") {
    touchRunStage(run.id, "blocked");
    updatePhaseStatus(phase.id, "blocked");
    // Store + phase artifact must agree — the deadlock path writes both; a
    // store-only "blocked" leaves status.json claiming "draft" forever.
    writePhaseStatus(project.rootPath, phase.id, "blocked");
    appendRunLog(
      project.rootPath,
      run.id,
      `retry_draft blocked: the draft gate rejected the same issue set ${priorRetryCount} time(s) (fingerprint ${retryFingerprint}) — escalating to the operator surface (get_operator_suggestions).`,
    );
    return {
      status: 409,
      body: {
        error: "draft_retries_exhausted",
        message:
          `Draft-gate rejection unchanged after ${priorRetryCount} automatic re-draft(s). ` +
          "The run is blocked: inspect the diagnosis with get_operator_suggestions, then retry_draft (an informed retry clears the breaker) or rerun_research.",
        hint: "get_operator_suggestions",
        suggestedTools: [
          "get_operator_suggestions",
          "get_run",
          "retry_draft",
          "rerun_research",
        ],
        stage: "blocked",
        retryFingerprint,
        retryCount: priorRetryCount,
      },
    };
  }
  if (retryFingerprint) {
    const recorded = recordPhaseDraftRetryAttempt(
      project.rootPath,
      phase.id,
      retryFingerprint,
      { resetBreaker: operatorInformedRetry },
    );
    if (recorded) {
      appendRunLog(
        project.rootPath,
        run.id,
        `retry_draft circuit breaker: fingerprint ${recorded.retryFingerprint}, attempt ${recorded.retryCount}/${DRAFT_RETRY_FINGERPRINT_LIMIT}${operatorInformedRetry ? " (operator-informed reset)" : ""}.`,
      );
    }
  }

  touchRunStage(run.id, "drafting");
  updatePhaseStatus(phase.id, "draft");
  activeRuns.add(run.id);

  runInBackground(run.id, async () => {
    try {
      const { orchestrator } = getRuntime(project.rootPath);
      const stage = await orchestrator.retryDraft({
        project,
        phase: store.getPhase(phase.id) ?? phase,
        run: store.getRun(run.id) ?? run,
        listProjects: () => store.listProjects(),
        onStage: (s) => touchRunStage(run.id, s),
      });
      touchRunStage(run.id, stage);
      // A planning deadlock returns "blocked" — preserve it (the diagnosis
      // the operator must act on), never overwrite it back to "draft".
      updatePhaseStatus(
        phase.id,
        stage === "in_review"
          ? "in_review"
          : stage === "blocked"
            ? "blocked"
            : "draft",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      touchRunStage(run.id, "failed");
      updatePhaseStatus(phase.id, "draft");
      appendRunLog(
        project.rootPath,
        run.id,
        `retry_draft failed: ${message}`,
      );
    } finally {
      activeRuns.delete(run.id);
    }
  });

  return {
    status: 202,
    body: {
      run: store.getRun(run.id),
      stage: "drafting",
      accepted: true,
    },
  };
}
