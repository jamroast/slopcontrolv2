/** ChangeOrchestrator stage: design-loop-stage */
import {
  clipPromptSection,
} from "./prompt-clip.js";
import type {
  ChangeOrchestrator,
  DesignLoopGenerateInput,
} from "./index.js";
import {
  runAgentLiveTurn,
} from "./agent-run.js";
import {
  LiveTurnInterruptedError,
} from "./ask-stream.js";
import {
  designLoopNeedsMediaTools,
} from "./orchestrator-shared.js";
import {
  CONTINUE_INTENT_DEFAULT,
  type ContinueIntent,
  type DependencyIntent,
  applyContinueIntentToScope,
  applyPinnedDesignElementsToMock,
  buildCrossProjectCatalog,
  buildLiveSiteInventory,
  buildSiblingBrandRefPack,
  composeDesignLoopVersionNotes,
  continueIntentAllowsLogoSwap,
  defaultProductScope,
  descriptionMentionsBrandTheming,
  designMockHtmlIsComplete,
  detectMockDrift,
  detectShareSourceFromText,
  dominantMockLogoAsset,
  ensureSlopcontrolDir,
  extractElementBodyHtml,
  extractHtmlDocument,
  extractSiblingProjectPaths,
  extractThemeContractFromHtml,
  fallbackContinueIntentFromText,
  formatBrandAssetsPromptBlock,
  formatConceptualModelPromptBlock,
  formatContinueIntentPromptBlock,
  formatDesignElementsPromptBlock,
  formatDesignLoopReviseBlock,
  formatDesignLoopSelectionsPromptBlock,
  formatLiveSiteInventoryPromptBlock,
  formatProjectPriorDesignPromptBlock,
  formatSharedDesignPromptBlock,
  getDesignLoopScope,
  getDesignLoopSelections,
  hardMockDriftIssues,
  importDesignElementIntoLoop,
  importDesignShareIntoLoop,
  importProjectBrandAssetsIntoLoop,
  importProjectPriorDesignIntoLoop,
  listElementsToAutoImport,
  maybeAutoPinDominantLogoFromMock,
  maybeAutoPinFromOperatorMessage,
  patchMockForAssetContinue,
  patchMockNavFromInventory,
  pickProjectBrandAssets,
  pickProjectPriorDesign,
  pinDesignLoopLogoAsset,
  readBlueprint,
  readDesignLoopElements,
  readDesignLoopMeta,
  readDesignLoopMockHtml,
  readProjectBrandAssetsImport,
  readProjectPriorDesignImport,
  readShareableDesign,
  readSharedDesignImport,
  refreshDesignLoopConcepts,
  resolveDesignElement,
  resolveDesignLoopGenerateFallback,
  resolveDesignShareSource,
  resolveShareSourceFromRegistryPackage,
  scaffoldDesignLoopMock,
  seedMarketingDesignLoop,
  softMockDriftIssues,
  stripExtraThemeTogglesOutsideMenubar,
  unpinDesignElementsFromLoop,
  unpinDesignLoopSelection,
  withUpdatedScope,
  writeDesignLoopMeta,
  writeLiveSiteInventory,
} from "@slopcontrol/artifacts";
import {
  circularMaskDesignAsset,
  deriveIconPackFromAsset,
  makeTransparentDesignAsset,
} from "@slopcontrol/coding-tools";
import {
  buildElementHonorSnippets,
  classifyContinueIntentViaLlm,
  classifyDependencyIntentViaLlm,
  classifyElementHonorViaLlm,
  tryMenubarEmbedSimilarity,
} from "@slopcontrol/llm";
import {
  log as slog,
} from "@slopcontrol/types";
import {
  existsSync,
  readFileSync,
} from "node:fs";
import {
  basename,
  join,
} from "node:path";

