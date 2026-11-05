/** ChangeOrchestrator stage: plan-stage */
import {
  planningDocsPointerForPresence,
} from "./ask-investigate.js";
import {
  clipPromptSection,
} from "./prompt-clip.js";
import type {
  AgentTurnInput,
  AskSubResearchInput,
  ChangeOrchestrator,
  MarketingLoopGenerateInput,
  PlanLoopGenerateInput,
} from "./index.js";
import {
  resolvePlanningJudgeEndpoint,
  resolvePlanningJudgeFallback,
  runAgent,
  runAgentLiveTurn,
} from "./agent-run.js";
import {
  LiveTurnInterruptedError,
} from "./ask-stream.js";
import {
  runMarketingLoopGenerate,
} from "./marketing-generate.js";
import {
  callPlanningJudgeWithInfraRetry,
} from "./planning-pipeline.js";
import {
  tryBindNarrationJudge,
} from "./success-checks.js";
import {
  PLAN_CONTINUE_INTENT_DEFAULT,
  PLAN_CONTINUE_INTENT_FALLBACK,
  type PlanContinueIntent,
  applyPlanContinueScope,
  briefWantsSiblingInvestigation,
  buildSiblingInvestigationPack,
  clearPlanLoopAcceptanceLocks,
  collectMarketingDesignBasis,
  defaultPlanScope,
  ensureSlopcontrolDir,
  extractPlanDocument,
  failurePlanDocument,
  formatMarketingDesignBasisBlock,
  formatPlanAcceptancePromptBlock,
  formatPlanContinueIntentPromptBlock,
  formatPlanLoopReviseBlock,
  mergePlanDocumentSections,
  planDocumentSuspiciousShrink,
  planDocumentWorthMerging,
  readBlueprint,
  readPlanLoopAcceptance,
  readPlanLoopMeta,
  readRoadmap,
  resolvePlanLoopGenerateFallback,
  scaffoldPlanDocument,
  validatePlanDocument,
  writePlanLoopMeta,
} from "@slopcontrol/artifacts";
import {
  MARKETING_CONTINUE_INTENT_FALLBACK,
  MARKETING_START_INTENT_DEFAULT,
  PLAN_START_INTENT_DEFAULT,
  type PlanStartIntent,
  classifyMarketingContinueIntentViaLlm,
  classifyMarketingStartIntentViaLlm,
  classifyPlanContinueIntentViaLlm,
  classifyPlanStartIntentViaLlm,
  judgeMarketingQualityViaLlm,
} from "@slopcontrol/llm";
import {
  ASK_SUB_RESEARCH_MAX_TOPICS,
  log as slog,
} from "@slopcontrol/types";
import {
  join,
} from "node:path";

