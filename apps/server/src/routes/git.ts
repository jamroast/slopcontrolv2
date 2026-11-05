/** HTTP routes: git */
import type { Express } from "express";
import {
  defaultDataDir,
} from "../store.js";
import {
  readPhaseDoc,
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
  log,
  unmetPhaseDependencies,
} from "@slopcontrol/types";
import {
  store,
} from "../server-context.js";


export function registerGit(app: Express): void {
app.get("/projects/:id/worktrees", (req, res) => {
  const project = store.getProject(req.params.id);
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
});

app.post("/projects/:id/phases/:phaseId/merge", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const phaseId = String(req.params.phaseId ?? "").trim();
  if (!phaseId) {
    res.status(400).json({ error: "phaseId is required" });
    return;
  }

  const targetBranch =
    typeof req.body?.targetBranch === "string"
      ? req.body.targetBranch.trim() || undefined
      : undefined;
  const commitMessage =
    typeof req.body?.commitMessage === "string"
      ? req.body.commitMessage.trim() || undefined
      : undefined;
  const removeWorktree =
    req.body?.removeWorktree === undefined
      ? true
      : Boolean(req.body.removeWorktree);
  const stashDirty =
    req.body?.stashDirty === undefined ? true : Boolean(req.body.stashDirty);
  const conflictStrategy =
    req.body?.conflictStrategy === "abort" ? "abort" : "prefer_phase";

  try {
    log.info("worktree", "merge_phase start", {
      projectId: project.id,
      phaseId,
      targetBranch,
      removeWorktree,
      stashDirty,
      conflictStrategy,
    });
    const result = mergePhaseWorktree({
      projectRoot: project.rootPath,
      projectId: project.id,
      phaseId,
      dataDir: defaultDataDir(),
      targetBranch,
      commitMessage,
      removeWorktree,
      stashDirty,
      conflictStrategy,
    });
    log.info("worktree", "merge_phase done", {
      projectId: project.id,
      phaseId,
      ok: result.ok,
      mergeCommit: result.mergeCommit,
      removedWorktree: result.removedWorktree,
      targetBranch: result.targetBranch,
    });
    res.status(result.ok ? 200 : 409).json({ project, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error("worktree", "merge_phase failed", {
      projectId: project.id,
      phaseId,
      error: message,
    });
    res.status(500).json({ error: message });
  }
});

app.get("/projects/:id/git", (req, res) => {
  const project = store.getProject(req.params.id);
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
});

app.post("/projects/:id/git/checkout", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const branch =
    typeof req.body?.branch === "string" ? req.body.branch.trim() : "";
  if (!branch) {
    res.status(400).json({ error: "branch is required" });
    return;
  }
  const create = Boolean(req.body?.create);
  const stashDirty =
    req.body?.stashDirty === undefined ? true : Boolean(req.body.stashDirty);

  try {
    log.info("git", "checkout start", {
      projectId: project.id,
      branch,
      create,
      stashDirty,
    });
    const result = checkoutProjectBranch({
      projectRoot: project.rootPath,
      branch,
      create,
      stashDirty,
    });
    log.info("git", "checkout done", {
      projectId: project.id,
      branch: result.branch,
      previousBranch: result.previousBranch,
    });
    res.json({ projectId: project.id, rootPath: project.rootPath, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error("git", "checkout failed", {
      projectId: project.id,
      branch,
      error: message,
    });
    res.status(500).json({ error: message });
  }
});

app.delete("/projects/:id/worktrees/:phaseId", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const phaseId = String(req.params.phaseId ?? "").trim();
  if (!phaseId) {
    res.status(400).json({ error: "phaseId is required" });
    return;
  }
  const deleteBranch =
    req.query.deleteBranch === "1" ||
    req.query.deleteBranch === "true" ||
    Boolean(req.body?.deleteBranch);

  try {
    log.info("worktree", "remove start", {
      projectId: project.id,
      phaseId,
      deleteBranch,
    });
    const result = removePhaseWorktree({
      projectRoot: project.rootPath,
      projectId: project.id,
      phaseId,
      dataDir: defaultDataDir(),
      deleteBranch,
    });
    log.info("worktree", "remove done", {
      projectId: project.id,
      phaseId,
      removedWorktree: result.removedWorktree,
      deletedBranch: result.deletedBranch,
    });
    res.json({ projectId: project.id, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error("worktree", "remove failed", {
      projectId: project.id,
      phaseId,
      error: message,
    });
    res.status(500).json({ error: message });
  }
});

app.get("/projects/:id/conflicts", (req, res) => {
  const project = store.getProject(req.params.id);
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
});

app.post("/projects/:id/conflicts/resolve", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const strategyRaw = req.body?.strategy;
  const strategy =
    strategyRaw === "ours" ||
    strategyRaw === "theirs" ||
    strategyRaw === "phase" ||
    strategyRaw === "auto"
      ? strategyRaw
      : "auto";
  const phaseId =
    typeof req.body?.phaseId === "string" ? req.body.phaseId.trim() : undefined;
  const paths = Array.isArray(req.body?.paths)
    ? req.body.paths.filter((p: unknown) => typeof p === "string")
    : undefined;
  const continueMerge =
    req.body?.continueMerge === undefined
      ? true
      : Boolean(req.body.continueMerge);

  try {
    log.info("worktree", "resolve_conflicts start", {
      projectId: project.id,
      strategy,
      phaseId,
      pathCount: paths?.length,
    });
    const result = resolveConflicts({
      projectRoot: project.rootPath,
      strategy,
      phaseId,
      paths,
      continueMerge,
    });
    log.info("worktree", "resolve_conflicts done", {
      projectId: project.id,
      ok: result.ok,
      resolved: result.resolved.length,
      remaining: result.remaining.length,
    });
    res.status(result.ok ? 200 : 409).json({ project, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error("worktree", "resolve_conflicts failed", {
      projectId: project.id,
      error: message,
    });
    res.status(500).json({ error: message });
  }
});

app.get("/projects/:projectId/phases/:phaseId/doc", (req, res) => {
  const project = store.getProject(req.params.projectId);
  const phase = store.getPhase(req.params.phaseId);
  if (!project || !phase || phase.projectId !== project.id) {
    res.status(404).json({ error: "Phase not found" });
    return;
  }
  res.json({
    phase,
    phaseDoc: readPhaseDoc(project.rootPath, phase.id),
  });
});

app.post("/projects/:id/phases", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }

  const description = String(req.body?.description ?? "");
  if (!description) {
    res.status(400).json({ error: "description is required" });
    return;
  }

  const dependsOn = Array.isArray(req.body?.dependsOn)
    ? (req.body.dependsOn as unknown[]).map(String).filter(Boolean)
    : String(req.body?.dependsOn ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

  const phase = store.createPhase({
    projectId: project.id,
    description,
    rootPath: project.rootPath,
    dependsOn,
  });
  const run = store.createRun({ phaseId: phase.id, projectId: project.id });
  res.status(201).json({ phase, run });
});

app.patch("/projects/:projectId/phases/:phaseId/dependencies", (req, res) => {
  const project = store.getProject(req.params.projectId);
  const phase = store.getPhase(req.params.phaseId);
  if (!project || !phase || phase.projectId !== project.id) {
    res.status(404).json({ error: "Phase not found" });
    return;
  }

  const dependsOn = Array.isArray(req.body?.dependsOn)
    ? [...new Set((req.body.dependsOn as unknown[]).map(String).filter(Boolean))]
    : [];

  if (dependsOn.includes(phase.id)) {
    res.status(400).json({ error: "A phase cannot depend on itself" });
    return;
  }

  phase.dependsOn = dependsOn;
  phase.updatedAt = new Date().toISOString();
  store.updatePhase(phase);

  void import("@slopcontrol/artifacts").then(({ upsertRoadmapEntry }) => {
    upsertRoadmapEntry(
      project.rootPath,
      phase.id,
      phase.title ?? phase.description.slice(0, 80),
      phase.status,
      dependsOn,
    );
  });

  res.json({
    phase,
    unmet: unmetPhaseDependencies(phase, store.listPhases(project.id)),
  });
});
}
