/** ChangeOrchestrator stage: review-stage */
import type {
  ChangeOrchestrator,
  ReviewInput,
  SubmitReviewResult,
  } from "./index.js";
import {
  formatLlmErrorForLog,
  refineIntentAlignmentIssues,
  resolvePlanningJudgeEndpoint,
  resolvePlanningJudgeFallback,
  runAgent,
  } from "./agent-run.js";
import {
  ensureChangeIntentAsync,
  } from "./change-intent-async.js";
import {
  log,
  } from "./orchestrator-log.js";
import {
  planningAgentRunOpts,
  } from "./planning-pipeline.js";
import {
  clipPromptSection,
  clipSharedDoc,
  } from "./prompt-clip.js";
import {
  refineClaimProofGateIssues,
  } from "./success-checks.js";
import {
  type ChangeIntent,
  type PersistedDiagnosis,
  type PlanningSnapshot,
  type RevisionArtifactOutcome,
  type RevisionOutcome,
  type RevisionTarget,
  buildPhaseDocRepairPrompt,
  buildPlanningGateBlockedDiagnosis,
  buildPlanningRevisionFailureDiagnosis,
  buildReviewApprovalFailureDiagnosis,
  buildRevisionArtifactOutcome,
  changeIntentIsBrandTheming,
  changeIntentIsThemeWiringOnly,
  collectProjectCapabilities,
  deleteRunDiagnosis,
  dropMustNotEntries,
  dropMustNotLinesFromPhaseDoc,
  formatChangeIntentPromptBlock,
  intentWatchPaths,
  mergePhaseIntoBlueprint,
  mustNotCandidatesFromPhaseDoc,
  phaseDocAlignsWithResearch,
  phaseDocRejectsMissingThemeAudit,
  phaseDocWatchPaths,
  readChangeIntent,
  readPhaseDoc,
  readProjectConfig,
  readResearch,
  reconcileChangeIntentFromResearch,
  researchDocWatchPaths,
  resolveIntentFromAgentTurn,
  resolvePhaseDocFromAgentTurn,
  resolveResearchFromAgentTurn,
  restorePhaseDocSnapshot,
  restoreResearchSnapshot,
  snapshotFileStats,
  upsertRoadmapEntry,
  validatePhaseDocForDev,
  verifyDocRevisionApplied,
  writeChangeIntent,
  writePhaseDoc,
  writePhaseStatus,
  writeResearch,
  writeRevisionOutcome,
  summarizeRevisionOutcome,
} from "@slopcontrol/artifacts";
import {
  classifyCapabilityContradictionsViaLlm,
  classifyRevisionTargetsViaLlm,
  judgeDocRevisionViaLlm,
} from "@slopcontrol/llm";
import {
  type Phase,
  type Project,
  type Run,
} from "@slopcontrol/types";
import {
  join,
} from "node:path";

