/** HTTP routes: chats */
import type { Express } from "express";
import {
  ConversationClosedError,
  ConversationNotFoundError,
} from "@slopcontrol/mastra";
import {
  AgentRoleSchema,
} from "@slopcontrol/types";
import express from "express";
import {
  join,
} from "node:path";
import {
  getChatService,
  runStageBroker,
  store,
} from "../server-context.js";

function chatErrorStatus(err: unknown): number {
  if (err instanceof ConversationNotFoundError) return 404;
  if (err instanceof ConversationClosedError) return 409;
  return 500;
}

export function routeParam(req: express.Request, name: string): string {
  const value = req.params[name];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function sseHeaders(res: express.Response): void {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
}

const SSE_HEARTBEAT_MS = 20_000;

function attachChatEventStream(
  req: express.Request,
  res: express.Response,
  filter: (event: { conversationId?: string; projectId?: string | null }) => boolean,
): void {
  sseHeaders(res);
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(`: ping\n\n`);
    }
  }, SSE_HEARTBEAT_MS);

  const unsubscribe = getChatService().subscribe((event) => {
    if (!filter(event)) return;
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  });

  const cleanup = () => {
    clearInterval(heartbeat);
    unsubscribe();
  };
  req.on("close", cleanup);
  res.on("close", cleanup);
}

function parsePositiveIntParam(value: unknown, max = 200): number | undefined {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return undefined;
  return Math.min(n, max);
}

function parseNonNegativeIntParam(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) return undefined;
  return n;
}

function setChatModelHandler(req: express.Request, res: express.Response): void {
  try {
    const { endpointId, modelId } = req.body ?? {};
    if (typeof endpointId !== "string" || typeof modelId !== "string") {
      res.status(400).json({ error: "endpointId and modelId required" });
      return;
    }
    const conversation = getChatService().setConversationModel(routeParam(req, "id"), {
      endpointId,
      modelId,
    });
    res.json({ conversation });
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
}

function updateEndpointModelHandler(req: express.Request, res: express.Response): void {
  try {
    const { modelId } = req.body ?? {};
    if (typeof modelId !== "string" || !modelId.trim()) {
      res.status(400).json({ error: "modelId required" });
      return;
    }
    const endpointId = routeParam(req, "endpointId");
    const config = getChatService().updateEndpointDefaultModel(
      endpointId,
      modelId.trim(),
    );
    res.json({ ok: true, endpoints: config.endpoints });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res
      .status(message.startsWith("Unknown endpoint") ? 404 : 500)
      .json({ error: message });
  }
}

async function streamChatTurn(req: express.Request, res: express.Response): Promise<void> {
  const { message } = req.body ?? {};
  if (typeof message !== "string" || !message.trim()) {
    res.status(400).json({ error: "message required" });
    return;
  }
  try {
    getChatService().getConversation(routeParam(req, "id"));
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
    return;
  }

  sseHeaders(res);
  try {
    for await (const event of getChatService().sendMessage(
      routeParam(req, "id"),
      message,
    )) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  } catch (err) {
    res.write(
      `data: ${JSON.stringify({
        type: "error",
        error: err instanceof Error ? err.message : String(err),
      })}\n\n`,
    );
  } finally {
    res.end();
  }
}


export function registerChats(app: Express): void {
// ---- Chat service (per-project + global operator chat) ----

/** Keep chat SSE connections alive and push filtered chat-service events. */
app.post("/projects/:id/chats", (req, res) => {
  try {
    const project = store.getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: "Project not found" });
      return;
    }
    const { title, modelOverride } = req.body ?? {};
    const conversation = getChatService().createConversation({
      projectId: project.id,
      title: typeof title === "string" ? title : undefined,
      modelOverride,
    });
    res.status(201).json({ conversation });
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/projects/:id/chats", async (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  const status = req.query.status === "closed" ? "closed" : req.query.status === "active" ? "active" : undefined;
  res.json({
    conversations: await getChatService().listConversationsDetailed({
      projectId: project.id,
      status,
    }),
  });
});

app.get("/projects/:id/chats/events", (req, res) => {
  const project = store.getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  attachChatEventStream(req, res, (event) => event.projectId === project.id);
});