export async function marketingLoopGenerate(
  orch: ChangeOrchestrator,
  input: MarketingLoopGenerateInput
) {

    const classifyWithRetry = async <T>(
      run: () => Promise<T>,
      fallback: T,
      label: string,
    ): Promise<T> => {
      try {
        return await run();
      } catch (err) {
        slog.warn("marketing-loop", `${label} failed; retrying once`, {
          loopId: input.loopId,
          error: err instanceof Error ? err.message : String(err),
        });
        try {
          return await run();
        } catch (retryErr) {
          slog.warn("marketing-loop", `${label} retry failed; using fallback`, {
            loopId: input.loopId,
            error: retryErr instanceof Error ? retryErr.message : String(retryErr),
          });
          return fallback;
        }
      }
    };
    const designBasis = formatMarketingDesignBasisBlock(
      collectMarketingDesignBasis({
        projectRoot: input.project.rootPath,
        dataDir: input.dataDir ?? orch.ctx.dataDir,
        listProjects: input.listProjects,
      }),
    );
    return runMarketingLoopGenerate(
      {
        loopId: input.loopId,
        brief: input.brief,
        message: input.message,
        previousDoc: input.previousDoc,
        previousFindings: input.previousFindings,
        previousVerdict: input.previousVerdict,
        existingDesignBasis: designBasis,
        version: input.version,
        projectRoot: input.project.rootPath,
        onProgress: input.onProgress,
      },
      {
        classifyStart: (brief) =>
          classifyWithRetry(async () => {
            const { endpoint, modelId } = orch.ctx.registry.resolveEndpointForRole(
              "classification",
            );
            return classifyMarketingStartIntentViaLlm({
              endpoint,
              modelId,
              brief,
              timeoutMs: 90_000,
            });
          }, MARKETING_START_INTENT_DEFAULT, "start intent"),
        classifyContinue: (message, brief) =>
          classifyWithRetry(async () => {
            const { endpoint, modelId } = orch.ctx.registry.resolveEndpointForRole(
              "classification",
            );
            return classifyMarketingContinueIntentViaLlm({
              endpoint,
              modelId,
              message,
              brief,
              timeoutMs: 90_000,
            });
          }, MARKETING_CONTINUE_INTENT_FALLBACK, "continue intent"),
        runTurn: async (opts) => {
          const agent =
            opts.role === "judge"
              ? orch.ctx.agents.judgeAgent
              : orch.ctx.agents.planLoopAgent;
          const live = await runAgentLiveTurn(
            agent,
            opts.prompt,
            input.project.id,
            opts.sessionId,
            {
              maxSteps: opts.maxSteps,
              timeoutMs: opts.timeoutMs,
              onProgress: input.onProgress,
              abortSignal: input.abortSignal,
              synthesizeIfNarration: false,
              statusLabel: `marketing ${opts.role}`,
            },
          );
          return live.reply;
        },
        judgeQuality: async (doc, findings) => {
          const ep = resolvePlanningJudgeEndpoint(orch.ctx.registry);
          if (!ep) {
            return {
              judgeInfraFailed: true,
              verdict: {
                ok: false,
                gaps: ["MARKETING quality judge unbound"],
                suggestedFixes: [],
                evidenceFaults: [],
                draftFaults: ["MARKETING quality judge unbound"],
                judgeInfraFailed: true,
              },
            };
          }
          const fallback = resolvePlanningJudgeFallback(orch.ctx.registry);
          const judged = await callPlanningJudgeWithInfraRetry(
            () =>
              judgeMarketingQualityViaLlm({
                endpoint: ep.endpoint,
                modelId: ep.modelId,
                brief: input.brief,
                findings,
                doc,
              }),
            (v) => v.gaps,
            undefined,
            {
              fallbackCall: fallback
                ? () =>
                    judgeMarketingQualityViaLlm({
                      endpoint: fallback.endpoint,
                      modelId: fallback.modelId,
                      brief: input.brief,
                      findings,
                      doc,
                    })
                : undefined,
            },
          );
          return {
            judgeInfraFailed: judged.judgeInfraFailed,
            verdict: {
              ...judged.result,
              judgeInfraFailed: judged.judgeInfraFailed,
            },
          };
        },
      },
    );
  
}

