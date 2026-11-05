/** MCP envelope formatters and live-turn helpers shared by the tool registry. */

export type CreateSlopcontrolMcpServerOptions = {
  serverUrl?: string;
};

export function defaultSlopcontrolServerUrl(): string {
  return `http://127.0.0.1:${process.env.SLOPCONTROL_PORT ?? 3020}`;
}

/** Parse one SSE `data:` JSON payload line (ignores comments / empty). */
export function parseSseDataLine(line: string): Record<string, unknown> | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return null;
  const raw = trimmed.slice(5).trim();
  if (!raw || raw === "[DONE]") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

export function askProgressLogLine(event: Record<string, unknown>): string | null {
  const type = String(event.type ?? "");
  if (type === "tool_call" || type === "tool_result") {
    return String(event.summary ?? event.tool ?? type);
  }
  if (type === "status") {
    const summary = String(event.summary ?? "");
    if (!summary || summary === "step") return null;
    return summary;
  }
  if (type === "error") {
    return `error: ${String(event.error ?? "ask failed")}`;
  }
  return null;
}

async function consumeLiveTurnSse(
  sendLog: ((logger: string, line: string) => Promise<void>) | undefined,
  logger: string,
  body: ReadableStream<Uint8Array> | null,
): Promise<{
  ok: boolean;
  done?: Record<string, unknown>;
  errorText?: string;
}> {
  return consumeAskSseStream(body, async (event) => {
    const line = askProgressLogLine(event);
    if (!line) return;
    if (!sendLog) return;
    try {
      await sendLog(logger, line);
    } catch {
      /* ignore */
    }
  });
}

/** Default bounded wait for MCP loop turns (clients time out near 60s). */
export const MCP_LIVE_WAIT_DEFAULT_MS = 20_000;
export const MCP_LIVE_WAIT_MAX_MS = 45_000;

export function resolveMcpWaitMs(value: unknown): number {
  const raw =
    typeof value === "number" && Number.isFinite(value)
      ? value
      : MCP_LIVE_WAIT_DEFAULT_MS;
  return Math.min(MCP_LIVE_WAIT_MAX_MS, Math.max(1_000, Math.floor(raw)));
}

export type BoundedLiveTurnResult = {
  ok: boolean;
  done?: Record<string, unknown>;
  errorText?: string;
  timedOut?: boolean;
  turnId?: string;
  progress: string[];
};

/**
 * Consume a live-turn SSE stream for at most waitMs. On timeout the body is
 * cancelled but the server-side turn keeps running (the route has no
 * disconnect→abort hook), so the caller can return a resumable running
 * envelope instead of failing the MCP call.
 */
export async function consumeLiveTurnSseBounded(opts: {
  sendLog?: (logger: string, line: string) => Promise<void>;
  logger: string;
  body: ReadableStream<Uint8Array> | null;
  waitMs: number;
}): Promise<BoundedLiveTurnResult> {
  let turnId: string | undefined;
  const progress: string[] = [];
  const result = await consumeAskSseStream(opts.body, async (event) => {
    if (!turnId && typeof event.turnId === "string" && event.turnId) {
      turnId = event.turnId;
    }
    const line = askProgressLogLine(event);
    if (!line) return;
    progress.push(line);
    if (progress.length > 50) progress.shift();
    if (!opts.sendLog) return;
    try {
      await opts.sendLog(opts.logger, line);
    } catch {
      /* progress notifications are best-effort */
    }
  }, { deadlineMs: opts.waitMs });
  return { ...result, turnId, progress };
}

export async function fetchRunningLiveTurn(
  serverUrl: string,
  projectId: string,
  kind: string,
  sessionId: string,
): Promise<Record<string, unknown> | null> {
  if (!projectId) return null;
  try {
    const qs = new URLSearchParams({ kind });
    if (sessionId) qs.set("sessionId", sessionId);
    const res = await fetch(
      `${serverUrl}/projects/${encodeURIComponent(projectId)}/live-turns?${qs}`,
    );
    if (!res.ok) return null;
    const body = (await res.json()) as {
      running?: boolean;
      liveTurn?: Record<string, unknown> | null;
    };
    return body?.running && body.liveTurn ? body.liveTurn : null;
  } catch {
    return null;
  }
}

