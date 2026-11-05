/** HTTP routes: plan-loops */
import type { Express } from "express";
import {
  attachIfRunningLiveTurn,
  bindLiveTurn,
  wantsLiveStream,
  workingStubFromBound,
} from "../live-turn-http.js";
import {
  liveTurns,
} from "../live-turns.js";
import {
  createLoopChatTurn,
} from "../loop-chat-http.js";
import {
  handlePlanLoopRouteError,
  writePlanLoopTerminalJson,
} from "../plan-loop-route-guard.js";
import {
  defaultDataDir,
} from "../store.js";
import {
  PLAN_LOOP_SCAFFOLD_ACCEPT_ERROR,
  acceptPlanLoop,
  allocateNextPlanLoopVersion,
  appendPlanLoopTranscript,
  appendRunLog,
  applyPlanAcceptanceTicks,
  assertActivePlanLoopBase,
  assertPlanLoopVersionAcceptable,
  assertPlanLoopVersionsReconciled,
  bindAcceptedPlanLoopToPhase,
  buildPlanLoopVersionTree,
  createPlanLoopMeta,
  defaultPlanScope,
  formatPlanWroteReply,
  invalidatePlanLoopVersion,
  listPlanLoops,
  phaseDescriptionFromPlanPack,
  readLoopChatMessages,
  readPlanLoopAcceptance,
  readPlanLoopMeta,
  readPlanLoopNotes,
  readPlanLoopPack,
  readPlanLoopPlanMd,
  readPlanLoopRequest,
  readPlanLoopTranscript,
  readPlanLoopVersionMeta,
  reopenPlanLoopForIterate,
  resolvePlanLoopTip,
  seedPlanLoopAcceptance,
  selectPlanLoopRead,
  setPlanLoopLastError,
  summarizePlanConceptualModel,
  summarizePlanLoopProgress,
  synthesizePlanContinueFeedback,
  writePlanLoopAcceptance,
  writePlanLoopMeta,
  writePlanLoopVersion,
} from "@slopcontrol/artifacts";
import {
  classifyBlockingOpenQuestionsViaLlm,
} from "@slopcontrol/llm";
import {
  ensureChangeIntentAsync,
  isLiveTurnInterruptedError,
} from "@slopcontrol/mastra";
import {
  log,
} from "@slopcontrol/types";
import {
  abortControllers,
  activeRuns,
  getRuntime,
  isPlanLoopVersionGateError,
  store,
  touchRunStage,
  updatePhaseStatus,
} from "../server-context.js";


export function registerPlanLoops(app: Express): void {
// ── Plan loops (chat → PLAN.md → accept → promote → research) ─────────────

app.get("/projects/:id/plan-loops", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  res.json({ projectId: project.id, loops: listPlanLoops(project.rootPath) });
});

app.get("/projects/:id/plan-loops/:loopId", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readPlanLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Plan loop not found" });
    return;
  }
  const version =
    typeof req.query.version === "string" && req.query.version.trim()
      ? Number(req.query.version)
      : meta.status === "open"
        ? meta.currentVersion
        : meta.acceptedVersion ?? meta.currentVersion;
  const includePlan = req.query.includePlan !== "false";
  const storedPlan =
    Number.isFinite(version) && version > 0
      ? readPlanLoopPlanMd(project.rootPath, meta.id, version)
      : null;
  const selected = selectPlanLoopRead({
    storedPlan,
    includePlan,
    planOffset: Number(req.query.planOffset ?? 0) || 0,
    planLimit: Number(req.query.planLimit ?? 0) || 0,
  });
  const notes =
    Number.isFinite(version) && version > 0
      ? readPlanLoopNotes(project.rootPath, meta.id, version)
      : null;
  const versionMeta =
    Number.isFinite(version) && version > 0
      ? readPlanLoopVersionMeta(project.rootPath, meta.id, version)
      : null;
  let acceptance = readPlanLoopAcceptance(project.rootPath, meta.id);
  if (!acceptance && storedPlan?.trim() && Number.isFinite(version) && version > 0) {
    acceptance = seedPlanLoopAcceptance({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version: version as number,
    });
  }
  const designPack = readPlanLoopPack(project.rootPath, meta.id);
  const acceptanceInScope =
    acceptance?.features.filter((f) => f.accepted).map((f) => f.id) ?? [];
  const progress = summarizePlanLoopProgress({
    meta,
    acceptance,
    hasPlan: selected.planPresent,
  });
  const runningTurn = liveTurns.getActive("plan_loop", meta.id);
  const revisionRequired =
    meta.status === "open" &&
    meta.currentVersion >= 1 &&
    progress.nextStep.includes("plan_loop_continue");
  res.json({
    loop: meta,
    loopId: meta.id,
    version: Number.isFinite(version) ? version : null,
    plan: selected.plan,
    planTotalChars: selected.planTotalChars,
    planPresent: selected.planPresent,
    planOmitted: selected.planOmitted,
    planOffset: selected.planOffset,
    notes,
    transcript: readPlanLoopTranscript(project.rootPath, meta.id),
    messages: readLoopChatMessages(project.rootPath, "plan", meta.id),
    versionMeta,
    usedScaffold: versionMeta?.usedScaffold ?? false,
    acceptance,
    planPack: designPack,
    conceptualModel: summarizePlanConceptualModel({
      meta,
      inScope: acceptanceInScope,
    }),
    versions: buildPlanLoopVersionTree(project.rootPath, meta.id),
    nextStep: progress.nextStep,
    blockers: progress.blockers,
    liveTurn: runningTurn ? liveTurns.snapshot(runningTurn.turnId) : null,
    revisionRequired,
    revisionHint: revisionRequired
      ? "Operator feedback requires plan_loop_continue (with message or auto-composed from loop chat) — plan_loop_get does not revise PLAN.md."
      : undefined,
  });
});