export async function submitReview(
  orch: ChangeOrchestrator,
  input: ReviewInput
) : Promise<SubmitReviewResult> {

    const { project, phase, run, decision, feedback } = input;

    if (decision === "approve") {
      const refuseApprove = (reason: string): SubmitReviewResult => {
        orch.persistDiagnosis(
          project,
          run,
          buildReviewApprovalFailureDiagnosis({
            reason,
            phaseId: phase.id,
            runId: run.id,
          }),
          phase.id,
        );
        writePhaseStatus(project.rootPath, phase.id, "in_review");
        return { stage: "in_review", reason };
      };

      const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
      const researchForIntent = readResearch(project.rootPath, phase.id);
      const gate = validatePhaseDocForDev(phaseDoc, {
        projectRoot: project.rootPath,
        phaseId: phase.id,
      });
      const claimRefined = await refineClaimProofGateIssues(
        orch.ctx.registry,
        phaseDoc,
        gate.issues,
        { projectRoot: project.rootPath, phaseId: phase.id },
      );
      for (const warning of claimRefined.warnings) {
        log(project, run, `claim-vs-proof: ${warning}`);
      }
      if (claimRefined.issues.length > 0) {
        log(
          project,
          run,
          `--- Cannot approve: PHASE.md failed validation ---\n${claimRefined.issues.map((i) => `- ${i}`).join("\n")}`,
        );
        return refuseApprove(
          `PHASE.md failed validation: ${claimRefined.issues.join("; ")}`,
        );
      }
      const intent = await ensureChangeIntentAsync(
        project.rootPath,
        phase.id,
        phase.description,
        { registry: orch.ctx.registry },
      );
      const intentAlign = await refineIntentAlignmentIssues(
        orch.ctx.registry,
        phaseDoc,
        intent,
        {
          researchExcerpt: clipSharedDoc(
            "RESEARCH.md",
            researchForIntent,
            `.slopcontrol/phases/${phase.id}/RESEARCH.md`,
          ),
        },
      );
      for (const warning of intentAlign.warnings) {
        log(project, run, `intent-alignment: ${warning}`);
      }
      if (intentAlign.issues.length > 0) {
        log(
          project,
          run,
          `--- Cannot approve: PHASE.md misaligned with Change Intent ---\n${intentAlign.issues.map((i) => `- ${i}`).join("\n")}`,
        );
        return refuseApprove(
          `PHASE.md misaligned with Change Intent: ${intentAlign.issues.join("; ")}`,
        );
      }
      const antiAudit = phaseDocRejectsMissingThemeAudit({
        description: phase.description,
        phaseDoc,
        projectRoot: project.rootPath,
        phaseId: phase.id,
        requestsMissingThemeControl: intent.requestsMissingThemeControl,
      });
      if (!antiAudit.ok) {
        log(
          project,
          run,
          `--- Cannot approve: review-only PHASE rejected for missing theme control ---\n${antiAudit.issues.map((i) => `- ${i}`).join("\n")}`,
        );
        return refuseApprove(
          `PHASE.md rejected for missing theme control: ${antiAudit.issues.join("; ")}`,
        );
      }
      writePhaseStatus(project.rootPath, phase.id, "accepted");
      mergePhaseIntoBlueprint(
        project.rootPath,
        phase.id,
        phaseDoc,
        phase.description,
      );
      upsertRoadmapEntry(
        project.rootPath,
        phase.id,
        phase.title ?? phase.description.slice(0, 80),
        "accepted",
        phase.dependsOn ?? [],
      );
      // Approval supersedes any prior failure diagnosis — keep the run's
      // failure_summary truthful (stale "draft rejected" text must not
      // survive a successful approve).
      deleteRunDiagnosis(project.rootPath, run.id, phase.id);
      log(project, run, "--- Phase approved; ready for development ---");
      return { stage: "accepted" };
    }

    log(project, run, `--- Review feedback ---\n${feedback ?? ""}`);
    const research = readResearch(project.rootPath, phase.id);
    const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
    const planningSnapshot: PlanningSnapshot = { phaseDoc, research };
    let intent = await ensureChangeIntentAsync(
      project.rootPath,
      phase.id,
      phase.description,
      { registry: orch.ctx.registry },
    );
    const reconciled = reconcileChangeIntentFromResearch(
      project.rootPath,
      phase.id,
      intent,
      await orch.detectIntentResearchConflict(intent, research),
    );
    if (reconciled.updated) {
      log(
        project,
        run,
        `--- Reconciled Change Intent on review revise ---\n${reconciled.patches.map((p) => `- ${p}`).join("\n")}`,
      );
      intent = reconciled.intent;
    }
    const intentBlock = formatChangeIntentPromptBlock(intent);
    const brandAsk = changeIntentIsBrandTheming(intent);
    const themeWiringOnly = changeIntentIsThemeWiringOnly(intent);
    const stockAdoptionAsk = intent.stockAdoption === true;
    const assetSwapAsk = intent.assetSwap === true;
    const designRoutingNote =
      intent.changeKind === "chrome-hide" ||
      intent.changeKind === "backend" ||
      intent.changeKind === "specification"
        ? brandAsk
          ? `
Design routing (brand/theming ask — override backend mislabel):
- Keep or add \`Requires design pass: yes\` near the top of PHASE.md.
- Include ## Brand and ## Assets; do not drop them on revise.
`
          : `
Design routing (Change Intent changeKind=${intent.changeKind}):
- Keep or add \`Requires design pass: no\` near the top of PHASE.md.
- Do NOT add ## Brand or ## Assets unless the operator feedback explicitly asks for a visual/brand change.
- Behaviour/state tables belong under Scope / Success Criteria — not as design-asset briefs.
`
        : stockAdoptionAsk
          ? `
Design routing (stock component-library adoption — design-by-reference, NOT a new design):
- Keep or add \`Requires design pass: no\` near the top of PHASE.md.
- Remove ## Brand / ## Assets invented for a generative design pass; stock component adoption belongs in Scope / File Changes.
- Asset derivation from an EXISTING asset (e.g. alpha icon pack from the pinned logo) is a deterministic implement-step task — not a generative design brief.
`
          : assetSwapAsk
            ? `
Design routing (existing-asset swap — pure coding, NOT a new design):
- Keep or add \`Requires design pass: no\` near the top of PHASE.md.
- Remove ## Brand / ## Assets invented for a generative design pass; the named asset already exists on disk — this is a path/reference change in Scope / File Changes.
- IMPORTANT: existing tests asserting the SUPERSEDED asset path must be updated to the new path — state this under Automated Checks.
`
            : brandAsk
          ? `
Design routing (brand/theming):
- Keep \`Requires design pass: yes\` and ## Brand / ## Assets.
- Automated Checks must reject design-fallback SVGs under public/brand/.
`
          : themeWiringOnly
            ? `
Design routing (theme toggle / data-theme wiring — not a brand identity pass):
- Keep or add \`Requires design pass: no\` near the top of PHASE.md.
- If ## Brand / ## Assets appear, mark them Not applicable.
`
            : "";

    const classification = await orch.classifyRevisionTargets(
      feedback ?? "",
      research,
      phaseDoc,
    );
    const targets = classification.targets;
    const reviseIntent = classification.intent;
    log(
      project,
      run,
      `--- Revision targets: ${targets}${reviseIntent ? " + intent" : ""} ---`,
    );
    const judge = orch.bindDocRevisionJudge();

    const revisionState: {
      research?: RevisionArtifactOutcome;
      phase?: RevisionArtifactOutcome;
      intent?: RevisionArtifactOutcome;
    } = {};
    const finish = async (): Promise<SubmitReviewResult> =>
      orch.finalizeReviewRevision(project, phase, run, {
        targets,
        feedback: feedback ?? "",
        planningSnapshot,
        research:
          revisionState.research ??
          buildRevisionArtifactOutcome({
            artifact: "research",
            attempted: false,
          }),
        phase:
          revisionState.phase ??
          buildRevisionArtifactOutcome({
            artifact: "phase",
            attempted: false,
          }),
        intent:
          revisionState.intent ??
          buildRevisionArtifactOutcome({
            artifact: "intent",
            attempted: false,
          }),
      });

    let researchAfter = research;
    if (targets === "research" || targets === "both") {
      const researchRev = await orch.reviseResearchDoc({
        project,
        phase,
        run,
        feedback: feedback ?? "",
        research,
        intentBlock,
      });
      researchAfter = researchRev.doc;
      if (!researchRev.harvested) {
        log(
          project,
          run,
          "--- RESEARCH revision harvest failed; blocking (retry won't help a structural failure) ---",
        );
        revisionState.research = buildRevisionArtifactOutcome({
          artifact: "research",
          attempted: true,
          harvested: false,
          failReason: "harvest failed",
        });
        if (targets === "both") {
          revisionState.phase = buildRevisionArtifactOutcome({
            artifact: "phase",
            attempted: false,
            skipReason: "research revision failed",
          });
        }
        return await finish();
      }
      let verdict = await orch.verifyRevisionWithLog({ project, run,
        before: research,
        after: researchAfter,
        feedback: feedback ?? "",
        judge,
      });
      if (!verdict.ok) {
        // Unfulfillable feedback (needs dev-stage capabilities) is never
        // winnable at plan-review — skip the auto-retry so the run surfaces
        // a routable verdict instead of looping on "missing feedback".
        if (verdict.unfulfillable?.length) {
          log(
            project,
            run,
            `--- RESEARCH revision: ${verdict.unfulfillable.length} feedback bullet(s) require the development stage — not retried at plan review ---`,
          );
          revisionState.research = buildRevisionArtifactOutcome({
            artifact: "research",
            attempted: true,
            before: research,
            after: researchAfter,
            harvested: true,
            verdict,
          });
          if (targets === "both") {
            revisionState.phase = buildRevisionArtifactOutcome({
              artifact: "phase",
              attempted: false,
              skipReason: "research feedback unfulfillable at plan review",
            });
          }
          return await finish();
        }
        log(
          project,
          run,
          `--- RESEARCH revision rejected: ${verdict.reason}; retrying once ---`,
        );
        const retryRev = await orch.reviseResearchDoc({
          project,
          phase,
          run,
          feedback: `${feedback ?? ""}\n\nPrevious revision was rejected: ${verdict.reason}. Apply these edits verbatim.`,
          research: researchAfter,
          intentBlock,
        });
        researchAfter = retryRev.doc;
        if (!retryRev.harvested) {
          log(
            project,
            run,
            "--- RESEARCH revision retry harvest failed; blocking ---",
          );
          revisionState.research = buildRevisionArtifactOutcome({
            artifact: "research",
            attempted: true,
            harvested: false,
            failReason: "retry harvest failed",
          });
          if (targets === "both") {
            revisionState.phase = buildRevisionArtifactOutcome({
              artifact: "phase",
              attempted: false,
              skipReason: "research revision failed",
            });
          }
          return await finish();
        }
        verdict = await orch.verifyRevisionWithLog({ project, run,
          before: research,
          after: researchAfter,
          feedback: feedback ?? "",
          judge,
        });
        if (!verdict.ok) {
          log(
            project,
            run,
            `--- RESEARCH revision still rejected after retry: ${verdict.reason} ---`,
          );
          revisionState.research = buildRevisionArtifactOutcome({
            artifact: "research",
            attempted: true,
            before: research,
            after: researchAfter,
            harvested: true,
            verdict,
          });
          if (targets === "both") {
            revisionState.phase = buildRevisionArtifactOutcome({
              artifact: "phase",
              attempted: false,
              skipReason: "research revision failed",
            });
          }
          return await finish();
        }
      }
      log(project, run, `--- RESEARCH revision applied (${verdict.reason}) ---`);
      revisionState.research = buildRevisionArtifactOutcome({
        artifact: "research",
        attempted: true,
        before: research,
        after: researchAfter,
        harvested: true,
        verdict,
      });
    }

    if (targets === "phase" || targets === "both") {
      const phaseRev = await orch.revisePhaseDoc({
        project,
        phase,
        run,
        feedback: feedback ?? "",
        research: researchAfter,
        intentBlock,
        designRoutingNote,
      });
      const phaseAfter = phaseRev.doc;
      let phaseAfterDoc = phaseAfter;
      if (!phaseRev.harvested) {
        log(
          project,
          run,
          "--- PHASE revision harvest failed; blocking (retry won't help a structural failure) ---",
        );
        revisionState.phase = buildRevisionArtifactOutcome({
          artifact: "phase",
          attempted: true,
          harvested: false,
          failReason: "harvest failed",
        });
        return await finish();
      }
      let verdict = await orch.verifyRevisionWithLog({ project, run,
        before: phaseDoc,
        after: phaseAfter,
        feedback: feedback ?? "",
        judge,
      });
      if (!verdict.ok) {
        // See research path: unfulfillable feedback is never retried here —
        // re-drafting cannot satisfy dev-stage demands from a plan document.
        if (verdict.unfulfillable?.length) {
          log(
            project,
            run,
            `--- PHASE revision: ${verdict.unfulfillable.length} feedback bullet(s) require the development stage — not retried at plan review ---`,
          );
          revisionState.phase = buildRevisionArtifactOutcome({
            artifact: "phase",
            attempted: true,
            before: phaseDoc,
            after: phaseAfter,
            harvested: true,
            verdict,
          });
          return await finish();
        }
        log(
          project,
          run,
          `--- PHASE revision rejected: ${verdict.reason}; retrying once ---`,
        );
        const retryRev = await orch.revisePhaseDoc({
          project,
          phase,
          run,
          feedback: `${feedback ?? ""}\n\nPrevious revision was rejected: ${verdict.reason}. Apply these edits verbatim.`,
          research: researchAfter,
          intentBlock,
          designRoutingNote,
        });
        if (!retryRev.harvested) {
          log(
            project,
            run,
            "--- PHASE revision retry harvest failed; blocking ---",
          );
          revisionState.phase = buildRevisionArtifactOutcome({
            artifact: "phase",
            attempted: true,
            harvested: false,
            failReason: "retry harvest failed",
          });
          return await finish();
        }
        phaseAfterDoc = retryRev.doc;
        verdict = await orch.verifyRevisionWithLog({ project, run,
          before: phaseDoc,
          after: phaseAfterDoc,
          feedback: feedback ?? "",
          judge,
        });
        if (!verdict.ok) {
          log(
            project,
            run,
            `--- PHASE revision still rejected after retry: ${verdict.reason} ---`,
          );
          revisionState.phase = buildRevisionArtifactOutcome({
            artifact: "phase",
            attempted: true,
            before: phaseDoc,
            after: phaseAfterDoc,
            harvested: true,
            verdict,
          });
          return await finish();
        }
      }
      log(project, run, `--- PHASE revision applied (${verdict.reason}) ---`);
      revisionState.phase = buildRevisionArtifactOutcome({
        artifact: "phase",
        attempted: true,
        before: phaseDoc,
        after: phaseAfterDoc,
        harvested: true,
        verdict,
      });
    }

    if (reviseIntent || revisionState.phase?.ok) {
      const intentRev = await orch.reviseIntentDoc({
        project,
        phase,
        run,
        feedback: feedback ?? "",
        intent,
      });
      if (!intentRev.harvested) {
        log(project, run, "--- INTENT revision harvest failed; blocking ---");
        revisionState.intent = buildRevisionArtifactOutcome({
          artifact: "intent",
          attempted: true,
          harvested: false,
          failReason: "harvest failed",
        });
        return await finish();
      }
      const intentVerdict = await orch.verifyRevisionWithLog({ project, run,
        before: JSON.stringify(intent, null, 2),
        after: JSON.stringify(intentRev.intent, null, 2),
        feedback: feedback ?? "",
        judge,
      });
      if (!intentVerdict.ok) {
        log(
          project,
          run,
          `--- INTENT revision rejected: ${intentVerdict.reason} ---`,
        );
        revisionState.intent = buildRevisionArtifactOutcome({
          artifact: "intent",
          attempted: true,
          before: JSON.stringify(intent, null, 2),
          after: JSON.stringify(intentRev.intent, null, 2),
          harvested: true,
          verdict: intentVerdict,
        });
        return await finish();
      }
      log(
        project,
        run,
        `--- INTENT revision applied (${intentVerdict.reason}) ---`,
      );
      const revisedContract = intentRev.intent.rawDescription.trim();
      if (revisedContract && revisedContract !== phase.description.trim()) {
        phase.description = revisedContract;
        log(
          project,
          run,
          "--- Phase description synced to the revised intent contract ---",
        );
      }
      revisionState.intent = buildRevisionArtifactOutcome({
        artifact: "intent",
        attempted: true,
        before: JSON.stringify(intent, null, 2),
        after: JSON.stringify(intentRev.intent, null, 2),
        harvested: true,
        verdict: intentVerdict,
      });
    }

    return await finish();
  
}