/** Non-error payload for a turn that is still running when the wait expires. */
export function formatRunningTurnEnvelope(opts: {
  kind: string;
  loopId?: string;
  turnId?: string;
  waitedMs: number;
  progress?: string[];
  getTool: string;
}): string {
  const turnHint = opts.turnId ? `turnId=${opts.turnId}` : "the loopId";
  return JSON.stringify({
    status: "running",
    kind: opts.kind,
    loopId: opts.loopId,
    turnId: opts.turnId,
    waitedMs: opts.waitedMs,
    progress: (opts.progress ?? []).slice(-8),
    nextStep:
      `Still running (MCP waits are bounded so the client does not time out). Call wait_for_live_turn with ${turnHint} for another bounded wait, then re-read with ${opts.getTool}. Do not start or continue this loop again while it is running.`,
  });
}

type LoopTurnToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError: boolean;
};

/**
 * Shared MCP loop-turn runner: attach to an already-running turn, otherwise
 * POST with attachIfRunning=1 and wait at most waitMs before returning a
 * resumable running envelope (never a client-side timeout).
 */
export async function runLoopTurnTool(opts: {
  serverUrl: string;
  kind: "plan_loop" | "marketing_loop" | "design_loop";
  logger: string;
  projectId: string;
  sessionId: string;
  postUrl: string;
  payload: Record<string, unknown>;
  waitMs: number;
  getTool: string;
  format: (body: string, ok: boolean) => string;
  sendLog?: (logger: string, line: string) => Promise<void>;
}): Promise<LoopTurnToolResult> {
  const running = await fetchRunningLiveTurn(
    opts.serverUrl,
    opts.projectId,
    opts.kind,
    opts.sessionId,
  );
  if (running) {
    return {
      content: [
        {
          type: "text",
          text: opts.format(
            formatRunningTurnEnvelope({
              kind: opts.kind,
              loopId:
                opts.sessionId ||
                (typeof running.sessionId === "string" ? running.sessionId : ""),
              turnId: typeof running.turnId === "string" ? running.turnId : undefined,
              waitedMs: 0,
              progress: [],
              getTool: opts.getTool,
            }),
            true,
          ),
        },
      ],
      isError: false,
    };
  }

  const sep = opts.postUrl.includes("?") ? "&" : "?";
  const res = await fetch(`${opts.postUrl}${sep}attachIfRunning=1`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(opts.payload),
  });
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream")) {
    const body = await res.text();
    return {
      content: [{ type: "text", text: opts.format(body, res.ok) }],
      isError: !res.ok,
    };
  }
  const consumed = await consumeLiveTurnSseBounded({
    sendLog: opts.sendLog,
    logger: opts.logger,
    body: res.body,
    waitMs: opts.waitMs,
  });
  if (consumed.timedOut) {
    return {
      content: [
        {
          type: "text",
          text: opts.format(
            formatRunningTurnEnvelope({
              kind: opts.kind,
              loopId: opts.sessionId || undefined,
              turnId: consumed.turnId,
              waitedMs: opts.waitMs,
              progress: consumed.progress,
              getTool: opts.getTool,
            }),
            true,
          ),
        },
      ],
      isError: false,
    };
  }
  if (!consumed.ok || !consumed.done) {
    return {
      content: [
        {
          type: "text",
          text: opts.format(
            JSON.stringify({
              error: consumed.errorText,
              code: consumed.done?.code ?? consumed.done?.type,
              notes: consumed.done?.notes ?? consumed.done?.reply,
              loopId: consumed.done?.loopId ?? (opts.sessionId || undefined),
            }),
            false,
          ),
        },
      ],
      isError: true,
    };
  }
  return {
    content: [
      { type: "text", text: opts.format(JSON.stringify(consumed.done), true) },
    ],
    isError: false,
  };
}

/**
 * Consume ask SSE body; invoke onEvent for each progress payload.
 * Returns the terminal done/error event (or a synthetic error).
 */