app.post("/projects/:id/plan-loops", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const brief = String(req.body?.brief ?? req.body?.message ?? "").trim();
  if (!brief) {
    res.status(400).json({
      error: "brief is required",
      hint: "Pass the operator's planning message as brief (chat agents often omit this).",
    });
    return;
  }
  const phaseId =
    typeof req.body?.phaseId === "string" ? req.body.phaseId.trim() : undefined;
  const askId =
    typeof req.body?.askId === "string" ? req.body.askId.trim() : undefined;
  const investigateTool =
    req.body?.investigateTool === "auto" ||
    req.body?.investigateTool === "mastra" ||
    req.body?.investigateTool === "pi"
      ? req.body.investigateTool
      : undefined;
  const scope =
    req.body?.scope && typeof req.body.scope === "object"
      ? {
          kind: String(req.body.scope.kind || "feature") as
            | "feature"
            | "bugfix"
            | "refactor"
            | "integration"
            | "spike",
          focus: String(req.body.scope.focus || "change"),
          preserve: Array.isArray(req.body.scope.preserve)
            ? req.body.scope.preserve.map(String)
            : [],
          source: "manual" as const,
        }
      : defaultPlanScope(brief, "start");

  const meta = createPlanLoopMeta({
    projectId: project.id,
    brief,
    phaseId: phaseId || undefined,
    askId: askId || undefined,
    scope,
  });
  writePlanLoopMeta(project.rootPath, meta);

  try {
    const { orchestrator } = getRuntime(project.rootPath);
    const version = 1;
    if (attachIfRunningLiveTurn(req, res, "plan_loop", meta.id)) return;
    const stream = wantsLiveStream(req);
    const bound = bindLiveTurn({
      kind: "plan_loop",
      projectId: project.id,
      sessionId: meta.id,
      res,
      stream,
    });
    const planChat = createLoopChatTurn({
      projectRoot: project.rootPath,
      kind: "plan",
      loopId: meta.id,
      bound,
      workingStubFromBound: (b) => workingStubFromBound(b as typeof bound),
    });
    planChat.appendUser(brief);
    let plan: string;
    let notes: string;
    let usedScaffold: boolean;
    let reply: string;
    try {
      ({ plan, notes, usedScaffold, reply } = await orchestrator.planLoopGenerate({
        project,
        loopId: meta.id,
        brief,
        version,
        investigateTool,
        listProjects: () => store.listProjects(),
        dataDir: defaultDataDir(),
        abortSignal: bound.signal,
        onProgress: planChat.onProgress,
      }));
    } catch (genErr) {
      if (isLiveTurnInterruptedError(genErr)) {
        const reason =
          liveTurns.get(bound.turnId)?.interruptReason ?? "operator_stop";
        const partial =
          (genErr as { partialReply?: string }).partialReply ||
          "Plan generate interrupted.";
        const recovery = `${partial}\n\n---\nPlan generate interrupted (${reason}). Call plan_loop_continue or plan_loop_retry with a narrower brief.`;
        planChat.finalizeAssistant(recovery);
        if (stream) {
          bound.completeInterrupted(recovery, {
            loopId: meta.id,
            notes: recovery,
            reply: recovery,
            messages: planChat.messages(),
          });
          return;
        }
        liveTurns.complete(bound.turnId, "interrupted", {
          partialReply: recovery,
        });
        // Guarded terminal write: never write after a response was flushed.
        if (!res.headersSent && !res.writableEnded) {
          res.status(499).json({
            error: "interrupted",
            code: "interrupted",
            loopId: meta.id,
            notes: recovery,
            reply: recovery,
            messages: planChat.messages(),
          });
        }
        return;
      }
      throw genErr;
    }
    if (!stream) liveTurns.complete(bound.turnId, "done");
    writePlanLoopVersion({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version,
      plan,
      notes,
      request: brief,
      usedScaffold,
      error: usedScaffold ? notes : undefined,
      parentVersion: null,
    });
    const acceptance = seedPlanLoopAcceptance({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version,
    });
    const fresh = readPlanLoopMeta(project.rootPath, meta.id) ?? meta;
    let next = {
      ...fresh,
      currentVersion: version,
      updatedAt: new Date().toISOString(),
    };
    writePlanLoopMeta(project.rootPath, next);
    next =
      setPlanLoopLastError(
        project.rootPath,
        meta.id,
        usedScaffold
          ? { version, reason: notes, at: new Date().toISOString() }
          : null,
      ) ?? next;
    const operatorReply = formatPlanWroteReply(
      version,
      plan,
      reply || notes || `Plan loop v${version} updated.`,
    );
    const messages = planChat.finalizeAssistant(operatorReply, { version });
    const planStartPayload = {
      loop: next,
      loopId: next.id,
      version,
      plan,
      planTotalChars: plan.length,
      planPresent: plan.trim().length > 0,
      notes,
      reply: operatorReply,
      messages,
      usedScaffold,
      acceptance,
      conceptualModel: summarizePlanConceptualModel({
        meta: next,
        inScope: [],
      }),
      hint: usedScaffold ? "plan_loop_retry" : undefined,
      transcript: readPlanLoopTranscript(project.rootPath, meta.id),
      versions: buildPlanLoopVersionTree(project.rootPath, meta.id),
      next: "Iterate with plan_loop_continue, tick acceptance, plan_loop_accept, then plan_loop_promote.",
    };
    if (stream) {
      bound.completeDone(planStartPayload);
      return;
    }
    // Guarded terminal write: a post-response rejection must never double-write.
    writePlanLoopTerminalJson(res, 201, planStartPayload, {
      action: "start",
      projectId: project.id,
      loopId: meta.id,
    });
  } catch (error) {
    handlePlanLoopRouteError({
      res,
      error,
      action: "start",
      context: { projectId: project.id, loopId: meta.id },
      body: (errMsg) => ({ error: errMsg, loop: meta, loopId: meta.id }),
    });
  }
});

