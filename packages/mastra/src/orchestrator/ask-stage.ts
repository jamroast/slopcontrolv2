/** ChangeOrchestrator stage: ask-stage */
import type {
  AskTurnInput,
  ChangeOrchestrator,
  } from "./index.js";
import {
  EMPTY_LIVE_REPLY,
  resolveAskTurnTimeoutMs,
  runAgentLiveTurn,
  runAskAgentStream,
  tryBindAskInvestigateEngineClassifier,
  } from "./agent-run.js";
import {
  type DevelopJudgeVerdict,
  buildAskAlignJudgePrompt,
  buildDevelopCompletionJudgePrompt,
  buildDevelopJudgePrompt,
  buildPiInvestigatePrompt,
  buildPlanInvestigateJudgePrompt,
  formatScreenSeed,
  parseAskInvestigateTool,
  parseDevelopJudgeVerdict,
  resolveAskInvestigateEngine,
  seedScreensForAsk,
  planningDocsPointerForPresence,
} from "./ask-investigate.js";
import {
  type LiveProgressCallback,
  clipAskProgress,
} from "./ask-stream.js";
import {
  log,
} from "./orchestrator-log.js";
import {
  tryBindNarrationJudge,
} from "./success-checks.js";
import {
  appendAppendix,
  clipBlueprintForAskAlign,
  ensureSlopcontrolDir,
  readBlueprint,
  readProjectConfig,
} from "@slopcontrol/artifacts";
import {
  formatInvestigateDirtyTree,
  getCodingTool,
} from "@slopcontrol/coding-tools";
import {
  type Phase,
  type Project,
  type Run,
  log as slog,
} from "@slopcontrol/types";
import {
  join,
} from "node:path";

export async function askTurn(
  orch: ChangeOrchestrator,
  input: AskTurnInput
) : Promise<{ reply: string }> {

    const { project, askId, message, history } = input;
    ensureSlopcontrolDir(project.rootPath);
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
      includeAskBriefNudge: true,
    });

    const config = readProjectConfig(project.rootPath);
    const turnOverride = parseAskInvestigateTool(input.investigateTool);
    let intent: "auto" | "mastra" | "pi" = "auto";
    if (turnOverride !== "mastra" && turnOverride !== "pi") {
      intent = await orch.classifyAskInvestigateIntent(message);
    }
    const engine = resolveAskInvestigateEngine({
      turnOverride,
      intent,
      projectPreference: config.askInvestigateTool ?? "auto",
    });
    input.onProgress?.({
      type: "status",
      summary: `ask investigating (${engine})`,
    });

    let findings = "";
    let dirtyWarning: string | null = null;
    if (engine === "pi") {
      try {
        const walked = await orch.runPiAskInvestigate(input);
        findings = walked.findings;
        dirtyWarning = walked.dirtyWarning;
      } catch (error) {
        slog.warn("ask", "pi investigate failed; falling back to mastra tools", {
          askId,
          error: error instanceof Error ? error.message : String(error),
        });
        const mastra = await orch.runMastraAskPresenceTurn(
          input,
          historyBlock,
          depPack,
        );
        findings = mastra.reply;
      }
    } else {
      const mastra = await orch.runMastraAskPresenceTurn(
        input,
        historyBlock,
        depPack,
      );
      findings = mastra.reply;
    }

    return orch.runAskJudge(input, findings, dirtyWarning);
  
}

export async function classifyAskInvestigateIntent(
  orch: ChangeOrchestrator,
    message: string,
  
) : Promise<"auto" | "mastra" | "pi"> {

    const classify = tryBindAskInvestigateEngineClassifier(orch.ctx.registry);
    if (!classify || !message.trim()) return "auto";
    try {
      return await classify(message);
    } catch (error) {
      // Fail-closed to auto (→ project default → fast path). Never regex.
      slog.warn(
        "ask",
        "investigate-engine intent classification failed; using auto (no keyword fallback)",
        { error: error instanceof Error ? error.message : String(error) },
      );
      return "auto";
    }
  
}

export async function runAskJudge(
  orch: ChangeOrchestrator,
    input: AskTurnInput,
    findings: string,
    dirtyWarning: string | null,
  
) : Promise<{ reply: string }> {

    const { project, askId, message } = input;
    const productClip = clipBlueprintForAskAlign(
      readBlueprint(project.rootPath),
      4_000,
    );
    const judgePrompt = buildAskAlignJudgePrompt({
      operatorMessage: message,
      findings,
      productClip,
      dirtyWarning,
    });
    input.onProgress?.({
      type: "status",
      summary: "ask judging findings",
    });
    try {
      const judged = await runAgentLiveTurn(
        orch.ctx.agents.judgeAgent,
        `Project ask conversation (askId=${askId}).\n\n${judgePrompt}`,
        project.id,
        `ask-judge-${askId}`,
        {
          maxSteps: 4,
          timeoutMs: 120_000,
          onProgress: input.onProgress,
          abortSignal: input.abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "ask judging findings",
        },
      );
      const judgedText = judged.reply.trim();
      return {
        reply:
          judgedText && judgedText !== EMPTY_LIVE_REPLY
            ? judgedText
            : findings.trim() || EMPTY_LIVE_REPLY,
      };
    } catch (error) {
      slog.warn("ask", "judge pass failed; returning investigation findings", {
        askId,
        error: error instanceof Error ? error.message : String(error),
      });
      return { reply: findings.trim() || EMPTY_LIVE_REPLY };
    }
  
}

