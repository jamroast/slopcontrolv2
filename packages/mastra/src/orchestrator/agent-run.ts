/** Agent turns, live-turn streaming, and planning-judge binders. */
import {
  resolveAgentMemoryOption,
} from "../supervisor-enrich.js";
import {
  ASK_SYNTHESIS_PROMPT_PREFIX,
  type AskProgressCallback,
  type LiveProgressCallback,
  LiveTurnInterruptedError,
  type NarrationJudgeFn,
  askProgressFromStreamChunk,
  decideNarrationSynthesis,
} from "./ask-stream.js";
import {
  type CriticLoopReconcileResult,
  PlanningJudgeInfraError,
  callPlanningJudgeWithInfraRetry,
  planningJudgeErrorDetail,
} from "./planning-pipeline.js";
import {
  type Agent,
} from "@mastra/core/agent";
import {
  type ChangeIntent,
  type IntentAlignmentAsyncResult,
  type IntentAlignmentJudgeFn,
  type PersistedDiagnosis,
  type PlanningGapContradiction,
  type ResearchEngagementJudgeFn,
  applyGapIdentityMatches,
  mergePlanningContradictions,
  phaseDocAlignsWithChangeIntentAsync,
  readLatestDiagnosisForPhase,
  researchEngagementQualityAsync,
} from "@slopcontrol/artifacts";
import {
  CodingSessionAckError,
} from "@slopcontrol/coding-tools";
import {
  type LlmRegistry,
  type MastraModelConfig,
  arbitratePlanningGapsViaLlm,
  classifyAskInvestigateEngineViaLlm,
  judgeIntentAlignmentViaLlm,
  judgePhaseDocQualityViaLlm,
  judgeResearchEngagementViaLlm,
  judgeResearchQualityViaLlm,
  matchPlanningGapsViaLlm,
} from "@slopcontrol/llm";
import {
  formatDurationMs,
  log as slog,
} from "@slopcontrol/types";
import {
  join,
} from "node:path";

export function formatLlmErrorForLog(error: unknown, maxChars = 2_000): string {
  const chunks: string[] = [];
  const push = (label: string, value: unknown) => {
    if (value == null) return;
    const text =
      typeof value === "string"
        ? value
        : (() => {
            try {
              return JSON.stringify(value);
            } catch {
              return String(value);
            }
          })();
    if (!text.trim()) return;
    chunks.push(label ? `${label}=${text.slice(0, maxChars)}` : text.slice(0, maxChars));
  };

  const walk = (err: unknown, depth: number) => {
    if (err == null || depth > 4) return;
    if (typeof err === "string") {
      push("", err);
      return;
    }
    if (err instanceof Error) {
      push("", err.message);
      const any = err as Error & Record<string, unknown>;
      for (const key of [
        "statusCode",
        "status",
        "code",
        "url",
        "responseBody",
        "data",
        "body",
        "response",
      ]) {
        push(key, any[key]);
      }
      if (any.cause != null) walk(any.cause, depth + 1);
      return;
    }
    if (typeof err === "object") {
      push("detail", err);
    }
  };

  walk(error, 0);
  const out = chunks.filter(Boolean).join(" | ");
  return (out || "unknown error").slice(0, maxChars + 400);
}

export function isProviderBadRequest(error: unknown): boolean {
  if (error == null) return false;
  const msg = error instanceof Error ? error.message : String(error);
  if (/bad\s*request/i.test(msg)) return true;
  const any = error as { statusCode?: number; status?: number; cause?: unknown };
  if (any.statusCode === 400 || any.status === 400) return true;
  if (any.cause != null) return isProviderBadRequest(any.cause);
  return false;
}

/** True when an LLM/agent error is transient and worth retrying (5xx, 429, network). */
function isTransientLlmError(error: unknown): boolean {
  if (error == null) return false;
  const any = error as { statusCode?: number; status?: number; cause?: unknown };
  const code = any.statusCode ?? any.status;
  if (code === 408 || code === 429 || (code != null && code >= 500)) {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error);
  if (
    /internal server error|service unavailable|bad gateway|gateway timeout|rate limit|too many requests|ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|getaddrinfo|network error|socket hang up|fetch failed|connect timeout|UND_ERR_CONNECT_TIMEOUT|connection reset/i.test(
      msg,
    )
  ) {
    return true;
  }
  if (any.cause != null) return isTransientLlmError(any.cause);
  return false;
}

/** Finish reason from a Mastra generate result (top level or last step). */
export function agentFinishReason(result: unknown): string {
  const r = result as {
    finishReason?: unknown;
    steps?: Array<{ finishReason?: unknown }>;
  };
  if (typeof r.finishReason === "string") return r.finishReason;
  const steps = Array.isArray(r.steps) ? r.steps : [];
  const last = steps.length > 0 ? steps[steps.length - 1] : undefined;
  return typeof last?.finishReason === "string" ? last.finishReason : "";
}