app.post("/projects/:id/plan-loops/:loopId/continue", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  let working = readPlanLoopMeta(project.rootPath, req.params.loopId);
  if (!working || working.projectId !== project.id) {
    res.status(404).json({ error: "Plan loop not found" });
    return;
  }
  let reopenedFrom: string | undefined;
  if (working.status !== "open") {
    reopenedFrom = working.status;
    working = reopenPlanLoopForIterate(project.rootPath, working.id);
  }
  const messageRaw = String(req.body?.message ?? "").trim();
  const message =
    messageRaw ||
    synthesizePlanContinueFeedback({
      projectRoot: project.rootPath,
      loopId: working.id,
      currentVersion: working.currentVersion,
    });
  if (!message) {
    res.status(400).json({
      error: "message is required",
      hint: "No operator feedback to revise from — pass the operator's decision/feedback in message (or append user messages to the plan loop CHAT.json first). The plan is never regenerated from the already-incorporated brief.",
    });
    return;
  }
  const investigateTool =
    req.body?.investigateTool === "auto" ||
    req.body?.investigateTool === "mastra" ||
    req.body?.investigateTool === "pi"
      ? req.body.investigateTool
      : undefined;
  const tip = resolvePlanLoopTip(project.rootPath, working.id);
  const baseRaw = req.body?.baseVersion;
  const baseVersion =
    typeof baseRaw === "number"
      ? baseRaw
      : typeof baseRaw === "string" && baseRaw.trim()
        ? Number(baseRaw)
        : tip;
  if (!Number.isFinite(baseVersion) || baseVersion < 1) {
    res.status(400).json({ error: "baseVersion required (or set tip)" });
    return;
  }
  try {
    assertActivePlanLoopBase({
      projectRoot: project.rootPath,
      loopId: working.id,
      version: baseVersion,
    });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  const previousPlan = readPlanLoopPlanMd(
    project.rootPath,
    working.id,
    baseVersion,
  );
  try {
    const { orchestrator } = getRuntime(project.rootPath);
    const version = allocateNextPlanLoopVersion(
      project.rootPath,
      working.id,
    );
    if (attachIfRunningLiveTurn(req, res, "plan_loop", working.id)) return;
    const stream = wantsLiveStream(req);
    const bound = bindLiveTurn({
      kind: "plan_loop",
      projectId: project.id,
      sessionId: working.id,
      res,
      stream,
    });
    const planChat = createLoopChatTurn({
      projectRoot: project.rootPath,
      kind: "plan",
      loopId: working.id,
      bound,
      workingStubFromBound: (b) => workingStubFromBound(b as typeof bound),
    });
    planChat.appendUser(message);
    let plan: string;
    let notes: string;
    let usedScaffold: boolean;
    let reply: string;
    try {
      ({ plan, notes, usedScaffold, reply } = await orchestrator.planLoopGenerate({
        project,
        loopId: working.id,
        brief: working.brief,
        message,
        previousPlan: previousPlan ?? undefined,
        version,
        investigateTool,
        listProjects: () => store.listProjects(),
        dataDir: defaultDataDir(),
        abortSignal: bound.signal,
        onProgress: planChat.onProgress,
      }));
    } catch (genErr) {
      if (isLiveTurnInterruptedError(genErr)) {
        const reason =
          liveTurns.get(bound.turnId)?.interruptReason ?? "operator_stop";
        const partial =
          (genErr as { partialReply?: string }).partialReply ||
          "Plan continue interrupted.";
        const recovery = `${partial}\n\n---\nPlan continue interrupted (${reason}). Call plan_loop_continue again or plan_loop_retry.`;
        planChat.finalizeAssistant(recovery);
        if (stream) {
          bound.completeInterrupted(recovery, {
            loopId: working.id,
            notes: recovery,
            reply: recovery,
            messages: planChat.messages(),
          });
          return;
        }
        liveTurns.complete(bound.turnId, "interrupted", {
          partialReply: recovery,
        });
        // Guarded terminal write: never write after a response was flushed.
        if (!res.headersSent && !res.writableEnded) {
          res.status(499).json({
            error: "interrupted",
            code: "interrupted",
            loopId: working.id,
            notes: recovery,
            reply: recovery,
            messages: planChat.messages(),
          });
        }
        return;
      }
      throw genErr;
    }
    if (!stream) liveTurns.complete(bound.turnId, "done");
    writePlanLoopVersion({
      projectRoot: project.rootPath,
      loopId: working.id,
      version,
      plan,
      notes,
      request: message,
      usedScaffold,
      error: usedScaffold ? notes : undefined,
      parentVersion: baseVersion,
    });
    const acceptance = seedPlanLoopAcceptance({
      projectRoot: project.rootPath,
      loopId: working.id,
      version,
    });
    const fresh =
      readPlanLoopMeta(project.rootPath, working.id) ?? working;
    let next = {
      ...fresh,
      currentVersion: version,
      updatedAt: new Date().toISOString(),
    };
    writePlanLoopMeta(project.rootPath, next);
    next =
      setPlanLoopLastError(
        project.rootPath,
        working.id,
        usedScaffold
          ? { version, reason: notes, at: new Date().toISOString() }
          : null,
      ) ?? next;
    const operatorReply = formatPlanWroteReply(
      version,
      plan,
      reply || notes || `Plan loop v${version} updated.`,
    );
    const messages = planChat.finalizeAssistant(operatorReply, { version });
    const planContinuePayload = {
      loop: next,
      loopId: next.id,
      version,
      baseVersion,
      plan,
      planTotalChars: plan.length,
      planPresent: plan.trim().length > 0,
      notes,
      reply: operatorReply,
      messages,
      usedScaffold,
      acceptance,
      conceptualModel: summarizePlanConceptualModel({ meta: next }),
      reopenedFrom,
      hint: usedScaffold ? "plan_loop_retry" : undefined,
      next: "Tick features, plan_loop_accept, then plan_loop_promote.",
      transcript: readPlanLoopTranscript(project.rootPath, working.id),
      versions: buildPlanLoopVersionTree(project.rootPath, working.id),
    };
    if (stream) {
      bound.completeDone(planContinuePayload);
      return;
    }
    // Guarded terminal write: a post-response rejection must never double-write.
    writePlanLoopTerminalJson(res, 200, planContinuePayload, {
      action: "continue",
      projectId: project.id,
      loopId: working.id,
    });
  } catch (error) {
    handlePlanLoopRouteError({
      res,
      error,
      action: "continue",
      context: { projectId: project.id, loopId: working.id },
      body: (errMsg) => ({ error: errMsg, loop: working, loopId: working.id }),
    });
  }
});


