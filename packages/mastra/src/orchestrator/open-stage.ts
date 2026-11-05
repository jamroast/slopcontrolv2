/** ChangeOrchestrator stage: open-stage */
import type {
  ChangeOrchestrator,
  } from "./index.js";
import {
  runAgent,
  } from "./agent-run.js";
import {
  type OpenProjectResult,
  REVERSE_ENGINEER_MAX_STEPS,
  emptyOpenResult,
  writeBlueprintAndRoadmap,
  } from "./orchestrator-shared.js";
import {
  applyProposedRoadmap,
  archiveBlueprint,
  buildProjectInventory,
  ensureSlopcontrolDir,
  extractMarkdownDocument,
  isProjectEmpty,
  readBlueprint,
  readRoadmap,
  resetProjectToPhaseZero,
  scaffoldLlmTestHarness,
  synthesizeBlueprintFromInventory,
  validateBlueprintDocument,
  writeRoadmap,
  blueprintContractPromptBlock,
} from "@slopcontrol/artifacts";
import {
  ensureGitInitialized,
  ensureSlopcontrolGitignore,
} from "@slopcontrol/coding-tools";
import {
  type Project,
  formatDurationMs,
  log as slog,
} from "@slopcontrol/types";
import {
  join,
} from "node:path";

export async function reverseEngineerBlueprint(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    reason: "open" | "reinit" | "validate_stale";
    operatorNotes?: string;
    forceRefresh?: boolean;
  }
) : Promise<{ doc: string; repaired: boolean; validationIssues: string[] }> {

    const { project, reason, operatorNotes, forceRefresh } = input;
    const inventory = buildProjectInventory(project.rootPath);
    slog.info("blueprint", "inventory ready", {
      projectId: project.id,
      reason,
      mustRead: inventory.mustReadPresent.length,
      apiRoutes: inventory.apiRoutes.length,
      dockerFiles: inventory.dockerFiles.length,
      treePaths: inventory.treePaths.length,
    });

    const basePrompt = `Reverse-engineer the EXISTING project at ${project.rootPath} into a complete living BLUEPRINT.md.

Reason: ${reason}${forceRefresh ? " (force refresh)" : ""}.
Ignore outdated mental models — ground every claim in files you read.

${operatorNotes?.trim()
  ? `## Operator notes / product intent (fold into Product summary; do not invent files)
${operatorNotes.trim()}
`
  : ""}
${blueprintContractPromptBlock()}

## Deterministic inventory (use this; still verify with tools)
${inventory.markdown}

## Required workflow
1. read_file each must-read path that exists (especially Docker/compose/SQL, package.json, schema, mastra, chat-tools, store).
2. Use grep_files / list_files for API routes, auth, tests, unused scaffolding.
3. Write the FULL structured BLUEPRINT (all required ## sections). Diagrams only inside Architecture.
4. End with BLUEPRINT_COMPLETE.

Output ONLY markdown starting with # Blueprint.`;

    const threadId = `${reason}-${project.id}-${Date.now()}`;
    let output = await runAgent(
      orch.ctx.agents.blueprintAgent,
      basePrompt,
      project.id,
      threadId,
      { maxSteps: REVERSE_ENGINEER_MAX_STEPS },
    );

    let doc = extractMarkdownDocument(output);
    let validation = validateBlueprintDocument(doc);
    let repaired = false;

    if (!validation.ok) {
      slog.warn("blueprint", "validation failed; repair pass", {
        projectId: project.id,
        issues: validation.issues,
      });
      const repairPrompt = `Your previous BLUEPRINT failed the completeness check.

Issues:
${validation.issues.map((i) => `- ${i}`).join("\n")}
Missing headings: ${validation.missingHeadings.join(", ") || "(none)"}
Empty/thin sections: ${validation.emptySections.join(", ") || "(none)"}

Previous draft (fix it — do not leave thin sections):
${doc.slice(0, 12_000)}

Re-read must-read files from this inventory if needed:
Must-read present: ${inventory.mustReadPresent.join(", ")}
Docker files: ${inventory.dockerFiles.join(", ") || "(none)"}
SQL files: ${inventory.sqlFiles.join(", ") || "(none)"}
API routes: ${inventory.apiRoutes.join(", ") || "(none)"}

${blueprintContractPromptBlock()}

Output the FULL corrected BLUEPRINT starting with # Blueprint. End with BLUEPRINT_COMPLETE.`;

      output = await runAgent(
        orch.ctx.agents.blueprintAgent,
        repairPrompt,
        project.id,
        `${threadId}-repair`,
        { maxSteps: REVERSE_ENGINEER_MAX_STEPS },
      );
      doc = extractMarkdownDocument(output);
      validation = validateBlueprintDocument(doc);
      repaired = true;
      if (!validation.ok) {
        slog.warn(
          "blueprint",
          "repair still incomplete; synthesizing structured blueprint from inventory",
          {
            projectId: project.id,
            issues: validation.issues,
          },
        );
        const synthesized = synthesizeBlueprintFromInventory({
          inventory,
          operatorNotes,
          llmDraft: doc,
        });
        writeBlueprintAndRoadmap(project.rootPath, synthesized);
        const after = validateBlueprintDocument(readBlueprint(project.rootPath));
        return {
          doc: readBlueprint(project.rootPath),
          repaired: true,
          validationIssues: after.ok ? [] : after.issues,
        };
      }
      slog.info("blueprint", "repair pass succeeded", { projectId: project.id });
    } else {
      slog.info("blueprint", "validation passed", { projectId: project.id });
    }

    writeBlueprintAndRoadmap(project.rootPath, output);
    return {
      doc: readBlueprint(project.rootPath),
      repaired,
      validationIssues: validation.ok ? [] : validation.issues,
    };
  
}