export async function dropContradictedMustNots(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
  }
) : Promise<{ phaseDoc: string; failed?: string }> {

    const phaseDoc = readPhaseDoc(input.project.rootPath, input.phase.id);
    const intent = readChangeIntent(input.project.rootPath, input.phase.id);
    const candidates = [
      ...new Set([
        ...(intent?.mustNot ?? []),
        ...mustNotCandidatesFromPhaseDoc(phaseDoc),
      ]),
    ];
    if (!candidates.length) return { phaseDoc };
    const capabilities = collectProjectCapabilities(input.project.rootPath);
    if (!capabilities.routes.length && !capabilities.files.length) {
      return { phaseDoc };
    }
    try {
      const { endpoint, modelId } =
        orch.ctx.registry.resolveEndpointForRole("classification");
      const judged = await classifyCapabilityContradictionsViaLlm({
        endpoint,
        modelId,
        mustNot: candidates,
        routes: capabilities.routes,
        files: capabilities.files,
      });
      const allowed = new Set(candidates);
      const drop = judged.contradictions
        .map((row) => row.mustNot.trim())
        .filter((item) => allowed.has(item));
      if (!drop.length) return { phaseDoc };
      if (intent) {
        writeChangeIntent(input.project.rootPath, input.phase.id, {
          ...intent,
          mustNot: dropMustNotEntries(intent.mustNot, drop),
        });
      }
      const nextDoc = dropMustNotLinesFromPhaseDoc(phaseDoc, drop);
      if (nextDoc !== phaseDoc) {
        writePhaseDoc(input.project.rootPath, input.phase.id, nextDoc);
      }
      log(
        input.project,
        input.run,
        `--- Dropped prohibitions that contradict existing capabilities ---\n${drop.map((item) => `- ${item}`).join("\n")}`,
      );
      return { phaseDoc: nextDoc };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        phaseDoc,
        failed: `Capability check could not be verified (${detail})`,
      };
    }
  
}

