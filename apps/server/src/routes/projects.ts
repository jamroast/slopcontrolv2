/** HTTP routes: projects */
import type { Express } from "express";
import {
  auditProjectBuildProcess,
  configureProjectBuildProcess,
  getProjectBuildProcessState,
  onboardProjectBuildProcess,
  updateProjectToolchain,
  verifyProjectBuildProcess,
} from "../build-process.js";
import {
  NO_ENV_SYNC_HINT,
  runProjectEnvSync,
} from "../env-sync.js";
import {
  bindLiveTurn,
  wantsLiveStream,
  workingStubFromBound,
} from "../live-turn-http.js";
import {
  liveTurns,
} from "../live-turns.js";
import {
  compactProjectRuns,
} from "../run-compaction.js";
import {
  buildRunPayload as buildRunPayloadWithDeps,
} from "../run-payload.js";
import {
  splitPhase,
} from "../split-phase.js";
import {
  defaultDataDir,
} from "../store.js";
import {
  ASK_TIMEOUT_RECOVERY_MESSAGE,
  buildAskTaskDescription,
  ensureNpmRegistryLayout,
  isAskAgentTimeoutError,
  npmRegistryEnvValues,
  probeMastraDbFile,
  readNpmRegistryMeta,
  readProjectConfig,
  resolveProjectToolchain,
  writeAgentArtifacts,
  writeAskArtifacts,
  writeProjectConfig,
  writeProjectRegistryEnv,
} from "@slopcontrol/artifacts";
import {
  listCodingTools,
  potraceAvailability,
} from "@slopcontrol/coding-tools";
import {
  askProgressLine,
  ensureChangeIntentAsync,
  isLiveTurnInterruptedError,
} from "@slopcontrol/mastra";
import {
  ASK_SUB_RESEARCH_MAX_TOPICS,
  AskInvestigateToolSchema,
  ProjectConfigSchema,
  type Run,
  log,
} from "@slopcontrol/types";
import {
  existsSync,
  rmSync,
} from "node:fs";
import {
  join,
} from "node:path";
import {
  abortControllers,
  activeRuns,
  developLock,
  getRuntime,
  runInBackground,
  store,
  touchRunStage,
  updatePhaseStatus,
} from "../server-context.js";

export function isNpmRegistryEnvOff(): boolean {
  const v = (process.env.SLOPCONTROL_NPM_REGISTRY ?? "1").trim().toLowerCase();
  return v === "0" || v === "false" || v === "off" || v === "no";
}

export function buildRunPayload(run: Run, opts?: { includeHeavy?: boolean }) {
  return buildRunPayloadWithDeps({ store, activeRuns }, run, opts);
}