export async function openProject(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    forceRefresh?: boolean;
    intent?: string;
  }
) : Promise<OpenProjectResult> {

    const wallStart = Date.now();
    const { project, forceRefresh } = input;
    const intent = input.intent?.trim() ?? "";
    ensureSlopcontrolDir(project.rootPath);
    // Keep run artefacts on disk only: seeded before any `git add` on the
    // greenfield first commit and on every open of an existing repo.
    ensureSlopcontrolGitignore(project.rootPath);
    const harness = scaffoldLlmTestHarness(project.rootPath);
    if (harness.written.length > 0) {
      slog.info("open_project", "scaffolded LLM test harness", {
        projectId: project.id,
        written: harness.written,
      });
    }

    const empty = isProjectEmpty(project.rootPath);
    const existing = readBlueprint(project.rootPath);

    slog.info("open_project", "start", {
      projectId: project.id,
      rootPath: project.rootPath,
      empty,
      forceRefresh: Boolean(forceRefresh),
      hasBlueprint: Boolean(existing.trim()),
      hasIntent: Boolean(intent),
    });

    const withDuration = (
      result: OpenProjectResult,
    ): OpenProjectResult => {
      const durationMs = Date.now() - wallStart;
      slog.info("open_project", "done", {
        projectId: project.id,
        blueprintStatus: result.blueprintStatus,
        mode: result.mode,
        durationMs,
        duration: formatDurationMs(durationMs),
      });
      return {
        ...result,
        durationMs,
        duration: formatDurationMs(durationMs),
      };
    };

    // --- Greenfield: empty tree ---
    if (empty) {
      if (!intent && !forceRefresh) {
        return withDuration(
          emptyOpenResult(
            "needs_intent",
            "greenfield",
            "Project tree is empty. Provide intent (what to build) to create a greenfield BLUEPRINT.md.",
          ),
        );
      }
      if (!intent && forceRefresh && !existing.trim()) {
        return withDuration(
          emptyOpenResult(
            "needs_intent",
            "greenfield",
            "Force refresh on an empty project still requires intent.",
          ),
        );
      }

      ensureGitInitialized(project.rootPath);

      let archivePath: string | null = null;
      if (existing.trim()) {
        archivePath = archiveBlueprint(project.rootPath);
      }

      const prompt = `GREENFIELD open for an EMPTY project at ${project.rootPath}.

Product intent:
${intent || existing.slice(0, 500)}

There is no codebase to reverse-engineer. Design a living BLUEPRINT.md from the intent.

${blueprintContractPromptBlock()}

For greenfield, Phase 01 in ## Proposed Roadmap must be 01-scaffold (bootstrap repo, tooling, hello path).
Output ONLY markdown starting with # Blueprint. End with BLUEPRINT_COMPLETE.`;

      const output = await runAgent(
        orch.ctx.agents.blueprintAgent,
        prompt,
        project.id,
        `greenfield-${project.id}-${Date.now()}`,
        { maxSteps: REVERSE_ENGINEER_MAX_STEPS },
      );

      writeBlueprintAndRoadmap(project.rootPath, output);
      if (!readRoadmap(project.rootPath).includes("01-scaffold")) {
        writeRoadmap(
          project.rootPath,
          `# Roadmap\n\n| Phase | Title | Status | Depends on |\n|-------|-------|--------|------------|\n| 01-scaffold | Scaffold project per BLUEPRINT | planned | |\n`,
        );
      }

      return withDuration({
        blueprintStatus: existing.trim() ? "updated" : "created",
        mode: "greenfield",
        archivePath,
        blueprintPreview: readBlueprint(project.rootPath).slice(0, 2000),
        roadmapPreview: readRoadmap(project.rootPath).slice(0, 1000),
        suggestedNextChange: "Scaffold the project per BLUEPRINT (01-scaffold)",
        message: "Greenfield blueprint created from intent.",
      });
    }

    // --- Existing codebase ---
    if (!existing.trim() || forceRefresh) {
      let archivePath: string | null = null;
      if (existing.trim()) {
        archivePath = archiveBlueprint(project.rootPath);
      }

      const { validationIssues } = await orch.reverseEngineerBlueprint({
        project,
        reason: "open",
        operatorNotes: intent || undefined,
        forceRefresh,
      });

      return withDuration({
        blueprintStatus: existing.trim() ? "updated" : "created",
        mode: "existing",
        archivePath,
        blueprintPreview: readBlueprint(project.rootPath).slice(0, 2000),
        roadmapPreview: readRoadmap(project.rootPath).slice(0, 1000),
        message: validationIssues.length
          ? `Blueprint written with remaining gaps: ${validationIssues.join("; ")}`
          : undefined,
      });
    }

    // Validate existing blueprint against codebase + contract
    const existingValidation = validateBlueprintDocument(existing);
    const inventory = buildProjectInventory(project.rootPath);
    const prompt = `Validate this BLUEPRINT.md against the real codebase at ${project.rootPath}.

Existing BLUEPRINT.md:
${existing}

Contract check on existing doc: ${existingValidation.ok ? "PASS" : `FAIL — ${existingValidation.issues.join("; ")}`}

Deterministic inventory (partial):
- Must-read: ${inventory.mustReadPresent.join(", ")}
- Docker: ${inventory.dockerFiles.join(", ") || "(none)"}
- API routes: ${inventory.apiRoutes.slice(0, 30).join(", ") || "(none)"}

If the blueprint accurately covers architecture, stack, schema, infra/Docker, modules, skills/workflows, auth reality, and roadmap — AND passes the required sections — reply with FRESH on its own line then BLUEPRINT_COMPLETE (you may repeat the blueprint).
If it is outdated, incomplete, diagram-only, or missing required sections, reply with STALE on its own line, then the full corrected BLUEPRINT.md satisfying the contract, then BLUEPRINT_COMPLETE.

${blueprintContractPromptBlock()}`;

    const output = await runAgent(
      orch.ctx.agents.blueprintAgent,
      prompt,
      project.id,
      `validate-${project.id}-${Date.now()}`,
      { maxSteps: REVERSE_ENGINEER_MAX_STEPS },
    );

    const isStale =
      !existingValidation.ok ||
      /^\s*STALE\s*$/m.test(output) ||
      (/\bSTALE\b/.test(output) && !/^\s*FRESH\s*$/m.test(output));

    if (isStale) {
      const archivePath = archiveBlueprint(project.rootPath);
      // If agent returned a full blueprint, prefer it; else run full reverse-engineer
      const candidate = extractMarkdownDocument(output);
      const candidateOk = validateBlueprintDocument(candidate).ok;
      if (candidateOk || candidate.length > existing.length) {
        writeBlueprintAndRoadmap(project.rootPath, output);
      } else {
        await orch.reverseEngineerBlueprint({
          project,
          reason: "validate_stale",
          operatorNotes: intent || undefined,
        });
      }
      return withDuration({
        blueprintStatus: "updated",
        mode: "existing",
        archivePath,
        blueprintPreview: readBlueprint(project.rootPath).slice(0, 2000),
        roadmapPreview: readRoadmap(project.rootPath).slice(0, 1000),
      });
    }

    applyProposedRoadmap(project.rootPath, existing);
    return withDuration({
      blueprintStatus: "fresh",
      mode: "existing",
      archivePath: null,
      blueprintPreview: existing.slice(0, 2000),
      roadmapPreview: readRoadmap(project.rootPath).slice(0, 1000),
    });
  
}