export async function consumeAskSseStream(
  body: ReadableStream<Uint8Array> | null,
  onEvent: (event: Record<string, unknown>) => void | Promise<void>,
  opts?: { deadlineMs?: number },
): Promise<{
  ok: boolean;
  done?: Record<string, unknown>;
  errorText?: string;
  timedOut?: boolean;
}> {
  if (!body) {
    return { ok: false, errorText: "empty SSE body" };
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let terminal: Record<string, unknown> | undefined;
  const deadline =
    typeof opts?.deadlineMs === "number"
      ? Date.now() + Math.max(0, opts.deadlineMs)
      : undefined;
  let timedOut = false;

  while (true) {
    let read: { done: boolean; value?: Uint8Array } | "timeout";
    if (deadline == null) {
      read = await reader.read();
    } else {
      const remaining = deadline - Date.now();
      read =
        remaining <= 0
          ? "timeout"
          : await Promise.race([
              reader.read(),
              new Promise<"timeout">((resolve) => {
                const timer = setTimeout(() => resolve("timeout"), remaining);
                (timer as { unref?: () => void }).unref?.();
              }),
            ]);
    }
    if (read === "timeout") {
      timedOut = true;
      try {
        await reader.cancel();
      } catch {
        /* stream already closed */
      }
      break;
    }
    const { done, value } = read;
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const line of parts) {
      const event = parseSseDataLine(line);
      if (!event) continue;
      await onEvent(event);
      const t = String(event.type ?? "");
      if (t === "done" || t === "error" || t === "interrupted") {
        terminal = event;
      }
    }
  }
  if (buffer.trim()) {
    const event = parseSseDataLine(buffer);
    if (event) {
      await onEvent(event);
      const t = String(event.type ?? "");
      if (t === "done" || t === "error" || t === "interrupted") terminal = event;
    }
  }

  if (timedOut && !terminal) {
    // Partial by design: the caller resumes via a status/poll tool.
    return { ok: true, timedOut: true };
  }
  if (!terminal) {
    return { ok: false, errorText: "ask stream ended without done event" };
  }
  if (String(terminal.type) === "error" || String(terminal.type) === "interrupted") {
    return {
      ok: false,
      done: terminal,
      errorText: String(
        terminal.error ??
          (terminal.type === "interrupted" ? "interrupted" : "ask failed"),
      ),
    };
  }
  return { ok: true, done: terminal };
}

/**
 * Put askId first in MCP text so clients reliably reuse it on the next turn.
 */
/**
 * Put loopId first so clients reuse it; include mock HTML for display.
 */
/** Rendering for the resumable {status:"running"} envelope (not an error). */
function formatRunningEnvelopeText(body: string): string {
  try {
    const p = JSON.parse(body) as {
      status?: string;
      kind?: string;
      loopId?: string;
      turnId?: string;
      waitedMs?: number;
      progress?: string[];
      nextStep?: string;
    };
    return [
      "status: running",
      p.kind ? `kind: ${p.kind}` : null,
      p.loopId ? `loopId: ${p.loopId}` : null,
      p.turnId ? `turnId: ${p.turnId}` : null,
      typeof p.waitedMs === "number" ? `waitedMs: ${p.waitedMs}` : null,
      p.progress?.length
        ? "progress:\n" + p.progress.map((line) => `  - ${line}`).join("\n")
        : null,
      p.nextStep ? `nextStep: ${p.nextStep}` : null,
      "---",
      body,
    ]
      .filter(Boolean)
      .join("\n");
  } catch {
    return body;
  }
}

/** Compact live-turn line for loop get envelopes (null when idle). */
function liveTurnLine(
  liveTurn:
    | { status?: string; turnId?: string; elapsedMs?: number }
    | null
    | undefined,
): string | null {
  if (!liveTurn) return null;
  return (
    `liveTurn: ${liveTurn.status ?? "?"}` +
    (liveTurn.turnId ? ` turnId=${liveTurn.turnId}` : "") +
    (typeof liveTurn.elapsedMs === "number"
      ? ` elapsedMs=${liveTurn.elapsedMs}`
      : "")
  );
}
/**
 * Put loopId first for plan loops; include PLAN.md for display.
 */
