/** MCP tool schemas: asks. */
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export const MCP_TOOLS_ASKS: Tool[] = [
{
      name: "ask",
      description:
        "Project-scoped AI conversation (exploratory, read-only). Does not create a phase. Omitting askId continues the project's latest open ask (sticky resume) for the Ask UI / MCP. Chat-service conversations never omit both askId and newAsk — they latch per chat and start a new ask on topic shift. Pass askId to target a specific session. Pass newAsk=true to force a fresh conversation. Always reuse askId from the previous ask response when continuing the same investigation. For several investigations use ask_sub_research. When the change is clear, call promote_ask. After promote, use fork_ask to keep chatting. For shell inspect/verify without develop, use agent. For look-and-feel mocks use design_loop_start. While a turn is running, call stop_session to interrupt.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          message: { type: "string", description: "Operator question or follow-up" },
          askId: {
            type: "string",
            description:
              "Existing ask session id. Prefer reusing the askId from the last ask response. If omitted, resumes the latest open ask for the project.",
          },
          newAsk: {
            type: "boolean",
            description:
              "If true, always start a new open ask (ignore sticky resume). Default false.",
          },
          title: {
            type: "string",
            description: "Optional title for a new ask session",
          },
          investigateTool: {
            type: "string",
            enum: ["auto", "mastra", "pi"],
            description:
              "Investigate walker for this turn: mastra (fast), pi (thorough), auto (project default + classified thorough/quick intent). Overrides the project askInvestigateTool for this call only.",
          },
        },
        required: ["projectId", "message"],
      },
    },
{
      name: "list_asks",
      description:
        "List ask conversations for a project (id, title, status, messageCount). Prefer open asks for continue; promoted/archived are history — fork_ask to continue them.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "get_ask",
      description: "Get a full ask session including transcript messages.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          askId: { type: "string" },
        },
        required: ["projectId", "askId"],
      },
    },
{
      name: "fork_ask",
      description:
        "Clone an ask (usually promoted or archived) into a new open session with the same transcript so chat can continue after promote_ask.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          askId: { type: "string", description: "Source ask to fork" },
          title: {
            type: "string",
            description: "Optional title for the forked open ask",
          },
        },
        required: ["projectId", "askId"],
      },
    },
{
      name: "promote_ask",
      description:
        "Turn an ask conversation into a phase and start research (same pipeline as start_change). Uses ## Task brief from the transcript when present, or an optional description override. After research completes, approve review then start_design / start_development as usual. The original ask becomes promoted (read-only); use fork_ask to keep chatting.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          askId: { type: "string" },
          description: {
            type: "string",
            description: "Optional override for the phase description / research seed",
          },
          dependsOn: {
            type: "array",
            items: { type: "string" },
            description: "Optional phase ids this new phase depends on",
          },
        },
        required: ["projectId", "askId"],
      },
    },
{
      name: "ask_sub_research",
      description:
        "Spawn up to 4 ephemeral parallel investigations inside an open ask session. Findings are appended to the ask transcript (no phases / no RESEARCH.md). Use when the operator needs several codebase probes before promote_ask.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          askId: { type: "string" },
          topics: {
            type: "array",
            items: { type: "string" },
            description: "1–4 investigation topics",
          },
        },
        required: ["projectId", "askId", "topics"],
      },
    },
{
      name: "agent",
      description:
        "Project-scoped agent chat that can run shell commands in the project root (inspect/verify/diagnose). Not development — no worktrees, design, or merge. Pass agentId to continue. For exploratory task shaping without shell, use ask; for implementation use start_change / start_development. While running, call stop_session to interrupt.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          message: { type: "string", description: "Operator question or follow-up" },
          agentId: {
            type: "string",
            description: "Existing agent session id (omit to start a new conversation)",
          },
          title: {
            type: "string",
            description: "Optional title for a new agent session",
          },
        },
        required: ["projectId", "message"],
      },
    },
{
      name: "list_agents",
      description: "List agent chat sessions for a project (id, title, status, messageCount).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "get_agent",
      description: "Get a full agent chat session including transcript messages.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          agentId: { type: "string" },
        },
        required: ["projectId", "agentId"],
      },
    },
{
      name: "chat_start",
      description:
        "Start a chat-service conversation. Pass projectId for a project-scoped operator chat (lifecycle-aware, project tools pinned); omit for a global cross-project control chat. Returns the conversation id.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          title: { type: "string" },
          endpointId: {
            type: "string",
            description: "Optional model override endpoint",
          },
          modelId: {
            type: "string",
            description: "Optional model override model",
          },
        },
      },
    },
{
      name: "chat_list",
      description:
        "List chat-service conversations. projectId filters to one project; global=true lists global-scope chats; omit both for all.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          global: { type: "boolean" },
          status: { type: "string", enum: ["active", "closed"] },
        },
      },
    },
{
      name: "chat_get",
      description:
        "Get a chat conversation's metadata plus its operator-facing transcript (user/assistant text; tool internals omitted).",
      inputSchema: {
        type: "object",
        properties: { conversationId: { type: "string" } },
        required: ["conversationId"],
      },
    },
{
      name: "chat_send",
      description:
        "Send a message to a chat-service conversation and stream the turn. Returns the agent reply plus a transcript of tool calls and confirmation requests.",
      inputSchema: {
        type: "object",
        properties: {
          conversationId: { type: "string" },
          message: { type: "string" },
        },
        required: ["conversationId", "message"],
      },
    },
{
      name: "chat_confirm",
      description:
        "Approve or deny a pending confirmation-gated action in a chat conversation (token comes from a confirm_request event / chat_send transcript). Pass token \"all\" to resolve EVERY pending confirmation in the conversation at once (batch approve/deny) — use this when the agent parked several actions and the operator approved them all.",
      inputSchema: {
        type: "object",
        properties: {
          conversationId: { type: "string" },
          token: { type: "string" },
          approve: { type: "boolean" },
        },
        required: ["conversationId", "token", "approve"],
      },
    },
{
      name: "chat_close",
      description:
        "Close a chat conversation (keeps history; reopen anytime with chat_reopen). Chats idle past 7 days (SLOPCONTROL_CHAT_IDLE_CLOSE_MS) auto-close — except while their awaited run is still live and busy. A closed chat consumes no resources and can be woken months later.",
      inputSchema: {
        type: "object",
        properties: { conversationId: { type: "string" } },
        required: ["conversationId"],
      },
    },
{
      name: "chat_reopen",
      description:
        "Re-open a closed chat conversation so the operator can continue the thread. History is preserved; use after auto-idle-close or manual chat_close.",
      inputSchema: {
        type: "object",
        properties: { conversationId: { type: "string" } },
        required: ["conversationId"],
      },
    },
{
      name: "chat_delete",
      description: "Delete a chat conversation and its metadata.",
      inputSchema: {
        type: "object",
        properties: { conversationId: { type: "string" } },
        required: ["conversationId"],
      },
    },
{
      name: "chat_get_awaited_run",
      description:
        "Get the run a chat conversation is currently awaiting (if any). Returns null when the conversation is not waiting on any run. Includes live stage and elapsed time for dashboard display.",
      inputSchema: {
        type: "object",
        properties: { conversationId: { type: "string" } },
        required: ["conversationId"],
      },
    },
{
      name: "chat_list_awaited_runs",
      description:
        "List all active conversations that are currently awaiting a run, with live stage and elapsed time. Useful for a dashboard overview of in-flight work.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
{
      name: "chat_models_list",
      description:
        "List platform functions (research, planning, coding, classification, chat, ask, agent, judge, …) with the model currently bound to each, plus the models providers advertise. Use this before chat_function_bind. Do not treat endpoint ids like ollama-cloud-kimi as the thing to switch.",
      inputSchema: { type: "object", properties: {} },
    },
{
      name: "chat_model_set",
      description:
        "Override the model for one chat conversation only. Pass endpointId + modelId from chat_models_list — endpointId may be a providers.json key (e.g. ollama-cloud) or a concrete endpoints.json id. Does not change platform function mappings — use chat_function_bind for that.",
      inputSchema: {
        type: "object",
        properties: {
          conversationId: { type: "string" },
          endpointId: { type: "string" },
          modelId: { type: "string" },
        },
        required: ["conversationId", "endpointId", "modelId"],
      },
    },
{
      name: "chat_function_bind",
      description:
        "Map a platform function (role) to a model on a provider. Pass provider (providers.json key from chat_models_list) and modelId. Creates or reuses an endpoint with that provider+model. endpointId is legacy — prefer provider.",
      inputSchema: {
        type: "object",
        properties: {
          function: {
            type: "string",
            description:
              "Function to bind: research, planning, supervisor, coding, design, designVision, designImage, classification, chat, ask, agent, judge.",
          },
          modelId: { type: "string" },
          provider: {
            type: "string",
            description:
              "providers.json key from chat_models_list (e.g. openrouter, ollama-cloud).",
          },
          endpointId: {
            type: "string",
            description:
              "Legacy provider handle; use provider instead when available.",
          },
        },
        required: ["function", "modelId"],
      },
    },
{
      name: "chat_get_run_status",
      description:
        "Lightweight run status for dashboard polling. Returns stage, stageKind, and elapsed time without the full run detail or log tail. Use this for progress indicators; use get_run for full detail.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
        },
        required: ["runId"],
      },
    },
{
      name: "provider_list",
      description:
        "List configured LLM providers from providers.json. Keys are redacted (shown as \"***\" or null). Use this before provider_set or chat_function_bind.",
      inputSchema: { type: "object", properties: {} },
    },
{
      name: "provider_set",
      description:
        "Set or update a provider's configuration in providers.json. Pass apiKey (or null for local), plus optional defaultBaseUrl, headers, timeoutMs, defaultParams.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          apiKey: { type: "string", nullable: true },
          defaultBaseUrl: { type: "string" },
          headers: { type: "object", additionalProperties: { type: "string" } },
          timeoutMs: { type: "number" },
          defaultParams: {
            type: "object",
            properties: {
              temperature: { type: "number" },
              maxTokens: { type: "number" },
              topP: { type: "number" },
            },
          },
        },
        required: ["name"],
      },
    },
{
      name: "provider_remove",
      description: "Remove a provider from providers.json.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
        },
        required: ["name"],
      },
    },
{
      name: "provider_test",
      description:
        "Test connectivity for a provider by listing its models. Returns the model catalog or an error. Uses the provider's configured baseUrl and apiKey.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
        },
        required: ["name"],
      },
    },
];