export async function designLoopGenerate(
  orch: ChangeOrchestrator,
  input: DesignLoopGenerateInput
) : Promise<{
    html: string;
    notes: string;
    usedScaffold: boolean;
    /** Operator-facing chat reply (not the HTML dump). */
    reply: string;
    /** True for review-only turns — caller must NOT write a new version. */
    noChange?: boolean;
  }> {

    const { project, loopId, brief, message, previousHtml, version } = input;
    ensureSlopcontrolDir(project.rootPath);
    const isContinue = version > 1 || Boolean(previousHtml?.trim());
    const desc = [brief, message ?? ""].filter(Boolean).join("\n");
    const continueText = message?.trim() || desc;
    const finishDesign = (opts: {
      html: string;
      notes: string;
      usedScaffold: boolean;
      reply?: string;
      noChange?: boolean;
    }) => ({
      html: opts.html,
      notes: opts.notes,
      usedScaffold: opts.usedScaffold,
      ...(opts.noChange ? { noChange: true as const } : {}),
      reply:
        (opts.reply ?? opts.notes).trim() ||
        `Design loop v${version} updated.`,
    });

    // Primary classification: LLM → structured ContinueIntent (start + continue).
    // Regex fallback only when registry/LLM unavailable.
    const classifyText = isContinue ? continueText : brief || desc;
    let continueIntent: ContinueIntent = CONTINUE_INTENT_DEFAULT;
    {
      const fallbackOnce = fallbackContinueIntentFromText(classifyText);
      const startFallback: ContinueIntent =
        !fallbackOnce.adoptTheme &&
        !fallbackOnce.reuseProjectDesign &&
        (fallbackOnce.scope === "sections" ||
          fallbackOnce.scope === "review") &&
        fallbackOnce.targets.length === 0
          ? {
              ...CONTINUE_INTENT_DEFAULT,
              scope: "full_revise",
              preserveChrome: false,
            }
          : { ...fallbackOnce, preserveChrome: false };
      try {
        const { endpoint, modelId } = orch.ctx.registry.resolveEndpointForRole(
          "classification",
        );
        const classifyOnce = () =>
          classifyContinueIntentViaLlm({
            endpoint,
            modelId,
            message: classifyText,
            brief: isContinue ? brief : undefined,
            isStart: !isContinue,
            timeoutMs: 90_000,
          });
        try {
          continueIntent = await classifyOnce();
        } catch (firstErr) {
          const msg =
            firstErr instanceof Error ? firstErr.message : String(firstErr);
          if (/abort|timed out/i.test(msg)) {
            slog.warn("design-loop", "continue intent LLM aborted; retrying once", {
              loopId,
              isStart: !isContinue,
              error: msg,
            });
            continueIntent = await classifyOnce();
          } else {
            throw firstErr;
          }
        }
      } catch (err) {
        slog.warn("design-loop", "continue intent LLM failed; regex fallback", {
          loopId,
          isStart: !isContinue,
          error: err instanceof Error ? err.message : String(err),
        });
        continueIntent = isContinue ? fallbackOnce : startFallback;
      }
    }

    const marketingPlaceholder = /Landing placeholder opened by marketing loop/i.test(
      previousHtml ?? "",
    );
    const composeFromLibrary =
      readDesignLoopMeta(project.rootPath, loopId)?.composeFromLibrary === true;
    if (composeFromLibrary && marketingPlaceholder) {
      continueIntent = {
        ...continueIntent,
        scope: "full_revise",
        preserveChrome: false,
        inventLogo: false,
      };
    }

    // Review-only continue: the operator asked for analysis, not a revision
    // ("review the design", "does it meet requirements"). Do NOT regenerate —
    // return the current mock unchanged; the caller skips the version bump.
    // (A review once auto-bumped a new version whose regenerate saw a
    // truncated prior mock and rebuilt the missing half from stale memory.)
    if (isContinue && continueIntent.scope === "review") {
      const prior =
        previousHtml?.trim() ||
        readDesignLoopMockHtml(project.rootPath, loopId, version - 1) ||
        "";
      return finishDesign({
        html: prior,
        notes: "Review-only request — mock unchanged.",
        usedScaffold: false,
        reply:
          "Review-only request — the mock was not regenerated and no new version was created. " +
          "Review the current mock, then tell me the specific changes you want.",
        noChange: true,
      });
    }

    // Conceptual model scope from structured intent (no chat regex classify).
    {
      const metaNow = readDesignLoopMeta(project.rootPath, loopId);
      if (metaNow) {
        const priorScope = getDesignLoopScope(metaNow);
        const nextScope = isContinue
          ? applyContinueIntentToScope(
              priorScope,
              continueIntent,
              message?.trim() || desc,
            )
          : continueIntent.designScope?.kind ||
              continueIntent.designScope?.focus
            ? applyContinueIntentToScope(
                defaultProductScope("start"),
                continueIntent,
                brief || desc,
              )
            : defaultProductScope("start");
        if (
          nextScope.kind !== priorScope.kind ||
          nextScope.focus !== priorScope.focus ||
          !metaNow.scope
        ) {
          writeDesignLoopMeta(
            project.rootPath,
            withUpdatedScope(metaNow, nextScope),
          );
          slog.info("design-loop", "conceptual model scope updated", {
            loopId,
            kind: nextScope.kind,
            focus: nextScope.focus,
            preserve: nextScope.preserve,
          });
        }
      }
    }

    // Invent/replace: clear prior logo pin so generate_image + force-pin cannot
    // restore the superseded mark. Skip when asset recipe edits the existing pin.
    if (
      isContinue &&
      continueIntent.inventLogo &&
      !(continueIntent.assetOps?.length > 0)
    ) {
      try {
        unpinDesignLoopSelection({
          projectRoot: project.rootPath,
          loopId,
          slot: "logo",
        });
        slog.info("design-loop", "unpinned logo for invent continue", {
          loopId,
        });
      } catch {
        /* best-effort */
      }
    } else if (message?.trim()) {
      const pinnedByChat = maybeAutoPinFromOperatorMessage({
        projectRoot: project.rootPath,
        loopId,
        message,
      });
      if (pinnedByChat) {
        const logo = getDesignLoopSelections(pinnedByChat).find(
          (s) => s.slot === "logo",
        );
        slog.info("design-loop", "chat pinned selection", {
          loopId,
          slot: logo?.slot ?? "logo",
          asset: logo?.asset,
          conceptId: logo?.conceptId,
        });
      }
    }
    if (
      isContinue &&
      previousHtml?.trim() &&
      !continueIntent.inventLogo
    ) {
      maybeAutoPinDominantLogoFromMock({
        projectRoot: project.rootPath,
        loopId,
        previousHtml,
      });
    }
    try {
      refreshDesignLoopConcepts({
        projectRoot: project.rootPath,
        loopId,
        version: Math.max(1, version - (isContinue ? 1 : 0)),
      });
    } catch {
      /* catalog best-effort */
    }

    let pinnedLogo =
      getDesignLoopSelections(
        readDesignLoopMeta(project.rootPath, loopId),
      ).find((s) => s.slot === "logo")?.asset ?? null;

    // Live site inventory (nav/tokens/routes/assets) — authoritative for mocks.
    let siteInventory = buildLiveSiteInventory(project.rootPath);
    try {
      siteInventory = writeLiveSiteInventory(
        project.rootPath,
        loopId,
        siteInventory,
      );
    } catch {
      /* best-effort persist */
    }
    // siteInventoryBlock rebuilt after share import (authority depends on SHARED).
    let siteInventoryBlock = formatLiveSiteInventoryPromptBlock(siteInventory);

    // Facet carve-outs from the operator's intent: what is being REPLACED on
    // this loop. Everything else inherits by default.
    const excludeFacets = continueIntent.replaceDesignFacets;

    // Brand assets carry BY DEFAULT: pinned assets from the latest accepted/
    // implemented loop seed every fresh loop (strict — pins only, accepted
    // loops only). The intent's replaceDesignFacets carve out the logo pin
    // ("new logo") and/or non-logo graphics ("new graphics").
    if (composeFromLibrary) {
      try {
        seedMarketingDesignLoop({
          projectRoot: project.rootPath,
          loopId,
          projectId: project.id,
          dataDir: input.dataDir ?? orch.ctx.dataDir,
          listProjects: input.listProjects,
        });
      } catch (err) {
        slog.warn("design-loop", "marketing design seed failed", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    let brandAssetsImport = readProjectBrandAssetsImport(
      project.rootPath,
      loopId,
    );
    if (!brandAssetsImport) {
      try {
        const brand = pickProjectBrandAssets(project.rootPath, {
          excludeLoopId: loopId,
        });
        if (brand) {
          brandAssetsImport = importProjectBrandAssetsIntoLoop({
            projectRoot: project.rootPath,
            loopId,
            brand,
            excludeFacets,
          });
          slog.info("design-loop", "carried pinned brand assets", {
            loopId,
            sourceLoopId: brand.sourceLoopId,
            assets: brandAssetsImport.assets,
            excluded: excludeFacets,
          });
        }
      } catch (err) {
        slog.warn("design-loop", "brand asset carry failed", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    const brandAssetsBlock = formatBrandAssetsPromptBlock(brandAssetsImport);

    // Deterministic icon-pack derive + patch before any agent rewrite.
    let workingPreviousHtml =
      composeFromLibrary && marketingPlaceholder ? "" : previousHtml;
    // Same-project prior design (theme tokens + mock + logos) inherits BY
    // DEFAULT on fresh loops — operators should not have to ask. Overrides:
    // freshDesign (clean slate) skips it entirely; replaceDesignFacets carve
    // out theme/layout/logo; an explicit sibling adoption takes precedence
    // (SHARED DESIGN outranks PRIOR DESIGN below).
    let priorDesignImport = readProjectPriorDesignImport(project.rootPath, loopId);
    const siblingIntent = Boolean(
      continueIntent.adoptTheme ||
        continueIntent.adoptChrome ||
        continueIntent.shareFrom?.trim(),
    );
    const wantsPriorDesign = !continueIntent.freshDesign && !siblingIntent;
    if (wantsPriorDesign && !priorDesignImport) {
      try {
        const prior = pickProjectPriorDesign(project.rootPath, {
          excludeLoopId: loopId,
        });
        if (prior) {
          priorDesignImport = importProjectPriorDesignIntoLoop({
            projectRoot: project.rootPath,
            loopId,
            prior,
            excludeFacets,
          });
          slog.info("design-loop", "seeded prior project design", {
            loopId,
            kind: prior.kind,
            sourceLoopId: prior.loopId,
            sourcePhaseId: prior.phaseId,
            hasMock: Boolean(priorDesignImport.mockHtml?.trim()),
            tokenChars: priorDesignImport.tokensCss.length,
            excluded: excludeFacets,
          });
        } else {
          slog.info("design-loop", "no prior design found to inherit", {
            loopId,
          });
        }
      } catch (err) {
        slog.warn("design-loop", "prior project design seed failed", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    // Facet filters can hollow out an import (e.g. only logos were available
    // and "logo" is being replaced) — treat an empty record as no import.
    if (
      priorDesignImport &&
      !priorDesignImport.tokensCss.trim() &&
      !priorDesignImport.mockHtml?.trim() &&
      !priorDesignImport.logoAssetPaths.length
    ) {
      priorDesignImport = null;
    }
    if (
      !composeFromLibrary &&
      !workingPreviousHtml?.trim() &&
      priorDesignImport?.mockHtml?.trim()
    ) {
      workingPreviousHtml = priorDesignImport.mockHtml;
    }
    let assetPatchNotes = "";
    // LLM-first: run only assetOps from classified intent (LLM success or
    // full regex fallback after classify failure). Never re-infer from chat.
    const assetOps =
      !continueIntent.inventLogo && continueIntent.assetOps?.length
        ? continueIntent.assetOps
        : [];
    if (isContinue && assetOps.length && workingPreviousHtml?.trim()) {
      let primaryLogo = pinnedLogo ?? undefined;
      for (const op of assetOps) {
        try {
          if (op === "make_transparent") {
            const source =
              primaryLogo ||
              dominantMockLogoAsset(workingPreviousHtml) ||
              undefined;
            if (!source) {
              slog.warn("design-loop", "make_transparent skipped; no logo asset", {
                loopId,
              });
              continue;
            }
            const result = await makeTransparentDesignAsset({
              projectRoot: project.rootPath,
              loopId,
              sourceFilename: source,
            });
            const outName = basename(result.relativePath);
            primaryLogo = outName;
            pinDesignLoopLogoAsset({
              projectRoot: project.rootPath,
              loopId,
              asset: outName,
              label: outName.replace(/\.[^.]+$/, ""),
            });
            workingPreviousHtml = patchMockForAssetContinue({
              previousHtml: workingPreviousHtml,
              loopId,
              primaryLogoAsset: outName,
            });
            const fallbackNote = result.usedCircularFallback
              ? " (circular fallback)"
              : "";
            assetPatchNotes = [
              assetPatchNotes,
              `Alpha ${outName} from ${result.sourceFilename}${fallbackNote}.`,
            ]
              .filter(Boolean)
              .join(" ");
            slog.info("design-loop", "asset recipe make_transparent", {
              loopId,
              source: result.sourceFilename,
              out: outName,
              usedCircularFallback: result.usedCircularFallback ?? false,
              keyRgb: result.keyRgb,
              threshold: result.threshold,
            });
          } else if (op === "circular_mask") {
            const source =
              primaryLogo ||
              dominantMockLogoAsset(workingPreviousHtml) ||
              undefined;
            if (!source) {
              slog.warn("design-loop", "circular_mask skipped; no logo asset", {
                loopId,
              });
              continue;
            }
            const result = await circularMaskDesignAsset({
              projectRoot: project.rootPath,
              loopId,
              sourceFilename: source,
            });
            const outName = basename(result.relativePath);
            primaryLogo = outName;
            pinDesignLoopLogoAsset({
              projectRoot: project.rootPath,
              loopId,
              asset: outName,
              label: outName.replace(/\.[^.]+$/, ""),
            });
            workingPreviousHtml = patchMockForAssetContinue({
              previousHtml: workingPreviousHtml,
              loopId,
              primaryLogoAsset: outName,
            });
            assetPatchNotes = [
              assetPatchNotes,
              `Circular cut-out ${outName} from ${result.sourceFilename}.`,
            ]
              .filter(Boolean)
              .join(" ");
            slog.info("design-loop", "asset recipe circular_mask", {
              loopId,
              source: result.sourceFilename,
              out: outName,
            });
          } else if (op === "derive_icon_pack") {
            const pack = await deriveIconPackFromAsset({
              projectRoot: project.rootPath,
              loopId,
              preferredFilename: primaryLogo ?? undefined,
              prefix: `icon-v${version}`,
            });
            primaryLogo = pack.sourceFilename || primaryLogo;
            workingPreviousHtml = patchMockForAssetContinue({
              previousHtml: workingPreviousHtml,
              loopId,
              primaryLogoAsset: pack.sourceFilename || primaryLogo,
              iconPackFiles: pack.files,
            });
            const redirectNote = pack.redirectedFrom
              ? ` (source redirected from ${pack.redirectedFrom} → ${pack.sourceFilename})`
              : "";
            assetPatchNotes = [
              assetPatchNotes,
              `Icon pack ${pack.files.length} sizes from ${pack.sourceFilename}${redirectNote}.`,
            ]
              .filter(Boolean)
              .join(" ");
            slog.info("design-loop", "asset recipe derive_icon_pack", {
              loopId,
              source: pack.sourceFilename,
              sizes: pack.files.length,
            });
          }
        } catch (err) {
          slog.warn("design-loop", `asset recipe ${op} failed; continuing`, {
            loopId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      // Refresh pin after recipe for later prompt / force-pin.
      pinnedLogo =
        getDesignLoopSelections(
          readDesignLoopMeta(project.rootPath, loopId),
        ).find((s) => s.slot === "logo")?.asset ?? pinnedLogo;
    }

    // Deterministic nav align from live inventory (no agent rewrite).
    if (
      isContinue &&
      continueIntent.navAlign &&
      workingPreviousHtml?.trim() &&
      siteInventory.nav.length > 0
    ) {
      workingPreviousHtml = patchMockNavFromInventory(
        workingPreviousHtml,
        siteInventory.nav,
      );
      const navNote = `Nav aligned to live site: ${siteInventory.nav
        .map((n) => n.label)
        .join(", ")}.`;
      assetPatchNotes = [assetPatchNotes, navNote].filter(Boolean).join(" ");
      const navHtml = pinnedLogo
        ? patchMockForAssetContinue({
            previousHtml: workingPreviousHtml,
            loopId,
            primaryLogoAsset: pinnedLogo,
          })
        : workingPreviousHtml;
      return finishDesign({
        html: navHtml,
        notes: `${assetPatchNotes} Prior layout/shell preserved.`,
        usedScaffold: false,
      });
    }

    // Skip agent rewrite when asset-only OR preserve-only (no nav-align left to do).
    if (
      isContinue &&
      workingPreviousHtml?.trim() &&
      (continueIntent.scope === "assets_only" ||
        (continueIntent.preserveChrome &&
          continueIntent.wantsAssetEdit &&
          (continueIntent.assetOps?.length > 0 ||
            /\bicon\s*pack|favicon|browser\s*pack|alpha|transparent\b/i.test(
              message ?? desc,
            )) &&
          !continueIntent.navAlign))
    ) {
      const assetHtml = pinnedLogo
        ? patchMockForAssetContinue({
            previousHtml: workingPreviousHtml,
            loopId,
            primaryLogoAsset: pinnedLogo,
          })
        : workingPreviousHtml;
      return finishDesign({
        html: assetHtml,
        notes: `Asset-only continue: ${assetPatchNotes || "prior mock preserved"}. Prior layout/nav/shell preserved.`,
        usedScaffold: false,
      });
    }

    const wantThemeExcerpts =
      !isContinue || descriptionMentionsBrandTheming(desc);
    // Project brand tokens/logos/landing are covered by LIVE SITE inventory.
    const siblingPack = buildSiblingBrandRefPack({
      projectRoot: project.rootPath,
      description: desc,
      includeTokenExcerpts: wantThemeExcerpts,
    });
    const blueprint =
      isContinue ? "" : readBlueprint(project.rootPath);
    const reviseBlock = workingPreviousHtml?.trim()
      ? formatDesignLoopReviseBlock({
          projectRoot: project.rootPath,
          projectId: project.id,
          loopId,
          previousHtml: workingPreviousHtml,
          maxHtmlChars: 96_000,
        })
      : "(no previous mock — create v1)";
    const selectionsBlock = formatDesignLoopSelectionsPromptBlock({
      projectRoot: project.rootPath,
      loopId,
      version: previousHtml ? Math.max(1, version - 1) : version,
      inventLogo: continueIntent.inventLogo,
    });
    const needsMedia = designLoopNeedsMediaTools(continueIntent);
    const needsEdit =
      continueIntent.wantsAssetEdit && !continueIntent.inventLogo;
    const modeBlock =
      isContinue ||
      continueIntent.reuseProjectDesign ||
      continueIntent.freshDesign ||
      continueIntent.replaceDesignFacets.length > 0 ||
      continueIntent.adoptTheme ||
      continueIntent.adoptChrome ||
      continueIntent.inventLogo
        ? formatContinueIntentPromptBlock(continueIntent)
        : "";

    // Sibling share: gated by structured adoptTheme / adoptChrome / shareFrom / absolute path.
    // Resolver may match registered names; intent is never inferred from palette alone.
    // (reuseProjectDesign no longer gates this out — same-project inherit is the
    // default, and an explicit sibling adoption takes precedence over it.)
    const shareText = (isContinue ? message : brief || desc)?.trim() ?? "";
    let siblingShareImported = false;
    if (shareText) {
      const mentionsPath = extractSiblingProjectPaths(shareText).length > 0;
      const wantsSharedDesign =
        continueIntent.adoptTheme ||
        continueIntent.adoptChrome ||
        Boolean(continueIntent.shareFrom?.trim()) ||
        mentionsPath;
      if (wantsSharedDesign) {
        const hint = continueIntent.shareFrom?.trim() ?? "";
        let detected =
          hint.length > 0
            ? resolveDesignShareSource({
                targetRoot: project.rootPath,
                fromName: hint.startsWith("/") ? undefined : hint,
                fromRootPath: hint.startsWith("/") ? hint : undefined,
                listProjects: input.listProjects,
                findProjectByRootPath: input.findProjectByRootPath,
              })
            : null;
        if (!detected) {
          // Registry package→project link (deterministic, authoritative).
          detected = resolveShareSourceFromRegistryPackage({
            targetRoot: project.rootPath,
            text: shareText,
            dataDir: input.dataDir ?? orch.ctx.dataDir,
            listProjects: input.listProjects,
            findProjectByRootPath: input.findProjectByRootPath,
          });
        }
        if (!detected && !hint) {
          // Only regex-guess when the LLM produced no shareFrom. A set shareFrom
          // that fails exact resolution means the project isn't registered — do
          // NOT guess a different (wrong) project via regex.
          detected = detectShareSourceFromText({
            targetRoot: project.rootPath,
            text: shareText,
            listProjects: input.listProjects,
            findProjectByRootPath: input.findProjectByRootPath,
          });
        }
        if (detected) {
          try {
            const share = readShareableDesign(detected);
            if (share) {
              importDesignShareIntoLoop({
                targetRoot: project.rootPath,
                loopId,
                share,
              });
              siblingShareImported = true;
              slog.info("design-loop", "auto-imported shared design from chat", {
                loopId,
                from: detected.name ?? detected.rootPath,
              });
            } else {
              slog.warn("design-loop", "chat named a source with nothing shareable", {
                loopId,
                from: detected.name ?? detected.rootPath,
              });
            }
          } catch (err) {
            slog.warn("design-loop", "auto design-share import failed", {
              loopId,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        } else if (
          continueIntent.adoptTheme ||
          continueIntent.adoptChrome ||
          mentionsPath
        ) {
          slog.warn("design-loop", "adopt-theme intent but no resolvable source in message", {
            loopId,
            shareFrom: hint || undefined,
          });
        }
      }
    }

    // Cross-project SHARED DESIGN outranks LIVE SITE; PRIOR DESIGN same for same-project reuse.
    const sharedImport = readSharedDesignImport(project.rootPath, loopId);
    const sharedDesignBlock = formatSharedDesignPromptBlock(sharedImport);
    // When sibling was just imported, prefer SHARED; otherwise expose PRIOR DESIGN.
    const priorDesignBlock =
      siblingShareImported || sharedDesignBlock
        ? ""
        : formatProjectPriorDesignPromptBlock(priorDesignImport);
    const sharedDesignActive =
      Boolean(sharedDesignBlock) ||
      Boolean(priorDesignBlock) ||
      Boolean(brandAssetsImport?.assets.length) ||
      continueIntent.adoptTheme ||
      continueIntent.adoptChrome ||
      continueIntent.reuseProjectDesign;
    siteInventoryBlock = formatLiveSiteInventoryPromptBlock(siteInventory, 6_500, {
      sharedDesignActive,
    });
    if (sharedDesignBlock) {
      slog.info("design-loop", "shared design import active", {
        loopId,
        from: sharedImport?.source.name ?? sharedImport?.source.rootPath,
      });
    } else if (priorDesignBlock) {
      slog.info("design-loop", "prior project design active", {
        loopId,
        kind: priorDesignImport?.kind,
        sourceLoopId: priorDesignImport?.sourceLoopId,
      });
    }

    // Shared design elements: DependencyIntent (multi + import-all), not agent MCP.
    // adoptChrome also ensures theme-toggle from shareFrom when resolvable.
    {
      const elText = (isContinue ? message : brief || desc)?.trim() ?? "";
      if (elText || continueIntent.adoptChrome) {
        try {
          let depIntent: DependencyIntent | null = null;
          if (elText) {
            try {
              const { endpoint, modelId } =
                orch.ctx.registry.resolveEndpointForRole("classification");
              depIntent = await classifyDependencyIntentViaLlm({
                endpoint,
                modelId,
                message: elText,
                timeoutMs: 90_000,
              });
            } catch (err) {
              slog.error(
                "design-loop",
                "dependency intent LLM failed; no regex fallback",
                { error: err instanceof Error ? err.message : String(err) },
              );
              depIntent = null;
            }
          }
          const catalog = buildCrossProjectCatalog({
            targetRoot: project.rootPath,
            dataDir: input.dataDir ?? orch.ctx.dataDir,
            listProjects: input.listProjects,
          });
          const toImport = depIntent
            ? listElementsToAutoImport({
                intent: depIntent,
                catalog,
                message: elText,
              })
            : [];
          if (
            continueIntent.adoptChrome &&
            !toImport.some((e) => e.id === "theme-toggle")
          ) {
            toImport.push({
              id: "theme-toggle",
              fromProject:
                continueIntent.shareFrom?.trim() ||
                depIntent?.importAllElementsFrom ||
                undefined,
            });
          }
          if (
            continueIntent.adoptChrome &&
            !toImport.some((e) => e.id === "menubar") &&
            (depIntent?.importAllElementsFrom ||
              continueIntent.shareFrom?.trim())
          ) {
            toImport.push({
              id: "menubar",
              fromProject:
                continueIntent.shareFrom?.trim() ||
                depIntent?.importAllElementsFrom ||
                undefined,
            });
          }
          for (const item of toImport) {
            const from = item.fromProject?.trim();
            const elBundle = resolveDesignElement({
              elementId: item.id,
              targetRoot: project.rootPath,
              dataDir: input.dataDir ?? orch.ctx.dataDir,
              listProjects: input.listProjects,
              origin: from
                ? from.toLowerCase() === "registry"
                  ? "registry"
                  : `project:${from}`
                : undefined,
            });
            if (elBundle) {
              importDesignElementIntoLoop({
                targetRoot: project.rootPath,
                loopId,
                bundle: elBundle,
                origin: elBundle.meta.sourceRootPath ? "project" : "registry",
                sourceName: elBundle.meta.sourceRootPath
                  ? basename(elBundle.meta.sourceRootPath)
                  : from || "registry",
                dataDir: input.dataDir ?? orch.ctx.dataDir,
                consumerProjectId: project.id,
                listProjects: input.listProjects,
              });
              slog.info("design-loop", "auto-imported shared element from chat", {
                loopId,
                elementId: elBundle.meta.id,
                version: elBundle.meta.version,
                reason: depIntent?.importAllElementsFrom
                  ? "import_all"
                  : depIntent
                    ? "dependency_intent"
                    : "adopt_chrome",
              });
            } else {
              slog.warn(
                "design-loop",
                "shared element not found in sibling/registry (extract/publish first)",
                {
                  loopId,
                  elementId: item.id,
                  from: from || undefined,
                },
              );
            }
          }
          // Landing import-all: drop stale dashboard pins so apply/judge aren't poisoned.
          {
            const priorHtmlForDash =
              workingPreviousHtml ?? previousHtml ?? "";
            const priorHasDashboardEarly =
              /\b(?:dashboard-layout|dashboard-shell|dashboard-sidebar)\b/i.test(
                priorHtmlForDash,
              );
            if (
              depIntent?.importAllElementsFrom &&
              !priorHasDashboardEarly &&
              !/\bdashboard\b/i.test(elText)
            ) {
              const kept = unpinDesignElementsFromLoop({
                projectRoot: project.rootPath,
                loopId,
                elementIds: ["dashboard-shell", "dashboard-sidebar"],
              });
              slog.info(
                "design-loop",
                "pruned stale dashboard element pins for landing import-all",
                {
                  loopId,
                  remaining: kept.map((e) => e.id),
                },
              );
            }
          }
        } catch (err) {
          slog.warn("design-loop", "element auto-import failed", {
            loopId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
    const loopMetaForScope = readDesignLoopMeta(project.rootPath, loopId);
    const conceptualScope = getDesignLoopScope(loopMetaForScope);
    // A dashboard-surface loop (screen focus "dashboard" or a dashboard brief)
    // must apply the pinned dashboard-shell/dashboard-sidebar elements. The
    // element-merger otherwise only applies them when the agent's raw HTML
    // already contains a dashboard-* class token — which sections-only renders
    // (and v2/v3/v4 here) omit, so the shell/sidebar keep getting dropped.
    const isDashboardSurface =
      conceptualScope?.focus === "dashboard" ||
      /\bdashboard\b/i.test(conceptualScope?.focus ?? "") ||
      /\bdashboard\b/i.test(brief ?? "");
    const loopElements = readDesignLoopElements(project.rootPath, loopId);
    // Prompt: prefer landing chrome snippets; omit dashboard bodies unless the
    // loop is a dashboard surface (scope/brief) or the prior mock has them.
    const priorHasDashboard = /\b(?:dashboard-layout|dashboard-shell|dashboard-sidebar)\b/i.test(
      workingPreviousHtml ?? previousHtml ?? "",
    );
    const elementsForPrompt =
      isDashboardSurface || priorHasDashboard
        ? loopElements
        : loopElements.filter((e) => !/^dashboard-/i.test(e.id));
    const elementsBlock = formatDesignElementsPromptBlock(elementsForPrompt, {
      projectRoot: project.rootPath,
      loopId,
    });

    const inventCount = continueIntent.inventLogo
      ? Math.max(1, Math.min(12, continueIntent.inventLogoCount ?? 1))
      : 1;
    const htmlReturnRule = composeFromLibrary
      ? "Return a short rationale then a complete self-contained HTML document in a ```html fence. Embed every SHARED ELEMENTS snippet and the pinned logo file. Do not invent a replacement menubar, theme control, sign-in, or logo. Do not revise an older dashboard into this page."
      : continueIntent.scope === "assets_only" || continueIntent.scope === "nav_align"
        ? "Prefer MOCK_ASSETS_ONLY (no full HTML). If you return HTML, keep prior mock; only asset src / icon-pack / LIVE SITE nav updates."
        : continueIntent.inventLogo && inventCount > 1
          ? `Return a complete HTML document based on the prior mock — call generate_image (inventNew=true) exactly ${inventCount} times with distinct styles/filenames; embed a logo-card / Concept grid of all ${inventCount} variants; do NOT pin_logo. Nav must match LIVE SITE.`
          : continueIntent.inventLogo
            ? "Return a complete HTML document based on the prior mock — invent a NEW logo via generate_image (inventNew=true) + pin_logo; do not re-embed the superseded pin. Nav must match LIVE SITE."
          : continueIntent.scope === "full_revise"
            ? "Return a short rationale (1–3 sentences) then a complete self-contained HTML document in a ```html fence. Nav must match LIVE SITE inventory."
            : "Return a complete HTML document based on the prior mock — preserve hero, tokens, shell, and pinned logos; change only requested sections/targets. Nav must match LIVE SITE.";

    const priorMockForTheme =
      workingPreviousHtml?.trim() ||
      previousHtml?.trim() ||
      (version > 1
        ? readDesignLoopMockHtml(project.rootPath, loopId, version - 1)
        : null) ||
      "";
    const themeFromPrior = priorMockForTheme
      ? extractThemeContractFromHtml(priorMockForTheme, {
          request: brief,
          notes: message ?? "",
        })
      : extractThemeContractFromHtml("", {
          request: `${brief}\n${message ?? ""}`,
        });
    // Soft theme contract from ask text when mock not yet dual-mode
    const themeForPrompt =
      themeFromPrior ??
      (/\bdark\b/i.test(desc) && /\blight\b/i.test(desc)
        ? extractThemeContractFromHtml(
            `<html data-theme="dark"><style>:root{--background:#0A0A0A;--foreground:#F5F0E8}[data-theme="light"]{--background:#FDF8F3;--foreground:#1A1510}</style><button class="theme-toggle">Dark / Light</button></html>`,
            { request: desc },
          )
        : null);
    const conceptualModelBlock = formatConceptualModelPromptBlock({
      scope: conceptualScope,
      theme: themeForPrompt,
      forMock: true,
    });

    const authorityCritical = sharedDesignBlock
      ? "CRITICAL: SHARED DESIGN (or adopt-theme sibling excerpts) is authoritative for palette, tokens, dual theme, and logos. LIVE SITE is authoritative for nav labels/hrefs, routes, and extracted screen copy only — do not invent menu items or purple/cream palettes. For screens with extracted headings/columns/fields/buttons, use that copy verbatim."
      : priorDesignBlock
        ? "CRITICAL: PRIOR DESIGN (this project's existing theming / DESIGN_PACK) is authoritative for palette, tokens, dual theme, and logos. Revise from the prior mock when provided. LIVE SITE is authoritative for nav labels/hrefs, routes, and extracted screen copy only — do not invent a new purple/cream palette."
        : sharedDesignActive
          ? "CRITICAL: Shared/prior design authority applies for palette and tokens. LIVE SITE wins for nav/routes/screen copy only."
          : "CRITICAL: LIVE SITE inventory below is authoritative for nav labels/hrefs, routes, tokens, logos, and extracted screen copy / entity fields. Do not invent menu items. For screens with extracted headings/columns/fields/buttons, use that copy verbatim — do not lorem-ipsum. Invent content only for routes with no extraction. Sibling cues are secondary.";

    const prompt = `Design loop ${loopId} — produce version v${version} mock HTML.

${authorityCritical}
Current loopId (required for media tools): ${loopId}
${modeBlock ? `${modeBlock}\n` : ""}${conceptualModelBlock}

${needsEdit
  ? "Operator asked for an IMAGE EDIT (alpha/icon pack/resize). Call make_transparent / derive_icon_pack / resize_image — do NOT generate_image. Prefer pinned / true RGBA sources."
  : continueIntent.inventLogo && inventCount > 1
    ? `Operator asked for ${inventCount} NEW logo variants. Call generate_image with inventNew=true exactly ${inventCount} times (distinct styles/filenames), embed a logo-card / Concept grid of all of them, and do NOT pin_logo — operator will choose later.`
    : continueIntent.inventLogo
    ? "Operator asked for a NEW logo. Call generate_image with inventNew=true, embed the new relativePath, then pin_logo that filename. Do not reuse the superseded pin."
    : composeFromLibrary
      ? "This marketing landing composes from SHARED ELEMENTS and the pinned logo already in this loop. Reuse the existing palette. Do not invent a new brand system and do not turn an older dashboard mock into the page."
    : priorDesignImport || brandAssetsImport?.assets.length
      ? "This loop inherits the project's current design (PRIOR DESIGN / BRAND ASSETS above — no express reuse ask needed). Prefer those tokens/logos and revise from the prior mock — do not invent a new brand system. Replace ONLY what the operator's intent carved out."
      : "When inventing a new mark, call generate_image with inventNew=true if a logo was previously pinned. For stock photos use search_images / import_image. For look critique use review_look."}
Otherwise prefer writing the mock with few or zero tool calls.

${selectionsBlock}

${brandAssetsBlock ? `${brandAssetsBlock}\n` : ""}${sharedDesignBlock ? `${sharedDesignBlock}\n` : ""}${priorDesignBlock ? `${priorDesignBlock}\n` : ""}${elementsBlock ? `${elementsBlock}\n` : ""}${siteInventoryBlock ? `${siteInventoryBlock}\n` : ""}
Brief:
${clipPromptSection("brief", brief, 3_000)}

${message?.trim() ? `Operator feedback:\n${clipPromptSection("feedback", message, 3_000)}\n` : ""}
${reviseBlock}

${siblingPack ? `${siblingPack}\n` : ""}${
      isContinue
        ? ""
        : `BLUEPRINT (excerpt):\n${clipPromptSection("BLUEPRINT.md", blueprint, 3_000)}\n`
    }
${htmlReturnRule}
Inline CSS with :root tokens drawn from this project / sibling excerpts when present (or keep tokens from the previous mock). When the conceptual model includes theme modes, also include a [data-theme="light"] block remapping --background/--surface/--foreground. Prefer local .slopcontrol asset paths over remote hotlinks. End with MOCK_HTML_COMPLETE or MOCK_ASSETS_ONLY on its own line.`;

    let usedScaffold = false;
    let raw = "";
    try {
      const live = await runAgentLiveTurn(
        orch.ctx.agents.designLoopAgent,
        prompt,
        project.id,
        `design-loop-${loopId}-v${version}`,
        {
          maxSteps: continueIntent.inventLogo
            ? Math.min(28, 8 + inventCount * 2)
            : continueIntent.scope === "assets_only"
              ? 8
              : needsMedia
                ? 12
                : 4,
          timeoutMs: 300_000,
          onProgress: input.onProgress,
          abortSignal: input.abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "design generate started",
        },
      );
      raw = live.reply;
    } catch (err) {
      if (err instanceof LiveTurnInterruptedError) throw err;
      const detail = err instanceof Error ? err.message : String(err);
      slog.warn("design-loop", `generate failed; preserving prior mock if any`, {
        loopId,
        error: detail,
      });
      return finishDesign({
        ...resolveDesignLoopGenerateFallback({
          brief,
          previousHtml: workingPreviousHtml ?? previousHtml,
          errorDetail: detail,
          scaffold: scaffoldDesignLoopMock,
        }),
      });
    }

    const baseHtml = workingPreviousHtml?.trim() || previousHtml?.trim() || "";
    const assetsOnly =
      /MOCK_ASSETS_ONLY/i.test(raw) && Boolean(baseHtml);
    const extracted = assetsOnly ? null : extractHtmlDocument(raw);

    if (!extracted && baseHtml && (assetsOnly || continueIntent.scope === "assets_only")) {
      const html = patchMockForAssetContinue({
        previousHtml: baseHtml,
        loopId,
        primaryLogoAsset: pinnedLogo,
      });
      return finishDesign({
        html,
        notes:
          [
            assetPatchNotes,
            raw
              .replace(/```[\s\S]*?```/g, "")
              .replace(/MOCK_ASSETS_ONLY/gi, "")
              .replace(/MOCK_HTML_COMPLETE/gi, "")
              .trim(),
          ]
            .filter(Boolean)
            .join(" ")
            .slice(0, 1_500) ||
          `Asset-only continue: prior mock preserved (v${version})`,
        usedScaffold: false,
      });
    }

    if (!extracted) {
      const fallback = resolveDesignLoopGenerateFallback({
        brief,
        previousHtml: workingPreviousHtml ?? previousHtml,
        errorDetail: "no HTML in agent output",
        scaffold: scaffoldDesignLoopMock,
      });
      usedScaffold = fallback.usedScaffold;
      return finishDesign({
        ...fallback,
        notes:
          fallback.notes ||
          (usedScaffold ? "Scaffold mock (no HTML in agent output)" : `v${version}`),
      });
    }

    // Truncation continue: clipped generations (token cap / timeout) drop the
    // document tail. The deterministic review guard catches it; ONE bounded
    // LLM continue in the same thread asks the agent to complete the doc.
    if (!designMockHtmlIsComplete(extracted)) {
      const tail = extracted.slice(-400);
      slog.warn("design-loop", "mock HTML truncated; asking agent to complete", {
        loopId,
        extractedChars: extracted.length,
      });
      try {
        const continued = await runAgentLiveTurn(
          orch.ctx.agents.designLoopAgent,
          `Your mock HTML document was truncated before </html> (the tail you emitted ended with:\n\`\`\`\n${tail}\n\`\`\`).\nResume and complete the SAME design: emit the full self-contained HTML document again from the top (do not continue mid-tag), closing body/html, then the completion marker.`,
          project.id,
          `design-loop-${loopId}-v${version}`,
          {
            maxSteps: 2,
            timeoutMs: 300_000,
            onProgress: input.onProgress,
            abortSignal: input.abortSignal,
            synthesizeIfNarration: false,
            statusLabel: "design complete truncated mock",
          },
        );
        const reExtracted = extractHtmlDocument(continued.reply);
        if (reExtracted && designMockHtmlIsComplete(reExtracted)) {
          raw = continued.reply;
          slog.info("design-loop", "completed truncated mock via continue", {
            loopId,
            completedChars: reExtracted.length,
          });
        } else {
          slog.warn("design-loop", "continue still incomplete; keeping prior mock / scaffold", {
            loopId,
          });
          const base = workingPreviousHtml ?? previousHtml;
          if (base?.trim()) {
            return finishDesign({
              html: base,
              notes: `${assetPatchNotes} Mock generation truncated twice — kept prior mock; call design_loop_retry to try again.`.trim(),
              usedScaffold: false,
            });
          }
          return finishDesign({
            ...resolveDesignLoopGenerateFallback({
              brief,
              previousHtml: base,
              errorDetail: "mock HTML truncated (agent continue also incomplete)",
              scaffold: scaffoldDesignLoopMock,
            }),
          });
        }
      } catch (err) {
        if (err instanceof LiveTurnInterruptedError) throw err;
        const detail = err instanceof Error ? err.message : String(err);
        slog.warn("design-loop", "truncation continue failed; fallback", {
          loopId,
          error: detail,
        });
        return finishDesign({
          ...resolveDesignLoopGenerateFallback({
            brief,
            previousHtml: workingPreviousHtml ?? previousHtml,
            errorDetail: `mock HTML truncated; continue failed: ${detail}`,
            scaffold: scaffoldDesignLoopMock,
          }),
        });
      }
    }

    let html = extractHtmlDocument(raw) ?? extracted;
    let softDriftNotes = "";

    // Apply pinned SHARED ELEMENTS before drift so menubar/toggle cleanup
    // is scored, not the agent's messy intermediate HTML.
    let elementHonorNotes = "";
    {
      const pinnedEls = readDesignLoopElements(project.rootPath, loopId);
      if (pinnedEls.length && html?.trim()) {
        const logoSrc = pinnedLogo
          ? `.slopcontrol/design-loops/${loopId}/assets/${pinnedLogo}`
          : null;
        const before = html;
        html = applyPinnedDesignElementsToMock({
          html,
          elements: pinnedEls,
          projectRoot: project.rootPath,
          pinnedLogoSrc: logoSrc,
          brandName: project.name,
          includeDashboard: isDashboardSurface,
        });
        if (html !== before) {
          slog.info("design-loop", "applied pinned design elements to mock", {
            loopId,
            elementIds: pinnedEls.map((e) => e.id),
          });
        }

        // LLM honor judge (semantic). Never discard the applied mock on regex.
        try {
          const { endpoint, modelId } =
            orch.ctx.registry.resolveEndpointForRole("classification");
          let menubarSimilarity: number | null = null;
          let embedSignal: "ok" | "skipped" = "skipped";
          const menubarRef = pinnedEls.find((e) => e.id === "menubar");
          if (menubarRef?.mockPath) {
            try {
              const pinnedMenubarAbs = join(
                project.rootPath,
                menubarRef.mockPath,
              );
              if (existsSync(pinnedMenubarAbs)) {
                const pinnedBody = extractElementBodyHtml(
                  readFileSync(pinnedMenubarAbs, "utf-8"),
                );
                const mockHeader =
                  html.match(
                    /<header\b[^>]*>[\s\S]{0,4000}?<\/header>/i,
                  )?.[0] ?? "";
                const sim = await tryMenubarEmbedSimilarity({
                  endpoint,
                  modelId,
                  pinnedMenubarHtml: pinnedBody,
                  mockHeaderHtml: mockHeader,
                });
                if (typeof sim === "number" && Number.isFinite(sim)) {
                  menubarSimilarity = sim;
                  embedSignal = "ok";
                }
              }
            } catch {
              embedSignal = "skipped";
            }
          }
          const elementBodies = pinnedEls
            .map((e) => {
              if (!e.mockPath) return null;
              const abs = join(project.rootPath, e.mockPath);
              if (!existsSync(abs)) return null;
              try {
                return {
                  elementId: e.id,
                  bodyHtml: extractElementBodyHtml(
                    readFileSync(abs, "utf-8"),
                  ),
                };
              } catch {
                return null;
              }
            })
            .filter(
              (b): b is { elementId: string; bodyHtml: string } => b != null,
            );
          const honor = await classifyElementHonorViaLlm({
            endpoint,
            modelId,
            pinnedElementIds: pinnedEls.map((e) => e.id),
            mockSnippets: buildElementHonorSnippets(html),
            elementBodies,
            operatorHints: [
              `adoptChrome=${continueIntent.adoptChrome}`,
              `scope=${continueIntent.scope}`,
              message?.slice(0, 400) ?? "",
            ]
              .filter(Boolean)
              .join("\n"),
            menubarSimilarity:
              menubarSimilarity == null ? undefined : menubarSimilarity,
            timeoutMs: 90_000,
          });
          slog.info("design-loop", "element honor judge", {
            loopId,
            honors: honor.honorsPinnedElements,
            competing: honor.competingThemeControl,
            confidence: honor.confidence,
            menubarSimilarity,
            embedSignal,
          });
          if (
            honor.competingThemeControl &&
            honor.confidence === "high"
          ) {
            const cleaned = stripExtraThemeTogglesOutsideMenubar(html);
            if (cleaned !== html) {
              html = cleaned;
              slog.info(
                "design-loop",
                "stripped extra theme toggles outside menubar after honor judge",
                { loopId },
              );
            }
          }
          elementHonorNotes = [
            `Element honor: honors=${honor.honorsPinnedElements} competing=${honor.competingThemeControl} missingMenubar=${honor.missingMenubar} missingToggle=${honor.missingThemeToggle} confidence=${honor.confidence}.`,
            honor.notes.trim(),
            honor.capabilityGaps.length
              ? `CAPABILITY GAPS (resolve before implement): ${honor.capabilityGaps
                  .map(
                    (g) =>
                      `${g.elementId} needs ${g.missingCapability}${g.note ? ` (${g.note})` : ""}`,
                  )
                  .join("; ")}`
              : "",
          ]
            .filter(Boolean)
            .join(" ")
            .slice(0, 800);
        } catch (err) {
          slog.warn("design-loop", "element honor judge skipped", {
            loopId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    if (isContinue && baseHtml && continueIntent.scope !== "full_revise") {
      const drift = detectMockDrift({
        previousHtml: baseHtml,
        nextHtml: html,
        intent: continueIntent,
        pinnedLogoAsset: pinnedLogo,
        pinnedElements: readDesignLoopElements(project.rootPath, loopId),
      });
      const hard = hardMockDriftIssues(drift);
      const soft = softMockDriftIssues(drift);
      const intentSummary = `intent={scope:${continueIntent.scope}, adoptTheme:${continueIntent.adoptTheme}, inventLogo:${continueIntent.inventLogo}, preserveChrome:${continueIntent.preserveChrome}, targets:[${continueIntent.targets.join(",")}]}`;
      if (hard.length) {
        slog.warn("design-loop", "rejecting drifted mock; keeping prior + asset patch", {
          loopId,
          version,
          issues: hard.map((d) => d.code),
          softIssues: soft.map((d) => d.code),
          intent: {
            scope: continueIntent.scope,
            adoptTheme: continueIntent.adoptTheme,
            inventLogo: continueIntent.inventLogo,
            preserveChrome: continueIntent.preserveChrome,
            targets: continueIntent.targets,
          },
        });
        html = patchMockForAssetContinue({
          previousHtml: baseHtml,
          loopId,
          primaryLogoAsset: pinnedLogo,
        });
        {
          const pinnedEls = readDesignLoopElements(project.rootPath, loopId);
          if (pinnedEls.length) {
            const logoSrc = pinnedLogo
              ? `.slopcontrol/design-loops/${loopId}/assets/${pinnedLogo}`
              : null;
            html = applyPinnedDesignElementsToMock({
              html,
              elements: pinnedEls,
              projectRoot: project.rootPath,
              pinnedLogoSrc: logoSrc,
              brandName: project.name,
              includeDashboard: isDashboardSurface,
            });
          }
        }
        const notes = [
          assetPatchNotes,
          elementHonorNotes,
          `Rejected layout/logo drift (${hard.map((d) => d.code).join(", ")}); kept prior mock.`,
          intentSummary,
          ...hard.map((d) => d.detail),
        ]
          .filter(Boolean)
          .join(" ")
          .slice(0, 1_500);
        return finishDesign({ html, notes, usedScaffold: false });
      }
      if (soft.length) {
        slog.warn("design-loop", "soft drift warning; keeping agent mock", {
          loopId,
          version,
          issues: soft.map((d) => d.code),
          intent: {
            scope: continueIntent.scope,
            targets: continueIntent.targets,
            preserveChrome: continueIntent.preserveChrome,
          },
        });
        softDriftNotes = [
          assetPatchNotes,
          `Soft drift warning (${soft.map((d) => d.code).join(", ")}); kept agent mock.`,
          intentSummary,
          ...soft.map((d) => d.detail),
        ]
          .filter(Boolean)
          .join(" ")
          .slice(0, 1_500);
      }
    }

    // Force pinned primary logo into the final mock — except invent/logo-swap
    // continues, where the agent (or share import) may introduce a new mark.
    const allowLogoSwap = continueIntentAllowsLogoSwap(continueIntent);
    if (pinnedLogo && html?.trim() && !continueIntent.inventLogo && !allowLogoSwap) {
      const before = html;
      html = patchMockForAssetContinue({
        previousHtml: html,
        loopId,
        primaryLogoAsset: pinnedLogo,
      });
      if (html !== before) {
        slog.info("design-loop", "applying pinned logo", {
          loopId,
          asset: pinnedLogo,
        });
      }
    } else if (
      continueIntent.inventLogo &&
      inventCount <= 1 &&
      html?.trim()
    ) {
      const newLogo = dominantMockLogoAsset(html);
      if (newLogo && newLogo !== pinnedLogo) {
        try {
          pinDesignLoopLogoAsset({
            projectRoot: project.rootPath,
            loopId,
            asset: newLogo,
            label: `Invented mark (${newLogo})`,
          });
          slog.info("design-loop", "re-pinned invented logo", {
            loopId,
            asset: newLogo,
          });
        } catch (err) {
          slog.warn("design-loop", "failed to re-pin invented logo", {
            loopId,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    const notes = composeDesignLoopVersionNotes({
      elementHonorNotes,
      softDriftNotes,
      agentRaw: raw,
      version,
    });
    const chatProse = raw
      .replace(/```[\s\S]*?```/g, "")
      .replace(/MOCK_ASSETS_ONLY/gi, "")
      .replace(/MOCK_HTML_COMPLETE/gi, "")
      .trim()
      .slice(0, 2_000);
    return finishDesign({
      html,
      notes,
      usedScaffold: false,
      reply: chatProse || notes,
    });
  
}