export async function validatePlanningArtifactsForReview(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    research: string;
    intent: ChangeIntent;
  }
) : Promise<{ ok: boolean; issues: string[] }> {

    const { project, phase, run, research, intent } = input;
    const capability = await orch.dropContradictedMustNots({
      project,
      phase,
      run,
    });
    if (capability.failed) {
      return { ok: false, issues: [capability.failed] };
    }
    const phaseDoc = capability.phaseDoc;
    const gate = validatePhaseDocForDev(phaseDoc, {
      projectRoot: project.rootPath,
      phaseId: phase.id,
    });
    const claimRefined = await refineClaimProofGateIssues(
      orch.ctx.registry,
      phaseDoc,
      gate.issues,
      { projectRoot: project.rootPath, phaseId: phase.id },
    );
    for (const warning of claimRefined.warnings) {
      log(project, run, `claim-vs-proof: ${warning}`);
    }
    if (claimRefined.issues.length > 0) {
      return { ok: false, issues: claimRefined.issues };
    }
    const align = phaseDocAlignsWithResearch(
      phaseDoc,
      research,
      phase.description,
    );
    if (!align.ok) {
      return { ok: false, issues: align.issues };
    }
    const antiAudit = phaseDocRejectsMissingThemeAudit({
      description: phase.description,
      phaseDoc,
      projectRoot: project.rootPath,
      phaseId: phase.id,
      requestsMissingThemeControl: intent.requestsMissingThemeControl,
    });
    if (!antiAudit.ok) {
      return { ok: false, issues: antiAudit.issues };
    }
    const intentAlign = await refineIntentAlignmentIssues(
      orch.ctx.registry,
      phaseDoc,
      intent,
      {
        researchExcerpt: clipSharedDoc(
          "RESEARCH.md",
          research,
          `.slopcontrol/phases/${phase.id}/RESEARCH.md`,
        ),
      },
    );
    for (const warning of intentAlign.warnings) {
      log(project, run, `intent-alignment: ${warning}`);
    }
    if (intentAlign.issues.length > 0) {
      return { ok: false, issues: intentAlign.issues };
    }
    return { ok: true, issues: [] };
  
}