export function formatPlanLoopMcpEnvelope(body: string, ok: boolean): string {
  try {
    const parsed = JSON.parse(body) as {
      loop?: { id?: string; status?: string; currentVersion?: number };
      loopId?: string;
      version?: number;
      plan?: string;
      planTotalChars?: number;
      planOffset?: number;
      planOmitted?: boolean;
      planPresent?: boolean;
      notes?: string;
      transcript?: string;
      error?: string;
      hint?: string;
      next?: string;
      nextStep?: string;
      blockers?: string[];
      phaseId?: string;
      usedScaffold?: boolean;
      conceptualModel?: {
        kind?: string;
        focus?: string;
        inScope?: string[];
      };
      liveTurn?: { status?: string; turnId?: string; elapsedMs?: number } | null;
    };
    if ((parsed as { status?: string }).status === "running") {
      return formatRunningEnvelopeText(body);
    }
    const loopId = parsed.loopId || parsed.loop?.id || "";
    if (!ok) {
      return [
        loopId ? `loopId: ${loopId}` : null,
        parsed.error ? `error: ${parsed.error}` : `error: ${body.slice(0, 500)}`,
        parsed.hint ? `hint: ${parsed.hint}` : null,
        "---",
        body,
      ]
        .filter(Boolean)
        .join("\n");
    }
    const cm = parsed.conceptualModel;
    const cmLine = cm
      ? `conceptualModel: kind=${cm.kind ?? "?"} focus=${cm.focus ?? "?"}`
      : null;
    const plan =
      typeof parsed.plan === "string" && parsed.plan.trim()
        ? parsed.plan
        : null;
    const planTotalChars =
      typeof parsed.planTotalChars === "number" ? parsed.planTotalChars : null;
    const planOffset =
      typeof parsed.planOffset === "number" ? parsed.planOffset : 0;
    const planEnd = plan ? planOffset + plan.length : 0;
    const planChars =
      planTotalChars !== null ? planTotalChars : plan ? plan.length : null;
    const planContinuation =
      plan && planTotalChars !== null && planEnd < planTotalChars
        ? `plan_slice: chars ${planOffset}..${planEnd} of ${planTotalChars} — call plan_loop_get with offset ${planEnd} for the next chunk (repeat until offset ${planTotalChars})`
        : null;
    const planOmitted =
      parsed.planOmitted === true ||
      (!plan && planChars !== null && planChars > 0);
    return [
      `loopId: ${loopId}`,
      liveTurnLine(parsed.liveTurn),
      `status: ${parsed.loop?.status ?? "open"}`,
      parsed.version !== undefined ? `version: ${parsed.version}` : null,
      parsed.phaseId ? `phaseId: ${parsed.phaseId}` : null,
      cmLine,
      planChars !== null ? `planChars: ${planChars}` : null,
      planOmitted
        ? "plan body omitted — call plan_loop_get without includePlan=false to read PLAN.md"
        : null,
      parsed.usedScaffold ? "usedScaffold: true" : null,
      parsed.hint ? `hint: ${parsed.hint}` : null,
      parsed.next ? `next: ${parsed.next}` : null,
      parsed.nextStep ? `nextStep: ${parsed.nextStep}` : null,
      parsed.blockers?.length
        ? `blockers: ${parsed.blockers.join("; ")}`
        : null,
      parsed.notes ? `notes: ${parsed.notes}` : null,
      planContinuation,
      "---",
      plan ? `\`\`\`markdown\n${plan}\n\`\`\`` : body,
    ]
      .filter(Boolean)
      .join("\n");
  } catch {
    return body;
  }
}