app.post("/chats", (req, res) => {
  try {
    const { title, modelOverride } = req.body ?? {};
    const conversation = getChatService().createConversation({
      projectId: null,
      title: typeof title === "string" ? title : undefined,
      modelOverride,
    });
    res.status(201).json({ conversation });
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/chats", async (req, res) => {
  const status = req.query.status === "closed" ? "closed" : req.query.status === "active" ? "active" : undefined;
  const all = req.query.all === "1" || req.query.all === "true";
  res.json({
    conversations: all
      ? await getChatService().listConversationsDetailed({ status })
      : await getChatService().listConversationsDetailed({ projectId: null, status }),
  });
});

app.get("/chats/events", (req, res) => {
  attachChatEventStream(req, res, () => true);
});

// Live run-stage events for the dashboard: replay retained log then follow
// live. Replaces polling /runs/:id/status and /chats/:id/awaited-runs.
app.get("/events/runs", (req, res) => {
  const projectId =
    typeof req.query.projectId === "string" && req.query.projectId.trim()
      ? req.query.projectId.trim()
      : null;
  const afterSeq = Math.max(
    0,
    Number.parseInt(
      typeof req.query.afterSeq === "string" ? req.query.afterSeq : "0",
      10,
    ) || 0,
  );

  sseHeaders(res);
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(`: ping\n\n`);
    }
  }, SSE_HEARTBEAT_MS);

  const writeEvent = (event: {
    seq?: number;
    ts?: string;
    id: string;
    stage: string;
    phaseId?: string;
    projectId?: string;
    previousStage?: string;
  }) => {
    if (projectId && event.projectId !== projectId) return;
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };

  // Replay retained events newer than afterSeq, then follow live
  for (const event of runStageBroker.replaySince(afterSeq)) {
    writeEvent(event);
  }
  const unsubscribe = runStageBroker.subscribe("*", (update) => {
    writeEvent({
      seq: runStageBroker.currentSeq(),
      ts: new Date().toISOString(),
      ...update,
    });
  });

  const cleanup = () => {
    clearInterval(heartbeat);
    unsubscribe();
  };
  req.on("close", cleanup);
  res.on("close", cleanup);
});

app.get("/chats/:id/events", (req, res) => {
  try {
    getChatService().getConversation(req.params.id);
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
    return;
  }
  const conversationId = req.params.id;
  attachChatEventStream(req, res, (event) => event.conversationId === conversationId);
});