app.post("/projects/:id/plan-loops/:loopId/stop", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readPlanLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Plan loop not found" });
    return;
  }
  const stopped = liveTurns.stop("plan_loop", meta.id, "operator_stop");
  if (!stopped) {
    res.status(409).json({
      error: "No active plan-loop turn to stop",
      loopId: meta.id,
    });
    return;
  }
  res.json({
    ok: true,
    code: "interrupted",
    loopId: meta.id,
    turnId: stopped.turnId,
  });
});

app.put("/projects/:id/plan-loops/:loopId/acceptance", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readPlanLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Plan loop not found" });
    return;
  }
  try {
    // Store-side gate (BD-PLANLOOP-INVALID-GATE): refuse ticking an invalidated
    // or otherwise unreconciled current version instead of persisting ticks.
    assertPlanLoopVersionsReconciled({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version: meta.currentVersion,
    });
    const prior =
      readPlanLoopAcceptance(project.rootPath, meta.id) ??
      seedPlanLoopAcceptance({
        projectRoot: project.rootPath,
        loopId: meta.id,
        version: meta.currentVersion || 1,
      });
    const features = applyPlanAcceptanceTicks({
      features: prior.features,
      nextFeatures: Array.isArray(req.body?.features)
        ? req.body.features
        : undefined,
      acceptedFeatureIds: Array.isArray(req.body?.acceptedFeatureIds)
        ? req.body.acceptedFeatureIds.map(String)
        : undefined,
    });
    const acceptance = {
      version: meta.currentVersion || prior.version,
      features,
      acceptedAt: prior.acceptedAt,
      updatedAt: new Date().toISOString(),
    };
    // writePlanLoopAcceptance validates feature shape before persisting.
    writePlanLoopAcceptance(project.rootPath, meta.id, acceptance);
    res.json({ loop: meta, loopId: meta.id, acceptance });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    if (isPlanLoopVersionGateError(errMsg)) {
      res.status(409).json({
        error: errMsg,
        loop: meta,
        loopId: meta.id,
        hint: "plan_loop_retry",
      });
      return;
    }
    res.status(400).json({ error: errMsg, loop: meta, loopId: meta.id });
  }
});