export function formatMarketingLoopMcpEnvelope(body: string, ok: boolean): string {
  try {
    const parsed = JSON.parse(body) as {
      loop?: { status?: string };
      loopId?: string;
      version?: number;
      doc?: string;
      docTotalChars?: number;
      docOffset?: number;
      notes?: string;
      nextStep?: string;
      designLoopId?: string;
      phaseIds?: string[];
      pendingLanding?: unknown;
      designReady?: boolean;
      readyPhaseIds?: string[];
      verdict?: { ok?: boolean; gaps?: string[] };
      liveTurn?: { status?: string; turnId?: string; elapsedMs?: number } | null;
      error?: string;
    };
    if ((parsed as { status?: string }).status === "running") {
      return formatRunningEnvelopeText(body);
    }
    if (!ok) {
      return [
        parsed.loopId ? `loopId: ${parsed.loopId}` : null,
        parsed.error ? `error: ${parsed.error}` : body.slice(0, 500),
        "---",
        body,
      ]
        .filter(Boolean)
        .join("\n");
    }
    const doc = typeof parsed.doc === "string" ? parsed.doc : "";
    const total =
      typeof parsed.docTotalChars === "number" ? parsed.docTotalChars : doc.length;
    const offset = typeof parsed.docOffset === "number" ? parsed.docOffset : 0;
    const end = offset + doc.length;
    const slice =
      doc && end < total
        ? `doc_slice: chars ${offset}..${end} of ${total} — call marketing_loop_get with offset ${end}`
        : null;
    const header = [
      `loopId: ${parsed.loopId ?? ""}`,
      liveTurnLine(parsed.liveTurn),
      parsed.loop?.status ? `status: ${parsed.loop.status}` : null,
      parsed.version !== undefined ? `version: ${parsed.version}` : null,
      parsed.verdict
        ? `verdict: ok=${parsed.verdict.ok} gaps=${parsed.verdict.gaps?.length ?? 0}`
        : null,
      parsed.nextStep ? `nextStep: ${parsed.nextStep}` : null,
      parsed.designLoopId ? `designLoopId: ${parsed.designLoopId}` : null,
      parsed.phaseIds?.length ? `phaseIds: ${parsed.phaseIds.join(",")}` : null,
      parsed.designReady !== undefined ? `designReady: ${parsed.designReady}` : null,
      parsed.readyPhaseIds?.length ? `readyPhaseIds: ${parsed.readyPhaseIds.join(",")}` : null,
      parsed.pendingLanding ? `pendingLanding: ${JSON.stringify(parsed.pendingLanding)}` : null,
      parsed.notes ? `notes: ${parsed.notes}` : null,
      slice,
    ]
      .filter(Boolean)
      .join("\n");
    if (!doc) return `${header}\n---\n${body}`;
    return `${header}\n---\n\`\`\`markdown\n${doc}\n\`\`\``;
  } catch {
    return body;
  }
}

export function formatDesignLoopMcpEnvelope(body: string, ok: boolean): string {
  try {
    const parsed = JSON.parse(body) as {
      loop?: { id?: string; status?: string; currentVersion?: number };
      loopId?: string;
      version?: number;
      html?: string;
      notes?: string;
      transcript?: string;
      error?: string;
      hint?: string;
      next?: string;
      phaseId?: string;
      usedScaffold?: boolean;
      selections?: unknown[];
      concepts?: unknown[];
      conceptualModel?: {
        kind?: string;
        focus?: string;
        preserve?: string[];
        theme?: { modes?: string[]; togglePresent?: boolean };
        inScope?: string[];
      };
      liveTurn?: { status?: string; turnId?: string; elapsedMs?: number } | null;
    };
    if ((parsed as { status?: string }).status === "running") {
      return formatRunningEnvelopeText(body);
    }
    const loopId = parsed.loopId || parsed.loop?.id || "";
    if (!ok) {
      return [
        loopId ? `loopId: ${loopId}` : null,
        parsed.error ? `error: ${parsed.error}` : `error: ${body.slice(0, 500)}`,
        parsed.hint ? `hint: ${parsed.hint}` : null,
        "---",
        body,
      ]
        .filter(Boolean)
        .join("\n");
    }
    const status = parsed.loop?.status ?? "open";
    const version = parsed.version ?? parsed.loop?.currentVersion;
    const liveLine = liveTurnLine(parsed.liveTurn);
    const html =
      typeof parsed.html === "string" && parsed.html.trim()
        ? parsed.html
        : null;
    const transcript =
      typeof parsed.transcript === "string" && parsed.transcript.trim()
        ? parsed.transcript
        : null;
    const transcriptBlock = transcript
      ? transcript.length > 12_000
        ? `${transcript.slice(0, 12_000)}\n…(truncated; full TRANSCRIPT.md on disk)`
        : transcript
      : null;
    const cm = parsed.conceptualModel;
    const cmLine = cm
      ? `conceptualModel: kind=${cm.kind ?? "?"} focus=${cm.focus ?? "?"}${
          cm.theme?.modes?.length
            ? ` theme=${cm.theme.modes.join("/")}`
            : ""
        }${cm.inScope?.length ? ` inScope=${cm.inScope.join(",")}` : ""}`
      : null;
    return [
      `loopId: ${loopId}`,
      `status: ${status}`,
      version !== undefined ? `version: ${version}` : null,
      liveLine,
      parsed.phaseId ? `phaseId: ${parsed.phaseId}` : null,
      cmLine,
      parsed.usedScaffold ? "usedScaffold: true" : null,
      parsed.usedScaffold ? "hint: design_loop_retry" : null,
      parsed.hint && !parsed.usedScaffold ? `hint: ${parsed.hint}` : null,
      parsed.next ? `next: ${parsed.next}` : null,
      parsed.notes ? `notes: ${parsed.notes}` : null,
      Array.isArray(parsed.selections)
        ? `selections: ${JSON.stringify(parsed.selections)}`
        : null,
      Array.isArray(parsed.concepts)
        ? `concepts: ${parsed.concepts.length}`
        : null,
      "---",
      transcriptBlock ? `transcript:\n${transcriptBlock}` : null,
      transcriptBlock && html ? "---" : null,
      html
        ? `\`\`\`html\n${html}\n\`\`\``
        : !transcriptBlock
          ? body
          : null,
    ]
      .filter(Boolean)
      .join("\n");
  } catch {
    return body;
  }
}