export async function repairPhaseDocForPlanning(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    research: string;
    intentBlock: string;
    issues: string[];
    alignIssues?: string[];
    intentIssues?: string[];
    sessionSuffix: string;
    preamble?: string;
  }
) : Promise<{ ok: boolean; doc: string; issues: string[] }> {

    const { project, phase, run, research, intentBlock } = input;
    const canonicalPath = `.slopcontrol/phases/${phase.id}/PHASE.md`;
    const watch = phaseDocWatchPaths(project.rootPath, phase.id);
    const priorDoc = readPhaseDoc(project.rootPath, phase.id);
    const repairPrompt = buildPhaseDocRepairPrompt({
      issues: input.issues,
      alignIssues: input.alignIssues,
      intentIssues: input.intentIssues,
      intentBlock,
      canonicalPath,
      phaseDescription: clipPromptSection(
        "change-request",
        phase.description,
        4_000,
      ),
      research: clipSharedDoc("RESEARCH.md", research, `.slopcontrol/phases/${phase.id}/RESEARCH.md`),
      preamble: input.preamble,
      checkRules: orch.planningCheckRules(
        project.rootPath,
        readProjectConfig(project.rootPath),
      ).rules,
    });
    try {
      const beforeStats = snapshotFileStats(watch);
      const repaired = await runAgent(
        orch.ctx.agents.phasePlannerAgent,
        repairPrompt,
        project.id,
        input.sessionSuffix,
        planningAgentRunOpts(16),
      );
      log(project, run, repaired);
      const resolved = resolvePhaseDocFromAgentTurn({
        projectRoot: project.rootPath,
        phaseId: phase.id,
        agentOutput: repaired,
        beforeStats,
        description: phase.description,
        research,
      });
      if (resolved.gate.ok && resolved.source !== "none") {
        writePhaseDoc(project.rootPath, phase.id, resolved.doc);
        return { ok: true, doc: resolved.doc, issues: [] };
      }
      restorePhaseDocSnapshot(project.rootPath, phase.id, priorDoc);
      return {
        ok: false,
        doc: priorDoc,
        issues: [
          ...resolved.gate.issues,
          ...(resolved.alignIssues ?? []),
        ],
      };
    } catch (repairError) {
      restorePhaseDocSnapshot(project.rootPath, phase.id, priorDoc);
      return {
        ok: false,
        doc: priorDoc,
        issues: [formatLlmErrorForLog(repairError)],
      };
    }
  
}