app.post("/projects/:id/plan-loops/:loopId/accept", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readPlanLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Plan loop not found" });
    return;
  }
  const versionRaw = req.body?.version;
  const version =
    typeof versionRaw === "number"
      ? versionRaw
      : typeof versionRaw === "string" && versionRaw.trim()
        ? Number(versionRaw)
        : undefined;
  try {
    const accepted = acceptPlanLoop(project.rootPath, meta.id, version, {
      features: Array.isArray(req.body?.features) ? req.body.features : undefined,
      acceptedFeatureIds: Array.isArray(req.body?.acceptedFeatureIds)
        ? req.body.acceptedFeatureIds.map(String)
        : undefined,
      acceptAllFeatures: req.body?.acceptAllFeatures === true,
    });
    const acceptance = readPlanLoopAcceptance(project.rootPath, accepted.id);
    const plan = readPlanLoopPlanMd(
      project.rootPath,
      accepted.id,
      accepted.acceptedVersion ?? accepted.currentVersion,
    );
    const pack = readPlanLoopPack(project.rootPath, accepted.id);
    appendPlanLoopTranscript(
      project.rootPath,
      accepted.id,
      "user",
      `Accepted v${accepted.acceptedVersion}`,
    );
    res.json({
      loop: accepted,
      loopId: accepted.id,
      version: accepted.acceptedVersion,
      plan,
      acceptance,
      planPack: pack,
      conceptualModel: summarizePlanConceptualModel({
        meta: accepted,
        inScope:
          acceptance?.features.filter((f) => f.accepted).map((f) => f.id) ?? [],
      }),
      next: "Call plan_loop_promote to bind the plan and start research.",
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    if (
      errMsg.includes(PLAN_LOOP_SCAFFOLD_ACCEPT_ERROR) ||
      /usedScaffold|failure plan/i.test(errMsg) ||
      isPlanLoopVersionGateError(errMsg)
    ) {
      res.status(409).json({
        error: errMsg,
        loop: meta,
        loopId: meta.id,
        hint: "plan_loop_retry",
      });
      return;
    }
    res.status(400).json({ error: errMsg, loop: meta, loopId: meta.id });
  }
});