export async function reinitProject(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    notes?: string;
  }
) : Promise<
    OpenProjectResult & {
      reset: ReturnType<typeof resetProjectToPhaseZero>;
    }
  > {

    const wallStart = Date.now();
    const { project, notes } = input;

    if (isProjectEmpty(project.rootPath)) {
      throw new Error(
        "Cannot reinit an empty project from source. Use open_project with intent (greenfield) instead.",
      );
    }

    slog.info("reinit_project", "start", {
      projectId: project.id,
      rootPath: project.rootPath,
      hasNotes: Boolean(notes?.trim()),
    });

    ensureSlopcontrolDir(project.rootPath);
    ensureSlopcontrolGitignore(project.rootPath);
    const reset = resetProjectToPhaseZero(project.rootPath);
    slog.info("reinit_project", "archived prior planning", {
      projectId: project.id,
      archiveRoot: reset.archiveRoot,
      archivedBlueprint: reset.archivedBlueprint,
      archivedPhaseDirs: reset.archivedPhaseDirs,
      archivedRunDirs: reset.archivedRunDirs,
    });

    const { repaired, validationIssues } = await orch.reverseEngineerBlueprint({
      project,
      reason: "reinit",
      operatorNotes: notes,
      forceRefresh: true,
    });

    const durationMs = Date.now() - wallStart;
    slog.info("reinit_project", "done", {
      projectId: project.id,
      durationMs,
      duration: formatDurationMs(durationMs),
      archiveRoot: reset.archiveRoot,
      repaired,
      validationIssues,
    });
    return {
      blueprintStatus: "updated",
      mode: "existing",
      archivePath: reset.archiveRoot,
      blueprintPreview: readBlueprint(project.rootPath).slice(0, 2000),
      roadmapPreview: readRoadmap(project.rootPath).slice(0, 1000),
      message: [
        `Project reinitialized. Archived prior planning to ${reset.archiveRoot}. Development reset to phase zero.`,
        repaired ? "Repair pass was applied after contract validation." : null,
        validationIssues.length
          ? `Remaining gaps: ${validationIssues.join("; ")}`
          : null,
      ]
        .filter(Boolean)
        .join(" "),
      suggestedNextChange:
        "Start the first phase from the new ROADMAP (will be 01-…)",
      durationMs,
      duration: formatDurationMs(durationMs),
      reset,
    };
  
}