export async function planLoopGenerate(
  orch: ChangeOrchestrator,
  input: PlanLoopGenerateInput
) : Promise<{
    plan: string;
    notes: string;
    usedScaffold: boolean;
    reply: string;
  }> {

    const { project, loopId, brief, message, previousPlan, version } = input;
    ensureSlopcontrolDir(project.rootPath);
    const isContinue = version > 1 || Boolean(previousPlan?.trim());
    const desc = [brief, message ?? ""].filter(Boolean).join("\n");
    const finishPlan = (opts: {
      plan: string;
      notes: string;
      usedScaffold: boolean;
      reply?: string;
    }) => ({
      plan: opts.plan,
      notes: opts.notes,
      usedScaffold: opts.usedScaffold,
      reply:
        (opts.reply ?? opts.notes).trim() || `Plan loop v${version} updated.`,
    });

    let continueIntent: PlanContinueIntent = PLAN_CONTINUE_INTENT_DEFAULT;
    let startIntent: PlanStartIntent = PLAN_START_INTENT_DEFAULT;
    if (isContinue) {
      try {
        const { endpoint, modelId } = orch.ctx.registry.resolveEndpointForRole(
          "classification",
        );
        continueIntent = await classifyPlanContinueIntentViaLlm({
          endpoint,
          modelId,
          message: message?.trim() || desc,
          brief,
          timeoutMs: 90_000,
        });
      } catch (err) {
        slog.warn("plan-loop", "continue intent LLM failed; retrying once", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
        try {
          const { endpoint, modelId } = orch.ctx.registry.resolveEndpointForRole(
            "classification",
          );
          continueIntent = await classifyPlanContinueIntentViaLlm({
            endpoint,
            modelId,
            message: message?.trim() || desc,
            brief,
            timeoutMs: 90_000,
          });
        } catch (retryErr) {
          // Neutral fallback: preserve PLAN.md — the operator steers the next
          // turn. Never guess an expensive investigate/regenerate from regex.
          slog.warn("plan-loop", "continue intent LLM retry failed; clarify_only", {
            loopId,
            error: retryErr instanceof Error ? retryErr.message : String(retryErr),
          });
          continueIntent = PLAN_CONTINUE_INTENT_FALLBACK;
        }
      }
    } else {
      continueIntent = {
        ...PLAN_CONTINUE_INTENT_DEFAULT,
        scope: "full_revise",
      };
      try {
        const { endpoint, modelId } = orch.ctx.registry.resolveEndpointForRole(
          "classification",
        );
        startIntent = await classifyPlanStartIntentViaLlm({
          endpoint,
          modelId,
          brief,
          timeoutMs: 90_000,
        });
      } catch (err) {
        slog.warn("plan-loop", "start intent LLM failed; retrying once", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
        try {
          const { endpoint, modelId } = orch.ctx.registry.resolveEndpointForRole(
            "classification",
          );
          startIntent = await classifyPlanStartIntentViaLlm({
            endpoint,
            modelId,
            brief,
            timeoutMs: 90_000,
          });
        } catch (retryErr) {
          // Neutral fallback: no investigation pass — the operator can ask
          // explicitly if the plan needs a repo walk.
          slog.warn("plan-loop", "start intent LLM retry failed; defaults", {
            loopId,
            error: retryErr instanceof Error ? retryErr.message : String(retryErr),
          });
          startIntent = {
            ...PLAN_START_INTENT_DEFAULT,
            needsInvestigation: false,
            siblingInvestigation: briefWantsSiblingInvestigation(brief),
          };
        }
      }
    }

    // Investigation is classifier-driven only — no regex overrides.
    const needsInvestigation = isContinue
      ? continueIntent.scope === "expand_scope" ||
        continueIntent.scope === "full_revise" ||
        continueIntent.needsInvestigation
      : startIntent.needsInvestigation;

    let investigationFindings = "";
    if (needsInvestigation) {
      investigationFindings = await orch.runPlanInvestigateAndJudge({
        project,
        loopId,
        message: message?.trim() || brief,
        investigateTool: input.investigateTool,
        engineIntent: isContinue ? undefined : startIntent.investigateEngine,
        listProjects: input.listProjects,
        dataDir: input.dataDir,
        onProgress: input.onProgress,
        abortSignal: input.abortSignal,
      });
    }

    const reopenLocks =
      isContinue &&
      (continueIntent.scope === "expand_scope" ||
        continueIntent.scope === "full_revise");
    if (reopenLocks) {
      clearPlanLoopAcceptanceLocks({
        projectRoot: project.rootPath,
        loopId,
        version,
      });
    }

    const metaNow = readPlanLoopMeta(project.rootPath, loopId);
    if (metaNow) {
      let scope = metaNow.scope ?? defaultPlanScope(brief, "start");
      if (!isContinue) {
        if (startIntent.scopeKind) {
          scope = { ...scope, kind: startIntent.scopeKind, source: "start" };
        }
        if (startIntent.focus?.trim() && !/^(management|http|api)$/i.test(startIntent.focus)) {
          scope = { ...scope, focus: startIntent.focus.trim(), source: "start" };
        }
        if (startIntent.preserve?.length) {
          scope = {
            ...scope,
            preserve: startIntent.preserve,
            source: "start",
          };
        }
      }
      if (isContinue) {
        scope = applyPlanContinueScope({
          current: scope,
          intent: continueIntent,
        });
      }
      if (
        !metaNow.scope ||
        scope.focus !== metaNow.scope.focus ||
        scope.kind !== metaNow.scope.kind ||
        reopenLocks
      ) {
        writePlanLoopMeta(project.rootPath, {
          ...metaNow,
          scope,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    const scope =
      readPlanLoopMeta(project.rootPath, loopId)?.scope ??
      defaultPlanScope(brief, "start");
    const acceptance = readPlanLoopAcceptance(project.rootPath, loopId);
    const acceptanceBlock = formatPlanAcceptancePromptBlock(acceptance);
    const modeBlock = isContinue
      ? formatPlanContinueIntentPromptBlock(continueIntent)
      : "";
    const reviseBlock = previousPlan?.trim()
      ? formatPlanLoopReviseBlock({ previousPlan })
      : "(no previous plan — create v1)";
    const conceptual = [
      "CONCEPTUAL MODEL (authoritative for this turn):",
      `- kind: ${scope.kind}`,
      `- focus: ${scope.focus}`,
      `- preserve: ${scope.preserve.length ? scope.preserve.join(", ") : "(none)"}`,
    ].join("\n");

    const depPack = await orch.buildCrossProjectDependencyPrompt({
      projectRoot: project.rootPath,
      message: [brief, message ?? ""].filter(Boolean).join("\n"),
      listProjects: input.listProjects,
      dataDir: input.dataDir,
    });

    const siblingPack = buildSiblingInvestigationPack({
      targetRoot: project.rootPath,
      brief: desc,
      listProjects: input.listProjects,
    });
    const investigate =
      Boolean(siblingPack.trim()) ||
      startIntent.siblingInvestigation ||
      briefWantsSiblingInvestigation(desc);

    const acceptanceLockNote = reopenLocks
      ? "(Acceptance locks CLEARED for expand/full_revise — Goal/In scope may change; retick before accept.)"
      : "(Ticked sections are locked unless the operator reopens them.)";
    const expandH2Note =
      continueIntent.scope === "expand_scope" ||
      continueIntent.scope === "full_revise"
        ? "CRITICAL: Emit ALL nine required H2 section titles even if some bodies are brief stubs. Rewrite Goal/In scope when expanding."
        : "";

    const prompt = `Plan loop ${loopId} — produce version v${version} PLAN.md.

${conceptual}
${modeBlock ? `\n${modeBlock}\n` : ""}
${acceptanceBlock ? `${acceptanceBlock}\n${acceptanceLockNote}\n` : ""}
${depPack ? `\n${depPack}\n` : ""}
${siblingPack ? `\n${siblingPack}\n` : ""}
Brief:
${clipPromptSection("brief", brief, 3_000)}

${message?.trim() ? `Operator feedback:\n${clipPromptSection("feedback", message, 3_000)}\n` : ""}
${investigationFindings.trim() ? `INVESTIGATION FINDINGS (authoritative — synthesize PLAN from these; do not re-walk the repo):\n${clipPromptSection("findings", investigationFindings, 6_000)}\n` : ""}
${reviseBlock}

Required H2 sections: Goal, Constraints, In scope, Out of scope, Approach, Likely areas, Success criteria, Risks & open questions, Handoff notes.
CRITICAL: Goal must be 1–3 sentences — never paste the operator brief.
${expandH2Note}
${investigate && !investigationFindings.trim() ? "CRITICAL: Investigate sibling absolute paths (read_file) before writing; cite them under Likely areas." : ""}
When CROSS-PROJECT DEPS / DEPENDENCY INTENT apply, record package/element refs under Likely areas and Handoff notes (e.g. deps: @acme/theme-toggle@1.0.0 from SiblingBrand). Never recommend npm link.
Return a short rationale then the full plan in a markdown fence. End with PLAN_COMPLETE.`;

    const maxSteps =
      investigationFindings.trim() ? 6 : investigate ? 16 : 10;
    let raw = "";
    try {
      const live = await runAgentLiveTurn(
        orch.ctx.agents.planLoopAgent,
        prompt,
        project.id,
        `plan-loop-${loopId}-v${version}`,
        {
          maxSteps,
          timeoutMs: 240_000,
          onProgress: input.onProgress,
          abortSignal: input.abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "plan generate started",
        },
      );
      raw = live.reply;
    } catch (err) {
      if (err instanceof LiveTurnInterruptedError) throw err;
      const detail = err instanceof Error ? err.message : String(err);
      slog.warn("plan-loop", "generate failed; preserving prior plan if any", {
        loopId,
        error: detail,
      });
      return finishPlan({
        ...resolvePlanLoopGenerateFallback({
          brief,
          previousPlan,
          errorDetail: detail,
          scope,
        }),
      });
    }

    if (continueIntent.scope === "clarify_only" && previousPlan?.trim()) {
      const notes = raw
        .replace(/```[\s\S]*?```/g, "")
        .replace(/PLAN_COMPLETE/gi, "")
        .trim()
        .slice(0, 1_500);
      return finishPlan({
        plan: previousPlan.trim(),
        notes: notes || "Clarify-only continue; prior plan preserved.",
        usedScaffold: false,
      });
    }

    let plan = extractPlanDocument(raw);
    if (!plan?.trim()) {
      // One repair turn before fail-closed — text-only agent (no tools).
      const repairPrompt = `Your previous reply had no extractable PLAN.md. Output ONLY a markdown fence containing the full PLAN.md.

Required H2 titles (exact): Goal, Constraints, In scope, Out of scope, Approach, Likely areas, Success criteria, Risks & open questions, Handoff notes.
Goal: 1–3 sentences summarizing the operator intent (do not paste the brief).
${siblingPack ? `Cite sibling paths from SIBLING INVESTIGATION under Likely areas.\n\n${siblingPack.slice(0, 3_000)}\n` : ""}
Operator intent summary: ${clipPromptSection("brief", brief, 800)}
${message?.trim() ? `Feedback: ${message.trim().slice(0, 800)}\n` : ""}
End with PLAN_COMPLETE.`;
      try {
        raw = await runAgent(
          orch.ctx.agents.planLoopRepairAgent,
          repairPrompt,
          project.id,
          `plan-loop-${loopId}-v${version}-repair`,
          { maxSteps: 2, timeoutMs: 180_000 },
        );
        plan = extractPlanDocument(raw);
      } catch (err) {
        slog.warn("plan-loop", "repair generate failed", {
          loopId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (!plan?.trim() && previousPlan?.trim()) {
      return finishPlan({
        plan: previousPlan.trim(),
        notes:
          "Agent returned empty plan; prior kept. Call plan_loop_retry.",
        usedScaffold: true,
      });
    }
    if (!plan?.trim()) {
      return finishPlan({
        plan: failurePlanDocument({
          brief,
          errorDetail: "empty agent plan after repair",
        }),
        notes:
          "Failure plan — empty agent output after repair. Call plan_loop_retry.",
        usedScaffold: true,
      });
    }

    let validation = validatePlanDocument(plan);
    let mergeNote = "";
    if (!validation.ok && planDocumentWorthMerging(plan)) {
      const merged = mergePlanDocumentSections({
        incoming: plan,
        prior: previousPlan,
        title: brief,
      });
      const mergedValidation = validatePlanDocument(merged.plan);
      if (mergedValidation.ok) {
        plan = merged.plan;
        validation = mergedValidation;
        const bits = [
          merged.filledFromPrior.length
            ? `from prior: ${merged.filledFromPrior.join(", ")}`
            : null,
          merged.filledStub.length
            ? `stubs: ${merged.filledStub.join(", ")}`
            : null,
        ].filter(Boolean);
        mergeNote = `Merged missing sections (${bits.join("; ") || "ok"}).`;
      }
    }
    if (!validation.ok && previousPlan?.trim()) {
      const priorOk = validatePlanDocument(previousPlan);
      if (priorOk.ok) {
        return finishPlan({
          plan: previousPlan.trim(),
          notes: `Rejected incomplete plan (missing: ${validation.missing.join(", ") || "—"}; empty: ${validation.empty.join(", ") || "—"}); kept prior.`,
          usedScaffold: true,
        });
      }
    }
    if (!validation.ok && !previousPlan?.trim()) {
      return finishPlan({
        plan: scaffoldPlanDocument({
          brief,
          scope,
          errorDetail: `incomplete: missing ${validation.missing.join(",")}`,
        }),
        notes: `Scaffold — incomplete plan sections`,
        usedScaffold: true,
      });
    }

    // Shrink guard: a surgical continue must not gut the plan. The revise
    // block once truncated the prior plan mid-section; the model abbreviated
    // what it couldn't see and the section-level merge + H2 validation let
    // the gutted plan pass (v3 78 lines → v4 37 lines on jamauth).
    const shrinkGuardedScope =
      continueIntent.scope === "sections" ||
      continueIntent.scope === "clarify_only";
    if (isContinue && shrinkGuardedScope && previousPlan?.trim()) {
      const shrink = planDocumentSuspiciousShrink({
        incoming: plan,
        prior: previousPlan,
      });
      if (shrink.shrunk) {
        slog.warn("plan-loop", "rejecting shrunken plan; keeping prior", {
          loopId,
          version,
          lineRatio: shrink.lineRatio.toFixed(2),
          byteRatio: shrink.byteRatio.toFixed(2),
          scope: continueIntent.scope,
        });
        return finishPlan({
          plan: previousPlan.trim(),
          notes:
            `Rejected shrunken plan (${Math.round(shrink.lineRatio * 100)}% of prior lines, ` +
            `${Math.round(shrink.byteRatio * 100)}% of prior bytes) on a ${continueIntent.scope} ` +
            `continue; kept prior. The model likely could not see the full prior plan — ` +
            `retry, or re-run with baseVersion pointing at an intact version.`,
          usedScaffold: true,
        });
      }
    }

    const chatProse = raw
      .replace(/```[\s\S]*?```/g, "")
      .replace(/^#\s+Plan[\s\S]*/im, "")
      .replace(/PLAN_COMPLETE/gi, "")
      .trim()
      .slice(0, 2_000);
    const notes = [mergeNote, chatProse].filter(Boolean).join(" ");

    return finishPlan({
      plan,
      notes: notes || `v${version}`,
      usedScaffold: false,
      reply: chatProse || notes || `Plan loop v${version} updated.`,
    });
  
}

export async function askSubResearch(
  orch: ChangeOrchestrator,
  input: AskSubResearchInput
) : Promise<{
    findings: Array<{ topic: string; content: string }>;
  }> {

    const { project, askId, topics, history } = input;
    const cleaned = topics.map((t) => t.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      throw new Error("topics must be a non-empty string array (max 4)");
    }
    if (cleaned.length > ASK_SUB_RESEARCH_MAX_TOPICS) {
      throw new Error(
        `At most ${ASK_SUB_RESEARCH_MAX_TOPICS} sub-research topics allowed per request`,
      );
    }

    ensureSlopcontrolDir(project.rootPath);
    const historyBlock =
      history.length === 0
        ? "(no prior turns)"
        : history
            .slice(-12)
            .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 1_500)}`)
            .join("\n\n");

    const findings = await Promise.all(
      cleaned.map(async (topic, index) => {
        const prompt = `Ask sub-research (askId=${askId}, topic ${index + 1}/${cleaned.length}).
Investigate ONLY this topic and return markdown findings (no file writes, no phases).

Topic:
${topic}

${planningDocsPointerForPresence()}

Ask conversation context:
${historyBlock}`;

        const content = await runAgent(
          orch.ctx.agents.askSubResearchAgent,
          prompt,
          project.id,
          `ask-sub-${askId}-${index}`,
          { maxSteps: 16, timeoutMs: 120_000 },
        );
        const body = content.trim() || `(empty findings for: ${topic})`;
        return {
          topic,
          content: `## Sub-research: ${topic}\n\n${body}`,
        };
      }),
    );

    return { findings };
  
}

export async function agentTurn(
  orch: ChangeOrchestrator,
  input: AgentTurnInput
) : Promise<{ reply: string }> {

    const { project, agentId, message, history } = input;
    ensureSlopcontrolDir(project.rootPath);
    const blueprint = readBlueprint(project.rootPath);
    const roadmap = readRoadmap(project.rootPath);
    const historyBlock =
      history.length === 0
        ? "(no prior turns)"
        : history
            .slice(-12)
            .map((m) => `${m.role.toUpperCase()}: ${m.content.slice(0, 2_000)}`)
            .join("\n\n");

    const depPack = await orch.buildCrossProjectDependencyPrompt({
      projectRoot: project.rootPath,
      message,
      listProjects: input.listProjects,
      dataDir: input.dataDir,
    });

    const prompt = `Project agent chat (agentId=${agentId}).
Inspect/verify using repo tools and run_command in the project root. Do not start development or phases.

BLUEPRINT (excerpt):
${clipPromptSection("BLUEPRINT.md", blueprint, 6_000)}

ROADMAP (excerpt):
${clipPromptSection("ROADMAP.md", roadmap, 3_000)}
${depPack ? `\n${depPack}\n` : ""}
Recent conversation:
${historyBlock}

Operator message:
${message.trim()}`;

    const reply = await runAgentLiveTurn(
      orch.ctx.agents.agentChatAgent,
      prompt,
      project.id,
      `agent-${agentId}`,
      {
        maxSteps: 24,
        timeoutMs: 240_000,
        onProgress: input.onProgress,
        abortSignal: input.abortSignal,
        synthesizeIfNarration: true,
        narrationJudgeFn: tryBindNarrationJudge(orch.ctx.registry),
        statusLabel: "agent started",
      },
    );
    return { reply: reply.reply.trim() || "(empty reply)" };
  
}
