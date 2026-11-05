/** HTTP routes: run-actions */
import type { Express } from "express";
import {
  resolveStartResearchPhase,
} from "../split-phase.js";
import {
  defaultDataDir,
} from "../store.js";
import {
  clipBlueprintForPrompt,
  composeReviewRevisionFeedback,
  diagnosisForRunStage,
  formatChangeIntentPromptBlock,
  isDesignComplete,
  isEngagementSymptom,
  phaseNeedsDesign,
  readChangeIntent,
  readDiagnosis,
  readLatestDiagnosisForPhase,
  readPhaseDoc,
  readProjectConfig,
  readRevisionOutcome,
  readUiSpec,
  reconcileProjectBlueprint,
  unbindUnshippedDesignLoop,
  validatePhaseDocForDev,
} from "@slopcontrol/artifacts";
import {
  checkoutProjectBranch,
  getProjectGitStatus,
  listConflicts,
  listPhaseWorktrees,
  mergePhaseWorktree,
  removePhaseWorktree,
  resolveConflicts,
} from "@slopcontrol/coding-tools";
import {
  ensureChangeIntentAsync,
  previewChangeIntentAsync,
  previewIntentAlignmentAsync,
} from "@slopcontrol/mastra";
import {
  ObsidianSync,
} from "@slopcontrol/obsidian";
import {
  RunActionSchema,
  log,
  unmetPhaseDependencies,
} from "@slopcontrol/types";
import {
  abortControllers,
  activeRuns,
  developLock,
  executeRetryDraft,
  executeRetryRootVerify,
  executeRetryVerify,
  getRuntime,
  isSupersededPhase,
  rejectIfDevelopInProgress,
  runInBackground,
  store,
  touchRunStage,
  updatePhaseStatus,
} from "../server-context.js";


