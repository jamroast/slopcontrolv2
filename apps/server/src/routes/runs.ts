/** HTTP routes: runs */
import type { Express } from "express";
import {
  LIVE_TURN_KINDS,
  type LiveTurnKind,
  liveTurns,
} from "../live-turns.js";
import {
  safeReadResearch,
} from "../run-payload.js";
import {
  collectHandoffFollowUpSuggestions,
  detectResearchConstraintNote,
  extractPhaseSuccessCriteria,
  handoffSummary,
  isDesignComplete,
  phaseNeedsDesign,
  readDiagnosis,
  readLatestDiagnosisForPhase,
  readLatestHandoffForPhase,
  readPhaseDoc,
  readProjectConfig,
  readRunHandoff,
  readRunLog,
  readUiSpec,
  readVerifyStepsReport,
} from "@slopcontrol/artifacts";
import {
  DEFAULT_WAIT_INTERVAL_MS,
  DEFAULT_WAIT_TIMEOUT_MS,
  HTTP_WAIT_MAX_MS,
  formatWaitForRunResult,
  waitForRun,
} from "@slopcontrol/mastra";
import {
  formatDurationMs,
} from "@slopcontrol/types";
import {
  existsSync,
} from "node:fs";
import {
  join,
} from "node:path";
import {
  activeRuns,
  executeRetryDraft,
  executeRetryRootVerify,
  executeRetryVerify,
  store,
} from "../server-context.js";
import {
  routeParam,
} from "./chats.js";
import {
  buildRunPayload,
} from "./projects.js";