app.get("/chats/models", async (_req, res) => {
  try {
    res.json({ endpoints: await getChatService().listModels() });
  } catch (err) {
    res
      .status(500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/chats/function-mappings", async (_req, res) => {
  try {
    res.json(await getChatService().listFunctionMappings());
  } catch (err) {
    res
      .status(500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/chats/function-mappings", async (req, res) => {
  try {
    const { modelId, provider, endpointId } = req.body ?? {};
    const parsedFn = AgentRoleSchema.safeParse(req.body?.function);
    if (!parsedFn.success) {
      res.status(400).json({
        error:
          `function must be one of: ${AgentRoleSchema.options.join(", ")}`,
      });
      return;
    }
    if (typeof modelId !== "string" || !modelId.trim()) {
      res.status(400).json({ error: "modelId required" });
      return;
    }
    if (endpointId !== undefined && typeof endpointId !== "string") {
      res.status(400).json({ error: "endpointId must be a string" });
      return;
    }
    if (provider !== undefined && typeof provider !== "string") {
      res.status(400).json({ error: "provider must be a string" });
      return;
    }
    const result = await getChatService().bindFunctionMapping({
      function: parsedFn.data,
      modelId: modelId.trim(),
      ...(typeof provider === "string" && provider.trim()
        ? { provider: provider.trim() }
        : {}),
      ...(endpointId?.trim() ? { endpointId: endpointId.trim() } : {}),
    });
    res.json({
      ok: true,
      function: result.function,
      modelId: result.modelId,
      endpointId: result.endpointId,
      provider: result.provider,
      createdEndpoint: result.createdEndpoint,
      roles: result.config.roles,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.startsWith("Unknown endpoint")
      ? 404
      : message.includes("Pass endpointId") || message.includes("modelId required")
        ? 400
        : 500;
    res.status(status).json({ error: message });
  }
});

app.get("/chat-models", async (_req, res) => {
  try {
    res.json({ endpoints: await getChatService().listModels() });
  } catch (err) {
    res
      .status(500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/projects/:id/chat-models", async (req, res) => {
  if (!store.getProject(req.params.id)) {
    res.status(404).json({ error: "Project not found" });
    return;
  }
  try {
    res.json({ endpoints: await getChatService().listModels() });
  } catch (err) {
    res
      .status(500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/chats/:id", async (req, res) => {
  try {
    const service = getChatService();
    const conversation = service.getConversation(req.params.id);
    const perPage = parsePositiveIntParam(req.query.perPage);
    if (perPage != null) {
      const page = parseNonNegativeIntParam(req.query.page) ?? 0;
      const result = await service.getMessagesPage(req.params.id, {
        perPage,
        page,
      });
      res.json({ conversation, ...result });
      return;
    }
    const messages = await service.getMessages(req.params.id);
    res.json({ conversation, messages });
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

/** Compatibility alias — some clients hit /chat/:id (singular). */
app.get("/chat/:id", async (req, res) => {
  try {
    const service = getChatService();
    const conversation = service.getConversation(req.params.id);
    const messages = await service.getMessages(req.params.id);
    res.json({ conversation, messages });
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.delete("/chats/:id", (req, res) => {
  const deleted = getChatService().deleteConversation(req.params.id);
  if (!deleted) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  res.json({ deleted: true });
});

app.post("/chats/:id/close", (req, res) => {
  try {
    res.json({ conversation: getChatService().closeConversation(req.params.id) });
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/chats/:id/reopen", (req, res) => {
  try {
    res.json({ conversation: getChatService().reopenConversation(routeParam(req, "id")) });
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/chats/:id/model", setChatModelHandler);
app.put("/chats/:id/model", setChatModelHandler);

app.post("/chats/endpoints/:endpointId/model", updateEndpointModelHandler);
app.put("/config/endpoints/:endpointId/model", updateEndpointModelHandler);

app.post("/chats/:id/confirm", async (req, res) => {
  try {
    const { token, approve } = req.body ?? {};
    if (typeof token !== "string" || typeof approve !== "boolean") {
      res.status(400).json({ error: "token and approve (boolean) required" });
      return;
    }
    if (token === "all") {
      const batch = await getChatService().confirmAll({
        conversationId: req.params.id,
        approve,
      });
      res.json(batch);
      return;
    }
    const result = await getChatService().confirm({
      conversationId: req.params.id,
      token,
      approve,
    });
    if (!result.ok && result.error === "Unknown or expired confirmation token") {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result);
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post("/chats/:id/messages", streamChatTurn);
app.post("/chat/:id/messages", streamChatTurn);
app.post("/chat/:id/send", streamChatTurn);

// Lightweight run status for dashboard polling (no log tail)
app.get("/runs/:id/status", (req, res) => {
  const run = store.getRun(req.params.id);
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  res.json({
    id: run.id,
    stage: run.stage,
    stageKind: run.stage,
    phaseId: run.phaseId,
    projectId: run.projectId,
    elapsedMs: run.startedAt
      ? Date.now() - new Date(run.startedAt).getTime()
      : undefined,
    totalDurationMs: run.totalDurationMs ?? null,
  });
});

// Awaited runs for a conversation (dashboard polls on mount)
app.get("/chats/:id/awaited-runs", (req, res) => {
  try {
    const awaited = getChatService().getAwaitedRun(req.params.id);
    res.json({ runs: awaited ? [awaited] : [] });
  } catch (err) {
    res
      .status(chatErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get("/chats/awaited-runs", (_req, res) => {
  try {
    const runs = getChatService().listAwaitedRuns();
    res.json({ runs });
  } catch (err) {
    res
      .status(500)
      .json({ error: err instanceof Error ? err.message : String(err) });
  }
});
}