export function registerRunActions(app: Express): void {
app.post("/runs", async (req, res) => {
  const parsed = RunActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const action = parsed.data;

  try {
    if (action.action === "open_project") {
      const project = store.createProject({
        name:
          action.name ??
          action.rootPath.split("/").filter(Boolean).pop() ??
          "Project",
        rootPath: action.rootPath,
      });
      const { orchestrator } = getRuntime(project.rootPath);
      const result = await orchestrator.openProject({
        project,
        forceRefresh: action.forceRefresh,
        intent: action.intent,
      });
      if (result.blueprintStatus !== "needs_intent") {
        const stored = store.getProject(project.id);
        if (stored) {
          stored.blueprintVersion = (stored.blueprintVersion ?? 0) + 1;
          stored.updatedAt = new Date().toISOString();
          store.updateProject(stored);
        }
      }
      res.json({ project: store.getProject(project.id), ...result });
      return;
    }

    if (action.action === "reinit_project") {
      const project =
        (action.projectId ? store.getProject(action.projectId) : undefined) ??
        (action.rootPath
          ? store.findProjectByRootPath(action.rootPath) ??
            store.createProject({
              name:
                action.rootPath.split("/").filter(Boolean).pop() ?? "Project",
              rootPath: action.rootPath,
            })
          : undefined);

      if (!project) {
        res.status(400).json({ error: "projectId or rootPath is required" });
        return;
      }

      for (const run of store.listRuns(project.id)) {
        abortControllers.get(run.id)?.abort();
        activeRuns.delete(run.id);
      }

      const cleared = store.clearProjectWork(project.id);
      const { orchestrator } = getRuntime(project.rootPath);
      const result = await orchestrator.reinitProject({
        project,
        notes: action.notes,
      });

      const stored = store.getProject(project.id);
      if (stored) {
        stored.blueprintVersion = (stored.blueprintVersion ?? 0) + 1;
        stored.updatedAt = new Date().toISOString();
        store.updateProject(stored);
      }

      res.json({
        project: store.getProject(project.id),
        cleared,
        ...result,
      });
      return;
    }

    if (action.action === "start_research") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }

      // Reuse an existing draft phase when phaseId is passed (e.g. a fresh
      // sub-phase produced by split_phase). Otherwise create a new phase.
      const resolved = resolveStartResearchPhase({
        store,
        project,
        phaseId:
          typeof action.phaseId === "string" ? action.phaseId.trim() : undefined,
        description: action.description,
        dependsOn: action.dependsOn,
      });
      if (!resolved.ok) {
        res.status(resolved.status).json({ error: resolved.error });
        return;
      }
      const phase = resolved.phase;
      const description = resolved.description;
      const run = store.createRun({ phaseId: phase.id, projectId: project.id });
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

      runInBackground(run.id, async () => {
        const { orchestrator } = getRuntime(project.rootPath);
        const stage = await orchestrator.startResearch({
          project,
          phase: store.getPhase(phase.id) ?? phase,
          run: store.getRun(run.id) ?? run,
          description,
          listProjects: () => store.listProjects(),
      onStage: (s) => touchRunStage(run.id, s),
        });
        touchRunStage(run.id, stage);
        updatePhaseStatus(phase.id, stage === "in_review" ? "in_review" : "draft");
      });

      res.status(202).json({
        run: store.getRun(run.id),
        phase: store.getPhase(phase.id),
        stage: "researching",
        accepted: true,
      });
      return;
    }

    if (action.action === "submit_review") {
      const run = store.getRun(action.runId);
      if (!run) {
        res.status(404).json({ error: "Run not found" });
        return;
      }
      const project = store.getProject(run.projectId);
      const phase = store.getPhase(run.phaseId);
      if (!project || !phase) {
        res.status(404).json({ error: "Project or phase not found" });
        return;
      }
      if (isSupersededPhase(phase.id)) {
        res.status(409).json({
          error: "Phase is superseded — it was split into narrower phases",
        });
        return;
      }

      // Approve is sync/fast; request_changes can call the LLM so run async.
      if (action.decision === "approve") {
        const { orchestrator } = getRuntime(project.rootPath);
        const result = await orchestrator.submitReview({
          project,
          phase,
          run,
          decision: "approve",
          feedback: action.feedback,
        });
        touchRunStage(run.id, result.stage);
        updatePhaseStatus(
          phase.id,
          result.stage === "accepted" ? "accepted" : "in_review",
        );
        res.json({
          run: store.getRun(run.id),
          stage: result.stage,
          ...(result.reason ? { reason: result.reason } : {}),
        });
        return;
      }

      touchRunStage(run.id, "drafting");
      runInBackground(run.id, async () => {
        const { orchestrator } = getRuntime(project.rootPath);
        const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
        const diagnosisRaw =
          readDiagnosis(project.rootPath, run.id) ??
          readLatestDiagnosisForPhase(project.rootPath, phase.id);
        const diagnosis = diagnosisForRunStage(diagnosisRaw, run.stage);
        const revisionOutcome = readRevisionOutcome(project.rootPath, run.id);
        const validation = validatePhaseDocForDev(phaseDoc, {
          projectRoot: project.rootPath,
          phaseId: phase.id,
        });
        const feedback = composeReviewRevisionFeedback({
          operatorHint: action.feedback,
          diagnosis,
          revisionOutcome,
          phaseValidationIssues: validation.issues,
        });
        const descriptionBefore = phase.description;
        const result = await orchestrator.submitReview({
          project,
          phase,
          run,
          decision: "request_changes",
          feedback,
        });
        if (
          (result.description ?? phase.description) !== descriptionBefore
        ) {
          phase.description = result.description ?? phase.description;
          phase.updatedAt = new Date().toISOString();
          store.updatePhase(phase);
        }
        touchRunStage(run.id, result.stage);
        updatePhaseStatus(phase.id, "in_review");
      });

      res.status(202).json({
        run: store.getRun(run.id),
        stage: "drafting",
        accepted: true,
      });
      return;
    }

    if (action.action === "start_development") {
      const run = store.getRun(action.runId);
      if (!run) {
        res.status(404).json({ error: "Run not found" });
        return;
      }
      const project = store.getProject(run.projectId);
      const phase = store.getPhase(run.phaseId);
      if (!project || !phase) {
        res.status(404).json({ error: "Project or phase not found" });
        return;
      }
      if (isSupersededPhase(phase.id)) {
        res.status(409).json({
          error: "Phase is superseded — it was split into narrower phases",
        });
        return;
      }

      if (
        run.stage !== "accepted" &&
        phase.status !== "accepted" &&
        run.stage !== "design_complete" &&
        phase.status !== "design_complete" &&
        run.stage !== "designing" &&
        phase.status !== "designing"
      ) {
        res.status(409).json({
          error:
            "Phase must be accepted or design_complete before development can start",
          stage: run.stage,
          phaseStatus: phase.status,
        });
        return;
      }

      const unmet = unmetPhaseDependencies(phase, store.listPhases(project.id));
      if (unmet.length > 0) {
        res.status(409).json({
          error: "Phase dependencies are not complete",
          unmet,
          dependsOn: phase.dependsOn ?? [],
        });
        return;
      }

      const config = readProjectConfig(project.rootPath);
      const needsDesign = phaseNeedsDesign(project.rootPath, phase.id, config);
      const designDone = isDesignComplete(project.rootPath, phase.id);
      if (needsDesign && !designDone && !action.autoDesign) {
        res.status(409).json({
          error: "design_required",
          message:
            "This phase needs a design pass (UI-SPEC / Brand / Assets). Call start_design first, or pass autoDesign: true.",
          stage: run.stage,
          phaseStatus: phase.status,
        });
        return;
      }

      if (rejectIfDevelopInProgress(res, project.id)) return;

      const claim = developLock.tryClaim(project.id, run.id);
      if (!claim.ok) {
        const blocking = store.getRun(claim.blockingRunId);
        res.status(409).json({
          error: "development_in_progress",
          message:
            "Another develop job is already running for this project. Wait for it to finish or stop_run, then retry.",
          blockingRunId: claim.blockingRunId,
          blockingPhaseId: blocking?.phaseId,
          blockingStage: blocking?.stage,
        });
        return;
      }

      touchRunStage(run.id, action.autoDesign && needsDesign && !designDone ? "designing" : "developing");
      updatePhaseStatus(
        phase.id,
        action.autoDesign && needsDesign && !designDone ? "designing" : "developing",
      );

      runInBackground(
        run.id,
        async (signal) => {
          const { orchestrator } = getRuntime(project.rootPath);
          const result = await orchestrator.startDevelopment({
            project,
            phase: store.getPhase(phase.id) ?? phase,
            run: store.getRun(run.id) ?? run,
            signal,
            listProjects: () => store.listProjects(),
            autoDesign: action.autoDesign,
          });

          const latestPhase = store.getPhase(phase.id);
          if (latestPhase) {
            latestPhase.worktreePath = result.worktreePath;
            latestPhase.worktreeBranch = result.worktreeBranch;
            latestPhase.updatedAt = new Date().toISOString();
            store.updatePhase(latestPhase);
          }

          if (result.stage === "complete") {
            const obsidian = new ObsidianSync({
              vaultPath: process.env.OBSIDIAN_VAULT_PATH,
            });
            obsidian.writeDecisionNote({
              title: phase.description,
              project: project.name,
              iterations: store.getRun(run.id)?.iterationCount ?? 0,
            });
            updatePhaseStatus(phase.id, "complete");
          } else if (result.stage === "blocked") {
            updatePhaseStatus(phase.id, "blocked");
          } else if (result.stage === "interrupted") {
            updatePhaseStatus(phase.id, "interrupted");
          } else if (result.stage === "design_complete") {
            updatePhaseStatus(phase.id, "design_complete");
          }

          touchRunStage(run.id, result.stage);
        },
        { developProjectId: project.id },
      );

      res.status(202).json({
        run: store.getRun(run.id),
        stage: action.autoDesign && needsDesign && !designDone ? "designing" : "developing",
        accepted: true,
      });
      return;
    }

    if (action.action === "start_design") {
      const run = store.getRun(action.runId);
      if (!run) {
        res.status(404).json({ error: "Run not found" });
        return;
      }
      const project = store.getProject(run.projectId);
      const phase = store.getPhase(run.phaseId);
      if (!project || !phase) {
        res.status(404).json({ error: "Project or phase not found" });
        return;
      }
      if (isSupersededPhase(phase.id)) {
        res.status(409).json({
          error: "Phase is superseded — it was split into narrower phases",
        });
        return;
      }

      if (
        run.stage !== "accepted" &&
        phase.status !== "accepted" &&
        run.stage !== "designing" &&
        phase.status !== "designing" &&
        run.stage !== "design_complete" &&
        phase.status !== "design_complete"
      ) {
        res.status(409).json({
          error:
            "Phase must be accepted, designing, or design_complete before design can start",
          stage: run.stage,
          phaseStatus: phase.status,
        });
        return;
      }

      if (
        !action.force &&
        isDesignComplete(project.rootPath, phase.id) &&
        readUiSpec(project.rootPath, phase.id).trim()
      ) {
        updatePhaseStatus(phase.id, "design_complete");
        touchRunStage(run.id, "design_complete");
        res.status(200).json({
          run: store.getRun(run.id),
          stage: "design_complete",
          accepted: true,
          skipped: true,
          message:
            "Design already complete (UI-SPEC + DESIGN_COMPLETE); pass force: true to redo",
        });
        return;
      }

      touchRunStage(run.id, "designing");
      updatePhaseStatus(phase.id, "designing");

      runInBackground(run.id, async (signal) => {
        const { orchestrator } = getRuntime(project.rootPath);
        const result = await orchestrator.startDesign({
          project,
          phase: store.getPhase(phase.id) ?? phase,
          run: store.getRun(run.id) ?? run,
          signal,
          force: action.force,
        });

        const latestPhase = store.getPhase(phase.id);
        if (latestPhase) {
          latestPhase.worktreePath = result.worktreePath;
          latestPhase.worktreeBranch = result.worktreeBranch;
          latestPhase.updatedAt = new Date().toISOString();
          store.updatePhase(latestPhase);
        }

        if (result.stage === "design_complete") {
          updatePhaseStatus(phase.id, "design_complete");
        } else if (result.stage === "interrupted") {
          updatePhaseStatus(phase.id, "interrupted");
        } else if (result.stage === "blocked") {
          updatePhaseStatus(phase.id, "blocked");
        }

        touchRunStage(run.id, result.stage);
      });

      res.status(202).json({
        run: store.getRun(run.id),
        stage: "designing",
        accepted: true,
      });
      return;
    }

    if (action.action === "stop_run") {
      const run = store.getRun(action.runId);
      abortControllers.get(action.runId)?.abort();
      activeRuns.delete(action.runId);
      if (run) {
        developLock.release(run.projectId, run.id);
        updatePhaseStatus(run.phaseId, "interrupted");
      }
      touchRunStage(action.runId, "interrupted");
      res.json({ ok: true, stage: "interrupted" });
      return;
    }

    if (action.action === "discard_run") {
      const run = store.getRun(action.runId);
      if (!run) {
        res.status(404).json({ error: "Run not found" });
        return;
      }
      const phase = store.getPhase(run.phaseId);
      if (phase?.status === "complete") {
        res.status(409).json({
          error:
            "Phase already shipped — discard_run applies before development completes",
        });
        return;
      }
      abortControllers.get(action.runId)?.abort();
      activeRuns.delete(action.runId);
      developLock.release(run.projectId, run.id);
      touchRunStage(action.runId, "interrupted");
      const project = store.getProject(run.projectId);
      const unbound = project
        ? unbindUnshippedDesignLoop(project.rootPath, run.phaseId)
        : [];
      if (phase) updatePhaseStatus(phase.id, "superseded");
      res.json({
        ok: true,
        stage: "interrupted",
        phaseStatus: "superseded",
        unboundLoopIds: unbound.map((loop) => loop.id),
        ...(action.reason ? { reason: action.reason } : {}),
      });
      return;
    }

    if (action.action === "retry_development") {
      const run = store.getRun(action.runId);
      if (!run) {
        res.status(404).json({ error: "Run not found" });
        return;
      }
      const project = store.getProject(run.projectId);
      const phase = store.getPhase(run.phaseId);
      if (!project || !phase) {
        res.status(404).json({ error: "Project or phase not found" });
        return;
      }
      if (isSupersededPhase(phase.id)) {
        res.status(409).json({
          error: "Phase is superseded — it was split into narrower phases",
        });
        return;
      }

      const unmet = unmetPhaseDependencies(phase, store.listPhases(project.id));
      if (unmet.length > 0) {
        res.status(409).json({
          error: "Phase dependencies are not complete",
          unmet,
          dependsOn: phase.dependsOn ?? [],
        });
        return;
      }

      if (rejectIfDevelopInProgress(res, project.id)) return;

      const claim = developLock.tryClaim(project.id, run.id);
      if (!claim.ok) {
        const blocking = store.getRun(claim.blockingRunId);
        res.status(409).json({
          error: "development_in_progress",
          message:
            "Another develop job is already running for this project. Wait for it to finish or stop_run, then retry.",
          blockingRunId: claim.blockingRunId,
          blockingPhaseId: blocking?.phaseId,
          blockingStage: blocking?.stage,
        });
        return;
      }

      touchRunStage(run.id, "developing");
      updatePhaseStatus(phase.id, "developing");

      runInBackground(
        run.id,
        async (signal) => {
          const { orchestrator } = getRuntime(project.rootPath);
          const result = await orchestrator.startDevelopment({
            project,
            phase: store.getPhase(phase.id) ?? phase,
            run: store.getRun(run.id) ?? run,
            signal,
            listProjects: () => store.listProjects(),
          });
          const latestPhase = store.getPhase(phase.id);
          if (latestPhase) {
            latestPhase.worktreePath = result.worktreePath;
            latestPhase.worktreeBranch = result.worktreeBranch;
            latestPhase.updatedAt = new Date().toISOString();
            store.updatePhase(latestPhase);
          }
          touchRunStage(run.id, result.stage);
          updatePhaseStatus(
            phase.id,
            result.stage === "complete"
              ? "complete"
              : result.stage === "blocked"
                ? "blocked"
                : result.stage === "interrupted"
                  ? "interrupted"
                  : "developing",
          );
        },
        { developProjectId: project.id },
      );

      res.status(202).json({
        run: store.getRun(run.id),
        stage: "developing",
        accepted: true,
      });
      return;
    }

    if (action.action === "retry_verify") {
      const result = await executeRetryVerify(action.runId);
      res.status(result.status).json(result.body);
      return;
    }

    if (action.action === "retry_root_verify") {
      const result = await executeRetryRootVerify(action.runId);
      res.status(result.status).json(result.body);
      return;
    }

    if (action.action === "retry_draft") {
      const result = await executeRetryDraft(action.runId);
      res.status(result.status).json(result.body);
      return;
    }

    if (action.action === "set_phase_dependencies") {
      const phase = store.getPhase(action.phaseId);
      if (!phase) {
        res.status(404).json({ error: "Phase not found" });
        return;
      }
      const project = store.getProject(phase.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      if (isSupersededPhase(phase.id)) {
        res.status(409).json({
          error: "Phase is superseded — it was split into narrower phases",
        });
        return;
      }

      const dependsOn = [...new Set(action.dependsOn.filter(Boolean))];
      if (dependsOn.includes(phase.id)) {
        res.status(400).json({ error: "A phase cannot depend on itself" });
        return;
      }

      phase.dependsOn = dependsOn;
      phase.updatedAt = new Date().toISOString();
      store.updatePhase(phase);

      const { upsertRoadmapEntry } = await import("@slopcontrol/artifacts");
      upsertRoadmapEntry(
        project.rootPath,
        phase.id,
        phase.title ?? phase.description.slice(0, 80),
        phase.status,
        dependsOn,
      );

      res.json({
        phase,
        unmet: unmetPhaseDependencies(phase, store.listPhases(project.id)),
      });
      return;
    }

    if (action.action === "delete_run") {
      const run = store.getRun(action.runId);
      if (!run) {
        res.status(404).json({ error: "Run not found" });
        return;
      }
      abortControllers.get(action.runId)?.abort();
      activeRuns.delete(action.runId);
      store.deleteRun(action.runId);
      res.json({ ok: true });
      return;
    }

    if (action.action === "rerun_research") {
      const run = store.getRun(action.runId);
      if (!run) {
        res.status(404).json({ error: "Run not found" });
        return;
      }
      const project = store.getProject(run.projectId);
      const phase = store.getPhase(run.phaseId);
      if (!project || !phase) {
        res.status(404).json({ error: "Project or phase not found" });
        return;
      }
      if (isSupersededPhase(phase.id)) {
        res.status(409).json({
          error: "Phase is superseded — it was split into narrower phases",
        });
        return;
      }

      touchRunStage(run.id, "researching");
      updatePhaseStatus(phase.id, "draft");

      runInBackground(run.id, async () => {
        const { orchestrator } = getRuntime(project.rootPath);
        const stage = await orchestrator.startResearch({
          project,
          phase,
          run,
          description: phase.description,
          listProjects: () => store.listProjects(),
          onStage: (s) => touchRunStage(run.id, s),
          force: true,
        });
        touchRunStage(run.id, stage);
        updatePhaseStatus(phase.id, stage === "in_review" ? "in_review" : "draft");
      });

      res.status(202).json({
        run: store.getRun(run.id),
        stage: "researching",
        accepted: true,
      });
      return;
    }

    if (action.action === "list_worktrees") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      const phaseIds = store.listPhases(project.id).map((p) => p.id);
      const worktrees = listPhaseWorktrees({
        projectId: project.id,
        dataDir: defaultDataDir(),
        phaseIds,
      });
      res.json({
        projectId: project.id,
        rootPath: project.rootPath,
        worktrees,
      });
      return;
    }

    if (action.action === "merge_phase") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      try {
        const result = mergePhaseWorktree({
          projectRoot: project.rootPath,
          projectId: project.id,
          phaseId: action.phaseId,
          dataDir: defaultDataDir(),
          targetBranch: action.targetBranch,
          commitMessage: action.commitMessage,
          removeWorktree:
            action.removeWorktree === undefined ? true : action.removeWorktree,
          stashDirty: action.stashDirty,
          conflictStrategy: action.conflictStrategy,
        });
        res.status(result.ok ? 200 : 409).json({ project, ...result });
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }

    if (action.action === "get_git_status") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      try {
        const status = getProjectGitStatus(project.rootPath);
        res.json({ projectId: project.id, ...status });
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }

    if (action.action === "checkout_branch") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      try {
        const result = checkoutProjectBranch({
          projectRoot: project.rootPath,
          branch: action.branch,
          create: action.create,
          stashDirty: action.stashDirty,
        });
        res.json({
          projectId: project.id,
          rootPath: project.rootPath,
          ...result,
        });
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }

    if (action.action === "remove_worktree") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      try {
        const result = removePhaseWorktree({
          projectRoot: project.rootPath,
          projectId: project.id,
          phaseId: action.phaseId,
          dataDir: defaultDataDir(),
          deleteBranch: action.deleteBranch,
        });
        res.json({ projectId: project.id, ...result });
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }

    if (action.action === "list_conflicts") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      try {
        const conflicts = listConflicts(project.rootPath);
        res.json({
          projectId: project.id,
          rootPath: project.rootPath,
          conflicts,
          count: conflicts.length,
        });
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }

    if (action.action === "resolve_conflicts") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      try {
        const result = resolveConflicts({
          projectRoot: project.rootPath,
          strategy: action.strategy,
          phaseId: action.phaseId,
          paths: action.paths,
          continueMerge: action.continueMerge,
        });
        res.status(result.ok ? 200 : 409).json({ project, ...result });
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }

    if (action.action === "preview_change_intent") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      const { registry } = getRuntime(project.rootPath);
      const { intent, source } = await previewChangeIntentAsync(
        action.description,
        {
          projectRoot: project.rootPath,
          phaseId: action.phaseId,
          registry,
          heuristicOnly: action.heuristicOnly === true,
        },
      );
      let phaseAlign: { ok: boolean; issues: string[]; warnings?: string[] } | null = null;
      if (action.checkPhaseDoc && action.phaseId) {
        const phaseDoc = readPhaseDoc(project.rootPath, action.phaseId);
        if (phaseDoc.trim()) {
          phaseAlign = await previewIntentAlignmentAsync(phaseDoc, intent, {
            registry,
          });
        } else {
          phaseAlign = { ok: false, issues: ["PHASE.md missing or empty"], warnings: [] };
        }
      }
      res.json({
        projectId: project.id,
        engagementSymptom: isEngagementSymptom(action.description),
        intent,
        source,
        promptBlock: formatChangeIntentPromptBlock(intent),
        phaseAlign,
      });
      return;
    }

    if (action.action === "reconcile_blueprint") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      const dryRun = action.dryRun !== false;
      const result = reconcileProjectBlueprint(
        project.rootPath,
        action.phaseId,
        { dryRun },
      );
      res.json({
        projectId: project.id,
        phaseId: action.phaseId ?? null,
        ...result,
        liveDecisionsPreview: result.liveDecisions.slice(0, 4_000),
      });
      return;
    }

    if (action.action === "audit_ui_gates") {
      const project = store.getProject(action.projectId);
      if (!project) {
        res.status(404).json({ error: "Project not found" });
        return;
      }
      const description =
        action.description?.trim() ||
        (action.phaseId
          ? store.getPhase(action.phaseId)?.description ?? ""
          : "");
      const stored = action.phaseId
        ? readChangeIntent(project.rootPath, action.phaseId)
        : null;
      let preview = stored;
      let source: "llm" | "heuristic" | "stored" = stored ? "stored" : "heuristic";
      if (description) {
        const { registry } = getRuntime(project.rootPath);
        const previewed = await previewChangeIntentAsync(description, {
          projectRoot: project.rootPath,
          phaseId: action.phaseId,
          registry,
          heuristicOnly: action.heuristicOnly === true,
        });
        preview = previewed.intent;
        source = previewed.source;
      }
      if (!preview) {
        res.status(400).json({
          error:
            "Provide description and/or phaseId with existing INTENT.json",
        });
        return;
      }
      let phaseAlign: { ok: boolean; issues: string[]; warnings?: string[] } | null = null;
      if (action.phaseId) {
        const phaseDoc = readPhaseDoc(project.rootPath, action.phaseId);
        if (phaseDoc.trim()) {
          const { registry } = getRuntime(project.rootPath);
          phaseAlign = await previewIntentAlignmentAsync(phaseDoc, preview, {
            registry,
          });
        } else {
          phaseAlign = { ok: false, issues: ["PHASE.md missing or empty"], warnings: [] };
        }
      }
      const dry = reconcileProjectBlueprint(project.rootPath, action.phaseId, {
        dryRun: true,
      });
      const checks = {
        engagementDetected: description
          ? isEngagementSymptom(description)
          : false,
        uiMountLocked: preview.uiMount !== "n/a",
        hasInteractionContract: Boolean(preview.interaction),
        changeKind: preview.changeKind ?? null,
        phaseAlignOk: phaseAlign ? phaseAlign.ok : null,
        liveHasComposer: /BD-COMPOSER-FORM/i.test(dry.liveDecisions),
        liveHasInBubbleUnstruck: /^\s*-\s+BD-IN-BUBBLE-FORMS\b/m.test(
          dry.liveDecisions,
        ),
      };
      res.json({
        projectId: project.id,
        phaseId: action.phaseId ?? null,
        storedIntent: stored,
        previewIntent: preview,
        source,
        promptBlock: formatChangeIntentPromptBlock(preview),
        phaseAlign,
        reconcileDryRun: {
          report: dry.report,
          wouldChange: dry.changed,
          liveDecisionsPreview: dry.liveDecisions.slice(0, 4_000),
        },
        blueprintClipPreview: clipBlueprintForPrompt(
          // read via reconcile dry — clip from live only
          dry.liveDecisions
            ? `## Live decisions\n\n${dry.liveDecisions}\n`
            : "",
          2_000,
        ),
        checks,
        ok:
          checks.uiMountLocked &&
          checks.hasInteractionContract &&
          (phaseAlign ? phaseAlign.ok : true) &&
          !checks.liveHasInBubbleUnstruck,
      });
      return;
    }
  } catch (error) {
    log.error("runs", "action failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({
      error: error instanceof Error ? error.message : String(error),
    });
    return;
  }

  res.status(400).json({ error: "Unhandled action" });
});
}