export function registerRuns(app: Express): void {
app.get("/runs/:id", (req, res) => {
  let run = store.getRun(req.params.id);
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  // Tombstone: redirect to the archive run it was merged into.
  let mergedFrom: string | undefined;
  if (run.archived && run.archivedInto) {
    mergedFrom = run.id;
    run = store.getRun(run.archivedInto) ?? run;
  }
  const payload = buildRunPayload(run);
  if (!payload) {
    res.status(404).json({ error: "Project not found for run" });
    return;
  }
  res.json({
    ...payload,
    merged_from: mergedFrom,
    active: activeRuns.has(run.id),
  });
});

app.post("/runs/:id/wait", async (req, res) => {
  const runId = routeParam(req, "id");
  if (!store.getRun(runId)) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  const requested =
    typeof req.body?.timeoutMs === "number" ? req.body.timeoutMs : DEFAULT_WAIT_TIMEOUT_MS;
  const timeoutMs = Math.min(Math.max(1_000, requested), HTTP_WAIT_MAX_MS);
  try {
    const result = await waitForRun({
      runId,
      getRun: () => store.getRun(runId),
      timeoutMs,
      intervalMs: DEFAULT_WAIT_INTERVAL_MS,
    });
    res.json({
      ...result,
      message: formatWaitForRunResult(result),
    });
  } catch (err) {
    res
      .status(500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** Read a live turn's status + recent progress (MCP polling). */
app.get("/live-turns/:turnId", (req, res) => {
  const snap = liveTurns.snapshot(routeParam(req, "turnId"));
  if (!snap) {
    res.status(404).json({ error: "Live turn not found" });
    return;
  }
  res.json({ liveTurn: snap, running: snap.status === "running" });
});

/** The running turn for a loop/session, if any (MCP attach pre-check). */
app.get("/projects/:id/live-turns", (req, res) => {
  const project = store.getProject(routeParam(req, "id"));
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const kind = String(req.query.kind ?? "").trim();
  const sessionId = String(req.query.sessionId ?? "").trim();
  if (!(LIVE_TURN_KINDS as readonly string[]).includes(kind)) {
    res.status(400).json({
      error: "kind is required",
      hint: `kind ∈ ${LIVE_TURN_KINDS.join(", ")}`,
    });
    return;
  }
  if (sessionId) {
    const running = liveTurns.getActive(kind as LiveTurnKind, sessionId);
    res.json({
      running: Boolean(running),
      liveTurn: running ? liveTurns.snapshot(running.turnId) : null,
      turns: running ? [liveTurns.snapshot(running.turnId)] : [],
    });
    return;
  }
  // No sessionId: any active turn of this kind in the project (start-retry attach).
  const active = liveTurns
    .listActive(project.id)
    .filter((turn) => turn.kind === kind);
  res.json({
    running: active.length > 0,
    liveTurn: active[0] ? liveTurns.snapshot(active[0].turnId) : null,
    turns: active.map((turn) => liveTurns.snapshot(turn.turnId)),
  });
});

/** Bounded wait for a live turn; resolves with a running snapshot on timeout. */
app.post("/live-turns/:turnId/wait", async (req, res) => {
  const requested =
    typeof req.body?.timeoutMs === "number" ? req.body.timeoutMs : 25_000;
  const timeoutMs = Math.min(Math.max(0, requested), 60_000);
  const snap = await liveTurns.waitFor(routeParam(req, "turnId"), timeoutMs);
  if (!snap) {
    res.status(404).json({ error: "Live turn not found" });
    return;
  }
  res.json({
    liveTurn: snap,
    running: snap.status === "running",
    timedOut: snap.status === "running",
  });
});

app.get("/runs/:id/steps", (req, res) => {
  const run = store.getRun(req.params.id);
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  const project = store.getProject(run.projectId);
  if (!project) {
    res.status(404).json({ error: "Project not found for run" });
    return;
  }
  const report = readVerifyStepsReport(project.rootPath, run.id);
  if (!report) {
    res.status(404).json({ error: "No verify steps for this run" });
    return;
  }
  res.json({
    runId: run.id,
    stage: run.stage,
    ok: report.ok,
    steps: report.steps,
    firstFailure: report.firstFailure ?? null,
    summary: report.summary,
    updatedAt: report.updatedAt,
  });
});

app.post("/runs/:id/retry-verify", async (req, res) => {
  const result = await executeRetryVerify(req.params.id);
  res.status(result.status).json(result.body);
});

app.post("/runs/:id/retry-root-verify", async (req, res) => {
  const result = await executeRetryRootVerify(req.params.id);
  res.status(result.status).json(result.body);
});

app.post("/runs/:id/retry-draft", async (req, res) => {
  const result = await executeRetryDraft(req.params.id);
  res.status(result.status).json(result.body);
});

app.get("/projects/:projectId/phases/:phaseId/status", (req, res) => {
  const project = store.getProject(req.params.projectId);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const phase = store.getPhase(req.params.phaseId);
  if (!phase || phase.projectId !== project.id) {
    res.status(404).json({ error: "Phase not found" });
    return;
  }
  const diagnosis = readLatestDiagnosisForPhase(project.rootPath, phase.id);
  const handoff = readLatestHandoffForPhase(project.rootPath, phase.id);
  const runs = store
    .listRuns(project.id)
    .filter((r) => r.phaseId === phase.id)
    .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  const latestRun = runs[0] ?? null;
  const config = readProjectConfig(project.rootPath);
  const needsDesign = phaseNeedsDesign(project.rootPath, phase.id, config);
  const designComplete = isDesignComplete(project.rootPath, phase.id);
  const uiSpec = readUiSpec(project.rootPath, phase.id);
  // phase.description tracks the intent contract: it starts as the original
  // ask brief and is synced when a request_changes revision changes what the
  // phase delivers. PHASE.md on disk stays the live EXECUTION contract —
  // criteria/checks can change without an intent change, so verify against
  // success_criteria parsed from PHASE.md, not description alone.
  const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
  const liveSuccessCriteria = phaseDoc
    ? extractPhaseSuccessCriteria(phaseDoc)
    : "";
  res.json({
    projectId: project.id,
    phase: {
      id: phase.id,
      status: phase.status,
      description: phase.description,
      dependsOn: phase.dependsOn ?? [],
      success_criteria: liveSuccessCriteria || null,
      contract_note: liveSuccessCriteria
        ? "phase.description is the intent contract: the original ask brief, synced when a review revision changes what the phase delivers. phase.success_criteria is the live execution contract parsed from PHASE.md on disk — verify against success_criteria (or get_run.phase_doc)."
        : undefined,
    },
    design: {
      needed: needsDesign,
      complete: designComplete,
      hasUiSpec: Boolean(uiSpec.trim()),
    },
    diagnosis,
    handoff: handoffSummary(handoff),
    latestRunId: latestRun?.id ?? null,
    latestRunStage: latestRun?.stage ?? null,
    operator_suggestions: diagnosis
      ? {
          audience: diagnosis.audience,
          actions: diagnosis.operatorActions,
          class: diagnosis.class,
          title: diagnosis.title,
          codingAgentShouldFix: diagnosis.codingAgentShouldFix,
          evidence: diagnosis.evidence?.slice(-800),
        }
      : null,
  });
});

app.get("/projects/:projectId/development-report", (req, res) => {
  const project = store.getProject(req.params.projectId);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const phaseId =
    typeof req.query.phaseId === "string" ? req.query.phaseId : undefined;
  const runId =
    typeof req.query.runId === "string" ? req.query.runId : undefined;

  let handoff = null as ReturnType<typeof readRunHandoff>;
  if (runId) {
    handoff = readRunHandoff(project.rootPath, runId);
  }
  if (!handoff && phaseId) {
    handoff = readLatestHandoffForPhase(project.rootPath, phaseId);
  }
  if (!handoff) {
    const runs = store
      .listRuns(project.id)
      .filter(
        (r) =>
          r.stage === "complete" ||
          r.stage === "blocked" ||
          r.stage === "interrupted" ||
          r.stage === "failed",
      )
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
    for (const run of runs) {
      handoff = readRunHandoff(project.rootPath, run.id);
      if (handoff) break;
      if (run.phaseId) {
        handoff = readLatestHandoffForPhase(project.rootPath, run.phaseId);
        if (handoff) break;
      }
    }
  }

  if (!handoff) {
    res.json({
      projectId: project.id,
      phaseId: phaseId ?? null,
      runId: runId ?? null,
      report: null,
      message:
        "No development handoff yet. After develop completes, blocks, or is interrupted, the report appears here.",
    });
    return;
  }

  res.json({
    projectId: project.id,
    phaseId: handoff.phaseId,
    runId: handoff.runId,
    report: handoff,
  });
});

app.get("/projects/:projectId/operator-suggestions", (req, res) => {
  const project = store.getProject(req.params.projectId);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const phaseId =
    typeof req.query.phaseId === "string" ? req.query.phaseId : undefined;
  const runId =
    typeof req.query.runId === "string" ? req.query.runId : undefined;

  let diagnosis = null as ReturnType<typeof readDiagnosis>;
  if (runId) {
    diagnosis = readDiagnosis(project.rootPath, runId);
  }
  if (!diagnosis && phaseId) {
    diagnosis = readLatestDiagnosisForPhase(project.rootPath, phaseId);
  }
  if (!diagnosis) {
    // Latest blocked/failed run for the project
    const runs = store
      .listRuns(project.id)
      .filter((r) => r.stage === "blocked" || r.stage === "failed")
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
    for (const run of runs) {
      diagnosis = readDiagnosis(project.rootPath, run.id);
      if (diagnosis) break;
      if (run.phaseId) {
        diagnosis = readLatestDiagnosisForPhase(project.rootPath, run.phaseId);
        if (diagnosis) break;
      }
    }
  }

  if (!diagnosis) {
    const handoffFollowUps = collectHandoffFollowUpSuggestions(project.rootPath, 5);
    const research = phaseId
      ? safeReadResearch(project.rootPath, phaseId)
      : "";
    const estateNote = research ? detectResearchConstraintNote(research) : null;
    res.json({
      projectId: project.id,
      phaseId: phaseId ?? null,
      runId: runId ?? null,
      suggestions: null,
      handoffFollowUps:
        handoffFollowUps.length > 0 ? handoffFollowUps : null,
      estateNotes: estateNote ? [estateNote] : null,
      message:
        handoffFollowUps.length > 0
          ? "No blocked-run diagnosis — see handoffFollowUps for ready follow-up work from completed phases."
          : "No persisted diagnosis yet. After a failed/blocked develop run, suggestions appear here.",
    });
    return;
  }

  const handoffFollowUps = collectHandoffFollowUpSuggestions(project.rootPath, 3);
  const research = phaseId
    ? safeReadResearch(project.rootPath, phaseId)
    : "";
  const estateNote = research ? detectResearchConstraintNote(research) : null;

  res.json({
    projectId: project.id,
    phaseId: diagnosis.phaseId ?? phaseId ?? null,
    runId: diagnosis.runId ?? runId ?? null,
    suggestions: {
      audience: diagnosis.audience,
      actions: diagnosis.operatorActions,
      class: diagnosis.class,
      confidence: diagnosis.confidence,
      title: diagnosis.title,
      rootCause: diagnosis.rootCause,
      evidence: diagnosis.evidence?.slice(-1200),
      nextActions: diagnosis.nextActions,
      codingAgentShouldFix: diagnosis.codingAgentShouldFix,
      fingerprint: diagnosis.fingerprint,
      updatedAt: diagnosis.updatedAt,
    },
    handoffFollowUps: handoffFollowUps.length > 0 ? handoffFollowUps : null,
    estateNotes: estateNote ? [estateNote] : null,
  });
});

app.get("/runs/:id/stream", (req, res) => {
  const run = store.getRun(req.params.id);
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }

  const project = store.getProject(run.projectId);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }

  const logPath = join(project.rootPath, ".slopcontrol", "runs", run.id, "log.txt");
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  let lastSize = 0;

  const sendTail = () => {
    if (!existsSync(logPath)) return;
    const content = readRunLog(project.rootPath, run.id);
    if (content.length <= lastSize) return;
    const chunk = content.slice(lastSize);
    lastSize = content.length;
    for (const line of chunk.split("\n")) {
      if (line.trim()) {
        res.write(`data: ${JSON.stringify({ line })}\n\n`);
      }
    }

    const latest = store.getRun(run.id);
    if (latest) {
      res.write(
        `data: ${JSON.stringify({
          stage: latest.stage,
          active: activeRuns.has(run.id),
          total_duration_ms: latest.totalDurationMs ?? null,
          total_duration: formatDurationMs(latest.totalDurationMs),
          stage_timings: (latest.stageTimings ?? []).map((t) => ({
            stage: t.stage,
            duration_ms: t.durationMs ?? null,
            duration: formatDurationMs(t.durationMs),
            started_at: t.startedAt,
            ended_at: t.endedAt ?? null,
          })),
        })}\n\n`,
      );
    }
  };

  sendTail();
  const interval = setInterval(sendTail, 750);

  req.on("close", () => {
    clearInterval(interval);
  });
});
}