export async function resolveLoopCurrentVersion(
  kind: "design" | "plan",
  projectId: string,
  loopId: string,
  serverUrl: string,
): Promise<number | undefined> {
  if (!projectId || !loopId) return undefined;
  const segment = kind === "design" ? "design-loops" : "plan-loops";
  const res = await fetch(
    `${serverUrl}/projects/${encodeURIComponent(projectId)}/${segment}/${encodeURIComponent(loopId)}`,
  );
  if (!res.ok) return undefined;
  try {
    const parsed = JSON.parse(await res.text()) as {
      loop?: { currentVersion?: number };
      currentVersion?: number;
    };
    const v = parsed.loop?.currentVersion ?? parsed.currentVersion;
    return typeof v === "number" && v >= 1 ? v : undefined;
  } catch {
    return undefined;
  }
}

export function formatAskMcpEnvelope(body: string, ok: boolean): string {
  try {
    const parsed = JSON.parse(body) as {
      ask?: { id?: string; status?: string; messages?: unknown[] };
      askId?: string;
      reply?: string;
      error?: string;
      code?: string;
      hint?: string;
      promotedPhaseId?: string;
      forkedFrom?: string;
    };
    const askId = parsed.askId || parsed.ask?.id || "";
    if (!ok) {
      return [
        askId ? `askId: ${askId}` : null,
        parsed.code ? `code: ${parsed.code}` : null,
        parsed.error ? `error: ${parsed.error}` : `error: ${body.slice(0, 500)}`,
        parsed.hint ? `hint: ${parsed.hint}` : null,
        typeof parsed.reply === "string" && parsed.reply.trim()
          ? `reply:\n${parsed.reply.trim()}`
          : null,
        parsed.promotedPhaseId
          ? `promotedPhaseId: ${parsed.promotedPhaseId}`
          : null,
        "---",
        body,
      ]
        .filter(Boolean)
        .join("\n");
    }
    const status = parsed.ask?.status ?? "open";
    const messageCount = Array.isArray(parsed.ask?.messages)
      ? parsed.ask.messages.length
      : undefined;
    const reply =
      typeof parsed.reply === "string"
        ? parsed.reply
        : body;
    return [
      `askId: ${askId}`,
      `status: ${status}`,
      messageCount !== undefined ? `messageCount: ${messageCount}` : null,
      parsed.forkedFrom ? `forkedFrom: ${parsed.forkedFrom}` : null,
      "---",
      reply,
    ]
      .filter(Boolean)
      .join("\n");
  } catch {
    return body;
  }
}

export function formatAgentMcpEnvelope(opts: {
  agent?: unknown;
  reply?: string;
  error?: string;
}): string {
  const agent = opts.agent as { id?: string; status?: string } | undefined;
  const agentId = typeof agent?.id === "string" ? agent.id : "";
  const status = typeof agent?.status === "string" ? agent.status : "";
  const reply = (opts.reply ?? "").trim();
  if (opts.error) {
    return [
      agentId ? `agentId: ${agentId}` : null,
      `error: ${opts.error}`,
      reply ? `reply:\n${reply}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  }
  return [
    agentId ? `agentId: ${agentId}` : null,
    status ? `status: ${status}` : null,
    "---",
    reply,
  ]
    .filter(Boolean)
    .join("\n");
}

