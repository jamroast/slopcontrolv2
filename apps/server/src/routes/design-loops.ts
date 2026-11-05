/** HTTP routes: design-loops */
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
  materializeMarketingLandingPhases,
} from "../marketing-loop-routes.js";
import {
  defaultDataDir,
} from "../store.js";
import {
  type DependencyIntent,
  DesignScopeSchema,
  abandonDesignLoop,
  acceptDesignLoop,
  allocateNextDesignLoopVersion,
  appendDesignLoopTranscript,
  appendRunLog,
  applyAcceptanceFeatureTicks,
  assertActiveDesignLoopBase,
  bindAcceptedDesignLoopToPhase,
  buildCrossProjectCatalog,
  buildDesignLoopConceptCatalog,
  buildDesignLoopVersionTree,
  buildLiveSiteInventory,
  checkThemeContractInProject,
  conceptualModelFromLoop,
  createDesignLoopMeta,
  defaultProductScope,
  designLoopVersionExists,
  ensureNpmRegistryLayout,
  ensureProjectNpmrc,
  extractAndPublishDesignElementFromLoop,
  extractDesignElementFromMock,
  extractMockCustomProperties,
  formatDesignElementsPromptBlock,
  formatSharedDesignPromptBlock,
  getDesignLoopSelections,
  getDesignLoopVersionNode,
  importDesignElementIntoLoop,
  importDesignShareIntoLoop,
  invalidateDesignLoopVersion,
  jamPackageNameForElement,
  listDesignLoopAssets,
  listDesignLoops,
  listExtractableDesignElementsFromLoop,
  listNpmRegistryPackages,
  listProjectElements,
  listRegistryElements,
  npmRegistryPackageFreshness,
  packHasThemeModes,
  phaseDescriptionFromDesignAccept,
  pinDesignLoopSelection,
  prepareDesignElementNpmPackage,
  projectElementsRoot,
  publishDesignElement,
  readDesignLoopAcceptance,
  readDesignLoopElements,
  readDesignLoopMeta,
  readDesignLoopMockHtml,
  readDesignLoopNotes,
  readDesignLoopPack,
  readDesignLoopRequest,
  readDesignLoopSelections,
  readDesignLoopTranscript,
  readDesignLoopVersionMeta,
  readDesignPackComponentStyles,
  readLiveSiteInventory,
  readLoopChatMessages,
  readNpmRegistryMeta,
  readProjectConfig,
  readShareableDesign,
  recordDesignElementNpmPublish,
  refreshDesignLoopConcepts,
  registryElementsRoot,
  removeDesignElement,
  removeElementFromProjectLibraryPackage,
  reopenDesignLoopForIterate,
  replaceDesignLoopSelections,
  resolveDependencyRecommendation,
  resolveDesignElement,
  resolveDesignImplementInScope,
  resolveDesignLoopAssetFile,
  resolveDesignLoopTip,
  resolveDesignShareSource,
  resyncElementToProjectLibraryPackage,
  rewriteDesignLoopAssetUrls,
  seedDesignLoopAcceptanceFromHtml,
  setDesignLoopLastError,
  summarizeLiveSiteInventory,
  unpinDesignLoopSelection,
  writeDesignLoopAcceptance,
  writeDesignLoopMeta,
  writeDesignLoopVersion,
  writeLiveSiteInventory,
  writePhaseStatus,
} from "@slopcontrol/artifacts";
import {
  contentTypeForFormat,
  extensionAgrees,
  generateDesignImage,
  importDesignImageById,
  resolveServableDesignAsset,
  reviewDesignLoopLook,
  searchDesignImages,
  sniffImageFormat,
  vectorizeDesignAsset,
  vectorizeErrorCode,
} from "@slopcontrol/coding-tools";
import {
  classifyDependencyIntentViaLlm,
} from "@slopcontrol/llm";
import {
  isLiveTurnInterruptedError,
} from "@slopcontrol/mastra";
import {
  log,
} from "@slopcontrol/types";
import express from "express";
import {
  existsSync,
  readFileSync,
} from "node:fs";
import {
  basename,
  join,
} from "node:path";
import {
  abortControllers,
  activeRuns,
  getRuntime,
  resolveDesignLoopForRelaunchResearch,
  startFreshDesignResearchFromLoop,
  store,
  touchRunStage,
  updatePhaseStatus,
} from "../server-context.js";
import {
  isNpmRegistryEnvOff,
} from "./projects.js";

function sendDesignAssetFile(
  res: express.Response,
  path: string,
): void {
  try {
    const buf = readFileSync(path);
    const sniffed = sniffImageFormat(buf);
    if (sniffed !== "unknown" && !extensionAgrees(path, sniffed)) {
      const type = contentTypeForFormat(sniffed);
      log.warn(
        "design-asset",
        "bytes disagree with extension; serving sniffed type",
        { path, sniffed },
      );
      if (type) res.type(type);
    }
  } catch {
    /* sendFile still attempts the path */
  }
  res.sendFile(path);
}


export function registerDesignLoops(app: Express): void {
app.get("/projects/:id/design-loops", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const loops = listDesignLoops(project.rootPath);
  res.json({ projectId: project.id, loops });
});

app.get("/projects/:id/design-loops/:loopId", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  // Open loops (incl. reopened after implement) should show latest work by default.
  // Accepted/implemented loops default to the frozen acceptedVersion.
  const version =
    typeof req.query.version === "string" && req.query.version.trim()
      ? Number(req.query.version)
      : meta.status === "open"
        ? meta.currentVersion
        : meta.acceptedVersion ?? meta.currentVersion;
  const includeHtml = req.query.includeHtml !== "false";
  const html =
    includeHtml && Number.isFinite(version) && version > 0
      ? readDesignLoopMockHtml(project.rootPath, meta.id, version)
      : null;
  const notes =
    Number.isFinite(version) && version > 0
      ? readDesignLoopNotes(project.rootPath, meta.id, version)
      : null;
  const versionMeta =
    Number.isFinite(version) && version > 0
      ? readDesignLoopVersionMeta(project.rootPath, meta.id, version)
      : null;
  const transcript = readDesignLoopTranscript(project.rootPath, meta.id);
  const messages = readLoopChatMessages(project.rootPath, "design", meta.id);
  let acceptance = readDesignLoopAcceptance(project.rootPath, meta.id);
  // Seed checklist for loops created before ACCEPTANCE.json existed
  if (!acceptance && html?.trim() && Number.isFinite(version) && version > 0) {
    acceptance = seedDesignLoopAcceptanceFromHtml({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version: version as number,
      html,
    });
  }
  const assets = listDesignLoopAssets(project.rootPath, project.id, meta.id);
  const designPack = readDesignLoopPack(project.rootPath, meta.id);
  let concepts = buildDesignLoopConceptCatalog({
    projectRoot: project.rootPath,
    loopId: meta.id,
    version: Number.isFinite(version) ? (version as number) : undefined,
    html,
  });
  try {
    concepts = refreshDesignLoopConcepts({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version: Number.isFinite(version) ? (version as number) : undefined,
    });
  } catch {
    /* best-effort */
  }
  const selections = getDesignLoopSelections(meta);
  const versionsSummary = buildDesignLoopVersionTree(project.rootPath, meta.id);
  const htmlForApi =
    html != null
      ? rewriteDesignLoopAssetUrls(html, {
          projectId: project.id,
          loopId: meta.id,
        })
      : null;
  let siteInventory = readLiveSiteInventory(project.rootPath, meta.id);
  if (!siteInventory) {
    try {
      siteInventory = writeLiveSiteInventory(project.rootPath, meta.id);
    } catch {
      siteInventory = buildLiveSiteInventory(project.rootPath);
    }
  }
  const acceptanceInScope =
    acceptance?.features.filter((f) => f.accepted).map((f) => f.id) ?? [];
  res.json({
    loop: meta,
    loopId: meta.id,
    version: Number.isFinite(version) ? version : null,
    liveTurn: (() => {
      const running = liveTurns.getActive("design_loop", meta.id);
      return running ? liveTurns.snapshot(running.turnId) : null;
    })(),
    html: htmlForApi,
    notes,
    transcript,
    messages,
    versionMeta,
    usedScaffold: versionMeta?.usedScaffold ?? false,
    acceptance,
    assets,
    designPack,
    conceptualModel: conceptualModelFromLoop({
      meta,
      pack: designPack,
      html,
      acceptanceInScope,
    }),
    concepts,
    selections,
    versions: versionsSummary,
    tip: versionsSummary.tip,
    siteInventory: summarizeLiveSiteInventory(siteInventory),
  });
});

app.get("/projects/:id/design-loops/:loopId/site-inventory", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  const refresh =
    req.query.refresh === "true" ||
    req.query.refresh === "1" ||
    req.query.refresh === "yes";
  let refreshed = false;
  let inventory = refresh
    ? null
    : readLiveSiteInventory(project.rootPath, meta.id);
  if (!inventory) {
    refreshed = true;
    try {
      inventory = writeLiveSiteInventory(project.rootPath, meta.id);
    } catch {
      inventory = buildLiveSiteInventory(project.rootPath);
    }
  }
  res.json({
    projectId: project.id,
    loopId: meta.id,
    refreshed,
    inventory,
    summary: summarizeLiveSiteInventory(inventory),
  });
});

app.get("/projects/:id/design-loops/:loopId/concepts", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  const concepts = buildDesignLoopConceptCatalog({
    projectRoot: project.rootPath,
    loopId: meta.id,
  });
  res.json({
    loopId: meta.id,
    concepts,
    selections: getDesignLoopSelections(meta),
  });
});