export async function settlePlanningArtifactsOnDisk(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    research: string;
    intent: ChangeIntent;
    intentBlock: string;
    snapshot: PlanningSnapshot;
  }
) : Promise<{
    ok: boolean;
    issues: string[];
    restored: boolean;
    repaired: boolean;
  }> {

    const { project, phase, run, research, intent, intentBlock, snapshot } =
      input;

    let validated = await orch.validatePlanningArtifactsForReview({
      project,
      phase,
      run,
      research,
      intent,
    });
    if (validated.ok) {
      return { ok: true, issues: [], restored: false, repaired: false };
    }

    log(
      project,
      run,
      `--- Planning gate failed after revision; repairing once ---\n${validated.issues.map((i) => `- ${i}`).join("\n")}`,
    );
    const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
    const align = phaseDocAlignsWithResearch(
      phaseDoc,
      research,
      phase.description,
    );
    const repair = await orch.repairPhaseDocForPlanning({
      project,
      phase,
      run,
      research,
      intentBlock,
      issues: validated.issues,
      alignIssues: align.ok ? [] : align.issues,
      sessionSuffix: `${run.id}-review-settle`,
      preamble:
        "PHASE.md failed the same validation gate used at draft and approve.",
    });

    validated = await orch.validatePlanningArtifactsForReview({
      project,
      phase,
      run,
      research,
      intent,
    });
    if (validated.ok) {
      return { ok: true, issues: [], restored: false, repaired: repair.ok };
    }

    restorePhaseDocSnapshot(project.rootPath, phase.id, snapshot.phaseDoc);
    log(
      project,
      run,
      "--- Restored PHASE.md snapshot after failed planning settle ---",
    );
    validated = await orch.validatePlanningArtifactsForReview({
      project,
      phase,
      run,
      research,
      intent,
    });
    return {
      ok: validated.ok,
      issues: validated.issues,
      restored: true,
      repaired: repair.ok,
    };
  
}

export async function finalizeReviewRevision(
  orch: ChangeOrchestrator,
    project: Project,
    phase: Phase,
    run: Run,
    opts: {
      targets: RevisionTarget;
      feedback: string;
      planningSnapshot: PlanningSnapshot;
      research: RevisionArtifactOutcome;
      phase: RevisionArtifactOutcome;
      intent: RevisionArtifactOutcome;
    },
  
) : Promise<SubmitReviewResult> {

    const revisionOk =
      (!opts.research.attempted || opts.research.ok) &&
      (!opts.phase.attempted || opts.phase.ok) &&
      (!opts.intent.attempted || opts.intent.ok);

    const researchDoc = readResearch(project.rootPath, phase.id);
    const intent = await ensureChangeIntentAsync(
      project.rootPath,
      phase.id,
      phase.description,
      { registry: orch.ctx.registry },
    );
    const intentBlock = formatChangeIntentPromptBlock(intent);
    const settle = await orch.settlePlanningArtifactsOnDisk({
      project,
      phase,
      run,
      research: researchDoc,
      intent,
      intentBlock,
      snapshot: opts.planningSnapshot,
    });

    const ok = revisionOk && settle.ok;
    const outcome: RevisionOutcome = {
      targets: opts.targets,
      ok,
      updatedAt: new Date().toISOString(),
      research: opts.research,
      phase: opts.phase,
      intent: opts.intent,
    };
    writeRevisionOutcome(project.rootPath, run.id, outcome);
    log(
      project,
      run,
      `--- Revision outcome: ${summarizeRevisionOutcome(outcome)}; planning gate ${settle.ok ? "ok" : "blocked"} ---`,
    );

    if (!ok) {
      const diagnoses: PersistedDiagnosis[] = [];
      if (!revisionOk) {
        diagnoses.push(
          buildPlanningRevisionFailureDiagnosis({
            outcome,
            feedback: opts.feedback,
            phaseId: phase.id,
            runId: run.id,
          }),
        );
      }
      if (!settle.ok) {
        diagnoses.push(
          buildPlanningGateBlockedDiagnosis({
            issues: settle.issues,
            phaseId: phase.id,
            runId: run.id,
            restoredSnapshot: settle.restored,
          }),
        );
      }
      orch.persistDiagnosis(
        project,
        run,
        diagnoses.length === 1
          ? diagnoses[0]!
          : {
              ...diagnoses[0]!,
              title: "Review revision incomplete — feedback or validation blocked",
              rootCause: diagnoses.map((d) => d.rootCause).join("\n\n"),
              evidence: diagnoses.map((d) => d.evidence).join("\n\n"),
              operatorActions: [
                ...new Set(diagnoses.flatMap((d) => d.operatorActions)),
              ],
              tags: ["planning", "review-revision", "planning-gate-blocked"],
            },
        phase.id,
      );
    } else {
      deleteRunDiagnosis(project.rootPath, run.id, phase.id);
    }

    if (!settle.ok) {
      writePhaseStatus(project.rootPath, phase.id, "in_review");
      return {
        stage: "in_review",
        revision: outcome,
        reason: settle.issues.join("; "),
        description: phase.description,
      };
    }

    writePhaseStatus(project.rootPath, phase.id, "in_review");
    return { stage: "in_review", revision: outcome, description: phase.description };
  
}