function kickoffBuildProcessOnboarding(
  projectId: string,
  opts?: { componentLibrary?: boolean },
): void {
  const project = store.getProject(projectId);
  if (!project) return;
  void (async () => {
    try {
      const { registry } = getRuntime(project.rootPath);
      const { endpoint, modelId } =
        registry.resolveEndpointForRole("classification");
      const registryMeta = readNpmRegistryMeta(defaultDataDir());
      const report = await onboardProjectBuildProcess({
        projectRoot: project.rootPath,
        endpoint,
        modelId,
        registryMeta,
        componentLibrary: opts?.componentLibrary,
      });
      log.info("project", "build-process onboarding finished", {
        projectId: project.id,
        status: report.status,
        toolchain: report.toolchainKind,
        envFiles: report.envFiles,
      });
    } catch (err) {
      log.error("project", "build-process onboarding crashed", {
        projectId: project.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
}

function normalizeOptionalId(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (trimmed === "" || /^(null|undefined|none|nan)$/i.test(trimmed)) {
    return "";
  }
  return trimmed;
}


export function registerProjects(app: Express): void {
app.get("/health", async (_req, res) => {
  const dataDir = defaultDataDir();
  const mastraPath = join(dataDir, "mastra.db");
  const mastraStorage = probeMastraDbFile(mastraPath);
  let npmRegistry: {
    enabled: boolean;
    up: boolean;
    url?: string;
    status?: string;
    packageCount?: number;
  } = { enabled: false, up: false };
  try {
    const { refreshNpmRegistryStatus, getNpmRegistryStatus } = await import(
      "../npm-registry.js"
    );
    const meta = isNpmRegistryEnvOff()
      ? null
      : await refreshNpmRegistryStatus(dataDir).catch(() => null);
    const st = getNpmRegistryStatus(dataDir);
    npmRegistry = {
      enabled: st.enabled,
      up: Boolean(meta?.status === "up" || st.up),
      url: meta?.url ?? st.meta?.url,
      status: meta?.status ?? st.meta?.status,
      packageCount: st.packages.length,
    };
  } catch {
    /* optional */
  }
  res.json({
    ok: true,
    projects: store.listProjects().length,
    activeRuns: activeRuns.size,
    dataDir,
    mastraStorage,
    npmRegistry,
    mcp: { path: "/mcp", transport: "streamable-http" },
    potrace: potraceAvailability(),
  });
});

// ===== Runs list (for dashboard) =====

app.get("/runs", (req, res) => {
  const projectId = String(req.query.projectId ?? "");
  if (!projectId) {
    res.status(400).json({
      error: "projectId query parameter is required (runs are project-scoped)",
    });
    return;
  }
  if (!store.getProject(projectId)) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const runs = store.listRuns(projectId);
  // Slim list payloads: skip heavy per-run reads (log tails, full
  // RESEARCH/PHASE docs, in_review validation). GET /runs/:id serves those.
  const payloads = runs
    .map((run) => buildRunPayload(run, { includeHeavy: false }))
    .filter(Boolean);
  res.json({ runs: payloads });
});

app.get("/projects/:id/runs", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const runs = store.listRuns(project.id);
  // Slim list payloads: skip heavy per-run reads (log tails, full
  // RESEARCH/PHASE docs, in_review validation). GET /runs/:id serves those.
  const payloads = runs
    .map((run) => buildRunPayload(run, { includeHeavy: false }))
    .filter(Boolean);
  res.json({ runs: payloads });
});

app.post("/projects/open", async (req, res) => {
  const rootPath = String(req.body?.rootPath ?? "");
  const name = String(req.body?.name ?? "").trim() || undefined;
  const intent = String(req.body?.intent ?? "").trim() || undefined;
  const forceRefresh = Boolean(req.body?.forceRefresh);
  const skipBuildOnboarding = Boolean(req.body?.skipBuildOnboarding);
  const componentLibrary =
    typeof req.body?.componentLibrary === "boolean"
      ? (req.body.componentLibrary as boolean)
      : undefined;
  if (!rootPath) {
    res.status(400).json({ error: "rootPath is required" });
    return;
  }

  try {
    const project = store.createProject({
      name: name ?? rootPath.split("/").filter(Boolean).pop() ?? "Project",
      rootPath,
    });
    const { orchestrator } = getRuntime(project.rootPath);
    const result = await orchestrator.openProject({
      project,
      forceRefresh,
      intent,
    });
    if (result.blueprintStatus !== "needs_intent") {
      const stored = store.getProject(project.id);
      if (stored) {
        stored.blueprintVersion = (stored.blueprintVersion ?? 0) + 1;
        stored.updatedAt = new Date().toISOString();
        store.updateProject(stored);
      }
    }
    if (!skipBuildOnboarding) {
      kickoffBuildProcessOnboarding(project.id, { componentLibrary });
    }
    res.json({
      project: store.getProject(project.id),
      ...result,
    });
  } catch (error) {
    log.error("open_project", "failed", {
      rootPath,
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.get("/projects", (_req, res) => {
  res.json({
    projects: store.listProjects().map((project) => {
      const config = readProjectConfig(project.rootPath);
      return {
        ...project,
        buildProcessConfigured:
          resolveProjectToolchain({
            projectRoot: project.rootPath,
            configured: config.toolchain ?? null,
          }).source !== "none",
        codingToolId: config.codingToolId ?? "pi",
        askInvestigateTool: config.askInvestigateTool ?? "auto",
      };
    }),
  });
});

/**
 * Update display fields for a project (rename). Does not move rootPath/id.
 */
app.patch("/projects/:id", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const name = String((req.body as { name?: unknown } | undefined)?.name ?? "").trim();
  if (!name) {
    res.status(400).json({ error: "name is required" });
    return;
  }
  project.name = name;
  project.updatedAt = new Date().toISOString();
  store.updateProject(project);
  log.info("project", "renamed", { projectId: project.id, name });
  res.json({ project });
});

/**
 * Update project config fields (partial merge, zod-whitelisted). Use for
 * SlopControl-driven configuration — e.g. elementLibraryPackagePath for a
 * project-owned component library — instead of hand-editing config.json.
 */
app.put("/projects/:id/config", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const patch = ProjectConfigSchema.partial().safeParse(req.body ?? {});
  if (!patch.success) {
    res.status(400).json({
      error: "Invalid config fields",
      issues: patch.error.issues,
    });
    return;
  }
  const config = readProjectConfig(project.rootPath);
  const merged = { ...config, ...patch.data };
  writeProjectConfig(project.rootPath, merged);
  log.info("project", "config updated", {
    projectId: project.id,
    keys: Object.keys(patch.data),
  });
  res.json({ projectId: project.id, config: merged });
});

/**
 * Build-process state for Hermes: resolved toolchain + recorded evidence.
 * No LLM call — reads .slopcontrol/config.json + BUILD_PROCESS.json.
 */
app.get("/projects/:id/build-process", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const registryMeta = readNpmRegistryMeta(defaultDataDir());
  res.json(
    getProjectBuildProcessState({
      projectRoot: project.rootPath,
      registryEnv: registryMeta
        ? npmRegistryEnvValues(registryMeta)
        : undefined,
    }),
  );
});

/**
 * Fire-and-forget import-time onboarding. Runs entirely in the background so
 * registration responds immediately; outcome lands in BUILD_PROCESS.json
 * (onboarding status) for the state endpoint to surface. Never throws.
 */
/** LLM audit: resolve toolchain + gaps against the capability checklist. */
app.post("/projects/:id/build-process/audit", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  try {
    const { registry } = getRuntime(project.rootPath);
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    const report = await auditProjectBuildProcess({
      projectRoot: project.rootPath,
      endpoint,
      modelId,
    });
    log.info("project", "build-process audit", {
      projectId: project.id,
      confidence: report.result.confidence,
      gaps: report.result.gaps.length,
    });
    res.json(report);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/** LLM configure: propose → guardrailed apply → persist toolchain. */
app.post("/projects/:id/build-process/configure", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  try {
    const { registry } = getRuntime(project.rootPath);
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    const runCommands =
      (req.body as { runCommands?: boolean } | undefined)?.runCommands !==
      false;
    const report = await configureProjectBuildProcess({
      projectRoot: project.rootPath,
      endpoint,
      modelId,
      runCommands,
    });
    // A configure must leave the project fully wired: inject the canonical
    // registry env (SLOPCONTROL_NPM_REGISTRY_*) into the project's env files,
    // same as import-time onboarding does.
    let envFiles: string[] = [];
    let tokenWritten = false;
    if (report.applied && !report.auditOnly) {
      const env = writeProjectRegistryEnv({
        projectRoot: project.rootPath,
        meta: ensureNpmRegistryLayout(defaultDataDir()),
      });
      envFiles = env.files;
      tokenWritten = env.tokenWritten;
    }
    log.info("project", "build-process configure", {
      projectId: project.id,
      applied: report.applied,
      auditOnly: report.auditOnly,
      changes: report.changes.filter((c) => c.applied).length,
      envFiles: envFiles.length,
    });
    res.json({ ...report, envFiles, tokenWritten });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Run the project-native env sync (envSyncCmd) at the project root. The
 * project owns merge semantics; SlopControl only orchestrates. 409 when no
 * envSyncCmd is resolved (project needs a `manage` script or a persisted
 * toolchain envSyncCmd).
 */
app.post("/projects/:id/env/sync", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  try {
    const result = await runProjectEnvSync({ projectRoot: project.rootPath });
    if ("reason" in result) {
      res.status(409).json({ error: NO_ENV_SYNC_HINT });
      return;
    }
    log.info("project", "env sync", {
      projectId: project.id,
      code: result.code,
    });
    res.status(result.ok ? 200 : 500).json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Run compaction: flatten old terminal runs into a single archive run.
 * dryRun returns the plan without writing anything.
 */
app.post("/projects/:id/runs/compact", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  try {
    const config = readProjectConfig(project.rootPath);
    const result = await compactProjectRuns({
      projectId: project.id,
      projectRoot: project.rootPath,
      store,
      activeRunIds: activeRuns,
      dryRun: req.body?.dryRun === true,
      config: config.runCompaction ?? {},
    });
    if (result.status === 409) {
      res.status(409).json({ error: result.error });
      return;
    }
    if (result.body.compacted === true) {
      log.info("runs", "compacted", {
        projectId: project.id,
        archiveRunId: result.body.archiveRunId,
        merged: (result.body.mergedRunIds as string[]).length,
      });
    }
    res.json(result.body);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

app.put("/projects/:id/build-process/toolchain", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  try {
    const body = (req.body ?? {}) as {
      toolchain?: unknown;
      componentLibrary?: boolean;
    };
    const toolchain = body.toolchain ?? req.body;
    const out = updateProjectToolchain({
      projectRoot: project.rootPath,
      toolchain,
      componentLibrary:
        typeof body.componentLibrary === "boolean"
          ? body.componentLibrary
          : undefined,
    });
    log.info("project", "build-process toolchain manual override", {
      projectId: project.id,
      kind: out.toolchain.kind,
    });
    res.json(out);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Post-onboarding smoke check: frozen install + build with the canonical
 * registry env. Opt-in (Hermes) — installs are too slow for import time.
 */
app.post("/projects/:id/build-process/verify", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  try {
    const registryMeta = readNpmRegistryMeta(defaultDataDir());
    const report = await verifyProjectBuildProcess({
      projectRoot: project.rootPath,
      registryMeta,
    });
    log.info("project", "build-process verify", {
      projectId: project.id,
      ok: report.ok,
      steps: report.steps.map((s) => `${s.step}:${s.code}`).join(","),
    });
    res.json(report);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/** Hermes/operator override of the per-project coding agent (opencode|pi). */
app.put("/projects/:id/coding-tool", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const body = (req.body ?? {}) as { toolId?: unknown };
  const toolId = typeof body.toolId === "string" ? body.toolId.trim() : "";
  if (!toolId) {
    res.status(400).json({ error: "toolId is required" });
    return;
  }
  const known = listCodingTools().map((t) => t.id);
  if (!known.includes(toolId)) {
    res.status(400).json({
      error: `Unknown coding tool "${toolId}". Registered: ${known.join(", ")}`,
    });
    return;
  }
  const config = readProjectConfig(project.rootPath);
  config.codingToolId = toolId;
  writeProjectConfig(project.rootPath, config);
  log.info("project", "coding tool switched", {
    projectId: project.id,
    codingToolId: toolId,
  });
  res.json({ projectId: project.id, codingToolId: toolId, knownTools: known });
});

/** Per-project Ask investigation walker (auto|mastra|pi). */
app.put("/projects/:id/ask-investigate-tool", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const parsed = AskInvestigateToolSchema.safeParse(
    typeof req.body?.tool === "string"
      ? req.body.tool.trim()
      : req.body?.askInvestigateTool,
  );
  if (!parsed.success) {
    res.status(400).json({
      error: "tool must be one of: auto, mastra, pi",
    });
    return;
  }
  const config = readProjectConfig(project.rootPath);
  config.askInvestigateTool = parsed.data;
  writeProjectConfig(project.rootPath, config);
  log.info("project", "ask investigate tool switched", {
    projectId: project.id,
    askInvestigateTool: parsed.data,
  });
  res.json({
    projectId: project.id,
    askInvestigateTool: parsed.data,
  });
});

/**
 * Consume side of the registry cycle: update THIS project to a published
 * library version via its own toolchain (pnpm add …) and commit the bump.
 * For projects imported before publish-time propagation existed.
 */
app.post("/projects/:id/design-library/consume", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const body = (req.body ?? {}) as {
    packageName?: string;
    version?: string;
    commitBump?: boolean;
    allowNew?: boolean;
  };
  if (!body.packageName) {
    res.status(400).json({ error: "packageName is required" });
    return;
  }
  try {
    const { consumeLibraryFromRegistry } = await import("../npm-registry.js");
    const report = await consumeLibraryFromRegistry({
      dataDir: defaultDataDir(),
      projectRoot: project.rootPath,
      packageName: body.packageName,
      version: body.version,
      commitBump: body.commitBump,
      allowNew: body.allowNew === true,
    });
    log.info("project", "design library consume", {
      projectId: project.id,
      name: report.packageName,
      version: report.version,
      ok: report.ok,
    });
    res.json(report);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Delete/unregister a project from SlopControl.
 * Query: purgeArtifacts=true removes only <root>/.slopcontrol (never the whole tree).
 * Query/body rootPath resolves the project when :id is omitted (DELETE /projects?rootPath=…).
 */
app.delete(["/projects", "/projects/:id"], (req, res) => {
  const idParam = String(req.params.id ?? "").trim();
  const rootPath = String(
    req.query.rootPath ?? (req.body as { rootPath?: string } | undefined)?.rootPath ?? "",
  ).trim();
  const purgeRaw =
    req.query.purgeArtifacts ??
    (req.body as { purgeArtifacts?: boolean | string } | undefined)?.purgeArtifacts;
  const purgeArtifacts =
    purgeRaw === true ||
    String(purgeRaw ?? "")
      .toLowerCase() === "true";

  let project = idParam ? store.getProject(idParam) : undefined;
  if (!project && rootPath) {
    project = store.findProjectByRootPath(rootPath);
  }
  if (!project) {
    res.status(404).json({
      error: "Project not found (provide :id or rootPath)",
    });
    return;
  }

  for (const run of store.listRuns(project.id)) {
    abortControllers.get(run.id)?.abort();
    activeRuns.delete(run.id);
    abortControllers.delete(run.id);
  }
  developLock.clearProject(project.id);

  const result = store.deleteProject(project.id);

  const worktreeRoot = join(defaultDataDir(), "worktrees", project.id);
  let worktreesRemoved = false;
  if (existsSync(worktreeRoot)) {
    try {
      rmSync(worktreeRoot, { recursive: true, force: true });
      worktreesRemoved = true;
    } catch (error) {
      log.warn("delete_project", "worktree cleanup failed", {
        projectId: project.id,
        worktreeRoot,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  let artifactsPurged = false;
  if (purgeArtifacts) {
    const artifactsDir = join(project.rootPath, ".slopcontrol");
    if (existsSync(artifactsDir)) {
      try {
        rmSync(artifactsDir, { recursive: true, force: true });
        artifactsPurged = true;
      } catch (error) {
        log.warn("delete_project", "artifact purge failed", {
          projectId: project.id,
          artifactsDir,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  log.info("delete_project", "deleted", {
    projectId: project.id,
    name: project.name,
    rootPath: project.rootPath,
    phasesRemoved: result.phasesRemoved,
    runsRemoved: result.runsRemoved,
    worktreesRemoved,
    artifactsPurged,
  });

  res.json({
    deleted: true,
    project: result.project,
    phasesRemoved: result.phasesRemoved,
    runsRemoved: result.runsRemoved,
    worktreesRemoved,
    artifactsPurged,
  });
});

app.post("/projects/reinit", async (req, res) => {
  const projectId = String(req.body?.projectId ?? "").trim();
  const rootPath = String(req.body?.rootPath ?? "").trim();
  const notes = String(req.body?.notes ?? "").trim() || undefined;

  try {
    let project = projectId ? store.getProject(projectId) : undefined;
    if (!project && rootPath) {
      project = store.findProjectByRootPath(rootPath);
      if (!project) {
        project = store.createProject({
          name: rootPath.split("/").filter(Boolean).pop() ?? "Project",
          rootPath,
        });
      }
    }
    if (!project) {
      res.status(400).json({
        error: "projectId or rootPath is required",
      });
      return;
    }

    // Abort any active runs for this project
    for (const run of store.listRuns(project.id)) {
      abortControllers.get(run.id)?.abort();
      activeRuns.delete(run.id);
    }
    developLock.clearProject(project.id);

    const cleared = store.clearProjectWork(project.id);
    const { orchestrator } = getRuntime(project.rootPath);
    const result = await orchestrator.reinitProject({ project, notes });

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
  } catch (error) {
    log.error("reinit_project", "failed", {
      projectId,
      rootPath,
      error: error instanceof Error ? error.message : String(error),
    });
    res.status(500).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.post("/projects", (req, res) => {
  const name = String(req.body?.name ?? "Untitled Project");
  const rootPath = String(req.body?.rootPath ?? "");
  const skipBuildOnboarding = Boolean(req.body?.skipBuildOnboarding);
  const componentLibrary =
    typeof req.body?.componentLibrary === "boolean"
      ? (req.body.componentLibrary as boolean)
      : undefined;
  if (!rootPath) {
    res.status(400).json({ error: "rootPath is required" });
    return;
  }
  const project = store.createProject({ name, rootPath });
  if (!skipBuildOnboarding) {
    kickoffBuildProcessOnboarding(project.id, { componentLibrary });
  }
  res.status(201).json({ project });
});

app.get("/projects/:id/phases", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  res.json({ phases: store.listPhases(project.id) });
});

app.post("/projects/:id/phases/:phaseId/split", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const parts = req.body?.parts;
  if (!Array.isArray(parts) || parts.length < 2) {
    res.status(400).json({
      error: "parts must be an array of at least 2 { title?, description }",
    });
    return;
  }
  try {
    const result = splitPhase({
      store,
      project,
      phaseId: req.params.phaseId,
      parts,
      interruptRun: (runId) => {
        abortControllers.get(runId)?.abort();
        activeRuns.delete(runId);
      },
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = /not found/i.test(message) ? 404 : 400;
    res.status(status).json({ error: message });
  }
});

app.get("/projects/:id/asks", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const asks = store.listAsks(project.id).map((ask) => ({
    id: ask.id,
    title: ask.title,
    status: ask.status,
    updatedAt: ask.updatedAt,
    createdAt: ask.createdAt,
    messageCount: ask.messages.length,
    promotedPhaseId: ask.promotedPhaseId,
  }));
  res.json({ projectId: project.id, asks });
});

app.get("/projects/:id/asks/:askId", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const ask = store.getAsk(req.params.askId);
  if (!ask || ask.projectId !== project.id) {
    res.status(404).json({ error: "Ask not found" });
    return;
  }
  res.json({ ask });
});

app.post("/projects/:id/asks", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const message = String(req.body?.message ?? "").trim();
  if (!message) {
    res.status(400).json({ error: "message is required" });
    return;
  }
  const title =
    typeof req.body?.title === "string" ? req.body.title.trim() : undefined;
  let askId =
    typeof req.body?.askId === "string" ? req.body.askId.trim() : "";
  const forceNew =
    req.body?.newAsk === true ||
    req.body?.forceNew === true ||
    req.body?.newAsk === "true" ||
    req.body?.forceNew === "true";
  const stream = wantsLiveStream(req);
  const investigateParsed = AskInvestigateToolSchema.safeParse(
    req.body?.investigateTool,
  );
  const investigateTool = investigateParsed.success
    ? investigateParsed.data
    : undefined;

  const now = new Date().toISOString();
  const userMsg = { role: "user" as const, content: message, at: now };

  let ask = askId ? store.getAsk(askId) : undefined;
  if (askId && (!ask || ask.projectId !== project.id)) {
    res.status(404).json({ error: "Ask not found" });
    return;
  }
  // Sticky resume: omit askId → continue latest open ask (unless newAsk)
  if (!ask && !forceNew) {
    ask = store.latestOpenAsk(project.id);
    if (ask) askId = ask.id;
  }
  if (ask && ask.status === "promoted") {
    res.status(409).json({
      error:
        "Ask already promoted; call fork_ask to continue chatting, or pass newAsk=true for a fresh session",
      promotedPhaseId: ask.promotedPhaseId,
      askId: ask.id,
      hint: "fork_ask",
    });
    return;
  }
  if (ask && ask.status === "archived") {
    res.status(409).json({
      error:
        "Ask is archived; call fork_ask to continue from its transcript, or pass newAsk=true",
      askId: ask.id,
      hint: "fork_ask",
    });
    return;
  }

  if (!ask) {
    ask = store.createAsk({
      projectId: project.id,
      title: title || message,
      firstMessage: userMsg,
    });
    askId = ask.id;
  } else {
    if (title && !ask.title) {
      ask.title = title;
      store.updateAsk(ask);
    }
    ask = store.appendAskMessage(ask.id, userMsg) ?? ask;
  }

  const history = ask.messages
    .slice(0, -1)
    .map((m) => ({ role: m.role, content: m.content }));

  const bound = bindLiveTurn({
    kind: "ask",
    projectId: project.id,
    sessionId: ask.id,
    res,
    stream,
  });
  let workingStubStarted = false;

  try {
    const { orchestrator } = getRuntime(project.rootPath);
    const { reply } = await orchestrator.askTurn({
      project,
      askId: ask.id,
      message,
      history,
      listProjects: () => store.listProjects(),
      dataDir: defaultDataDir(),
      abortSignal: bound.signal,
      ...(investigateTool ? { investigateTool } : {}),
      onProgress: (event) => {
        bound.onProgress(event);
        const line = askProgressLine(event);
        if (!line) return;
        const stub = workingStubFromBound(bound);
        if (!workingStubStarted) {
          ask = store.appendAskMessage(ask!.id, {
            role: "assistant",
            content: stub,
            at: new Date().toISOString(),
          }) ?? ask;
          workingStubStarted = true;
        } else {
          ask =
            store.replaceLastAssistantAskMessage(ask!.id, stub) ?? ask;
        }
        writeAskArtifacts(project.rootPath, ask!);
      },
    });
    const assistantAt = new Date().toISOString();
    if (workingStubStarted) {
      ask =
        store.replaceLastAssistantAskMessage(ask.id, reply, assistantAt) ??
        ask;
    } else {
      ask =
        store.appendAskMessage(ask.id, {
          role: "assistant",
          content: reply,
          at: assistantAt,
        }) ?? ask;
    }
    writeAskArtifacts(project.rootPath, ask);
    if (stream) {
      bound.completeDone({ reply, askId: ask.id, ask });
      return;
    }
    liveTurns.complete(bound.turnId, "done");
    res.json({ ask, reply, askId: ask.id, turnId: bound.turnId });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    log.error("ask", "ask turn failed", {
      projectId: project.id,
      askId: ask.id,
      error: errMsg,
    });

    if (isLiveTurnInterruptedError(error)) {
      const partial =
        (error as { partialReply?: string }).partialReply?.trim() ||
        workingStubFromBound(bound) ||
        "Interrupted.";
      const recovery = `${partial}\n\n---\nAsk interrupted (${liveTurns.get(bound.turnId)?.interruptReason ?? "operator_stop"}). Call ask again or narrow the question.`;
      const assistantAt = new Date().toISOString();
      if (workingStubStarted) {
        ask =
          store.replaceLastAssistantAskMessage(
            ask.id,
            recovery,
            assistantAt,
          ) ?? ask;
      } else {
        ask =
          store.appendAskMessage(ask.id, {
            role: "assistant",
            content: recovery,
            at: assistantAt,
          }) ?? ask;
      }
      writeAskArtifacts(project.rootPath, ask);
      if (stream) {
        bound.completeInterrupted(recovery, { askId: ask.id, ask });
        return;
      }
      liveTurns.complete(bound.turnId, "interrupted", {
        partialReply: recovery,
      });
      res.status(499).json({
        error: errMsg,
        code: "interrupted",
        reply: recovery,
        ask,
        askId: ask.id,
        turnId: bound.turnId,
      });
      return;
    }

    if (isAskAgentTimeoutError(error)) {
      const partial = workingStubFromBound(bound);
      const recovery = partial
        ? `${partial}\n\n---\n${ASK_TIMEOUT_RECOVERY_MESSAGE}`
        : ASK_TIMEOUT_RECOVERY_MESSAGE;
      const assistantAt = new Date().toISOString();
      if (workingStubStarted) {
        ask =
          store.replaceLastAssistantAskMessage(
            ask.id,
            recovery,
            assistantAt,
          ) ?? ask;
      } else {
        ask =
          store.appendAskMessage(ask.id, {
            role: "assistant",
            content: recovery,
            at: assistantAt,
          }) ?? ask;
      }
      writeAskArtifacts(project.rootPath, ask);
      if (stream) {
        bound.completeFailed(errMsg, {
          code: "ask_timeout",
          reply: recovery,
          askId: ask.id,
          ask,
          hint: "retry_ask_or_narrow",
        });
        return;
      }
      liveTurns.complete(bound.turnId, "failed", { reason: errMsg });
      res.status(504).json({
        error: errMsg,
        code: "ask_timeout",
        reply: recovery,
        hint: "retry_ask_or_narrow",
        ask,
        askId: ask.id,
      });
      return;
    }
    writeAskArtifacts(project.rootPath, ask);
    if (stream) {
      bound.completeFailed(errMsg, { askId: ask.id, ask });
      return;
    }
    liveTurns.complete(bound.turnId, "failed", { reason: errMsg });
    res.status(500).json({ error: errMsg, ask, askId: ask.id });
  }
});

app.post("/projects/:id/asks/:askId/stop", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const ask = store.getAsk(req.params.askId);
  if (!ask || ask.projectId !== project.id) {
    res.status(404).json({ error: "Ask not found" });
    return;
  }
  const stopped = liveTurns.stop("ask", ask.id, "operator_stop");
  if (!stopped) {
    res.status(409).json({
      error: "No active ask turn to stop",
      askId: ask.id,
    });
    return;
  }
  res.json({
    ok: true,
    code: "interrupted",
    askId: ask.id,
    turnId: stopped.turnId,
    reason: stopped.interruptReason,
  });
});

app.post("/projects/:id/asks/:askId/fork", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const source = store.getAsk(req.params.askId);
  if (!source || source.projectId !== project.id) {
    res.status(404).json({ error: "Ask not found" });
    return;
  }
  const title =
    typeof req.body?.title === "string" ? req.body.title.trim() : undefined;
  const forked = store.forkAsk(source.id, { title });
  if (!forked) {
    res.status(500).json({ error: "Failed to fork ask" });
    return;
  }
  writeAskArtifacts(project.rootPath, forked);
  res.status(201).json({ ask: forked, askId: forked.id, forkedFrom: source.id });
});

app.post("/projects/:id/asks/:askId/promote", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const ask = store.getAsk(req.params.askId);
  if (!ask || ask.projectId !== project.id) {
    res.status(404).json({ error: "Ask not found" });
    return;
  }
  if (ask.status === "promoted" && ask.promotedPhaseId) {
    const existing = store.getPhase(ask.promotedPhaseId);
    res.status(409).json({
      error: "Ask already promoted",
      ask,
      phase: existing,
    });
    return;
  }
  if (ask.messages.length === 0) {
    res.status(400).json({ error: "Ask has no messages to promote" });
    return;
  }

  const descriptionOverride =
    typeof req.body?.description === "string"
      ? req.body.description.trim()
      : undefined;
  const dependsOn = Array.isArray(req.body?.dependsOn)
    ? req.body.dependsOn.map(String).filter(Boolean)
    : undefined;

  const description = buildAskTaskDescription(ask, {
    descriptionOverride,
  });

  const phase = store.createPhase({
    projectId: project.id,
    description,
    rootPath: project.rootPath,
    dependsOn,
  });
  const run = store.createRun({ phaseId: phase.id, projectId: project.id });
  touchRunStage(run.id, "researching");
  updatePhaseStatus(phase.id, "draft");
  store.markAskPromoted(ask.id, phase.id);
  const promoted = store.getAsk(ask.id) ?? ask;
  writeAskArtifacts(project.rootPath, promoted);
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
    updatePhaseStatus(
      phase.id,
      stage === "in_review"
        ? "in_review"
        : "draft",
    );
  });

  res.status(202).json({
    ask: store.getAsk(ask.id),
    phase: store.getPhase(phase.id),
    run: store.getRun(run.id),
    stage: "researching",
    accepted: true,
  });
});

app.post("/projects/:id/asks/:askId/sub-research", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const ask = store.getAsk(req.params.askId);
  if (!ask || ask.projectId !== project.id) {
    res.status(404).json({ error: "Ask not found" });
    return;
  }
  if (ask.status === "promoted") {
    res.status(409).json({
      error:
        "Ask already promoted; call fork_ask to continue chatting, then ask_sub_research on the forked session",
      promotedPhaseId: ask.promotedPhaseId,
      askId: ask.id,
      hint: "fork_ask",
    });
    return;
  }

  const rawTopics = Array.isArray(req.body?.topics) ? req.body.topics : [];
  const topics = rawTopics.map((t: unknown) => String(t ?? "").trim()).filter(Boolean);
  if (topics.length === 0) {
    res.status(400).json({
      error: `topics must be a non-empty string array (max ${ASK_SUB_RESEARCH_MAX_TOPICS})`,
    });
    return;
  }
  if (topics.length > ASK_SUB_RESEARCH_MAX_TOPICS) {
    res.status(400).json({
      error: `At most ${ASK_SUB_RESEARCH_MAX_TOPICS} sub-research topics allowed per request`,
    });
    return;
  }

  const userMsg = {
    role: "user" as const,
    content: `Sub-research topics:\n${topics.map((t: string, i: number) => `${i + 1}. ${t}`).join("\n")}`,
    at: new Date().toISOString(),
    meta: { kind: "sub_research" as const },
  };
  let updated = store.appendAskMessage(ask.id, userMsg) ?? ask;

  try {
    const { orchestrator } = getRuntime(project.rootPath);
    const history = updated.messages
      .slice(0, -1)
      .map((m) => ({ role: m.role, content: m.content }));
    const { findings } = await orchestrator.askSubResearch({
      project,
      askId: ask.id,
      topics,
      history,
    });

    for (const finding of findings) {
      updated =
        store.appendAskMessage(ask.id, {
          role: "assistant",
          content: finding.content,
          at: new Date().toISOString(),
          meta: { kind: "sub_research", topic: finding.topic },
        }) ?? updated;
    }

    writeAskArtifacts(project.rootPath, updated);
    res.json({ ask: updated, findings });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    log.error("ask", "sub-research failed", {
      projectId: project.id,
      askId: ask.id,
      error: errMsg,
    });
    res.status(500).json({ error: errMsg, ask: store.getAsk(ask.id) });
  }
});

// ===== Agent chat (inspect/verify with run_command; not develop) =====

/** Normalize an optional id from a request body / MCP arg: a literal
 * "null"/"undefined"/"None" string means "not provided", not a real id. */
app.get("/projects/:id/agents", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const agents = store.listAgents(project.id).map((a) => ({
    id: a.id,
    title: a.title,
    status: a.status,
    messageCount: a.messages.length,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  }));
  res.json({ projectId: project.id, agents });
});

app.get("/projects/:id/agents/:agentId", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const agent = store.getAgent(req.params.agentId);
  if (!agent || agent.projectId !== project.id) {
    res.status(404).json({ error: "Agent session not found" });
    return;
  }
  res.json({ agent });
});

app.post("/projects/:id/agents", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const message =
    typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!message) {
    res.status(400).json({ error: "message is required" });
    return;
  }
  const title =
    typeof req.body?.title === "string" ? req.body.title.trim() : undefined;
  const agentId = normalizeOptionalId(req.body?.agentId);
  const stream = wantsLiveStream(req);

  const now = new Date().toISOString();
  const userMsg = { role: "user" as const, content: message, at: now };

  let agent = agentId ? store.getAgent(agentId) : undefined;
  if (agentId && (!agent || agent.projectId !== project.id)) {
    res.status(404).json({ error: "Agent session not found" });
    return;
  }
  if (agent && agent.status === "archived") {
    res.status(409).json({ error: "Agent session is archived; start a new one" });
    return;
  }

  if (!agent) {
    agent = store.createAgent({
      projectId: project.id,
      title: title || message.slice(0, 80),
      firstMessage: userMsg,
    });
  } else {
    if (title && !agent.title) {
      agent.title = title;
      store.updateAgent(agent);
    }
    agent = store.appendAgentMessage(agent.id, userMsg) ?? agent;
  }

  const history = agent.messages
    .slice(0, -1)
    .map((m) => ({ role: m.role, content: m.content }));

  const bound = bindLiveTurn({
    kind: "agent",
    projectId: project.id,
    sessionId: agent.id,
    res,
    stream,
  });
  let workingStubStarted = false;

  try {
    const { orchestrator } = getRuntime(project.rootPath);
    const { reply } = await orchestrator.agentTurn({
      project,
      agentId: agent.id,
      message,
      history,
      listProjects: () => store.listProjects(),
      dataDir: defaultDataDir(),
      abortSignal: bound.signal,
      onProgress: (event) => {
        bound.onProgress(event);
        const line = askProgressLine(event);
        if (!line) return;
        const stub = workingStubFromBound(bound);
        if (!workingStubStarted) {
          agent = store.appendAgentMessage(agent!.id, {
            role: "assistant",
            content: stub,
            at: new Date().toISOString(),
          }) ?? agent;
          workingStubStarted = true;
        } else {
          const a = store.getAgent(agent!.id);
          if (a && a.messages[a.messages.length - 1]?.role === "assistant") {
            a.messages = [
              ...a.messages.slice(0, -1),
              {
                role: "assistant",
                content: stub,
                at: new Date().toISOString(),
              },
            ];
            store.updateAgent(a);
            agent = a;
          }
        }
        writeAgentArtifacts(project.rootPath, agent!);
      },
    });
    const assistantAt = new Date().toISOString();
    if (workingStubStarted) {
      const a = store.getAgent(agent.id);
      if (a && a.messages[a.messages.length - 1]?.role === "assistant") {
        a.messages = [
          ...a.messages.slice(0, -1),
          { role: "assistant", content: reply, at: assistantAt },
        ];
        store.updateAgent(a);
        agent = a;
      }
    } else {
      agent =
        store.appendAgentMessage(agent.id, {
          role: "assistant",
          content: reply,
          at: assistantAt,
        }) ?? agent;
    }
    writeAgentArtifacts(project.rootPath, agent);
    if (stream) {
      bound.completeDone({ reply, agentId: agent.id, agent });
      return;
    }
    liveTurns.complete(bound.turnId, "done");
    res.json({ agent, reply, turnId: bound.turnId });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    log.error("agent", "agent turn failed", {
      projectId: project.id,
      agentId: agent.id,
      error: errMsg,
    });
    if (isLiveTurnInterruptedError(error)) {
      const partial =
        (error as { partialReply?: string }).partialReply?.trim() ||
        workingStubFromBound(bound) ||
        "Interrupted.";
      const reason =
        liveTurns.get(bound.turnId)?.interruptReason ?? "operator_stop";
      const recovery = `${partial}\n\n---\nAgent turn interrupted (${reason}). Call agent again or use stop_session next time to redirect sooner.`;
      if (workingStubStarted) {
        const a = store.getAgent(agent.id);
        if (a && a.messages[a.messages.length - 1]?.role === "assistant") {
          a.messages = [
            ...a.messages.slice(0, -1),
            {
              role: "assistant",
              content: recovery,
              at: new Date().toISOString(),
            },
          ];
          store.updateAgent(a);
          agent = a;
        }
      } else {
        agent =
          store.appendAgentMessage(agent.id, {
            role: "assistant",
            content: recovery,
            at: new Date().toISOString(),
          }) ?? agent;
      }
      writeAgentArtifacts(project.rootPath, agent);
      if (stream) {
        bound.completeInterrupted(recovery, { agentId: agent.id, agent });
        return;
      }
      liveTurns.complete(bound.turnId, "interrupted", {
        partialReply: recovery,
      });
      res.status(499).json({
        error: errMsg,
        code: "interrupted",
        reply: recovery,
        agent,
      });
      return;
    }
    if (stream) {
      bound.completeFailed(errMsg, { agent });
      return;
    }
    liveTurns.complete(bound.turnId, "failed", { reason: errMsg });
    res.status(500).json({ error: errMsg, agent });
  }
});

app.post("/projects/:id/agents/:agentId/stop", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const agent = store.getAgent(req.params.agentId);
  if (!agent || agent.projectId !== project.id) {
    res.status(404).json({ error: "Agent session not found" });
    return;
  }
  const stopped = liveTurns.stop("agent", agent.id, "operator_stop");
  if (!stopped) {
    res.status(409).json({
      error: "No active agent turn to stop",
      agentId: agent.id,
    });
    return;
  }
  res.json({
    ok: true,
    code: "interrupted",
    agentId: agent.id,
    turnId: stopped.turnId,
  });
});
}