app.post("/projects/:id/plan-loops/:loopId/promote", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readPlanLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Plan loop not found" });
    return;
  }
  if (meta.status === "open") {
    res.status(409).json({
      error: "Accept the plan loop before plan_loop_promote",
      loop: meta,
      loopId: meta.id,
      hint: "plan_loop_accept",
    });
    return;
  }
  const promoteVersion = meta.acceptedVersion ?? meta.currentVersion;
  try {
    assertPlanLoopVersionsReconciled({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version: promoteVersion,
    });
    assertPlanLoopVersionAcceptable(project.rootPath, meta.id, promoteVersion);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    res.status(409).json({
      error: errMsg,
      loop: meta,
      loopId: meta.id,
      hint: "plan_loop_retry",
    });
    return;
  }
  const startResearch = req.body?.startResearch !== false;
  const dependsOn = Array.isArray(req.body?.dependsOn)
    ? req.body.dependsOn.map(String).filter(Boolean)
    : undefined;
  const pack = readPlanLoopPack(project.rootPath, meta.id);
  // Promote gate: a plan whose open questions need an OPERATOR DECISION
  // (not repo research) must not become a phase — research would guess an
  // answer and the contradiction surfaces at review hours later. Fail
  // closed on classifier/registry failure; `force: true` is the explicit
  // operator override.
  if (pack && pack.openQuestions.length > 0 && req.body?.force !== true) {
    const gateHint =
      "Answer each blocking question with plan_loop_continue (pass the decision in message), re-accept, then promote — or pass force: true to promote anyway.";
    try {
      const { registry } = getRuntime(project.rootPath);
      if (!registry) {
        throw new Error("no LLM registry available for the promote gate");
      }
      const { endpoint, modelId } =
        registry.resolveEndpointForRole("classification");
      const gate = await classifyBlockingOpenQuestionsViaLlm({
        endpoint,
        modelId,
        goal: pack.goal,
        openQuestions: pack.openQuestions,
      });
      if (gate.blocking.length > 0) {
        res.status(409).json({
          error:
            "Plan has open questions that need an operator decision before development can start",
          blockingOpenQuestions: gate.blocking,
          loop: meta,
          loopId: meta.id,
          hint: gateHint,
        });
        return;
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      res.status(409).json({
        error: `Promote gate could not verify the plan's open questions: ${errMsg}`,
        loop: meta,
        loopId: meta.id,
        hint: gateHint,
      });
      return;
    }
  }
  const description = pack
    ? phaseDescriptionFromPlanPack(pack)
    : meta.brief;

  const phase = store.createPhase({
    projectId: project.id,
    description,
    rootPath: project.rootPath,
    dependsOn,
  });

  try {
    const bound = bindAcceptedPlanLoopToPhase({
      projectRoot: project.rootPath,
      loopId: meta.id,
      phaseId: phase.id,
    });

    let run = null as ReturnType<typeof store.createRun> | null;
    if (startResearch) {
      run = store.createRun({ phaseId: phase.id, projectId: project.id });
      touchRunStage(run.id, "researching");
      updatePhaseStatus(phase.id, "draft");
      {
        const { registry } = getRuntime(project.rootPath);
        await ensureChangeIntentAsync(
          project.rootPath,
          phase.id,
          description,
          { registry },
        );
      }
      void import("@slopcontrol/artifacts").then(({ upsertRoadmapEntry }) => {
        upsertRoadmapEntry(
          project.rootPath,
          phase.id,
          phase.title ?? phase.description.slice(0, 80),
          "draft",
          phase.dependsOn ?? [],
        );
      });
      activeRuns.add(run.id);
      const ac = new AbortController();
      abortControllers.set(run.id, ac);
      const { orchestrator } = getRuntime(project.rootPath);
      void (async () => {
        try {
          const stage = await orchestrator.startResearch({
            project,
            phase: store.getPhase(phase.id) ?? phase,
            run: store.getRun(run!.id) ?? run!,
            description,
            listProjects: () => store.listProjects(),
      onStage: (s) => touchRunStage(run!.id, s),
          });
          touchRunStage(run!.id, stage);
          updatePhaseStatus(
            phase.id,
            stage === "in_review" ? "in_review" : "draft",
          );
        } catch (error) {
          const errMsg =
            error instanceof Error ? error.message : String(error);
          log.error("plan-loop", "promote research failed", {
            projectId: project.id,
            loopId: meta.id,
            runId: run!.id,
            error: errMsg,
          });
          appendRunLog(
            project.rootPath,
            run!.id,
            `plan_loop_promote research failed: ${errMsg}`,
          );
          touchRunStage(run!.id, "failed");
          updatePhaseStatus(phase.id, "draft");
        } finally {
          activeRuns.delete(run!.id);
          abortControllers.delete(run!.id);
        }
      })();
    }

    res.status(202).json({
      loop: bound.meta,
      loopId: bound.meta.id,
      phase: store.getPhase(phase.id),
      phaseId: phase.id,
      version: bound.version,
      planPath: bound.planPath,
      planPack: readPlanLoopPack(project.rootPath, meta.id),
      run,
      runId: run?.id ?? null,
      stage: startResearch ? "researching" : "bound",
      next: startResearch
        ? "Research started from PLAN contract. After review approval, call start_development."
        : "Plan bound to phase. Call start_research or start_development when ready.",
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    if (
      errMsg.includes(PLAN_LOOP_SCAFFOLD_ACCEPT_ERROR) ||
      isPlanLoopVersionGateError(errMsg)
    ) {
      res.status(409).json({
        error: errMsg,
        loop: meta,
        loopId: meta.id,
        hint: "plan_loop_retry",
      });
      return;
    }
    res.status(400).json({ error: errMsg, loop: meta, loopId: meta.id });
  }
});

app.post("/projects/:id/plan-loops/:loopId/retry", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readPlanLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Plan loop not found" });
    return;
  }
  const version = meta.currentVersion;
  if (!version || version < 1) {
    res.status(400).json({ error: "No version to retry" });
    return;
  }
  const vm = readPlanLoopVersionMeta(project.rootPath, meta.id, version);
  const parent = vm?.parentVersion ?? null;
  const previousPlan =
    parent != null && parent >= 1
      ? readPlanLoopPlanMd(project.rootPath, meta.id, parent)
      : undefined;
  const request =
    readPlanLoopRequest(project.rootPath, meta.id, version) ?? meta.brief;
  try {
    const { orchestrator } = getRuntime(project.rootPath);
    if (attachIfRunningLiveTurn(req, res, "plan_loop", meta.id)) return;
    const stream = wantsLiveStream(req);
    const bound = bindLiveTurn({
      kind: "plan_loop",
      projectId: project.id,
      sessionId: meta.id,
      res,
      stream,
    });
    const planChat = createLoopChatTurn({
      projectRoot: project.rootPath,
      kind: "plan",
      loopId: meta.id,
      bound,
      workingStubFromBound: (b) => workingStubFromBound(b as typeof bound),
    });
    planChat.appendUser(`Retry v${version}: ${request}`);
    let plan: string;
    let notes: string;
    let usedScaffold: boolean;
    let reply: string;
    try {
      ({ plan, notes, usedScaffold, reply } = await orchestrator.planLoopGenerate({
        project,
        loopId: meta.id,
        brief: meta.brief,
        message: version > 1 ? request : undefined,
        previousPlan: previousPlan ?? undefined,
        version,
        listProjects: () => store.listProjects(),
        dataDir: defaultDataDir(),
        abortSignal: bound.signal,
        onProgress: planChat.onProgress,
      }));
    } catch (genErr) {
      if (isLiveTurnInterruptedError(genErr)) {
        const reason =
          liveTurns.get(bound.turnId)?.interruptReason ?? "operator_stop";
        const partial =
          (genErr as { partialReply?: string }).partialReply ||
          "Plan retry interrupted.";
        const recovery = `${partial}\n\n---\nPlan retry interrupted (${reason}). Call plan_loop_retry again.`;
        planChat.finalizeAssistant(recovery);
        if (stream) {
          bound.completeInterrupted(recovery, {
            loopId: meta.id,
            notes: recovery,
            reply: recovery,
            messages: planChat.messages(),
          });
          return;
        }
        liveTurns.complete(bound.turnId, "interrupted", {
          partialReply: recovery,
        });
        // Guarded terminal write: never write after a response was flushed.
        if (!res.headersSent && !res.writableEnded) {
          res.status(499).json({
            error: "interrupted",
            code: "interrupted",
            loopId: meta.id,
            notes: recovery,
            reply: recovery,
            messages: planChat.messages(),
          });
        }
        return;
      }
      throw genErr;
    }
    if (!stream) liveTurns.complete(bound.turnId, "done");
    writePlanLoopVersion({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version,
      plan,
      notes,
      request,
      usedScaffold,
      error: usedScaffold ? notes : undefined,
      parentVersion: parent,
    });
    seedPlanLoopAcceptance({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version,
    });
    const next =
      setPlanLoopLastError(
        project.rootPath,
        meta.id,
        usedScaffold
          ? { version, reason: notes, at: new Date().toISOString() }
          : null,
      ) ?? meta;
    const operatorReply = formatPlanWroteReply(
      version,
      plan,
      reply || notes || `Plan loop v${version} updated.`,
    );
    const messages = planChat.finalizeAssistant(operatorReply, { version });
    const retryPayload = {
      loop: next,
      loopId: next.id,
      version,
      plan,
      planTotalChars: plan.length,
      planPresent: plan.trim().length > 0,
      notes,
      reply: operatorReply,
      messages,
      usedScaffold,
      hint: usedScaffold ? "plan_loop_retry" : undefined,
      transcript: readPlanLoopTranscript(project.rootPath, meta.id),
    };
    if (stream) {
      bound.completeDone(retryPayload);
      return;
    }
    // Guarded terminal write: a post-response rejection must never double-write.
    writePlanLoopTerminalJson(res, 200, retryPayload, {
      action: "retry",
      projectId: project.id,
      loopId: meta.id,
    });
  } catch (error) {
    handlePlanLoopRouteError({
      res,
      error,
      action: "retry",
      context: { projectId: project.id, loopId: meta.id },
      body: (errMsg) => ({ error: errMsg, loop: meta, loopId: meta.id }),
    });
  }
});