export async function classifyRevisionTargets(
  orch: ChangeOrchestrator,
    feedback: string,
    research: string,
    phaseDoc: string,
  
) : Promise<{ targets: "research" | "phase" | "both"; intent: boolean }> {

    try {
      const { endpoint, modelId } =
        orch.ctx.registry.resolveEndpointForRole("classification");
      const fallback = resolvePlanningJudgeFallback(orch.ctx.registry);
      const result = await classifyRevisionTargetsViaLlm({
        endpoint,
        modelId,
        feedback,
        researchExcerpt: clipSharedDoc("RESEARCH.md", research),
        phaseExcerpt: clipSharedDoc("PHASE.md", phaseDoc),
        timeoutMs: 90_000,
        ...(fallback
          ? {
              fallback: {
                endpoint: fallback.endpoint,
                modelId: fallback.modelId,
              },
            }
          : {}),
      });
      return { targets: result.targets, intent: result.intent === true };
    } catch {
      // Fail-open on intent: if the classifier is unavailable, a cheap keyword
      // check still routes intent-only feedback to reviseIntentDoc rather than
      // silently dropping it (the same class of bug as the original gap).
      const intent = /\b(?:INTENT\.json|mustNot|researchNote|change intent|intent metadata)\b/i.test(
        feedback,
      );
      return { targets: "both", intent };
    }
  
}

export function bindDocRevisionJudge(
  orch: ChangeOrchestrator,
) {

    const resolved = resolvePlanningJudgeEndpoint(orch.ctx.registry);
    if (!resolved) return undefined;
    const { endpoint, modelId } = resolved;
    const fallback = resolvePlanningJudgeFallback(orch.ctx.registry);
    return (input: { feedback: string; before: string; after: string }) =>
      judgeDocRevisionViaLlm({
        endpoint,
        modelId,
        feedback: input.feedback,
        before: input.before,
        after: input.after,
        ...(fallback
          ? {
              fallback: {
                endpoint: fallback.endpoint,
                modelId: fallback.modelId,
              },
            }
          : {}),
      });
  
}

export async function verifyRevisionWithLog(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    run: Run;
    before: string;
    after: string;
    feedback: string;
    judge?: Parameters<typeof verifyDocRevisionApplied>[0]["judge"];
  }
) {

    const verdict: Awaited<ReturnType<typeof verifyDocRevisionApplied>> =
      await verifyDocRevisionApplied({
        before: input.before,
        after: input.after,
        feedback: input.feedback,
        judge: input.judge,
      });
    if (verdict.judgeError) {
      log(
        input.project,
        input.run,
        `--- Revision judge unavailable: ${verdict.judgeError.slice(0, 300)} (fell back to byte-identity) ---`,
      );
    }
    return verdict;
  
}

export async function reviseResearchDoc(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    feedback: string;
    research: string;
    intentBlock: string;
  }
) : Promise<{ doc: string; harvested: boolean }> {

    const { project, phase, run, feedback, research, intentBlock } = input;
    const priorResearch = research;
    const researchPath = `.slopcontrol/phases/${phase.id}/RESEARCH.md`;
    const prompt = `Revise RESEARCH.md based on this review feedback:\n${feedback ?? ""}

${intentBlock}
Apply surgical edits to the full RESEARCH.md:
- Do NOT return unchanged content.
- Preserve all sections not mentioned in the feedback.
- Keep codebase-evidence sections; only patch the deltas the feedback asks for.
- End with RESEARCH_COMPLETE on its own line.
If you use write_file, write ONLY to ${researchPath}.

Current RESEARCH.md:
${clipSharedDoc("RESEARCH.md", research, `.slopcontrol/phases/${phase.id}/RESEARCH.md`)}`;

    const watch = researchDocWatchPaths(project.rootPath, phase.id);
    const beforeStats = snapshotFileStats(watch);
    const output = await runAgent(
      orch.ctx.agents.researchAgent,
      prompt,
      project.id,
      `${phase.id}-research-revise`,
      planningAgentRunOpts(16),
    );
    log(project, run, output);
    const resolved = resolveResearchFromAgentTurn({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      agentOutput: output,
      beforeStats,
    });
    if (resolved.source !== "none" && !resolved.thin) {
      log(
        project,
        run,
        `--- Harvested revised RESEARCH.md (source=${resolved.source}${resolved.path ? `, path=${resolved.path}` : ""}) ---`,
      );
      writeResearch(project.rootPath, phase.id, resolved.doc);
      return { doc: resolved.doc, harvested: true };
    }
    log(
      project,
      run,
      "--- RESEARCH revise harvest failed; restoring prior RESEARCH.md ---",
    );
    restoreResearchSnapshot(project.rootPath, phase.id, priorResearch);
    return { doc: priorResearch, harvested: false };
  
}