/** Agent's configured completion budget (Mastra model defaultParams). */
function agentBaseMaxTokens(agent: Agent): number {
  const model = (
    agent as { model?: { defaultParams?: { maxTokens?: number } } }
  ).model;
  return model?.defaultParams?.maxTokens ?? 8_192;
}

const AGENT_TRUNCATION_MAX_TOKENS = 32_768;

export async function runAgent(
  agent: Agent,
  prompt: string,
  resourceId: string,
  threadId: string,
  opts?: {
    maxSteps?: number;
    timeoutMs?: number;
    /** Pass false to skip Mastra thread replay (supervisor enrich). */
    memory?: false | { resource: string; thread: string };
    /** Override the agent's model for this turn (fallback-model retry). */
    model?: MastraModelConfig;
    /** Retry once on finishReason=length with a larger token budget (default true). */
    truncationRetry?: boolean;
  },
): Promise<string> {
  const name =
    (agent as { name?: string }).name ??
    (agent as { id?: string }).id ??
    "agent";
  const maxSteps = opts?.maxSteps ?? 30;
  const timeoutMs = opts?.timeoutMs;
  const modelOverride = opts?.model;
  const memoryOpt = resolveAgentMemoryOption(
    resourceId,
    threadId,
    opts?.memory,
  );
  const started = Date.now();
  slog.info("agent", `start ${name}`, {
    resourceId,
    threadId,
    promptChars: prompt.length,
    maxSteps,
    timeoutMs,
    memory: memoryOpt ? "thread" : "none",
    modelOverride: modelOverride ? modelOverride.id : undefined,
  });

  // Timeouts abort the request (Mastra/AI SDK retries are native now) instead
  // of racing a timer and leaving the generation running.
  const controller = new AbortController();
  let timedOut = false;
  const timer =
    timeoutMs && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;

  const generate = (maxOutputTokens?: number) =>
    agent.generate(prompt, {
      maxSteps,
      ...(memoryOpt ? { memory: memoryOpt } : {}),
      ...(modelOverride ? { model: modelOverride } : {}),
      abortSignal: controller.signal,
      ...(maxOutputTokens ? { modelSettings: { maxOutputTokens } } : {}),
    });

  try {
    let result = await generate();
    if (
      agentFinishReason(result) === "length" &&
      opts?.truncationRetry !== false
    ) {
      const base = agentBaseMaxTokens(agent);
      const bumped = Math.min(
        AGENT_TRUNCATION_MAX_TOKENS,
        Math.max(base * 2, base + 2_048),
      );
      slog.warn(
        "agent",
        `truncated (finishReason=length); retrying ${name} with maxOutputTokens=${bumped}`,
        { resourceId, threadId, base },
      );
      result = await generate(bumped);
      if (agentFinishReason(result) === "length") {
        throw new Error(
          `agent_truncated: ${name} exceeded its token budget (finishReason=length at maxOutputTokens=${bumped})`,
        );
      }
    }
    const text = (result as { text?: string }).text ?? "";
    slog.info("agent", `done ${name}`, {
      resourceId,
      threadId,
      durationMs: Date.now() - started,
      duration: formatDurationMs(Date.now() - started),
      outputChars: text.length,
    });
    return text;
  } catch (error) {
    const detail = formatLlmErrorForLog(error);
    if (timedOut) {
      const timeoutError = new Error(
        `Agent ${name} timed out after ${timeoutMs}ms`,
        { cause: error },
      );
      slog.error("agent", `failed ${name}`, {
        resourceId,
        threadId,
        durationMs: Date.now() - started,
        error: timeoutError.message,
      });
      throw timeoutError;
    }
    slog.error("agent", `failed ${name}`, {
      resourceId,
      threadId,
      durationMs: Date.now() - started,
      error: detail,
      transient: isTransientLlmError(error) || undefined,
    });
    if (
      /memory|storage|libsql|observational/i.test(detail) &&
      !/requires a threadId|none was found in RequestContext/i.test(detail)
    ) {
      slog.error(
        "agent",
        "Mastra Memory/storage failure — check ~/.slopcontrol/mastra.db is writable and the supervisor LLM endpoint resolves for observationalMemory",
        {
          hint: "GET /health → mastraStorage; configure endpoints.json supervisor role",
        },
      );
    }
    if (/requires a threadId|ObservationalMemory.*threadId/i.test(detail)) {
      slog.error(
        "agent",
        "ObservationalMemory requires threadId — supervisor enrich must use memory:false without OM Memory on the agent",
        {
          hint: "createDevSupervisorAgent must not attach shared Memory with observationalMemory",
        },
      );
    }
    if (error instanceof Error) {
      if (detail !== error.message) {
        throw new Error(detail, { cause: error });
      }
      throw error;
    }
    throw new Error(detail, { cause: error });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Stream an agent live turn with progress + AbortSignal.
 * Optional narration→synthesis for ask-style turns.
 */
/**
 * Placeholder returned by runAgentLiveTurn when a stream succeeds but yields
 * no text. Judges must treat this as "no signal" and fail safe, the same as
 * a thrown turn.
 */
export const EMPTY_LIVE_REPLY = "(empty reply)";

export async function runAgentLiveTurn(
  agent: Agent,
  prompt: string,
  resourceId: string,
  threadId: string,
  opts?: {
    maxSteps?: number;
    timeoutMs?: number;
    onProgress?: LiveProgressCallback;
    abortSignal?: AbortSignal;
    /** When true, narration-only + tools → synthesis pass */
    synthesizeIfNarration?: boolean;
    /** LLM judge confirming narration before a synthesis pass is burned. */
    narrationJudgeFn?: NarrationJudgeFn | null;
    statusLabel?: string;
  },
): Promise<{ reply: string; toolCallCount: number; synthesized: boolean }> {
  const name =
    (agent as { name?: string }).name ??
    (agent as { id?: string }).id ??
    "agent";
  const maxSteps = opts?.maxSteps ?? 12;
  const timeoutMs = opts?.timeoutMs ?? resolveAskTurnTimeoutMs();
  const onProgress = opts?.onProgress;
  const callerSignal = opts?.abortSignal;
  const timeoutSignal = AbortSignal.timeout(Math.max(1, timeoutMs));
  const combinedSignal = callerSignal
    ? AbortSignal.any([callerSignal, timeoutSignal])
    : timeoutSignal;
  const timedOut = () =>
    timeoutSignal.aborted && !(callerSignal?.aborted ?? false);
  const abortError = () =>
    timedOut()
      ? new Error(`Agent ${name} timed out after ${timeoutMs}ms`)
      : new LiveTurnInterruptedError("Live turn interrupted", textAccum.trim());
  const memoryOpt = resolveAgentMemoryOption(resourceId, threadId);
  const started = Date.now();
  let toolCallCount = 0;
  let textAccum = "";

  const throwIfAborted = () => {
    if (combinedSignal.aborted) throw abortError();
  };

  const emit = (event: Parameters<NonNullable<LiveProgressCallback>>[0]) => {
    try {
      onProgress?.(event);
    } catch {
      /* ignore listener errors */
    }
  };

  slog.info("agent", `start ${name} (stream)`, {
    resourceId,
    threadId,
    promptChars: prompt.length,
    maxSteps,
    timeoutMs,
  });
  emit({
    type: "status",
    summary: opts?.statusLabel ?? "turn started",
  });

  const runStream = async (): Promise<{ text: string; finishReason: string }> => {
    throwIfAborted();
    const defaultParams = (
      agent as {
        model?: { defaultParams?: MastraModelConfig["defaultParams"] };
      }
    ).model?.defaultParams;
    const modelSettings = defaultParams
      ? {
          ...(defaultParams.maxTokens !== undefined
            ? { maxTokens: defaultParams.maxTokens }
            : {}),
          ...(defaultParams.temperature !== undefined
            ? { temperature: defaultParams.temperature }
            : {}),
          ...(defaultParams.topP !== undefined
            ? { topP: defaultParams.topP }
            : {}),
        }
      : undefined;
    const streamResult = await agent.stream(prompt, {
      maxSteps,
      ...(modelSettings ? { modelSettings } : {}),
      ...(memoryOpt ? { memory: memoryOpt } : {}),
      abortSignal: combinedSignal,
    });
    const fullStream = (
      streamResult as { fullStream?: AsyncIterable<unknown> }
    ).fullStream;
    if (fullStream && typeof fullStream[Symbol.asyncIterator] === "function") {
      for await (const chunk of fullStream) {
        throwIfAborted();
        const events = askProgressFromStreamChunk(chunk);
        for (const ev of events) {
          if (ev.type === "tool_call") toolCallCount += 1;
          if (ev.type === "text") textAccum += ev.text;
          emit(ev);
        }
      }
    }
    throwIfAborted();
    const finalTextRaw = (streamResult as { text?: Promise<string> | string })
      .text;
    const finalText =
      typeof finalTextRaw === "string"
        ? finalTextRaw
        : finalTextRaw &&
            typeof (finalTextRaw as Promise<string>).then === "function"
          ? await finalTextRaw
          : textAccum;
    const finishReasonRaw = (streamResult as {
      finishReason?: string | Promise<string>;
    }).finishReason;
    const finishReason =
      typeof finishReasonRaw === "string"
        ? finishReasonRaw
        : finishReasonRaw &&
            typeof (finishReasonRaw as Promise<string>).then === "function"
          ? await finishReasonRaw
          : "";
    return {
      text: (finalText || textAccum || "").trim(),
      finishReason: finishReason ?? "",
    };
  };

  try {
    throwIfAborted();
    const streamed = await Promise.race([
      runStream(),
      new Promise<never>((_, reject) => {
        const onAbort = () => reject(abortError());
        if (combinedSignal.aborted) onAbort();
        else combinedSignal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
    if (streamed.finishReason === "length") {
      throw new Error(
        `agent_truncated: ${name} exceeded its token budget (streaming finishReason=length)`,
      );
    }

    let out = streamed.text;
    let synthesized = false;
    const narrationDecision = await decideNarrationSynthesis({
      reply: out,
      toolCallCount,
      synthesizeIfNarration: opts?.synthesizeIfNarration,
      judgeFn: opts?.narrationJudgeFn,
    });
    if (narrationDecision.judgeOverrode) {
      slog.info("agent", `${name} narration heuristic overridden by llm judge`, {
        toolCallCount,
        reason: narrationDecision.judgeReason ?? "",
      });
    }
    if (!narrationDecision.heuristicFlagged && narrationDecision.synthesize) {
      slog.info("agent", `${name} narration heuristic miss rescued by llm judge`, {
        toolCallCount,
        reason: narrationDecision.judgeReason ?? "",
      });
    }
    if (narrationDecision.synthesize) {
      throwIfAborted();
      emit({
        type: "status",
        summary: "synthesizing answer from tool findings",
      });
      slog.info("agent", `${name} narration-only; synthesis pass`, {
        toolCallCount,
        outputChars: out.length,
      });
      const synthPrompt = `${ASK_SYNTHESIS_PROMPT_PREFIX}

---
${prompt}

---
Draft / incomplete reply to replace:
${out.slice(0, 2_000) || "(empty)"}`;
      const remainingMs = Math.max(
        30_000,
        timeoutMs - (Date.now() - started),
      );
      const synthMemory = {
        resource: resourceId,
        thread: `${threadId}-synth`,
      };
      const synthSignal = callerSignal
        ? AbortSignal.any([
            callerSignal,
            AbortSignal.timeout(Math.max(1, remainingMs)),
          ])
        : AbortSignal.timeout(Math.max(1, remainingMs));
      const synthGenerate = () =>
        agent.generate(synthPrompt, {
          maxSteps: 1,
          activeTools: [],
          memory: synthMemory,
          abortSignal: synthSignal,
        });
      const synthResult = await Promise.race([
        synthGenerate(),
        new Promise<never>((_, reject) => {
          const onAbort = () => {
            reject(
              callerSignal?.aborted
                ? new LiveTurnInterruptedError("Live turn interrupted", out)
                : new Error(
                    `Agent ${name} synthesis timed out after ${remainingMs}ms`,
                  ),
            );
          };
          if (synthSignal.aborted) onAbort();
          else synthSignal.addEventListener("abort", onAbort, { once: true });
        }),
      ]);
      const synthText = (synthResult as { text?: Promise<string> | string })
        .text;
      out = String(
        typeof synthText === "string"
          ? synthText
          : synthText && typeof synthText.then === "function"
            ? await synthText
            : "",
      ).trim();
      synthesized = true;
      if (out) {
        emit({ type: "text", text: out });
      }
    }

    slog.info("agent", `done ${name} (stream)`, {
      resourceId,
      threadId,
      durationMs: Date.now() - started,
      duration: formatDurationMs(Date.now() - started),
      outputChars: out.length,
      toolCallCount,
      synthesized,
    });
    return {
      reply: out || EMPTY_LIVE_REPLY,
      toolCallCount,
      synthesized,
    };
  } catch (error) {
    if (error instanceof LiveTurnInterruptedError) {
      slog.info("agent", `interrupted ${name}`, {
        resourceId,
        threadId,
        durationMs: Date.now() - started,
        partialChars: error.partialReply.length,
      });
      throw error;
    }
    const detail = formatLlmErrorForLog(error);
    slog.error("agent", `failed ${name} (stream)`, {
      resourceId,
      threadId,
      durationMs: Date.now() - started,
      error: detail,
    });
    if (error instanceof Error) {
      if (detail !== error.message) {
        throw new Error(detail, { cause: error });
      }
      throw error;
    }
    throw new Error(detail, { cause: error });
  }
}

/** @deprecated Prefer runAgentLiveTurn */
export async function runAskAgentStream(
  agent: Agent,
  prompt: string,
  resourceId: string,
  threadId: string,
  opts?: {
    maxSteps?: number;
    timeoutMs?: number;
    onProgress?: AskProgressCallback;
    abortSignal?: AbortSignal;
    narrationJudgeFn?: NarrationJudgeFn | null;
  },
): Promise<{ reply: string; toolCallCount: number; synthesized: boolean }> {
  return runAgentLiveTurn(agent, prompt, resourceId, threadId, {
    ...opts,
    synthesizeIfNarration: true,
    statusLabel: "ask started",
  });
}

export function resolveAskTurnTimeoutMs(): number {
  const n = Number(process.env.SLOPCONTROL_ASK_TURN_MS ?? 240_000);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 240_000;
}

/**
 * Retry session creation when the ack turn stalls (provider wedge), with
 * stall-strike semantics. Returns null after maxStalls so callers can end
 * the run as blocked instead of failed. Non-ack errors propagate.
 */
export async function withSessionCreateRetry<T>(
  create: () => Promise<T>,
  opts?: {
    maxStalls?: number;
    onStall?: (
      err: CodingSessionAckError,
      attempt: number,
      maxStalls: number,
    ) => void;
  },
): Promise<T | null> {
  const maxStalls = opts?.maxStalls ?? 3;
  for (let attempt = 1; ; attempt++) {
    try {
      return await create();
    } catch (err) {
      if (!(err instanceof CodingSessionAckError)) throw err;
      if (attempt > maxStalls) return null;
      opts?.onStall?.(err, attempt, maxStalls);
    }
  }
}

/** Bind the LLM ask-engine classifier to the classification role; null when unbound. */
export function tryBindAskInvestigateEngineClassifier(
  registry: LlmRegistry,
): ((message: string) => Promise<"auto" | "mastra" | "pi">) | null {
  try {
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    return async (message) => {
      const { decision } = await classifyAskInvestigateEngineViaLlm({
        endpoint,
        modelId,
        message,
        timeoutMs: 90_000,
      });
      return decision;
    };
  } catch {
    return null;
  }
}

/** Prefer judge role for planning JSON judges; fall back to classification. */
export function resolvePlanningJudgeEndpoint(registry: LlmRegistry): {
  endpoint: import("@slopcontrol/types").LlmEndpoint;
  modelId?: string;
  role: "judge" | "classification";
} | null {
  for (const role of ["judge", "classification"] as const) {
    try {
      const { endpoint, modelId } = registry.resolveEndpointForRole(role);
      return { endpoint, modelId, role };
    } catch {
      /* try next */
    }
  }
  return null;
}

/** Fallback endpoint for planning JSON judges when the primary returns prose/parse failures. */
export function resolvePlanningJudgeFallback(registry: LlmRegistry): {
  endpoint: import("@slopcontrol/types").LlmEndpoint;
  modelId: string;
} | null {
  const primary = resolvePlanningJudgeEndpoint(registry);
  if (!primary) return null;
  return registry.resolveFallbackEndpointForRole(primary.role);
}

/** Bind the LLM intent-alignment judge; null when unbound. */
function tryBindIntentAlignmentJudge(
  registry: LlmRegistry,
  resolved?: { endpoint: import("@slopcontrol/types").LlmEndpoint; modelId?: string },
): IntentAlignmentJudgeFn | null {
  const ep = resolved ?? resolvePlanningJudgeEndpoint(registry);
  if (!ep) return null;
  return (input) =>
    judgeIntentAlignmentViaLlm({
      endpoint: ep.endpoint,
      modelId: ep.modelId,
      intentBlock: input.intentBlock,
      phaseDocExcerpt: input.phaseDocExcerpt,
      researchExcerpt: input.researchExcerpt,
    });
}

/**
 * Pure-LLM Change Intent alignment: a single judge call returns a holistic
 * verdict. A missing endpoint or judge error fails closed (reject).
 */
export async function refineIntentAlignmentIssues(
  registry: LlmRegistry,
  phaseDoc: string,
  intent: ChangeIntent,
  opts?: { researchExcerpt?: string },
): Promise<IntentAlignmentAsyncResult> {
  const primaryResolved = resolvePlanningJudgeEndpoint(registry);
  const judgeFn = tryBindIntentAlignmentJudge(
    registry,
    primaryResolved ?? undefined,
  );
  if (!judgeFn) {
    slog.warn(
      "planning",
      "intent-alignment judge unbound (judge/classification role missing); failing closed",
    );
  }
  const fallbackResolved = resolvePlanningJudgeFallback(registry);
  const fallbackJudgeFn = fallbackResolved
    ? tryBindIntentAlignmentJudge(registry, fallbackResolved)
    : null;
  let aligned: IntentAlignmentAsyncResult;
  let judgeInfraFailed: boolean;
  try {
    ({ result: aligned, judgeInfraFailed } = await callPlanningJudgeWithInfraRetry(
      () =>
        phaseDocAlignsWithChangeIntentAsync(phaseDoc, intent, {
          judgeFn: judgeFn ?? undefined,
          researchExcerpt: opts?.researchExcerpt,
        }),
      (r) => r.issues,
      undefined,
      {
        fallbackCall: fallbackJudgeFn
          ? () =>
              phaseDocAlignsWithChangeIntentAsync(phaseDoc, intent, {
                judgeFn: fallbackJudgeFn,
                researchExcerpt: opts?.researchExcerpt,
              })
          : undefined,
      },
    ));
  } catch (err) {
    slog.warn(
      "planning",
      `intent-alignment judge errored on every retry: ${planningJudgeErrorDetail(err)}`,
    );
    return {
      issues: [
        `Change Intent alignment could not be verified (${planningJudgeErrorDetail(err)})`,
      ],
      warnings: [],
      judgeInfraFailed: true,
    };
  }
  return judgeInfraFailed
    ? { ...aligned, judgeInfraFailed: true }
    : aligned;
}

export function tryBindResearchQualityJudge(
  registry: LlmRegistry,
  resolved?: { endpoint: import("@slopcontrol/types").LlmEndpoint; modelId?: string },
): ((input: {
  intentBlock: string;
  phaseDescription: string;
  researchExcerpt: string;
  priorGaps?: string[];
  priorSuggestedFixes?: string[];
  priorResolvedGaps?: string[];
}) => ReturnType<typeof judgeResearchQualityViaLlm>) | null {
  const ep = resolved ?? resolvePlanningJudgeEndpoint(registry);
  if (!ep) return null;
  return (input) =>
    judgeResearchQualityViaLlm({
      endpoint: ep.endpoint,
      modelId: ep.modelId,
      intentBlock: input.intentBlock,
      phaseDescription: input.phaseDescription,
      researchExcerpt: input.researchExcerpt,
      priorGaps: input.priorGaps,
      priorSuggestedFixes: input.priorSuggestedFixes,
      priorResolvedGaps: input.priorResolvedGaps,
    });
}

/**
 * Latest planning-gate gaps for a phase (draft/judge/structural), rendered as a
 * numbered feedback list. Empty when the latest diagnosis is unrelated.
 */
export function planningGateFeedbackFromLatestDiagnosis(
  projectRoot: string,
  phaseId: string,
): string {
  const diagnosis = readLatestDiagnosisForPhase(projectRoot, phaseId);
  if (!diagnosis) return "";
  const tags = diagnosis.tags ?? [];
  const planning =
    tags.some((t) => t === "planning" || t === "draft" || t === "research") ||
    /draft|phase quality|planning/i.test(
      `${diagnosis.title ?? ""} ${diagnosis.class ?? ""}`,
    );
  if (!planning) return "";
  const gaps = (diagnosis.issues ?? []).filter(
    (g): g is string => typeof g === "string" && g.trim().length > 0,
  );
  const list = (gaps.length > 0 ? gaps : [diagnosis.rootCause]).filter(Boolean);
  return list
    .slice(0, 12)
    .map((gap, i) => `${i + 1}. ${gap}`)
    .join("\n");
}

export function tryBindPhaseDocQualityJudge(
  registry: LlmRegistry,
  resolved?: { endpoint: import("@slopcontrol/types").LlmEndpoint; modelId?: string },
  opts?: { checkRulesBlock?: string; hasTestServices?: boolean },
): ((input: {
  intentBlock: string;
  phaseDescription: string;
  researchExcerpt: string;
  phaseDocExcerpt: string;
  checkTargetsBlock?: string;
  grepTokenMismatchesBlock?: string;
  verifiedGrepTokensBlock?: string;
  researchMandatedTokensBlock?: string;
  priorGaps?: string[];
  priorSuggestedFixes?: string[];
  priorResolvedGaps?: string[];
}) => ReturnType<typeof judgePhaseDocQualityViaLlm>) | null {
  const ep = resolved ?? resolvePlanningJudgeEndpoint(registry);
  if (!ep) return null;
  return (input) =>
    judgePhaseDocQualityViaLlm({
      endpoint: ep.endpoint,
      modelId: ep.modelId,
      intentBlock: input.intentBlock,
      phaseDescription: input.phaseDescription,
      researchExcerpt: input.researchExcerpt,
      phaseDocExcerpt: input.phaseDocExcerpt,
      checkTargetsBlock: input.checkTargetsBlock,
      grepTokenMismatchesBlock: input.grepTokenMismatchesBlock,
      verifiedGrepTokensBlock: input.verifiedGrepTokensBlock,
      researchMandatedTokensBlock: input.researchMandatedTokensBlock,
      checkRulesBlock: opts?.checkRulesBlock,
      hasTestServices: opts?.hasTestServices,
      priorGaps: input.priorGaps,
      priorSuggestedFixes: input.priorSuggestedFixes,
      priorResolvedGaps: input.priorResolvedGaps,
    });
}

/** Bind the planning gap reconciler (semantic identity classifier). */
export function tryBindPlanningGapMatcher(
  registry: LlmRegistry,
  resolved?: { endpoint: import("@slopcontrol/types").LlmEndpoint; modelId?: string },
): ((input: {
  priorGaps: string[];
  priorResolvedGaps?: string[];
  priorSuggestedFixes?: string[];
  groundTruthFacts?: string[];
  newGaps: string[];
  docLabel?: string;
}) => ReturnType<typeof matchPlanningGapsViaLlm>) | null {
  const ep = resolved ?? resolvePlanningJudgeEndpoint(registry);
  if (!ep) return null;
  return (input) =>
    matchPlanningGapsViaLlm({
      endpoint: ep.endpoint,
      modelId: ep.modelId,
      priorGaps: input.priorGaps,
      priorResolvedGaps: input.priorResolvedGaps,
      priorSuggestedFixes: input.priorSuggestedFixes,
      groundTruthFacts: input.groundTruthFacts,
      newGaps: input.newGaps,
      docLabel: input.docLabel,
    });
}

/**
 * Bind the rejection arbiter to the FALLBACK endpoint — an independent second
 * judgement. Never the primary endpoint: arbitrating oneself is no arbiter.
 * Null when no fallback is configured (callers then keep everything binding
 * and count unarbitrated contradictions toward the planning deadlock).
 */
export function tryBindPlanningArbiter(
  registry: LlmRegistry,
  resolved?: { endpoint: import("@slopcontrol/types").LlmEndpoint; modelId?: string },
): ((input: {
  docLabel?: string;
  docExcerpt: string;
  evidenceBlocks?: string[];
  contested: Array<{ gap: string; conflictsWith?: string }>;
}) => ReturnType<typeof arbitratePlanningGapsViaLlm>) | null {
  const ep = resolved ?? resolvePlanningJudgeFallback(registry);
  if (!ep) return null;
  return (input) =>
    arbitratePlanningGapsViaLlm({
      endpoint: ep.endpoint,
      modelId: ep.modelId,
      docLabel: input.docLabel,
      docExcerpt: input.docExcerpt,
      evidenceBlocks: input.evidenceBlocks,
      contested: input.contested,
    });
}

/**
 * Cross-leg planning gap memory for one phase: semantic identities (breaker),
 * the contradiction ledger (deadlock), the latest contested set (audit), and
 * the judge's own prior fixes/resolved findings (anti flip-flop context).
 * Seeded from the phase diagnosis; persisted back on failure diagnoses.
 */
export interface PlanningGapMemory {
  identities: Record<string, string>;
  contradictions: PlanningGapContradiction[];
  contested: string[];
  latestSuggestedFixes: string[];
  latestResolvedGaps: string[];
}

export function seedPlanningGapMemory(
  diagnosis: PersistedDiagnosis | null,
): PlanningGapMemory {
  return {
    identities: { ...(diagnosis?.gapIdentities ?? {}) },
    contradictions: [...(diagnosis?.contradictions ?? [])],
    contested: [...(diagnosis?.contestedRejections ?? [])],
    latestSuggestedFixes: [...(diagnosis?.latestSuggestedFixes ?? [])],
    latestResolvedGaps: [...(diagnosis?.latestResolvedGaps ?? [])],
  };
}

/** Max consecutive reconciler infra failures before failing closed. */
const PLANNING_GAP_MATCHER_MAX_INFRA_FAILURES = 2;

/**
 * Build the critic-loop `reconcileGaps` hook: semantic match of every new
 * verdict gap against the prior ledger + judge's own fixes/resolved findings
 * + deterministic ground truth, then arbitration of repeated/contradicted
 * findings by the independent endpoint. Reworded findings inherit one
 * canonical identity (breaker); non-reproduced findings are excluded from
 * the binding set (logged + persisted, never silent); unarbitrated
 * contradictions count toward the planning deadlock.
 */
export function buildPlanningGapReconciler(input: {
  leg: "draft" | "research";
  memory: PlanningGapMemory;
  matcher: ReturnType<typeof tryBindPlanningGapMatcher>;
  arbiter: ReturnType<typeof tryBindPlanningArbiter>;
  docLabel: string;
  /** Current judged document (arbiter reads it). */
  docExcerpt: () => string;
  /** Deterministic ground-truth fact lines (check targets, verified tokens). */
  groundTruthFacts: () => string[];
  /** Deterministic evidence blocks for the arbiter. */
  evidenceBlocks: () => string[];
  log: (line: string) => void;
}): (priorGaps: string[], verdict: { gaps: string[] }) => Promise<CriticLoopReconcileResult> {
  let matcherInfraFailures = 0;
  return async (priorGaps, verdict) => {
    if (!input.matcher) {
      return { gaps: verdict.gaps };
    }
    let match: Awaited<ReturnType<typeof matchPlanningGapsViaLlm>>;
    try {
      match = await input.matcher({
        priorGaps,
        priorResolvedGaps: input.memory.latestResolvedGaps,
        priorSuggestedFixes: input.memory.latestSuggestedFixes,
        groundTruthFacts: input.groundTruthFacts(),
        newGaps: verdict.gaps,
        docLabel: input.docLabel,
      });
      matcherInfraFailures = 0;
    } catch (error) {
      // Fail closed, but bounded: a transient classifier failure degrades one
      // verdict to legacy behaviour; persistent failure surfaces as judge
      // infra (never a silent permanent "all gaps are new" fallback, which
      // would disable the breaker exactly when the loop needs it).
      matcherInfraFailures += 1;
      if (matcherInfraFailures >= PLANNING_GAP_MATCHER_MAX_INFRA_FAILURES) {
        throw new PlanningJudgeInfraError(error);
      }
      input.log(
        `--- Planning gap reconciler failed (${matcherInfraFailures}/${PLANNING_GAP_MATCHER_MAX_INFRA_FAILURES}); unreconciled verdict ---`,
      );
      return { gaps: verdict.gaps };
    }

    // Semantic identities: reworded duplicates share the matched prior's id.
    input.memory.identities = applyGapIdentityMatches(
      input.memory.identities,
      match.matches.map((m) => ({
        gap: m.gap,
        ...(m.verdict === "same" && m.matchesPrior
          ? { matchesGap: m.matchesPrior.text }
          : {}),
      })),
    );

    const contradicted = match.matches.filter((m) => m.verdict === "contradicts");
    const repeated =
      priorGaps.length > 0
        ? match.matches.filter((m) => m.verdict === "same")
        : [];
    const candidates = [...contradicted, ...repeated];
    let contestedOut: string[] = [];
    let arbitrationFailed = false;
    if (candidates.length > 0 && input.arbiter) {
      try {
        const result = await input.arbiter({
          docLabel: input.docLabel,
          docExcerpt: input.docExcerpt(),
          evidenceBlocks: input.evidenceBlocks(),
          contested: candidates.map((m) => ({
            gap: m.gap,
            ...(m.matchesPrior ? { conflictsWith: m.matchesPrior.text } : {}),
          })),
        });
        contestedOut = result.verdicts
          .filter((v) => !v.reproduced)
          .map((v) => v.gap);
        if (contestedOut.length > 0) {
          input.log(
            `--- Rejection arbiter excluded ${contestedOut.length} non-reproduced gap(s) ---\n${contestedOut
              .map((gap) => `- ${gap}`)
              .join("\n")}`,
          );
        }
      } catch (error) {
        // Fail closed: an unreadable arbiter excludes nothing — every
        // candidate stays binding and contradictions count as unarbitrated.
        arbitrationFailed = true;
        input.log(
          `--- Rejection arbiter failed; contested gaps stay binding (${formatLlmErrorForLog(error)}) ---`,
        );
      }
    }
    // Unarbitrated contradictions feed the deadlock ledger. Arbitrated-and-
    // reproduced contradictions are binding faults like any other; arbitrated-
    // and-excluded ones are already recorded in the contested audit trail.
    if (contradicted.length > 0 && (!input.arbiter || arbitrationFailed)) {
      const sourceByKind: Record<string, PlanningGapContradiction["source"]> = {
        resolved: "resolved-gap",
        fix: "suggested-fix",
        fact: "ground-truth",
        open: "prior-gap",
      };
      input.memory.contradictions = mergePlanningContradictions(
        input.memory.contradictions,
        contradicted.map((m) => ({
          gap: m.gap,
          conflictsWith: m.matchesPrior?.text ?? "(unspecified)",
          source: sourceByKind[m.matchesPrior?.kind ?? "open"] ?? "prior-gap",
          ...(m.note ? { note: m.note } : {}),
          leg: input.leg,
          at: new Date().toISOString(),
        })),
      );
      input.log(
        `--- Planning judge self-contradiction(s) detected (${contradicted.length}, unarbitrated) ---\n${contradicted
          .map((m) => `- ${m.gap}`)
          .join("\n")}`,
      );
    }
    input.memory.contested = contestedOut;
    const contestedSet = new Set(contestedOut);
    return {
      gaps: verdict.gaps.filter((gap) => !contestedSet.has(gap)),
      contested: contestedOut,
    };
  };
}
function tryBindResearchEngagementJudge(
  registry: LlmRegistry,
): ResearchEngagementJudgeFn | null {
  try {
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    return (input) =>
      judgeResearchEngagementViaLlm({
        endpoint,
        modelId,
        intentBlock: input.intentBlock,
        researchExcerpt: input.researchExcerpt,
        timeoutMs: 90_000,
      });
  } catch {
    return null;
  }
}

/**
 * Pure-LLM engagement-research overclaim check: a single judge call returns a
 * holistic verdict. A missing endpoint or judge error fails closed (reject).
 */
export async function refineResearchEngagementIssues(
  registry: LlmRegistry,
  doc: string,
  intent: ChangeIntent,
): Promise<{ issues: string[]; warnings: string[] }> {
  const judgeFn = tryBindResearchEngagementJudge(registry);
  if (!judgeFn) {
    slog.warn(
      "research",
      "research-engagement judge unbound (classification role missing); failing closed",
    );
  }
  return researchEngagementQualityAsync(doc, intent, {
    judgeFn: judgeFn ?? undefined,
  });
}