export async function runPlanInvestigateAndJudge(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    loopId: string;
    message: string;
    investigateTool?: "auto" | "mastra" | "pi";
    engineIntent?: "auto" | "mastra" | "pi";
    listProjects?: () => Array<{ id: string; name: string; rootPath: string }>;
    dataDir?: string;
    onProgress?: LiveProgressCallback;
    abortSignal?: AbortSignal;
  }
) : Promise<string> {

    const config = readProjectConfig(input.project.rootPath);
    const turnOverride = parseAskInvestigateTool(input.investigateTool);
    let intent: "auto" | "mastra" | "pi" = input.engineIntent ?? "auto";
    if (
      turnOverride !== "mastra" &&
      turnOverride !== "pi" &&
      intent === "auto"
    ) {
      intent = await orch.classifyAskInvestigateIntent(input.message);
    }
    const engine = resolveAskInvestigateEngine({
      turnOverride,
      intent,
      projectPreference: config.askInvestigateTool ?? "auto",
    });
    input.onProgress?.({
      type: "status",
      summary: `plan investigating (${engine})`,
    });

    const askLike: AskTurnInput = {
      project: input.project,
      askId: input.loopId,
      message: input.message,
      history: [],
      onProgress: input.onProgress,
      abortSignal: input.abortSignal,
      listProjects: input.listProjects,
      dataDir: input.dataDir,
      investigateTool: input.investigateTool,
    };

    let findings = "";
    let dirtyWarning: string | null = null;
    const depPack = await orch.buildCrossProjectDependencyPrompt({
      projectRoot: input.project.rootPath,
      message: input.message,
      listProjects: input.listProjects,
      dataDir: input.dataDir,
    });

    if (engine === "pi") {
      try {
        const walked = await orch.runPiAskInvestigate(askLike);
        findings = walked.findings;
        dirtyWarning = walked.dirtyWarning;
      } catch (error) {
        slog.warn("plan-loop", "pi investigate failed; falling back to mastra", {
          loopId: input.loopId,
          error: error instanceof Error ? error.message : String(error),
        });
        const mastra = await orch.runMastraAskPresenceTurn(
          askLike,
          "(plan loop — no prior turns)",
          depPack,
        );
        findings = mastra.reply;
      }
    } else {
      const mastra = await orch.runMastraAskPresenceTurn(
        askLike,
        "(plan loop — no prior turns)",
        depPack,
      );
      findings = mastra.reply;
    }

    input.onProgress?.({
      type: "status",
      summary: "plan judging findings",
    });
    const productClip = clipBlueprintForAskAlign(
      readBlueprint(input.project.rootPath),
      4_000,
    );
    const judgePrompt = buildPlanInvestigateJudgePrompt({
      operatorMessage: input.message,
      findings,
      productClip,
      dirtyWarning,
    });
    try {
      const judged = await runAgentLiveTurn(
        orch.ctx.agents.judgeAgent,
        `Plan loop investigate (loopId=${input.loopId}).\n\n${judgePrompt}`,
        input.project.id,
        `plan-judge-${input.loopId}-v`,
        {
          maxSteps: 4,
          timeoutMs: 120_000,
          onProgress: input.onProgress,
          abortSignal: input.abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "plan judging findings",
        },
      );
      const judgedText = judged.reply.trim();
      return judgedText && judgedText !== EMPTY_LIVE_REPLY
        ? judgedText
        : findings.trim();
    } catch (error) {
      slog.warn("plan-loop", "judge pass failed; using raw findings", {
        loopId: input.loopId,
        error: error instanceof Error ? error.message : String(error),
      });
      return findings.trim();
    }
  
}

export async function runDevelopJudge(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    run: Run;
    phase: Phase;
    phaseDoc: string;
    iteration: number;
    codingOutput: string;
    changedFiles: string[];
    abortSignal?: AbortSignal;
  }
) : Promise<DevelopJudgeVerdict | null> {

    const {
      project,
      run,
      phase,
      phaseDoc,
      iteration,
      codingOutput,
      changedFiles,
      abortSignal,
    } = input;
    const prompt = buildDevelopJudgePrompt({
      phaseTitle: phase.title?.trim() || phase.description.slice(0, 80),
      brief: [phase.description, phaseDoc].filter(Boolean).join("\n\n"),
      codingOutput,
      changedFiles,
    });
    log(project, run, "--- Coding-turn judge ---");
    try {
      const judged = await runAgentLiveTurn(
        orch.ctx.agents.judgeAgent,
        prompt,
        project.id,
        `dev-judge-${run.id}-${iteration}`,
        {
          maxSteps: 2,
          timeoutMs: 90_000,
          abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "coding-turn judge",
        },
      );
      const body = judged.reply.trim();
      if (!body || body === EMPTY_LIVE_REPLY) return null;
      appendAppendix(
        project.rootPath,
        phase.id,
        `## Iteration ${iteration} — coding-turn judge\n\n${body.slice(0, 4_000)}\n`,
      );
      log(project, run, body.slice(0, 2_000));
      return parseDevelopJudgeVerdict(body);
    } catch (error) {
      log(
        project,
        run,
        `--- Coding-turn judge skipped: ${error instanceof Error ? error.message : String(error)} ---`,
      );
      return null;
    }
  
}

