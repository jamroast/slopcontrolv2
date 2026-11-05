/** ChangeOrchestrator stage: design-stage */
import {
  clipPromptSection,
} from "./prompt-clip.js";
import type {
  ChangeOrchestrator,
} from "./index.js";
import {
  runAgent,
} from "./agent-run.js";
import {
  classifyDerivativeOp,
  resolveVisionImagePaths,
} from "./design-assets.js";
import {
  log,
} from "./orchestrator-log.js";
import {
  appendAppendix,
  ensureDesignDir,
  extractSection,
  harvestTokensCssFromAgentOutput,
  harvestUiSpecFromAgentOutput,
  isDerivativeAssetBrief,
  isDesignComplete,
  markDesignComplete,
  parseDesignAssetBriefs,
  phaseHasUsableLogo,
  readPhaseDesignPack,
  readPhaseDoc,
  readProjectConfig,
  readUiSpec,
  writePhaseStatus,
  writeTokensCss,
  writeUiSpec,
} from "@slopcontrol/artifacts";
import {
  assertBytesMatchExtension,
  circularMaskDesignAsset,
  deriveFaviconPackFromAsset,
  deriveIconPackFromAsset,
  ensurePhaseWorktree,
  getDesignTool,
  isLogoAssetBrief,
  makeTransparentDesignAsset,
  vectorizeDesignAsset,
  vectorizeErrorCode,
  worktreeAssetTarget,
} from "@slopcontrol/coding-tools";
import {
  chatWithImages,
} from "@slopcontrol/llm";
import {
  type Phase,
  type Project,
  type Run,
  type RunStage,
} from "@slopcontrol/types";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import {
  basename,
  dirname,
  extname,
  join,
} from "node:path";

export async function startDesign(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    signal?: AbortSignal;
    /** When true, re-run design even if DESIGN_COMPLETE + UI-SPEC already exist. */
    force?: boolean;
  }
) : Promise<{ stage: RunStage; worktreePath?: string; worktreeBranch?: string }> {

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
        dataDir: orch.ctx.dataDir,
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
      dataDir: orch.ctx.dataDir,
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
      orch.ctx.agents.designAgent,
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
    const imageBinding = orch.ctx.registry.tryResolveDesignImage(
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

    const vision = orch.ctx.registry.tryResolveDesignVision(config.roleBindings);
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