app.get("/projects/:id/plan-loops/:loopId/versions", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readPlanLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Plan loop not found" });
    return;
  }
  res.json({
    loopId: meta.id,
    ...buildPlanLoopVersionTree(project.rootPath, meta.id),
  });
});

app.post(
  "/projects/:id/plan-loops/:loopId/versions/:version/discard",
  (req, res) => {
    const project = store.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    const meta = readPlanLoopMeta(project.rootPath, req.params.loopId);
    if (!meta || meta.projectId !== project.id) {
      res.status(404).json({ error: "Plan loop not found" });
      return;
    }
    const version = Number(req.params.version);
    if (!Number.isFinite(version) || version < 1) {
      res.status(400).json({ error: "Invalid version" });
      return;
    }
    try {
      // BD-PLANLOOP-DISCARD-ABORT: abort-then-discard. A still-running
      // plan_loop turn must be stopped *before* the version is invalidated so
      // a late generation result can never resurrect a discarded version, and
      // the caller learns unambiguously that the turn was cancelled.
      const running = liveTurns.getActive("plan_loop", meta.id);
      const stopped = running
        ? liveTurns.stop("plan_loop", meta.id, "discarded")
        : undefined;
      const next = invalidatePlanLoopVersion({
        projectRoot: project.rootPath,
        loopId: meta.id,
        version,
        reason:
          typeof req.body?.reason === "string"
            ? req.body.reason
            : "discarded",
      });
      res.json({
        loop: next,
        loopId: next.id,
        versions: buildPlanLoopVersionTree(project.rootPath, meta.id),
        // Distinguishable-shape contract: `liveTurn` appears only when this
        // discard actually cancelled a running turn.
        ...(stopped
          ? { liveTurn: liveTurns.snapshot(stopped.turnId) }
          : {}),
      });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      res.status(400).json({ error: errMsg });
    }
  },
);
}