export async function runDevelopCompletionJudge(
  orch: ChangeOrchestrator,
  input: {
    project: Project;
    run: Run;
    phase: Phase;
    phaseDoc: string;
    changedFiles: string[];
    checksSummary: string;
    abortSignal?: AbortSignal;
  }
) : Promise<DevelopJudgeVerdict | null> {

    const {
      project,
      run,
      phase,
      phaseDoc,
      changedFiles,
      checksSummary,
      abortSignal,
    } = input;
    const prompt = buildDevelopCompletionJudgePrompt({
      phaseTitle: phase.title?.trim() || phase.description.slice(0, 80),
      brief: [phase.description, phaseDoc].filter(Boolean).join("\n\n"),
      changedFiles,
      checksSummary,
    });
    log(project, run, "--- Pre-merge judge ---");
    try {
      const judged = await runAgentLiveTurn(
        orch.ctx.agents.judgeAgent,
        prompt,
        project.id,
        `dev-judge-final-${run.id}`,
        {
          maxSteps: 2,
          timeoutMs: 90_000,
          abortSignal,
          synthesizeIfNarration: false,
          statusLabel: "pre-merge judge",
        },
      );
      const body = judged.reply.trim();
      if (!body || body === EMPTY_LIVE_REPLY) return null;
      const verdict = parseDevelopJudgeVerdict(body);
      appendAppendix(
        project.rootPath,
        phase.id,
        `## Pre-merge judge — ${verdict.verdict ?? "unparsed"}\n\n${body.slice(0, 4_000)}\n`,
      );
      log(project, run, body.slice(0, 2_000));
      return verdict;
    } catch (error) {
      log(
        project,
        run,
        `--- Pre-merge judge skipped: ${error instanceof Error ? error.message : String(error)} ---`,
      );
      return null;
    }
  
}

export async function runPiAskInvestigate(
  orch: ChangeOrchestrator,
  input: AskTurnInput
) : Promise<{
    findings: string;
    dirtyWarning: string | null;
  }> {

    const { project } = input;
    const { endpoint, modelId } = orch.ctx.registry.resolveEndpointForRole("ask");
    const tool = getCodingTool("pi");
    input.onProgress?.({ type: "status", summary: "pi investigating" });
    const session = await tool.createSession({
      projectDir: project.rootPath,
      endpoint,
      modelId,
      mode: "investigate",
      onEvent: (event) => {
        if (event.type === "turn_start" || /tool/i.test(event.type)) {
          input.onProgress?.({
            type: "status",
            summary: clipAskProgress(`pi ${event.type}`, 160),
          });
        }
      },
    });
    try {
      const screens = seedScreensForAsk(project.rootPath, input.message);
      const prompt = buildPiInvestigatePrompt({
        operatorMessage: input.message,
        screenSeed: formatScreenSeed(screens),
      });
      const timeoutMs = resolveAskTurnTimeoutMs();
      const result = tool.runPromptWithSystem
        ? await tool.runPromptWithSystem(session, prompt, undefined, {
            timeoutMs,
          })
        : await tool.runPrompt(session, prompt, { timeoutMs });
      const changed = await tool.getChangedFiles(session);
      const dirtyWarning = formatInvestigateDirtyTree(changed);
      if (result.aborted && !result.output.trim()) {
        throw new Error(result.abortReason ?? "pi investigate aborted");
      }
      return {
        findings: result.output.trim() || "(empty pi findings)",
        dirtyWarning,
      };
    } finally {
      await tool.abort(session).catch(() => undefined);
    }
  
}

export async function runMastraAskPresenceTurn(
  orch: ChangeOrchestrator,
    input: AskTurnInput,
    historyBlock: string,
    depPack: string,
  
) : Promise<{ reply: string }> {

    const { project, askId, message } = input;
    const prompt = `Project ask conversation (askId=${askId}).
Investigate the operator question using the codebase. Return findings the judge will refine — cite paths. When shaping a change, include ## Task brief.

${planningDocsPointerForPresence()}
${depPack ? `\n${depPack}\n` : ""}
Recent conversation:
${historyBlock}

Operator message:
${message.trim()}`;

    const { reply } = await runAskAgentStream(
      orch.ctx.agents.askAgent,
      prompt,
      project.id,
      `ask-${askId}`,
      {
        maxSteps: 12,
        timeoutMs: 240_000,
        onProgress: input.onProgress,
        abortSignal: input.abortSignal,
        narrationJudgeFn: tryBindNarrationJudge(orch.ctx.registry),
      },
    );
    return { reply: reply.trim() || "(empty reply)" };
  
}