app.post("/projects/:id/design-loops/:loopId/selections", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  try {
    const slot = String(req.body?.slot ?? "logo").trim() || "logo";
    const next = pinDesignLoopSelection({
      projectRoot: project.rootPath,
      loopId: meta.id,
      slot,
      conceptId:
        typeof req.body?.conceptId === "string"
          ? req.body.conceptId
          : undefined,
      asset: typeof req.body?.asset === "string" ? req.body.asset : undefined,
      label: typeof req.body?.label === "string" ? req.body.label : undefined,
      excerpt:
        typeof req.body?.excerpt === "string" ? req.body.excerpt : undefined,
    });
    res.json({
      loop: next,
      selections: getDesignLoopSelections(next),
      concepts: buildDesignLoopConceptCatalog({
        projectRoot: project.rootPath,
        loopId: meta.id,
      }),
    });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.put("/projects/:id/design-loops/:loopId/selections", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  try {
    if (!Array.isArray(req.body?.selections)) {
      res.status(400).json({ error: "selections array required" });
      return;
    }
    const next = replaceDesignLoopSelections({
      projectRoot: project.rootPath,
      loopId: meta.id,
      selections: req.body.selections,
    });
    res.json({
      loop: next,
      selections: getDesignLoopSelections(next),
      concepts: buildDesignLoopConceptCatalog({
        projectRoot: project.rootPath,
        loopId: meta.id,
      }),
    });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.delete("/projects/:id/design-loops/:loopId/selections", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  try {
    const slot =
      typeof req.query.slot === "string" && req.query.slot.trim()
        ? req.query.slot.trim()
        : undefined;
    const next = unpinDesignLoopSelection({
      projectRoot: project.rootPath,
      loopId: meta.id,
      slot,
    });
    res.json({
      loop: next,
      selections: getDesignLoopSelections(next),
      concepts: buildDesignLoopConceptCatalog({
        projectRoot: project.rootPath,
        loopId: meta.id,
      }),
    });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.delete(
  "/projects/:id/design-loops/:loopId/selections/:slot",
  (req, res) => {
    const project = store.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
    if (!meta || meta.projectId !== project.id) {
      res.status(404).json({ error: "Design loop not found" });
      return;
    }
    try {
      const next = unpinDesignLoopSelection({
        projectRoot: project.rootPath,
        loopId: meta.id,
        slot: req.params.slot,
      });
      res.json({
        loop: next,
        selections: getDesignLoopSelections(next),
        concepts: buildDesignLoopConceptCatalog({
          projectRoot: project.rootPath,
          loopId: meta.id,
        }),
      });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
);

app.put("/projects/:id/design-loops/:loopId/acceptance", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  if (meta.status === "implemented") {
    res.status(409).json({
      error:
        "Design loop is implemented; call design_loop_continue to reopen before editing acceptance",
      loop: meta,
      loopId: meta.id,
    });
    return;
  }
  const prior = readDesignLoopAcceptance(project.rootPath, meta.id);
  const bodyFeatures = Array.isArray(req.body?.features)
    ? req.body.features
    : undefined;
  const acceptedFeatureIds = Array.isArray(req.body?.acceptedFeatureIds)
    ? req.body.acceptedFeatureIds.map(String)
    : undefined;

  let baseFeatures = prior?.features ?? [];
  if (!baseFeatures.length && meta.currentVersion > 0) {
    const html = readDesignLoopMockHtml(
      project.rootPath,
      meta.id,
      meta.currentVersion,
    );
    if (html) {
      baseFeatures = seedDesignLoopAcceptanceFromHtml({
        projectRoot: project.rootPath,
        loopId: meta.id,
        version: meta.currentVersion,
        html,
      }).features;
    }
  }

  const features = applyAcceptanceFeatureTicks({
    features: baseFeatures,
    nextFeatures: bodyFeatures,
    acceptedFeatureIds,
  });
  const acceptance = {
    version: meta.currentVersion || prior?.version || 1,
    features,
    acceptedAt: meta.status === "accepted" ? prior?.acceptedAt : undefined,
    updatedAt: new Date().toISOString(),
  };
  writeDesignLoopAcceptance(project.rootPath, meta.id, acceptance);
  res.json({
    loop: meta,
    loopId: meta.id,
    acceptance,
  });
});

app.post("/projects/:id/design-loops", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const brief = String(req.body?.brief ?? req.body?.message ?? "").trim();
  if (!brief) {
    res.status(400).json({ error: "brief is required" });
    return;
  }
  const phaseId =
    typeof req.body?.phaseId === "string" ? req.body.phaseId.trim() : undefined;
  const askId =
    typeof req.body?.askId === "string" ? req.body.askId.trim() : undefined;
  let scopeOverride: ReturnType<typeof DesignScopeSchema.parse> | undefined;
  if (req.body?.scope && typeof req.body.scope === "object") {
    try {
      scopeOverride = DesignScopeSchema.parse({
        ...req.body.scope,
        source: req.body.scope.source ?? "manual",
      });
    } catch {
      res.status(400).json({
        error:
          'Invalid scope — expected { kind: product|shell|screen|component|flow, focus: string, preserve?: string[] }',
      });
      return;
    }
  }

  const finalizedLoops = listDesignLoops(project.rootPath).filter(
    (l) => l.status === "implemented" || l.status === "accepted",
  );
  const continuationWarning = finalizedLoops.length
    ? `This project already has ${finalizedLoops.length} finalized design loop(s): ${finalizedLoops
        .slice(0, 3)
        .map(
          (l) =>
            `"${(l.brief ?? "").slice(0, 60)}" (${l.id.slice(0, 8)}, ${l.status})`,
        )
        .join("; ")}. If this brief covers the same surface, prefer design_loop_continue on that loop instead of starting a fresh one.`
    : undefined;

  const meta = createDesignLoopMeta({
    projectId: project.id,
    brief,
    phaseId: phaseId || undefined,
    askId: askId || undefined,
    // Scope refined after LLM continue-intent in designLoopGenerate.
    scope: scopeOverride ?? defaultProductScope("start"),
  });
  writeDesignLoopMeta(project.rootPath, meta);

  try {
    const { orchestrator } = getRuntime(project.rootPath);
    const version = 1;
    if (attachIfRunningLiveTurn(req, res, "design_loop", meta.id)) return;
    const stream = wantsLiveStream(req);
    const bound = bindLiveTurn({
      kind: "design_loop",
      projectId: project.id,
      sessionId: meta.id,
      res,
      stream,
    });
    const designChat = createLoopChatTurn({
      projectRoot: project.rootPath,
      kind: "design",
      loopId: meta.id,
      bound,
      workingStubFromBound: (b) => workingStubFromBound(b as typeof bound),
    });
    designChat.appendUser(brief);
    let html: string;
    let notes: string;
    let usedScaffold: boolean;
    let reply: string;
    try {
      ({ html, notes, usedScaffold, reply } = await orchestrator.designLoopGenerate({
        project,
        loopId: meta.id,
        brief,
        version,
        listProjects: () => store.listProjects(),
        findProjectByRootPath: (rootPath) =>
          store.findProjectByRootPath(rootPath),
        dataDir: defaultDataDir(),
        abortSignal: bound.signal,
        onProgress: designChat.onProgress,
      }));
    } catch (genErr) {
      if (isLiveTurnInterruptedError(genErr)) {
        const reason =
          liveTurns.get(bound.turnId)?.interruptReason ?? "operator_stop";
        const partial =
          (genErr as { partialReply?: string }).partialReply ||
          "Design generate interrupted.";
        const recovery = `${partial}\n\n---\nDesign generate interrupted (${reason}). Call design_loop_continue or design_loop_retry.`;
        designChat.finalizeAssistant(recovery);
        if (stream) {
          bound.completeInterrupted(recovery, {
            loopId: meta.id,
            notes: recovery,
            reply: recovery,
            messages: designChat.messages(),
          });
          return;
        }
        liveTurns.complete(bound.turnId, "interrupted", {
          partialReply: recovery,
        });
        res.status(499).json({
          error: "interrupted",
          code: "interrupted",
          loopId: meta.id,
          notes: recovery,
          reply: recovery,
          messages: designChat.messages(),
        });
        return;
      }
      throw genErr;
    }
    if (stream) {
      // fall through to write version then SSE done below — mark after artifacts
    } else {
      liveTurns.complete(bound.turnId, "done");
    }
    writeDesignLoopVersion({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version,
      html,
      notes,
      request: brief,
      usedScaffold,
      error: usedScaffold ? notes : undefined,
      parentVersion: null,
    });
    const acceptance = seedDesignLoopAcceptanceFromHtml({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version,
      html,
    });
    // Re-read after generate so pins/selections written during generate are kept.
    const freshStart = readDesignLoopMeta(project.rootPath, meta.id) ?? meta;
    let next = {
      ...freshStart,
      currentVersion: version,
      updatedAt: new Date().toISOString(),
    };
    writeDesignLoopMeta(project.rootPath, next);
    if (usedScaffold) {
      next =
        setDesignLoopLastError(project.rootPath, meta.id, {
          version,
          reason: notes,
          at: new Date().toISOString(),
        }) ?? next;
    } else {
      next = setDesignLoopLastError(project.rootPath, meta.id, null) ?? next;
    }
    const operatorReply = reply || notes || `Design loop v${version} updated.`;
    const messages = designChat.finalizeAssistant(operatorReply, { version });
    const siteInv =
      readLiveSiteInventory(project.rootPath, next.id) ??
      buildLiveSiteInventory(project.rootPath);
    const startPack = readDesignLoopPack(project.rootPath, next.id);
    const startPayload = {
      loop: next,
      loopId: next.id,
      version,
      warning: continuationWarning,
      html: rewriteDesignLoopAssetUrls(html, {
        projectId: project.id,
        loopId: next.id,
      }),
      notes,
      reply: operatorReply,
      messages,
      usedScaffold,
      acceptance,
      conceptualModel: conceptualModelFromLoop({
        meta: next,
        pack: startPack,
        html,
        acceptanceInScope:
          acceptance.features.filter((f) => f.accepted).map((f) => f.id),
      }),
      hint: usedScaffold ? "design_loop_retry" : undefined,
      transcript: readDesignLoopTranscript(project.rootPath, meta.id),
      versions: buildDesignLoopVersionTree(project.rootPath, meta.id),
      siteInventory: summarizeLiveSiteInventory(siteInv),
    };
    if (stream) {
      bound.completeDone(startPayload);
      return;
    }
    res.status(201).json(startPayload);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    log.error("design-loop", "start failed", {
      projectId: project.id,
      loopId: meta.id,
      error: errMsg,
    });
    res.status(500).json({ error: errMsg, loop: meta, loopId: meta.id });
  }
});

app.post("/projects/:id/design-loops/:loopId/continue", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  // Accepted/implemented loops may continue to vN+1 (reopens to open).
  // Prior acceptedVersion + phaseId stay as history until accept + implement again.
  let working =
    meta.status === "open"
      ? meta
      : reopenDesignLoopForIterate(project.rootPath, meta.id);
  const reopenedFrom = meta.status !== "open" ? meta.status : undefined;
  const message = String(req.body?.message ?? "").trim();
  if (!message) {
    res.status(400).json({ error: "message is required" });
    return;
  }

  const tip = resolveDesignLoopTip(project.rootPath, working.id);
  const baseRaw = req.body?.baseVersion;
  const baseVersion =
    typeof baseRaw === "number"
      ? baseRaw
      : typeof baseRaw === "string" && baseRaw.trim()
        ? Number(baseRaw)
        : tip;
  if (!Number.isFinite(baseVersion) || baseVersion < 1) {
    res.status(400).json({
      error:
        "No active version to continue from — all versions were discarded. Use design_loop_start for a fresh mock, or restore a version with design_loop_retry.",
    });
    return;
  }
  try {
    assertActiveDesignLoopBase({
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

  const previousHtml = readDesignLoopMockHtml(
    project.rootPath,
    working.id,
    baseVersion,
  );

  try {
    const { orchestrator } = getRuntime(project.rootPath);
    const version = allocateNextDesignLoopVersion(
      project.rootPath,
      working.id,
    );
    if (attachIfRunningLiveTurn(req, res, "design_loop", working.id)) return;
    const stream = wantsLiveStream(req);
    const bound = bindLiveTurn({
      kind: "design_loop",
      projectId: project.id,
      sessionId: working.id,
      res,
      stream,
    });
    const designChat = createLoopChatTurn({
      projectRoot: project.rootPath,
      kind: "design",
      loopId: working.id,
      bound,
      workingStubFromBound: (b) => workingStubFromBound(b as typeof bound),
    });
    designChat.appendUser(
      baseVersion !== tip
        ? `${message}\n\n(baseVersion: v${baseVersion})`
        : message,
    );
    let html: string;
    let notes: string;
    let usedScaffold: boolean;
    let reply: string;
    let noChange: boolean | undefined;
    try {
      ({ html, notes, usedScaffold, reply, noChange } = await orchestrator.designLoopGenerate({
        project,
        loopId: working.id,
        brief: working.brief,
        message,
        previousHtml: previousHtml ?? undefined,
        version,
        listProjects: () => store.listProjects(),
        findProjectByRootPath: (rootPath) =>
          store.findProjectByRootPath(rootPath),
        dataDir: defaultDataDir(),
        abortSignal: bound.signal,
        onProgress: designChat.onProgress,
      }));
    } catch (genErr) {
      if (isLiveTurnInterruptedError(genErr)) {
        const reason =
          liveTurns.get(bound.turnId)?.interruptReason ?? "operator_stop";
        const partial =
          (genErr as { partialReply?: string }).partialReply ||
          "Design continue interrupted.";
        const recovery = `${partial}\n\n---\nDesign continue interrupted (${reason}). Call design_loop_continue again or design_loop_retry.`;
        designChat.finalizeAssistant(recovery);
        if (stream) {
          bound.completeInterrupted(recovery, {
            loopId: working.id,
            notes: recovery,
            reply: recovery,
            messages: designChat.messages(),
          });
          return;
        }
        liveTurns.complete(bound.turnId, "interrupted", {
          partialReply: recovery,
        });
        res.status(499).json({
          error: "interrupted",
          code: "interrupted",
          loopId: working.id,
          notes: recovery,
          reply: recovery,
          messages: designChat.messages(),
        });
        return;
      }
      throw genErr;
    }
    if (!stream) liveTurns.complete(bound.turnId, "done");
    if (noChange) {
      // Review-only turn — the mock was not regenerated. Skip the version
      // write + META bump; respond with the current state for review.
      const reviewReply =
        reply || notes || "Review-only turn — mock unchanged.";
      const reviewMessages = designChat.finalizeAssistant(reviewReply, {
        version: working.currentVersion,
      });
      const freshReview = readDesignLoopMeta(project.rootPath, working.id) ?? working;
      const reviewSiteInv =
        readLiveSiteInventory(project.rootPath, freshReview.id) ??
        buildLiveSiteInventory(project.rootPath);
      const reviewPayload = {
        loop: freshReview,
        loopId: freshReview.id,
        version: freshReview.currentVersion,
        baseVersion,
        html: rewriteDesignLoopAssetUrls(html, {
          projectId: project.id,
          loopId: freshReview.id,
        }),
        notes,
        reply: reviewReply,
        messages: reviewMessages,
        usedScaffold,
        noChange: true,
        siteInventory: summarizeLiveSiteInventory(reviewSiteInv),
        transcript: readDesignLoopTranscript(project.rootPath, working.id),
        versions: buildDesignLoopVersionTree(project.rootPath, working.id),
        next: "Review the current mock; name the changes you want, then design_loop_continue.",
      };
      if (stream) {
        bound.completeDone(reviewPayload);
        return;
      }
      res.json(reviewPayload);
      return;
    }
    writeDesignLoopVersion({
      projectRoot: project.rootPath,
      loopId: working.id,
      version,
      html,
      notes,
      request: message,
      usedScaffold,
      error: usedScaffold ? notes : undefined,
      parentVersion: baseVersion,
    });
    const acceptance = seedDesignLoopAcceptanceFromHtml({
      projectRoot: project.rootPath,
      loopId: working.id,
      version,
      html,
    });
    // Re-read after generate so pins/selections written during generate are kept.
    const freshContinue =
      readDesignLoopMeta(project.rootPath, working.id) ?? working;
    let next = {
      ...freshContinue,
      currentVersion: version,
      updatedAt: new Date().toISOString(),
    };
    writeDesignLoopMeta(project.rootPath, next);
    if (usedScaffold) {
      next =
        setDesignLoopLastError(project.rootPath, working.id, {
          version,
          reason: notes,
          at: new Date().toISOString(),
        }) ?? next;
    } else {
      next = setDesignLoopLastError(project.rootPath, working.id, null) ?? next;
    }
    const operatorReply = reply || notes || `Design loop v${version} updated.`;
    const messages = designChat.finalizeAssistant(operatorReply, {
      version,
    });
    const siteInv =
      readLiveSiteInventory(project.rootPath, next.id) ??
      buildLiveSiteInventory(project.rootPath);
    const continuePack = readDesignLoopPack(project.rootPath, next.id);
    const continuePayload = {
      loop: next,
      loopId: next.id,
      version,
      baseVersion,
      html: rewriteDesignLoopAssetUrls(html, {
        projectId: project.id,
        loopId: next.id,
      }),
      notes,
      reply: operatorReply,
      messages,
      usedScaffold,
      acceptance,
      conceptualModel: conceptualModelFromLoop({
        meta: next,
        pack: continuePack,
        html,
        acceptanceInScope:
          acceptance.features.filter((f) => f.accepted).map((f) => f.id),
      }),
      siteInventory: summarizeLiveSiteInventory(siteInv),
      reopenedFrom,
      hint: usedScaffold ? "design_loop_retry" : undefined,
      next: "Tick features (PUT .../acceptance), design_loop_accept, then implement_design.",
      transcript: readDesignLoopTranscript(project.rootPath, working.id),
      versions: buildDesignLoopVersionTree(project.rootPath, working.id),
    };
    if (stream) {
      bound.completeDone(continuePayload);
      return;
    }
    res.json(continuePayload);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    log.error("design-loop", "continue failed", {
      projectId: project.id,
      loopId: working.id,
      error: errMsg,
    });
    res.status(500).json({ error: errMsg, loop: working, loopId: working.id });
  }
});


app.post("/projects/:id/design-loops/:loopId/stop", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  const stopped = liveTurns.stop("design_loop", meta.id, "operator_stop");
  if (!stopped) {
    res.status(409).json({
      error: "No active design-loop turn to stop",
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

app.get("/projects/:id/design-loops/:loopId/versions", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  const built = buildDesignLoopVersionTree(project.rootPath, meta.id);
  res.json({
    loopId: meta.id,
    loop: meta,
    ...built,
  });
});

app.post(
  "/projects/:id/design-loops/:loopId/versions/:version/discard",
  (req, res) => {
    const project = store.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
    if (!meta || meta.projectId !== project.id) {
      res.status(404).json({ error: "Design loop not found" });
      return;
    }
    const version = Number(req.params.version);
    if (!Number.isFinite(version) || version < 1) {
      res.status(400).json({ error: "Invalid version" });
      return;
    }
    try {
      const result = invalidateDesignLoopVersion({
        projectRoot: project.rootPath,
        loopId: meta.id,
        version,
        reason:
          typeof req.body?.reason === "string" ? req.body.reason : undefined,
      });
      res.json({
        loop: result.loop,
        loopId: meta.id,
        discardedVersion: version,
        tip: result.tip,
        version: result.version,
        versions: result.versions,
        tree: result.tree,
        transcript: readDesignLoopTranscript(project.rootPath, meta.id),
      });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
);

app.post("/projects/:id/design-loops/:loopId/abandon", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  try {
    const loop = abandonDesignLoop({
      projectRoot: project.rootPath,
      loopId: meta.id,
      reason: typeof req.body?.reason === "string" ? req.body.reason : undefined,
    });
    res.json({ loop, loopId: meta.id });
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
});

app.post("/projects/:id/design-loops/:loopId/retry", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  if (meta.status !== "open") {
    res.status(409).json({
      error: `Design loop is ${meta.status}; cannot retry a closed loop`,
      loop: meta,
      loopId: meta.id,
    });
    return;
  }
  const versionRaw = req.body?.version;
  const version =
    typeof versionRaw === "number"
      ? versionRaw
      : typeof versionRaw === "string" && versionRaw.trim()
        ? Number(versionRaw)
        : meta.currentVersion;
  if (!Number.isFinite(version) || version < 1) {
    res.status(400).json({ error: "Invalid version" });
    return;
  }
  if (!designLoopVersionExists(project.rootPath, meta.id, version)) {
    res.status(404).json({
      error: `Design loop version v${version} not found`,
      loopId: meta.id,
    });
    return;
  }

  const override =
    typeof req.body?.message === "string" ? req.body.message.trim() : "";
  const storedRequest = readDesignLoopRequest(
    project.rootPath,
    meta.id,
    version,
  );
  const requestText =
    override ||
    storedRequest?.trim() ||
    (version === 1 ? meta.brief : "");
  if (!requestText.trim()) {
    res.status(400).json({
      error:
        "No REQUEST.md for this version and no message override; cannot retry",
      loopId: meta.id,
      version,
      hint: "Pass message to retry with an explicit prompt",
    });
    return;
  }

  const existingNode = getDesignLoopVersionNode(
    project.rootPath,
    meta.id,
    version,
  );
  const parentVersion =
    existingNode?.parentVersion !== undefined
      ? existingNode.parentVersion
      : version <= 1
        ? null
        : version - 1;
  const previousHtml =
    parentVersion != null && parentVersion > 0
      ? readDesignLoopMockHtml(project.rootPath, meta.id, parentVersion)
      : null;

  try {
    const { orchestrator } = getRuntime(project.rootPath);
    const isFirst = version === 1;
    if (attachIfRunningLiveTurn(req, res, "design_loop", meta.id)) return;
    const stream = wantsLiveStream(req);
    const bound = bindLiveTurn({
      kind: "design_loop",
      projectId: project.id,
      sessionId: meta.id,
      res,
      stream,
    });
    const designChat = createLoopChatTurn({
      projectRoot: project.rootPath,
      kind: "design",
      loopId: meta.id,
      bound,
      workingStubFromBound: (b) => workingStubFromBound(b as typeof bound),
    });
    designChat.appendUser(
      `Retry v${version}${override ? ` (override): ${override}` : ""}`,
    );
    let html: string;
    let notes: string;
    let usedScaffold: boolean;
    let reply: string;
    try {
      ({ html, notes, usedScaffold, reply } = await orchestrator.designLoopGenerate({
        project,
        loopId: meta.id,
        brief: isFirst ? requestText : meta.brief,
        message: isFirst ? undefined : requestText,
        previousHtml: previousHtml ?? undefined,
        version,
        listProjects: () => store.listProjects(),
        findProjectByRootPath: (rootPath) =>
          store.findProjectByRootPath(rootPath),
        dataDir: defaultDataDir(),
        abortSignal: bound.signal,
        onProgress: designChat.onProgress,
      }));
    } catch (genErr) {
      if (isLiveTurnInterruptedError(genErr)) {
        const reason =
          liveTurns.get(bound.turnId)?.interruptReason ?? "operator_stop";
        const partial =
          (genErr as { partialReply?: string }).partialReply ||
          "Design retry interrupted.";
        const recovery = `${partial}\n\n---\nDesign retry interrupted (${reason}). Call design_loop_retry again.`;
        designChat.finalizeAssistant(recovery);
        if (stream) {
          bound.completeInterrupted(recovery, {
            loopId: meta.id,
            notes: recovery,
            reply: recovery,
            messages: designChat.messages(),
          });
          return;
        }
        liveTurns.complete(bound.turnId, "interrupted", {
          partialReply: recovery,
        });
        res.status(499).json({
          error: "interrupted",
          code: "interrupted",
          loopId: meta.id,
          notes: recovery,
          reply: recovery,
          messages: designChat.messages(),
        });
        return;
      }
      throw genErr;
    }
    if (!stream) liveTurns.complete(bound.turnId, "done");

    writeDesignLoopVersion({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version,
      html,
      notes,
      request: requestText,
      usedScaffold,
      error: usedScaffold ? notes : undefined,
      parentVersion,
      clearInvalid: true,
    });
    const acceptance = seedDesignLoopAcceptanceFromHtml({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version,
      html,
    });
    // Re-read after generate so pins/selections written during generate are kept.
    const freshRetry = readDesignLoopMeta(project.rootPath, meta.id) ?? meta;
    let next = {
      ...freshRetry,
      currentVersion: Math.max(freshRetry.currentVersion, version),
      updatedAt: new Date().toISOString(),
    };
    writeDesignLoopMeta(project.rootPath, next);
    if (usedScaffold) {
      next =
        setDesignLoopLastError(project.rootPath, meta.id, {
          version,
          reason: notes,
          at: new Date().toISOString(),
        }) ?? next;
    } else {
      next = setDesignLoopLastError(project.rootPath, meta.id, null) ?? next;
    }
    const operatorReply = reply || notes || `Design loop v${version} updated.`;
    const messages = designChat.finalizeAssistant(operatorReply, { version });
    const retryPayload = {
      loop: next,
      loopId: next.id,
      version,
      html: rewriteDesignLoopAssetUrls(html, {
        projectId: project.id,
        loopId: next.id,
      }),
      notes,
      reply: operatorReply,
      messages,
      usedScaffold,
      acceptance,
      hint: usedScaffold ? "design_loop_retry" : undefined,
      transcript: readDesignLoopTranscript(project.rootPath, meta.id),
      versions: buildDesignLoopVersionTree(project.rootPath, meta.id),
    };
    if (stream) {
      bound.completeDone(retryPayload);
      return;
    }
    res.json(retryPayload);
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    log.error("design-loop", "retry failed", {
      projectId: project.id,
      loopId: meta.id,
      version,
      error: errMsg,
    });
    res.status(500).json({ error: errMsg, loop: meta, loopId: meta.id });
  }
});

app.post("/projects/:id/design-loops/:loopId/accept", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  const versionRaw = req.body?.version;
  const version =
    typeof versionRaw === "number"
      ? versionRaw
      : typeof versionRaw === "string" && versionRaw.trim()
        ? Number(versionRaw)
        : undefined;
  const bodyFeatures = Array.isArray(req.body?.features)
    ? req.body.features
    : undefined;
  const acceptedFeatureIds = Array.isArray(req.body?.acceptedFeatureIds)
    ? req.body.acceptedFeatureIds.map(String)
    : undefined;
  try {
    const requestedVersion =
      Number.isFinite(version) ? (version as number) : undefined;
    const olderThanLatest =
      requestedVersion != null &&
      requestedVersion < meta.currentVersion;
    const accepted = acceptDesignLoop(
      project.rootPath,
      meta.id,
      requestedVersion,
      {
        features: bodyFeatures,
        acceptedFeatureIds,
      },
    );
    const acceptance = readDesignLoopAcceptance(project.rootPath, accepted.id);
    const html = readDesignLoopMockHtml(
      project.rootPath,
      accepted.id,
      accepted.acceptedVersion ?? accepted.currentVersion,
    );
    const ticked =
      acceptance?.features.filter((f) => f.accepted).map((f) => f.id).join(", ") ??
      "";
    appendDesignLoopTranscript(
      project.rootPath,
      accepted.id,
      "user",
      `Accepted v${accepted.acceptedVersion}${ticked ? ` — features: ${ticked}` : ""}${
        olderThanLatest
          ? ` (note: v${meta.currentVersion} is newer and was not accepted)`
          : ""
      }`,
    );
    const marketingLandingPhaseIds = materializeMarketingLandingPhases(
      { store, activeRuns, abortControllers, touchRunStage, updatePhaseStatus },
      project,
      accepted.id,
    );
    const acceptPack = readDesignLoopPack(project.rootPath, accepted.id);
    const evolveDirective = acceptPack?.evolveDirective?.trim();
    const hasComposeGap = (acceptPack?.capabilityGaps ?? []).some((g) =>
      Boolean(g.composeWith),
    );
    res.json({
      loop: accepted,
      ...(olderThanLatest
        ? {
            warning: `Accepted v${accepted.acceptedVersion} but v${meta.currentVersion} is newer — later chat revisions were discarded.`,
          }
        : {}),
      loopId: accepted.id,
      version: accepted.acceptedVersion,
      marketingLandingPhaseIds,
      html,
      acceptance,
      designPack: acceptPack,
      ...(evolveDirective ? { evolve: evolveDirective } : {}),
      conceptualModel: conceptualModelFromLoop({
        meta: accepted,
        pack: acceptPack,
        html,
        acceptanceInScope:
          acceptance?.features.filter((f) => f.accepted).map((f) => f.id) ?? [],
      }),
      next: evolveDirective
        ? `${evolveDirective}\nThen call implement_design to bind this mock + acceptance checklist + design pack to a phase (${
            hasComposeGap
              ? "after composing the sub-element(s) into the pinned shell"
              : "after the element is evolved"
          }).`
        : "Call implement_design to bind this mock + acceptance checklist + design pack to a phase, then research plans those features.",
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: errMsg, loop: meta, loopId: meta.id });
  }
});

app.post("/projects/:id/design-loops/:loopId/import-design", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  const fromProjectId = typeof req.body?.fromProjectId === "string" ? req.body.fromProjectId.trim() : "";
  const fromRootPath = typeof req.body?.fromRootPath === "string" ? req.body.fromRootPath.trim() : "";
  const fromName = typeof req.body?.fromName === "string" ? req.body.fromName.trim() : "";
  if (!fromProjectId && !fromRootPath && !fromName) {
    res.status(400).json({
      error: "Provide fromProjectId, fromRootPath, or fromName",
      loop: meta,
      loopId: meta.id,
    });
    return;
  }
  const source = resolveDesignShareSource({
    targetRoot: project.rootPath,
    fromProjectId: fromProjectId || undefined,
    fromRootPath: fromRootPath || undefined,
    fromName: fromName || undefined,
    listProjects: () => store.listProjects(),
    findProjectByRootPath: (rootPath) => store.findProjectByRootPath(rootPath),
  });
  if (!source) {
    res.status(404).json({
      error: "Could not resolve a design source project (check fromName/fromProjectId)",
      loop: meta,
      loopId: meta.id,
    });
    return;
  }
  const share = readShareableDesign(source);
  if (!share) {
    res.status(404).json({
      error: `No shareable design found in ${source.name ?? source.rootPath} (no accepted pack, tokens, or logos)`,
      loop: meta,
      loopId: meta.id,
      source,
    });
    return;
  }
  let imported;
  try {
    imported = importDesignShareIntoLoop({
      targetRoot: project.rootPath,
      loopId: meta.id,
      share,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : String(err),
      loop: meta,
      loopId: meta.id,
      source,
      hint: "Import from a registered sibling project (by name or rootPath), not this project.",
    });
    return;
  }
  res.json({
    ok: true,
    loopId: meta.id,
    source: imported.source,
    importedAt: imported.importedAt,
    copiedAssets: imported.copiedAssets,
    logoAssetPaths: imported.logoAssetPaths,
    tokensExcerpt: imported.tokensCss.slice(0, 600),
    sharedDesignPromptBlock: formatSharedDesignPromptBlock(imported),
    next: "Continue the design loop — the SHARED DESIGN block now outranks LIVE SITE for palette/logos.",
  });
});

/** Unified cross-project elements + npm packages + registered projects. */
app.get("/projects/:id/cross-deps", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const catalog = buildCrossProjectCatalog({
    targetRoot: project.rootPath,
    dataDir: defaultDataDir(),
    listProjects: () => store.listProjects(),
  });
  const filterId =
    typeof req.query.projectId === "string" ? req.query.projectId : undefined;
  const projects = filterId
    ? catalog.projects.filter((p) => p.id === filterId || p.name === filterId)
    : catalog.projects;
  const elements = filterId
    ? catalog.elements.filter(
        (e) =>
          e.projectName === filterId ||
          e.origin.includes(filterId) ||
          projects.some((p) => p.name === e.projectName),
      )
    : catalog.elements;
  res.json({
    projectId: project.id,
    registryUrl: catalog.registryUrl,
    elements,
    npmPackages: catalog.npmPackages,
    projects,
    neverNpmLink: true,
    hint: "Prefer npm_registry_ensure_rc → pnpm add @jam/… or design_element_import. Never npm link.",
  });
});

app.post("/projects/:id/resolve-dependency", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const body = (req.body ?? {}) as {
    text?: string;
    elementId?: string;
    packageName?: string;
    fromName?: string;
  };
  const catalog = buildCrossProjectCatalog({
    targetRoot: project.rootPath,
    dataDir: defaultDataDir(),
    listProjects: () => store.listProjects(),
  });
  let intent: DependencyIntent | undefined;
  if (body.text?.trim()) {
    try {
      const { registry } = getRuntime(project.rootPath);
      const { endpoint, modelId } =
        registry.resolveEndpointForRole("classification");
      intent = await classifyDependencyIntentViaLlm({
        endpoint,
        modelId,
        message: body.text,
        timeoutMs: 90_000,
      });
    } catch (err) {
      log.error("deps", "dependency intent LLM failed; no regex fallback", {
        error: err instanceof Error ? err.message : String(err),
      });
      intent = undefined;
    }
  }
  const resolved = resolveDependencyRecommendation({
    text: body.text,
    elementId: body.elementId,
    packageName: body.packageName,
    fromName: body.fromName,
    catalog,
    intent,
  });
  res.json({
    projectId: project.id,
    intent: resolved.intent,
    recommended: resolved.recommended,
    neverNpmLink: true,
    nextActions: [
      "npm_registry_ensure_rc",
      "list_extractable_design_elements / design_element_import / list_design_elements",
      "pnpm add @jam/… (after ensure_rc)",
    ],
  });
});

/** List design elements (project library + optional registry). */
app.get("/projects/:id/design-elements", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const includeRegistry = req.query.includeRegistry !== "false";
  const registryElements = includeRegistry
    ? listRegistryElements(defaultDataDir())
    : [];
  const registryLatest = new Map(registryElements.map((e) => [e.id, e.latestVersion]));
  res.json({
    projectId: project.id,
    // registryLatestVersion sits next to latestVersion so a project/registry
    // version skew (e.g. project v1 vs registry v2) is visible at a glance.
    projectElements: listProjectElements(project.rootPath).map((e) => ({
      ...e,
      registryLatestVersion: registryLatest.get(e.id) ?? null,
    })),
    registryElements,
    projectLibrary: projectElementsRoot(project.rootPath),
    registryLibrary: registryElementsRoot(defaultDataDir()),
  });
});

app.get("/projects/:id/design-elements/:elementId", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const version = req.query.version
    ? Number(req.query.version)
    : undefined;
  const origin =
    typeof req.query.origin === "string" ? req.query.origin : undefined;
  const bundle = resolveDesignElement({
    elementId: req.params.elementId,
    version: Number.isFinite(version) ? version : undefined,
    origin,
    targetRoot: project.rootPath,
    dataDir: defaultDataDir(),
    listProjects: () => store.listProjects(),
  });
  if (!bundle) {
    res.status(404).json({ error: "Design element not found" });
    return;
  }
  res.json({
    meta: bundle.meta,
    spec: bundle.spec,
    mockHtml: bundle.mockHtml,
    tokensCss: bundle.tokensCss,
    srcFiles: Object.keys(bundle.srcFiles),
    hasCode: bundle.meta.hasCode,
    rootPath: bundle.rootPath,
  });
});

app.post("/projects/:id/design-elements/publish", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const elementId =
    typeof req.body?.elementId === "string" ? req.body.elementId.trim() : "";
  const mockHtml =
    typeof req.body?.mockHtml === "string" ? req.body.mockHtml : "";
  const spec = typeof req.body?.spec === "string" ? req.body.spec : "";
  if (!elementId || !mockHtml.trim() || !spec.trim()) {
    res.status(400).json({
      error: "elementId, mockHtml, and spec are required (or use extract)",
    });
    return;
  }
  const srcFiles =
    req.body?.srcFiles && typeof req.body.srcFiles === "object"
      ? (req.body.srcFiles as Record<string, string>)
      : undefined;
  try {
    const meta = publishDesignElement({
      projectRoot: project.rootPath,
      elementId,
      kind: req.body?.kind,
      label: typeof req.body?.label === "string" ? req.body.label : undefined,
      spec,
      mockHtml,
      tokensCss:
        typeof req.body?.tokensCss === "string" ? req.body.tokensCss : undefined,
      componentCss:
        typeof req.body?.componentCss === "string"
          ? req.body.componentCss
          : undefined,
      srcFiles,
      states: Array.isArray(req.body?.states) ? req.body.states : undefined,
      a11y: Array.isArray(req.body?.a11y) ? req.body.a11y : undefined,
      mountHints: Array.isArray(req.body?.mountHints)
        ? req.body.mountHints
        : undefined,
      themeRequirements: Array.isArray(req.body?.themeRequirements)
        ? req.body.themeRequirements
        : undefined,
      publishToRegistry: Boolean(req.body?.publishToRegistry),
      dataDir: defaultDataDir(),
      sourceProjectId: project.id,
    });
    res.json({
      ok: true,
      meta,
      next: meta.hasCode
        ? "Consumers can import this element; implement prefers src/ TS/JS."
        : "Consumers import + implement from SPEC + mock.",
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Re-sync an element's on-disk src/ into the project's element-library
 * package (regenerates the components barrel) WITHOUT re-publishing the
 * element — repairs generated files after a generator fix, with no content
 * round-trip through chat/LLM.
 */
app.post("/projects/:id/design-elements/:elementId/resync", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const version =
    typeof req.body?.version === "number" && Number.isInteger(req.body.version)
      ? req.body.version
      : undefined;
  const result = resyncElementToProjectLibraryPackage({
    projectRoot: project.rootPath,
    elementId: req.params.elementId,
    version,
  });
  if (!result.synced) {
    res.status(400).json(result);
    return;
  }
  res.json({
    ok: true,
    ...result,
    note:
      result.changedFiles && result.changedFiles.length > 0
        ? `Library package ${result.packagePath} updated (${result.changedFiles.length} file(s)) — if it was published before, its registry dist is now stale: republish with project_workspace_package_publish to propagate.`
        : `Library package ${result.packagePath} already up to date.`,
  });
});

/**
 * Remove a design element from the project library + global registry + the
 * project's element-library package (purge/cleanup).
 */
app.delete("/projects/:id/design-elements/:elementId", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const elementId = req.params.elementId;
  const fromProject = removeDesignElement({
    libraryRoot: projectElementsRoot(project.rootPath),
    elementId,
  });
  const fromRegistry = removeDesignElement({
    libraryRoot: registryElementsRoot(defaultDataDir()),
    elementId,
  });
  const fromPackage = removeElementFromProjectLibraryPackage({
    projectRoot: project.rootPath,
    elementId,
  });
  res.json({
    ok: true,
    elementId,
    removed: {
      project: fromProject.removed,
      registry: fromRegistry.removed,
      package: fromPackage.removed,
    },
  });
});

app.get(
  "/projects/:id/design-loops/:loopId/elements/extractable",
  (req, res) => {
    const project = store.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    const loopMeta = readDesignLoopMeta(project.rootPath, req.params.loopId);
    if (!loopMeta || loopMeta.projectId !== project.id) {
      res.status(404).json({ error: "Design loop not found" });
      return;
    }
    try {
      const versionRaw = req.query.version;
      const version =
        typeof versionRaw === "string" && versionRaw.trim()
          ? Number(versionRaw)
          : undefined;
      const candidates = listExtractableDesignElementsFromLoop({
        projectRoot: project.rootPath,
        loopId: loopMeta.id,
        version:
          typeof version === "number" && Number.isFinite(version)
            ? version
            : undefined,
      });
      res.json({
        ok: true,
        loopId: loopMeta.id,
        version: version ?? loopMeta.currentVersion,
        candidates,
        next: candidates.length
          ? "Pick a candidate id, then POST …/elements/extract with { elementId, label? }."
          : "No extractable regions found. Add data-element markers or known chrome classes (menubar, theme-toggle, …).",
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },
);

app.post("/projects/:id/design-loops/:loopId/elements/extract", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const loopMeta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!loopMeta || loopMeta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  const publish = req.body?.publish !== false;
  try {
    if (publish) {
      const meta = extractAndPublishDesignElementFromLoop({
        projectRoot: project.rootPath,
        loopId: loopMeta.id,
        version:
          typeof req.body?.version === "number"
            ? req.body.version
            : undefined,
        elementId:
          typeof req.body?.elementId === "string"
            ? req.body.elementId
            : undefined,
        kind: req.body?.kind,
        label: typeof req.body?.label === "string" ? req.body.label : undefined,
        publishToRegistry: Boolean(req.body?.publishToRegistry),
        dataDir: defaultDataDir(),
        sourceProjectId: project.id,
      });
      res.json({
        ok: true,
        published: true,
        meta,
        next: "Import into consumer loops with design_element_import or chat 'use theme-toggle from <registered-project>'.",
      });
      return;
    }
    const version =
      typeof req.body?.version === "number"
        ? req.body.version
        : loopMeta.currentVersion;
    const html =
      readDesignLoopMockHtml(project.rootPath, loopMeta.id, version) ?? "";
    const extracted = extractDesignElementFromMock({
      html,
      elementId:
        typeof req.body?.elementId === "string"
          ? req.body.elementId
          : undefined,
      kind: req.body?.kind,
      label: typeof req.body?.label === "string" ? req.body.label : undefined,
      brief: loopMeta.brief,
      projectRoot: project.rootPath,
    });
    res.json({ ok: true, published: false, extracted });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

app.post("/projects/:id/design-loops/:loopId/elements/import", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const loopMeta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!loopMeta || loopMeta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  const elementId =
    typeof req.body?.elementId === "string"
      ? req.body.elementId.trim()
      : "theme-toggle";
  const origin =
    typeof req.body?.origin === "string" ? req.body.origin : undefined;
  const version =
    typeof req.body?.version === "number" ? req.body.version : undefined;
  const bundle = resolveDesignElement({
    elementId,
    version,
    origin,
    targetRoot: project.rootPath,
    dataDir: defaultDataDir(),
    listProjects: () => store.listProjects(),
  });
  if (!bundle) {
    res.status(404).json({
      error: `Could not resolve element ${elementId}`,
      hint: "Publish from a brand project first, or pass origin=registry|project:<registered-name>",
    });
    return;
  }
  const ref = importDesignElementIntoLoop({
    targetRoot: project.rootPath,
    loopId: loopMeta.id,
    bundle,
    origin: origin?.startsWith("registry")
      ? "registry"
      : "project",
    sourceName: bundle.meta.sourceRootPath
      ? basename(bundle.meta.sourceRootPath)
      : undefined,
    dataDir: defaultDataDir(),
    consumerProjectId: project.id,
    listProjects: () => store.listProjects(),
  });
  res.json({
    ok: true,
    element: ref,
    elements: readDesignLoopElements(project.rootPath, loopMeta.id),
    promptBlock: formatDesignElementsPromptBlock(
      readDesignLoopElements(project.rootPath, loopMeta.id),
      { projectRoot: project.rootPath, loopId: loopMeta.id },
    ),
    next: "Continue the design loop — SHARED ELEMENTS must be embedded once (no inventing a second toggle).",
  });
});

// ===== Private npm registry (Verdaccio) =====

app.get("/npm-registry", async (_req, res) => {
  try {
    const { refreshNpmRegistryStatus, getNpmRegistryStatus } = await import(
      "../npm-registry.js"
    );
    const dataDir = defaultDataDir();
    const meta = isNpmRegistryEnvOff()
      ? ensureNpmRegistryLayout(dataDir)
      : await refreshNpmRegistryStatus(dataDir);
    const st = getNpmRegistryStatus(dataDir);
    // Component-library freshness: dist newer than the registry tarball means
    // a publish is owed (catches "edited src, rebuilt, never republished").
    const libraries = store
      .listProjects()
      .map((p) => {
        try {
          if (!readProjectConfig(p.rootPath).componentLibrary) return null;
          const pkgPath = join(p.rootPath, "package.json");
          if (!existsSync(pkgPath)) return null;
          const pkg = JSON.parse(readFileSync(pkgPath, "utf-8")) as {
            name?: string;
          };
          if (!pkg.name) return null;
          const freshness = npmRegistryPackageFreshness({
            dataDir,
            name: pkg.name,
            distDir: join(p.rootPath, "dist"),
          });
          return { projectId: p.id, projectName: p.name, ...freshness };
        } catch {
          return null;
        }
      })
      .filter((l): l is NonNullable<typeof l> => l !== null);
    res.json({
      enabled: st.enabled && !isNpmRegistryEnvOff(),
      meta,
      up: meta.status === "up",
      packages: st.packages,
      scopes: meta.scopes,
      libraries,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

app.post("/npm-registry/start", async (_req, res) => {
  try {
    const { startNpmRegistry } = await import("../npm-registry.js");
    const meta = await startNpmRegistry(defaultDataDir());
    res.json({ ok: true, meta, up: meta.status === "up" });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

app.post("/npm-registry/stop", async (_req, res) => {
  try {
    const { stopNpmRegistry } = await import("../npm-registry.js");
    const meta = await stopNpmRegistry(defaultDataDir());
    res.json({ ok: true, meta });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

app.post("/npm-registry/ensure-rc", (req, res) => {
  const projectId =
    typeof req.body?.projectId === "string" ? req.body.projectId.trim() : "";
  const project = projectId ? store.getProject(projectId) : null;
  if (!project) {
    res.status(404).json({ error: "Project not found (pass projectId)" });
    return;
  }
  const meta =
    readNpmRegistryMeta(defaultDataDir()) ??
    ensureNpmRegistryLayout(defaultDataDir());
  const result = ensureProjectNpmrc({
    projectRoot: project.rootPath,
    registryUrl: meta.url,
    authToken: meta.authToken,
    scopes: meta.scopes,
  });
  res.json({
    ok: true,
    path: result.path,
    registryUrl: meta.url,
    scopes: meta.scopes,
    hint: "Add .npmrc to .gitignore if it should not be committed. Then: pnpm add @jam/<pkg>",
  });
});

app.get("/npm-registry/packages", (_req, res) => {
  const dataDir = defaultDataDir();
  ensureNpmRegistryLayout(dataDir);
  res.json({
    packages: listNpmRegistryPackages(dataDir),
    meta: readNpmRegistryMeta(dataDir),
  });
});

app.post("/npm-registry/publish", async (req, res) => {
  const body = (req.body ?? {}) as {
    packageDir?: string;
    projectId?: string;
    packagePath?: string;
    tag?: string;
  };
  let packageDir = body.packageDir?.trim() ?? "";
  if (!packageDir && body.projectId?.trim()) {
    const project = store.getProject(body.projectId.trim());
    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    try {
      const { resolvePublishPackageDir } = await import("../npm-registry.js");
      packageDir = resolvePublishPackageDir({
        projectRoot: project.rootPath,
        packagePath: body.packagePath,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
        hint: "Pass packageDir (absolute) or projectId + packagePath (e.g. packages/service-token)",
      });
      return;
    }
  }
  if (!packageDir || !existsSync(packageDir)) {
    res.status(400).json({
      error: "packageDir must be an existing directory",
      hint: "Pass packageDir (absolute) or projectId + packagePath relative to the project root",
    });
    return;
  }
  try {
    const { publishToNpmRegistry } = await import("../npm-registry.js");
    const result = await publishToNpmRegistry({
      dataDir: defaultDataDir(),
      packageDir,
      tag: typeof body.tag === "string" ? body.tag : undefined,
    });
    res.json({
      ok: true,
      packageDir,
      stdout: result.stdout.slice(0, 2_000),
      registryUrl: result.meta.url,
      mirror: result.mirror,
      packages: listNpmRegistryPackages(defaultDataDir()),
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Mirror-only publish: push an already-built package directory to the hosted
 * upstream (GitHub Packages) WITHOUT touching the local registry — backfills
 * packages published before mirroring was configured, at their current
 * version (no bump). Pass packageDir OR projectId+packagePath.
 */
app.post("/npm-registry/mirror", async (req, res) => {
  const body = (req.body ?? {}) as {
    packageDir?: string;
    projectId?: string;
    packagePath?: string;
  };
  let packageDir = body.packageDir?.trim() ?? "";
  if (!packageDir && body.projectId?.trim()) {
    const project = store.getProject(body.projectId.trim());
    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    try {
      const { resolvePublishPackageDir } = await import("../npm-registry.js");
      packageDir = resolvePublishPackageDir({
        projectRoot: project.rootPath,
        packagePath: body.packagePath,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : String(err),
        hint: "Pass packageDir (absolute) or projectId + packagePath (e.g. packages/service-token)",
      });
      return;
    }
  }
  if (!packageDir || !existsSync(packageDir)) {
    res.status(400).json({
      error: "packageDir must be an existing directory",
      hint: "Pass packageDir (absolute) or projectId + packagePath relative to the project root",
    });
    return;
  }
  try {
    const { resolveNpmRegistryMirror, mirrorPackageToUpstream } = await import(
      "@slopcontrol/artifacts"
    );
    const resolved = resolveNpmRegistryMirror(defaultDataDir());
    if (resolved.status !== "ready") {
      res.status(400).json({
        error:
          resolved.status === "invalid"
            ? resolved.reason
            : "npm registry mirror is not configured — create ~/.slopcontrol/npm-registry-mirror.json",
      });
      return;
    }
    const result = await mirrorPackageToUpstream({
      packageDir,
      mirror: resolved.config,
    });
    res.status(result.mirrored ? 200 : 422).json({ ok: result.mirrored, ...result });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

app.post("/projects/:id/design-elements/:elementId/publish-npm", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const elementId = req.params.elementId;
  const version =
    typeof req.body?.version === "number" ? req.body.version : undefined;
  try {
    const prepared = prepareDesignElementNpmPackage({
      projectRoot: project.rootPath,
      elementId,
      version,
    });
    const { publishToNpmRegistry } = await import("../npm-registry.js");
    const published = await publishToNpmRegistry({
      dataDir: defaultDataDir(),
      packageDir: prepared.packageRoot,
    });
    const meta = recordDesignElementNpmPublish({
      projectRoot: project.rootPath,
      elementId: prepared.meta.id,
      version: prepared.meta.version,
      npmPackage: prepared.packageName,
      npmVersion: prepared.packageVersion,
    });
    res.json({
      ok: true,
      meta,
      packageName: prepared.packageName,
      packageVersion: prepared.packageVersion,
      registryUrl: published.meta.url,
      mirror: published.mirror,
      stdout: published.stdout.slice(0, 1_500),
      next: `On consumers: npm_registry_ensure_rc then pnpm add ${prepared.packageName}@${prepared.packageVersion}`,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : String(err),
      hint: `Publish the element first (design_element_publish / extract). Package name: ${jamPackageNameForElement(elementId)}`,
    });
  }
});

/**
 * Toolchain-driven library publish: build → bump → publish via the project's
 * own build system, then propagate to registered consumers. The publish →
 * consume pipeline for component-library projects (e.g. jamroast-components).
 */
app.post("/projects/:id/design-library/publish", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const body = (req.body ?? {}) as {
    bump?: "patch" | "minor" | "major";
    propagate?: boolean;
  };
  try {
    const { publishLibraryToRegistry } = await import("../npm-registry.js");
    const report = await publishLibraryToRegistry({
      dataDir: defaultDataDir(),
      packageDir: project.rootPath,
      bump: body.bump,
      propagate: body.propagate,
      projects: store
        .listProjects()
        .map((p) => ({ id: p.id, name: p.name, rootPath: p.rootPath })),
    });
    log.info("project", "design library published", {
      projectId: project.id,
      name: report.name,
      version: report.version,
      consumers: report.propagation?.length ?? 0,
    });
    res.json(report);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Publish a nested workspace package (e.g. packages/service-token inside JamRoast):
 * install → build → bump → npm publish → propagate / wire consumers.
 * Use from global master chat when bridging app projects (not componentLibrary roots).
 */
app.post("/projects/:id/workspace-package/publish", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const body = (req.body ?? {}) as {
    packagePath?: string;
    bump?: "patch" | "minor" | "major";
    propagate?: boolean;
    consumerProjectIds?: string[];
  };
  if (!body.packagePath?.trim()) {
    res.status(400).json({
      error: "packagePath is required",
      hint: "Relative path under the project root, e.g. packages/service-token",
    });
    return;
  }
  try {
    const { publishWorkspacePackageToRegistry } = await import("../npm-registry.js");
    const report = await publishWorkspacePackageToRegistry({
      dataDir: defaultDataDir(),
      projectRoot: project.rootPath,
      packagePath: body.packagePath.trim(),
      bump: body.bump,
      propagate: body.propagate,
      consumerProjectIds: body.consumerProjectIds,
      projects: store
        .listProjects()
        .map((p) => ({ id: p.id, name: p.name, rootPath: p.rootPath })),
    });
    log.info("project", "workspace package published", {
      projectId: project.id,
      packagePath: body.packagePath,
      name: report.name,
      version: report.version,
    });
    res.json(report);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

/**
 * Cross-project wire: publish a nested package from one project and install it
 * on explicit consumer projects (master-chat orchestration).
 */
app.post("/cross-project/wire-package", async (req, res) => {
  const body = (req.body ?? {}) as {
    publisherProjectId?: string;
    packagePath?: string;
    consumerProjectIds?: string[];
    bump?: "patch" | "minor" | "major";
    propagate?: boolean;
  };
  const publisherId = body.publisherProjectId?.trim();
  const packagePath = body.packagePath?.trim();
  const consumerIds = Array.isArray(body.consumerProjectIds)
    ? body.consumerProjectIds.filter((id) => typeof id === "string" && id.trim())
    : [];
  if (!publisherId || !packagePath) {
    res.status(400).json({
      error: "publisherProjectId and packagePath are required",
    });
    return;
  }
  if (consumerIds.length === 0) {
    res.status(400).json({
      error: "consumerProjectIds must list at least one target project",
    });
    return;
  }
  const publisher = store.getProject(publisherId);
  if (!publisher) {
    res.status(404).json({ error: "Publisher project not found" });
    return;
  }
  const allProjects = store
    .listProjects()
    .map((p) => ({ id: p.id, name: p.name, rootPath: p.rootPath }));
  try {
    const { publishWorkspacePackageToRegistry } = await import("../npm-registry.js");
    const report = await publishWorkspacePackageToRegistry({
      dataDir: defaultDataDir(),
      projectRoot: publisher.rootPath,
      packagePath,
      bump: body.bump,
      propagate: body.propagate !== false,
      consumerProjectIds: consumerIds,
      projects: allProjects,
    });
    log.info("cross-project", "wire package", {
      publisherProjectId: publisherId,
      packagePath,
      name: report.name,
      version: report.version,
      consumers: consumerIds,
    });
    res.json({
      ...report,
      publisherProjectId: publisherId,
      consumerProjectIds: consumerIds,
      next: `Consumers wired to ${report.name}@^${report.version}. Continue with start_change/advance_run on consumer phases that need code changes.`,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : String(err),
    });
  }
});

app.post("/projects/:id/design-loops/:loopId/implement", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  if (meta.status === "open") {
    res.status(409).json({
      error: "Accept the design loop before implement_design",
      loop: meta,
      loopId: meta.id,
      hint: "design_loop_accept",
    });
    return;
  }

  const phaseIdOverride =
    typeof req.body?.phaseId === "string" ? req.body.phaseId.trim() : "";
  const startResearch = req.body?.startResearch !== false;
  const dependsOn = Array.isArray(req.body?.dependsOn)
    ? req.body.dependsOn.map(String).filter(Boolean)
    : undefined;

  let phase = phaseIdOverride
    ? store.getPhase(phaseIdOverride)
    : meta.phaseId
      ? store.getPhase(meta.phaseId)
      : undefined;

  if (phaseIdOverride && (!phase || phase.projectId !== project.id)) {
    res.status(404).json({ error: "Phase not found" });
    return;
  }

  // A finished or discarded phase cannot be reused. An in-flight implement
  // stays the same phase until development completes, so a retry is not an
  // extension.
  if (
    !phaseIdOverride &&
    phase &&
    (phase.status === "complete" || phase.status === "superseded")
  ) {
    phase = undefined;
  }

  const shipped = Boolean(
    meta.lastImplementedVersion != null ||
      (meta.lastImplementedFeatureIds?.length ?? 0) > 0,
  );
  const acceptance = readDesignLoopAcceptance(project.rootPath, meta.id);
  const acceptedIds =
    acceptance?.features.filter((f) => f.accepted).map((f) => f.id) ?? [];
  const { inScope } = resolveDesignImplementInScope({
    acceptedFeatureIds: acceptedIds,
    lastImplementedFeatureIds: meta.lastImplementedFeatureIds,
  });
  const version = meta.acceptedVersion ?? meta.currentVersion;
  const request = readDesignLoopRequest(project.rootPath, meta.id, version);
  const description = phaseDescriptionFromDesignAccept({
    request,
    briefFallback: meta.brief,
    inScopeIds: inScope,
    features: acceptance?.features,
    isExtensionImplement: shipped,
  });

  const createdPhase = !phase;
  if (!phase) {
    phase = store.createPhase({
      projectId: project.id,
      description,
      rootPath: project.rootPath,
      dependsOn,
    });
  } else if (phase.status === "developing" || phase.status === "designing") {
    res.status(409).json({
      error:
        "Phase is still in development. Wait for it to finish or discard_run before starting another implement.",
    });
    return;
  } else if (phase.description !== description) {
    phase.description = description;
    phase.updatedAt = new Date().toISOString();
    store.updatePhase(phase);
  }

  try {
    const bound = bindAcceptedDesignLoopToPhase({
      projectRoot: project.rootPath,
      loopId: meta.id,
      phaseId: phase.id,
    });
    // DESIGN_COMPLETE is in design/STATUS.md from bind. Only stamp phase status
    // when we are not about to run research (which owns draft → review → accepted).
    const retryResearch =
      !createdPhase &&
      startResearch &&
      (phase.status === "interrupted" ||
        phase.status === "blocked" ||
        phase.status === "draft");
    const willResearch = (startResearch && createdPhase) || retryResearch;
    if (
      !willResearch &&
      phase.status !== "in_review" &&
      phase.status !== "accepted"
    ) {
      writePhaseStatus(project.rootPath, phase.id, "design_complete");
      updatePhaseStatus(phase.id, "design_complete");
    }

    let run = null as ReturnType<typeof store.createRun> | null;
    if (willResearch) {
      run = store.createRun({ phaseId: phase.id, projectId: project.id });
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
            phase: phase!,
            run: run!,
            description: researchDescription,
            listProjects: () => store.listProjects(),
            onStage: (s) => touchRunStage(run!.id, s),
          });
          // Final stage (in_review / failed) is returned, not always pushed via onStage.
          touchRunStage(run!.id, stage);
          updatePhaseStatus(
            phase!.id,
            stage === "in_review" ? "in_review" : "draft",
          );
        } catch (error) {
          const errMsg =
            error instanceof Error ? error.message : String(error);
          log.error("design-loop", "implement research failed", {
            projectId: project.id,
            loopId: meta.id,
            runId: run!.id,
            error: errMsg,
          });
          appendRunLog(
            project.rootPath,
            run!.id,
            `implement_design research failed: ${errMsg}`,
          );
          touchRunStage(run!.id, "failed");
          updatePhaseStatus(phase!.id, "draft");
        } finally {
          activeRuns.delete(run!.id);
          abortControllers.delete(run!.id);
        }
      })();
    }

    const implementPack = readDesignLoopPack(project.rootPath, meta.id);
    const mockTokens = extractMockCustomProperties(
      readDesignLoopMockHtml(project.rootPath, meta.id, bound.version) ?? "",
    );
    const tokenCarryoverNote = mockTokens.length
      ? `Carry the accepted mock's :root custom properties into the consumer's CSS: ${mockTokens
          .map((t) => t.name)
          .slice(0, 40)
          .join(", ")}. Layout/dimension tokens (e.g. --pane-w, --sidebar-w) are the most commonly dropped — never reference var(--x) in implemented code without defining --x.`
      : undefined;
    const elementStyles = readDesignPackComponentStyles(
      project.rootPath,
      implementPack,
    );
    const elementStylesNote = elementStyles.length
      ? `Element styles (styles.css) are the accepted mock's component CSS — port these rules verbatim into the consumer (tokens stay as var(--*) references); do NOT approximate with generic utility classes.`
      : undefined;
    let themeContractWarning: string[] | undefined;
    if (packHasThemeModes(implementPack) && implementPack?.theme) {
      const check = checkThemeContractInProject({
        projectRoot: project.rootPath,
        theme: implementPack.theme,
      });
      if (!check.ok) {
        themeContractWarning = check.issues;
        log.warn("design-loop", "theme contract gaps in product CSS (warn)", {
          projectId: project.id,
          loopId: meta.id,
          issues: check.issues,
        });
      }
    }
    res.status(createdPhase ? 201 : 200).json({
      loop: bound.meta,
      loopId: bound.meta.id,
      phase,
      phaseId: phase.id,
      version: bound.version,
      mockPath: bound.mockPath,
      uiSpecPath: bound.uiSpecPath,
      run,
      runId: run?.id ?? null,
      createdPhase,
      acceptance: readDesignLoopAcceptance(project.rootPath, meta.id),
      designPack: implementPack,
      conceptualModel: conceptualModelFromLoop({
        meta: bound.meta,
        pack: implementPack,
        acceptanceInScope: implementPack?.inScope,
      }),
      themeContractWarning,
      mockTokens,
      tokenCarryoverNote,
      elementStyles: elementStyles.length
        ? elementStyles.map((s) => ({
            elementId: s.elementId,
            version: s.version,
            cssPath: s.cssPath,
            css: s.css,
          }))
        : undefined,
      elementStylesNote,
      next: willResearch
        ? "Research started from acceptance checklist. After review approval, call start_development."
        : "Design contract bound (UI-SPEC + mock + ACCEPTANCE + DESIGN_COMPLETE). Call start_development when the phase is accepted/ready.",
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: errMsg, loop: meta, loopId: meta.id });
  }
});

/**
 * Relaunch research from an accepted/implemented design loop (recovery when
 * implement only rebound design/ without spawning research). Always creates a
 * new phase, rebinds the current accepted mock + pack, and starts research.
 * Body: { dependsOn?, loopId? } — loopId in path; optional phaseId on
 * POST /projects/:id/relaunch-design-research to resolve the loop.
 */
app.post(
  "/projects/:id/design-loops/:loopId/relaunch-research",
  async (req, res) => {
    const project = store.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    const dependsOn = Array.isArray(req.body?.dependsOn)
      ? req.body.dependsOn.map(String).filter(Boolean)
      : undefined;
    const resolved = resolveDesignLoopForRelaunchResearch(project, {
      loopId: req.params.loopId,
    });
    if (!resolved.ok) {
      res.status(resolved.status).json({
        error: resolved.error,
        hint: resolved.hint,
      });
      return;
    }
    try {
      const { phase, bound, run } = startFreshDesignResearchFromLoop({
        project,
        meta: resolved.meta,
        dependsOn,
      });
      const implementPack = readDesignLoopPack(project.rootPath, bound.meta.id);
      let themeContractWarning: string[] | undefined;
      if (packHasThemeModes(implementPack) && implementPack?.theme) {
        const check = checkThemeContractInProject({
          projectRoot: project.rootPath,
          theme: implementPack.theme,
        });
        if (!check.ok) themeContractWarning = check.issues;
      }
      res.status(201).json({
        loop: bound.meta,
        loopId: bound.meta.id,
        phase,
        phaseId: phase.id,
        version: bound.version,
        mockPath: bound.mockPath,
        uiSpecPath: bound.uiSpecPath,
        run,
        runId: run.id,
        createdPhase: true,
        researchStarted: true,
        acceptance: readDesignLoopAcceptance(project.rootPath, bound.meta.id),
        designPack: implementPack,
        conceptualModel: conceptualModelFromLoop({
          meta: bound.meta,
          pack: implementPack,
          acceptanceInScope: implementPack?.inScope,
        }),
        themeContractWarning,
        priorPhaseId: resolved.meta.phaseId,
        next: "Research started from the accepted design contract. After review approval, call start_development.",
      });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      const needsImplement = errMsg.includes("Call implement_design");
      res.status(needsImplement ? 409 : 400).json({
        error: errMsg,
        loop: resolved.meta,
        loopId: resolved.meta.id,
        hint: needsImplement ? "implement_design" : "design_loop_accept",
      });
    }
  },
);

/** Same as loop relaunch-research, but resolve loop from phaseId and/or loopId. */
app.post("/projects/:id/relaunch-design-research", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const loopId =
    typeof req.body?.loopId === "string" ? req.body.loopId.trim() : "";
  const phaseId =
    typeof req.body?.phaseId === "string" ? req.body.phaseId.trim() : "";
  const dependsOn = Array.isArray(req.body?.dependsOn)
    ? req.body.dependsOn.map(String).filter(Boolean)
    : undefined;
  const resolved = resolveDesignLoopForRelaunchResearch(project, {
    loopId,
    phaseId,
  });
  if (!resolved.ok) {
    res.status(resolved.status).json({
      error: resolved.error,
      hint: resolved.hint,
    });
    return;
  }
  try {
    const { phase, bound, run } = startFreshDesignResearchFromLoop({
      project,
      meta: resolved.meta,
      dependsOn,
    });
    const implementPack = readDesignLoopPack(project.rootPath, bound.meta.id);
    let themeContractWarning: string[] | undefined;
    if (packHasThemeModes(implementPack) && implementPack?.theme) {
      const check = checkThemeContractInProject({
        projectRoot: project.rootPath,
        theme: implementPack.theme,
      });
      if (!check.ok) themeContractWarning = check.issues;
    }
    res.status(201).json({
      loop: bound.meta,
      loopId: bound.meta.id,
      phase,
      phaseId: phase.id,
      version: bound.version,
      mockPath: bound.mockPath,
      uiSpecPath: bound.uiSpecPath,
      run,
      runId: run.id,
      createdPhase: true,
      researchStarted: true,
      acceptance: readDesignLoopAcceptance(project.rootPath, bound.meta.id),
      designPack: implementPack,
      conceptualModel: conceptualModelFromLoop({
        meta: bound.meta,
        pack: implementPack,
        acceptanceInScope: implementPack?.inScope,
      }),
      themeContractWarning,
      priorPhaseId: resolved.meta.phaseId ?? (phaseId || undefined),
      next: "Research started from the accepted design contract. After review approval, call start_development.",
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    const needsImplement = errMsg.includes("Call implement_design");
    res.status(needsImplement ? 409 : 400).json({
      error: errMsg,
      loop: resolved.meta,
      loopId: resolved.meta.id,
      hint: needsImplement ? "implement_design" : "design_loop_accept",
    });
  }
});

app.post("/projects/:id/design-loops/:loopId/review", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  const versionRaw = req.body?.version;
  const version =
    typeof versionRaw === "number"
      ? versionRaw
      : typeof versionRaw === "string" && versionRaw.trim()
        ? Number(versionRaw)
        : meta.currentVersion;
  if (!Number.isFinite(version) || version < 1) {
    res.status(400).json({ error: "No mock version to review" });
    return;
  }
  try {
    const { registry } = getRuntime(project.rootPath);
    const vision = registry.tryResolveDesignVision();
    if (!vision) {
      res.status(400).json({
        error:
          "designVision unbound — bind roles.designVision to a vision-capable model (kimi-k2.7-code or kimi-k3)",
      });
      return;
    }
    const result = await reviewDesignLoopLook({
      projectRoot: project.rootPath,
      loopId: meta.id,
      version,
      brief: meta.brief,
      visionEndpoint: vision.endpoint,
      visionModelId: vision.modelId,
      reusePreview: req.body?.reusePreview !== false,
    });
    appendDesignLoopTranscript(
      project.rootPath,
      meta.id,
      "assistant",
      `## Vision review (v${version})\n\n${result.critique}`,
    );
    res.json({
      loopId: meta.id,
      version,
      critique: result.critique,
      previewPath: result.previewPath,
      reviewPath: result.reviewPath,
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: errMsg, loopId: meta.id });
  }
});

app.post("/projects/:id/design-images", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const prompt = String(req.body?.prompt ?? "").trim();
  if (!prompt) {
    res.status(400).json({ error: "prompt is required" });
    return;
  }
  const loopId =
    typeof req.body?.loopId === "string" ? req.body.loopId.trim() : undefined;
  if (loopId) {
    const meta = readDesignLoopMeta(project.rootPath, loopId);
    if (!meta || meta.projectId !== project.id) {
      res.status(404).json({ error: "Design loop not found" });
      return;
    }
  }
  try {
    const { registry } = getRuntime(project.rootPath);
    const binding = registry.tryResolveDesignImage();
    if (!binding) {
      res.status(400).json({
        error:
          "designImage unbound — bind roles.designImage to openai-images (e.g. x/flux2-klein)",
      });
      return;
    }
    const result = await generateDesignImage({
      projectRoot: project.rootPath,
      prompt,
      endpoint: binding.endpoint,
      modelId: binding.modelId,
      loopId,
      filename:
        typeof req.body?.filename === "string"
          ? req.body.filename.trim()
          : undefined,
      width:
        typeof req.body?.width === "number" ? req.body.width : undefined,
      height:
        typeof req.body?.height === "number" ? req.body.height : undefined,
      vectorize: req.body?.vectorize === true,
    });
    if (loopId) {
      appendDesignLoopTranscript(
        project.rootPath,
        loopId,
        "assistant",
        `Generated image: ${result.relativePath}`,
      );
    }
    res.status(201).json({
      path: result.path,
      relativePath: result.relativePath,
      bytes: result.bytes,
      format: result.format,
      loopId: loopId ?? null,
      requestedSvg: result.requestedSvg ?? false,
      hint: result.hint ?? null,
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: errMsg });
  }
});

app.post("/projects/:id/design-images/vectorize", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const loopId =
    typeof req.body?.loopId === "string" ? req.body.loopId.trim() : "";
  const phaseId =
    typeof req.body?.phaseId === "string" ? req.body.phaseId.trim() : "";
  if ((loopId && phaseId) || (!loopId && !phaseId)) {
    res.status(400).json({ error: "invalid_params" });
    return;
  }
  if (loopId) {
    const meta = readDesignLoopMeta(project.rootPath, loopId);
    if (!meta || meta.projectId !== project.id) {
      res.status(404).json({ error: "Design loop not found" });
      return;
    }
  }
  if (phaseId) {
    const phase = store.getPhase(phaseId);
    if (!phase || phase.projectId !== project.id) {
      res.status(404).json({ error: "Phase not found" });
      return;
    }
  }
  let sourceFilename =
    typeof req.body?.sourceFilename === "string"
      ? req.body.sourceFilename.trim()
      : "";
  if (!sourceFilename && loopId) {
    sourceFilename =
      readDesignLoopSelections(project.rootPath, loopId).find(
        (s) => s.slot === "logo" && s.asset,
      )?.asset ?? "";
  }
  if (!sourceFilename) {
    res.status(400).json({ error: "source_not_found" });
    return;
  }
  const body = req.body ?? {};
  try {
    const result = await vectorizeDesignAsset({
      projectRoot: project.rootPath,
      loopId: loopId || undefined,
      assetsDir: phaseId
        ? `.slopcontrol/phases/${phaseId}/design/assets`
        : undefined,
      sourceFilename,
      tokensCss:
        typeof body.tokensCss === "string" ? body.tokensCss : undefined,
      palette: Array.isArray(body.palette) ? body.palette : undefined,
      maxColors: typeof body.maxColors === "number" ? body.maxColors : undefined,
      snap: body.snap === "tokens" || body.snap === "tokens+extra" ? body.snap : undefined,
      colorMap: Array.isArray(body.colorMap) ? body.colorMap : undefined,
      dropRegions: Array.isArray(body.dropRegions) ? body.dropRegions : undefined,
      variants: Array.isArray(body.variants) ? body.variants : undefined,
      variantDrop: Array.isArray(body.variantDrop) ? body.variantDrop : undefined,
      variantThicken: Array.isArray(body.variantThicken)
        ? body.variantThicken
        : undefined,
      mats:
        body.mats && typeof body.mats === "object" ? body.mats : undefined,
      filename: typeof body.filename === "string" ? body.filename : undefined,
    });
    if (loopId) {
      appendDesignLoopTranscript(
        project.rootPath,
        loopId,
        "assistant",
        `Vectorized ${result.sourceFilename} → ${basename(result.relativePath)} (${result.status})`,
      );
    }
    res.status(201).json({
      status: result.status,
      relativePath: result.relativePath,
      files: result.files,
      report: result.report,
      ...(loopId ? { loopId } : {}),
      ...(phaseId ? { phaseId } : {}),
    });
  } catch (error) {
    const code = vectorizeErrorCode(error);
    res.status(400).json({
      error: code ?? (error instanceof Error ? error.message : String(error)),
    });
  }
});

app.get("/projects/:id/design-images/search", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const q = String(req.query.q ?? req.query.query ?? "").trim();
  if (!q) {
    res.status(400).json({ error: "q is required" });
    return;
  }
  try {
    const hits = await searchDesignImages({
      query: q,
      source:
        typeof req.query.source === "string" ? req.query.source : undefined,
      page:
        typeof req.query.page === "string"
          ? Number(req.query.page)
          : undefined,
      pageSize:
        typeof req.query.pageSize === "string"
          ? Number(req.query.pageSize)
          : undefined,
    });
    res.json({ projectId: project.id, query: q, hits });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: errMsg });
  }
});

app.post("/projects/:id/design-images/search", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const q = String(req.body?.query ?? req.body?.q ?? "").trim();
  if (!q) {
    res.status(400).json({ error: "query is required" });
    return;
  }
  try {
    const hits = await searchDesignImages({
      query: q,
      source:
        typeof req.body?.source === "string" ? req.body.source : undefined,
      page: typeof req.body?.page === "number" ? req.body.page : undefined,
      pageSize:
        typeof req.body?.pageSize === "number" ? req.body.pageSize : undefined,
      licenseType:
        typeof req.body?.licenseType === "string"
          ? req.body.licenseType
          : undefined,
    });
    res.json({ projectId: project.id, query: q, hits });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: errMsg });
  }
});

app.post("/projects/:id/design-images/import", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const loopId = String(req.body?.loopId ?? "").trim();
  const openverseId = String(req.body?.openverseId ?? "").trim();
  if (!loopId || !openverseId) {
    res.status(400).json({ error: "loopId and openverseId are required" });
    return;
  }
  const meta = readDesignLoopMeta(project.rootPath, loopId);
  if (!meta || meta.projectId !== project.id) {
    res.status(404).json({ error: "Design loop not found" });
    return;
  }
  try {
    const result = await importDesignImageById({
      projectRoot: project.rootPath,
      loopId,
      openverseId,
      filename:
        typeof req.body?.filename === "string"
          ? req.body.filename.trim()
          : undefined,
    });
    appendDesignLoopTranscript(
      project.rootPath,
      loopId,
      "assistant",
      `Imported Openverse ${openverseId} → ${result.relativePath}\nAttribution: ${result.hit.attribution}`,
    );
    res.status(201).json({
      loopId,
      relativePath: result.relativePath,
      absolutePath: result.absolutePath,
      attributionPath: result.attributionPath,
      hit: result.hit,
    });
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    res.status(400).json({ error: errMsg });
  }
});

app.get("/projects/:id/design-images/:name", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const path = resolveServableDesignAsset(
    project.rootPath,
    String(req.params.name ?? ""),
  );
  if (!path) {
    res.status(404).json({ error: "Asset not found" });
    return;
  }
  sendDesignAssetFile(res, path);
});

app.get(
  "/projects/:id/design-loops/:loopId/assets/:name",
  (req, res) => {
    const project = store.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    const meta = readDesignLoopMeta(project.rootPath, req.params.loopId);
    if (!meta || meta.projectId !== project.id) {
      res.status(404).json({ error: "Design loop not found" });
      return;
    }
    const path = resolveDesignLoopAssetFile(
      project.rootPath,
      meta.id,
      String(req.params.name ?? ""),
    );
    if (!path) {
      res.status(404).json({ error: "Asset not found" });
      return;
    }
    sendDesignAssetFile(res, path);
  },
);
}