export async function revisePhaseDoc(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    feedback: string;
    research: string;
    intentBlock: string;
    designRoutingNote: string;
  }
) : Promise<{ doc: string; harvested: boolean }> {

    const { project, phase, run, feedback, research, intentBlock, designRoutingNote } =
      input;
    const priorPhaseDoc = readPhaseDoc(project.rootPath, phase.id);
    const canonicalPath = `.slopcontrol/phases/${phase.id}/PHASE.md`;
    const { rules: automatedChecksRules } = orch.planningCheckRules(
      project.rootPath,
      readProjectConfig(project.rootPath),
    );
    const prompt = `Revise PHASE.md based on this feedback:\n${feedback ?? ""}

${intentBlock}
${designRoutingNote}${automatedChecksRules}
Return the full revised PHASE.md content starting with # (document only, no chat).
If you use write_file, write ONLY to ${canonicalPath}.
Include "## Blueprint Deltas" for durable design changes.
Keep ## Automated Checks with a \`\`\`bash fence.
Keep Scope/File Changes aligned with RESEARCH for this phase — do not substitute a prior phase's plan.
Obey Change Intent uiMount / interaction — do not replace fillable mounts with chips only.
When finished, include PHASE_COMPLETE on its own line.

Current phase doc:
${priorPhaseDoc}

Research:
${clipSharedDoc("RESEARCH.md", research, `.slopcontrol/phases/${phase.id}/RESEARCH.md`)}`;

    const watch = phaseDocWatchPaths(project.rootPath, phase.id);
    const beforeStats = snapshotFileStats(watch);
    const output = await runAgent(
      orch.ctx.agents.reviewAgent,
      prompt,
      project.id,
      `${phase.id}-review`,
      { maxSteps: 16 },
    );
    log(project, run, output);
    const resolved = resolvePhaseDocFromAgentTurn({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      agentOutput: output,
      beforeStats,
      description: phase.description,
      research,
    });
    if (resolved.gate.ok && resolved.source !== "none") {
      log(
        project,
        run,
        `--- Harvested revised PHASE.md (source=${resolved.source}${resolved.path ? `, path=${resolved.path}` : ""}) ---`,
      );
      writePhaseDoc(project.rootPath, phase.id, resolved.doc);
      return { doc: resolved.doc, harvested: true };
    }
    const issues = [
      ...resolved.gate.issues,
      ...(resolved.alignIssues ?? []),
    ];
    log(
      project,
      run,
      `--- PHASE harvest failed after review (source=${resolved.source}); restoring prior PHASE.md ---\n${issues.map((i) => `- ${i}`).join("\n") || "- no structure-valid candidate"}`,
    );
    restorePhaseDocSnapshot(project.rootPath, phase.id, priorPhaseDoc);

    if (issues.length > 0) {
      const repair = await orch.repairPhaseDocForPlanning({
        project,
        phase,
        run,
        research,
        intentBlock,
        issues: resolved.gate.issues,
        alignIssues: resolved.alignIssues,
        sessionSuffix: `${run.id}-phase-revise-repair`,
        preamble: `Review revision wrote an invalid PHASE.md (tool write rejected) while applying this feedback:\n${feedback ?? ""}\n\nRepair PHASE.md to satisfy validation AND the feedback.`,
      });
      if (repair.ok) {
        log(project, run, "--- PHASE revision self-healed via repair pass ---");
        return { doc: repair.doc, harvested: true };
      }
    }

    return { doc: priorPhaseDoc, harvested: false };
  
}

export async function reviseIntentDoc(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    phase: Phase;
    run: Run;
    feedback: string;
    intent: ChangeIntent;
  }
) : Promise<{ intent: ChangeIntent; harvested: boolean }> {

    const { project, phase, run, feedback, intent } = input;
    const priorIntent = intent;
    const intentPath = `.slopcontrol/phases/${phase.id}/INTENT.json`;
    const phaseDoc = readPhaseDoc(project.rootPath, phase.id);
    const prompt = `Revise INTENT.json based on this review feedback:\n${feedback ?? ""}

INTENT.json is the change-intent metadata (title, goal, uiMount, mustNot, researchNote, etc.). Apply surgical edits:
- Preserve fields the feedback does not change.
- When the feedback changes what this phase must deliver or must not do, rewrite goal and rawDescription so they state that revised contract. Remove mustNot entries the feedback retracts. A retracted prohibition must not remain in rawDescription.
- When the feedback does not change the contract, keep goal and rawDescription, but still remove any mustNot or rawDescription sentence that contradicts the revised PHASE.md.
- Automated checks and file-edit mechanics stay in PHASE.md. Do not copy them into INTENT.
- Output ONLY a single JSON object (no prose, no markdown fences) that is the full revised INTENT.json.
If you use write_file, write ONLY to ${intentPath}.

Revised PHASE.md (the execution contract):
${clipPromptSection("PHASE.md", phaseDoc, 6_000)}

Current INTENT.json:
${JSON.stringify(intent, null, 2)}`;

    const watch = intentWatchPaths(project.rootPath, phase.id);
    const beforeStats = snapshotFileStats(watch);
    const output = await runAgent(
      orch.ctx.agents.reviewAgent,
      prompt,
      project.id,
      `${phase.id}-intent-revise`,
      { maxSteps: 16 },
    );
    log(project, run, output);
    const resolved = resolveIntentFromAgentTurn({
      projectRoot: project.rootPath,
      phaseId: phase.id,
      agentOutput: output,
      beforeStats,
    });
    if (resolved.intent) {
      log(
        project,
        run,
        `--- Harvested revised INTENT.json (source=${resolved.source}) ---`,
      );
      writeChangeIntent(project.rootPath, phase.id, resolved.intent);
      return { intent: resolved.intent, harvested: true };
    }
    log(
      project,
      run,
      "--- INTENT revise harvest failed; restoring prior INTENT.json ---",
    );
    writeChangeIntent(project.rootPath, phase.id, priorIntent);
    return { intent: priorIntent, harvested: false };
  
}
