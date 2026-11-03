import { createTool } from "@mastra/core/tools";
import { isBusyRunStage } from "@slopcontrol/types";
import { z } from "zod";
import type { ChatToolDispatch, ChatToolResult } from "./types.js";
import {
  fetchUrlContent,
  webSearch,
  type FetchUrlResult,
  type WebSearchResult,
} from "../tools/web-tools.js";
import { readSkill } from "../orchestrator/skills.js";

/**
 * Curated chat-tool surface over the SlopControl tool dispatch.
 *
 * Three tiers:
 * - FREE: read-only / conversational — the agent may call autonomously.
 * - GATED: mutating lifecycle actions — the wrapper parks the call as a
 *   pending action and returns `pending_confirmation`; it only executes
 *   after the operator confirms in this chat (LLM-classified next message)
 *   or via REST/MCP confirm.
 * - Everything else (delete_project, remove_worktree, resolve_conflicts,
 *   the raw `slopcontrol` passthrough, …) is not exposed to the agent.
 */

export const CHAT_FREE_TOOLS: ReadonlySet<string> = new Set([
  // status / inspection
  "get_health",
  "get_run",
  "get_run_steps",
  "get_phase_status",
  "wait_for_run",
  "get_operator_suggestions",
  "get_development_report",
  "list_runs",
  "list_phases",
  "list_worktrees",
  "get_git_status",
  "list_asks",
  "get_ask",
  "list_agents",
  "get_agent",
  "list_design_loops",
  "design_loop_get",
  "design_loop_versions",
  "design_loop_concepts",
  "design_loop_site_inventory",
  "list_plan_loops",
  "plan_loop_get",
  "list_marketing_loops",
  "marketing_loop_get",
  "plan_loop_versions",
  "list_design_elements",
  "list_cross_project_deps",
  "resolve_dependency",
  "design_element_get",
  "list_extractable_design_elements",
  "npm_registry_status",
  "npm_registry_list",
  "project_build_process_state",
  "project_build_process_audit",
  "search_design_images",
  "preview_change_intent",
  "audit_ui_gates",
  // dry-run only — the wrapper forces dryRun=true
  "reconcile_blueprint",
  // conversational
  "ask",
  "ask_sub_research",
  // internet research (read-only, direct execution)
  "web_search",
  "fetch_url",
  // procedural skills (read-only, direct execution)
  "get_skill",
]);

/** Free tools registered only for global-scope conversations (projectId null). */
export const CHAT_GLOBAL_ONLY_FREE_TOOLS: ReadonlySet<string> = new Set([
  "archive_decision",
]);

export const CHAT_GATED_TOOLS: ReadonlySet<string> = new Set([
  // lifecycle
  "start_change",
  "split_phase",
  "set_phase_dependencies",
  "promote_ask",
  "fork_ask",
  "start_design",
  "submit_review",
  "advance_run",
  "start_development",
  "retry_development",
  "retry_verify",
  "retry_root_verify",
  "retry_draft",
  "rerun_research",
  "discard_run",
  "stop_session",
  "agent",
  "merge_phase",
  "checkout_branch",
  "implement_design",
  "relaunch_design_research",
  // design loops
  "design_loop_start",
  "design_loop_continue",
  "design_loop_import_design",
  "design_loop_acceptance",
  "design_loop_retry",
  "design_loop_accept",
  "design_loop_pin",
  "design_loop_unpin",
  "design_loop_discard",
  "design_loop_abandon",
  "review_design_loop",
  "generate_design_image",
  "vectorize_design_image",
  "import_design_image",
  // plan loops
  "plan_loop_start",
  "plan_loop_continue",
  "plan_loop_acceptance",
  "plan_loop_accept",
  "plan_loop_promote",
  "plan_loop_retry",
  "plan_loop_discard",
  "marketing_loop_start",
  "marketing_loop_continue",
  "marketing_loop_acceptance",
  "marketing_loop_accept",
  "marketing_loop_promote",
  // registry / libraries / build process
  "npm_registry_start",
  "npm_registry_stop",
  "npm_registry_ensure_rc",
  "npm_registry_publish",
  "design_element_publish",
  "design_element_publish_npm",
  "design_element_resync",
  "design_element_extract",
  "design_element_import",
  "design_library_publish",
  "project_workspace_package_publish",
  "cross_project_wire_package",
  "project_library_consume",
  "project_build_process_configure",
  "project_set_coding_tool",
  "project_set_ask_investigate_tool",
  "project_env_sync",
  "project_runs_compact",
  // project admin (non-destructive)
  "open_project",
  "reinit_project",
  "rename_project",
]);

export type ChatToolTier = "free" | "gated" | "excluded";

export function chatToolTier(name: string): ChatToolTier {
  if (CHAT_FREE_TOOLS.has(name) || CHAT_GLOBAL_ONLY_FREE_TOOLS.has(name)) {
    return "free";
  }
  if (CHAT_GATED_TOOLS.has(name)) return "gated";
  return "excluded";
}

/** Free tool names exposed for a conversation scope. */
export function chatFreeToolsForScope(projectId: string | null): string[] {
  const names = [...CHAT_FREE_TOOLS];
  if (projectId === null) {
    for (const name of CHAT_GLOBAL_ONLY_FREE_TOOLS) names.push(name);
  }
  return names;
}

export function listChatToolNames(): {
  free: string[];
  gated: string[];
  globalOnly: string[];
} {
  return {
    free: [...CHAT_FREE_TOOLS].sort(),
    gated: [...CHAT_GATED_TOOLS].sort(),
    globalOnly: [...CHAT_GLOBAL_ONLY_FREE_TOOLS].sort(),
  };
}

/** Strip LLM-emitted string "null"/"undefined"/"None" so optional fields
 * behave as "not provided" instead of a literal id that fails downstream
 * lookups (e.g. agentId: "null" -> 404 "Agent session not found"). */
function normalizeNullishString(value: unknown): unknown {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "" || /^(null|undefined|none|nan)$/i.test(trimmed)) {
      return undefined;
    }
  }
  return value;
}

const optionalString = z.preprocess(
  normalizeNullishString,
  z.string().optional(),
);
const optionalId = z.preprocess(
  normalizeNullishString,
  z.string().min(1).optional(),
);
const optionalProject = optionalId;

/** Structured input schemas so the model fills required ids instead of guessing. */
export const CHAT_TOOL_INPUT_SCHEMA: Record<string, z.ZodType> = {
  get_run: z.object({
    runId: z.string().min(1),
    projectId: optionalProject,
  }),
  wait_for_run: z.object({
    runId: z.string().min(1),
    projectId: optionalProject,
  }),
  get_run_steps: z.object({
    runId: z.string().min(1),
    projectId: optionalProject,
  }),
  get_phase_status: z.object({
    phaseId: z.string().min(1),
    projectId: optionalProject,
  }),
  get_development_report: z.object({
    runId: optionalId,
    phaseId: optionalId,
    projectId: optionalProject,
  }),
  get_ask: z.object({
    askId: optionalId,
    projectId: optionalProject,
  }),
  get_agent: z.object({
    agentId: z.string().min(1),
    projectId: optionalProject,
  }),
  design_loop_get: z.object({
    loopId: optionalId,
    projectId: optionalProject,
  }),
  marketing_loop_get: z.object({
    loopId: optionalId,
    projectId: optionalProject,
    offset: z.number().int().nonnegative().optional(),
    limit: z.number().int().positive().optional(),
  }),
  plan_loop_get: z.object({
    loopId: optionalId,
    projectId: optionalProject,
    /** Char offset into PLAN.md for paging long plans (from a plan_slice hint). */
    offset: z.number().int().nonnegative().optional(),
    /** Max chars of PLAN.md to return (default: server/tool budget). */
    limit: z.number().int().positive().optional(),
  }),
  ask: z.object({
    message: z.string().min(1),
    askId: optionalId,
    title: optionalString,
    newAsk: z.boolean().optional(),
    investigateTool: z.enum(["auto", "mastra", "pi"]).optional(),
    projectId: optionalProject,
  }),
  project_set_ask_investigate_tool: z.object({
    tool: z.enum(["auto", "mastra", "pi"]),
    projectId: optionalProject,
  }),
  agent: z.object({
    message: z.string().min(1),
    agentId: optionalId,
    title: optionalString,
    projectId: optionalProject,
  }),
  ask_sub_research: z.object({
    askId: optionalId,
    topics: z.array(z.string().min(1)).min(1),
    projectId: optionalProject,
  }),
  web_search: z.object({
    query: z.string().min(1),
    numResults: z.number().int().min(1).max(10).default(5),
  }),
  fetch_url: z.object({
    url: z.string().url(),
  }),
  get_skill: z.object({
    name: z.string().min(1),
  }),
  archive_decision: z.object({
    note: z.string().min(1),
  }),
  promote_ask: z.object({
    askId: optionalId,
    description: optionalString,
    dependsOn: z.array(z.string()).optional(),
    projectId: optionalProject,
  }),
  fork_ask: z.object({
    askId: optionalId,
    title: optionalString,
    projectId: optionalProject,
  }),
  design_loop_continue: z
    .object({
      loopId: optionalId,
      message: z.string().min(1),
      projectId: optionalProject,
      baseVersion: z.number().int().positive().optional(),
    })
    .passthrough(),
  design_loop_retry: z
    .object({
      loopId: optionalId,
      version: z.number().int().positive().optional(),
      message: z.string().optional(),
      projectId: optionalProject,
    })
    .passthrough(),
  plan_loop_continue: z
    .object({
      loopId: z.string().min(1),
      message: z.string().min(1),
      projectId: optionalProject,
      baseVersion: z.number().int().positive().optional(),
    })
    .passthrough(),
  marketing_loop_start: z.object({
    brief: z.string().min(1),
    projectId: optionalProject,
  }),
  marketing_loop_continue: z
    .object({
      loopId: optionalId,
      message: z.string().min(1),
      projectId: optionalProject,
      baseVersion: z.number().int().positive().optional(),
    })
    .passthrough(),
  marketing_loop_acceptance: z.object({
    loopId: optionalId,
    acceptedFeatureIds: z.array(z.string().min(1)).optional(),
    projectId: optionalProject,
  }),
  marketing_loop_accept: z.object({
    loopId: optionalId,
    version: z.number().int().positive().optional(),
    acceptedFeatureIds: z.array(z.string().min(1)).optional(),
    acceptAllFeatures: z.boolean().optional(),
    projectId: optionalProject,
  }),
  marketing_loop_promote: z.object({
    loopId: optionalId,
    startResearch: z.boolean().optional(),
    projectId: optionalProject,
  }),
  plan_loop_start: z.object({
    brief: z.string().min(1),
    askId: optionalId,
    investigateTool: z.enum(["auto", "mastra", "pi"]).optional(),
    projectId: optionalProject,
  }),
  plan_loop_acceptance: z.object({
    loopId: optionalId,
    acceptedFeatureIds: z.array(z.string().min(1)).optional(),
    features: z
      .array(
        z.object({
          id: z.string().min(1),
          label: optionalString,
          accepted: z.boolean(),
        }),
      )
      .optional(),
    projectId: optionalProject,
  }),
  plan_loop_accept: z.object({
    loopId: optionalId,
    version: z.number().int().positive().optional(),
    acceptedFeatureIds: z.array(z.string().min(1)).optional(),
    projectId: optionalProject,
  }),
  plan_loop_promote: z.object({
    loopId: optionalId,
    startResearch: z.boolean().optional(),
    dependsOn: z.array(z.string()).optional(),
    projectId: optionalProject,
  }),
  design_loop_start: z.object({
    brief: z.string().min(1),
    askId: optionalId,
    phaseId: optionalId,
    projectId: optionalProject,
  }),
  design_loop_accept: z.object({
    loopId: optionalId,
    version: z.number().int().positive().optional(),
    features: z
      .array(
        z.object({
          id: z.string().min(1),
          label: optionalString,
          accepted: z.boolean(),
        }),
      )
      .optional(),
    acceptedFeatureIds: z.array(z.string().min(1)).optional(),
    projectId: optionalProject,
  }),
  design_loop_acceptance: z.object({
    loopId: optionalId,
    features: z
      .array(
        z.object({
          id: z.string().min(1),
          label: optionalString,
          accepted: z.boolean(),
        }),
      )
      .optional(),
    acceptedFeatureIds: z.array(z.string().min(1)).optional(),
    projectId: optionalProject,
  }),
  design_loop_discard: z.object({
    loopId: optionalId,
    version: z.number().int().positive().optional(),
    reason: optionalString,
    projectId: optionalProject,
  }),
  design_loop_abandon: z.object({
    loopId: optionalId,
    reason: optionalString,
    projectId: optionalProject,
  }),
  implement_design: z.object({
    loopId: optionalId,
    phaseId: optionalId,
    startResearch: z.boolean().optional(),
    dependsOn: z.array(z.string()).optional(),
    projectId: optionalProject,
  }),
  relaunch_design_research: z.object({
    loopId: optionalId,
    phaseId: optionalId,
    dependsOn: z.array(z.string()).optional(),
    projectId: optionalProject,
  }),
  plan_loop_discard: z.object({
    loopId: optionalId,
    version: z.number().int().positive().optional(),
    reason: optionalString,
    projectId: optionalProject,
  }),
  start_change: z.object({
    description: z.string().min(1),
    phaseId: optionalId,
    dependsOn: z.array(z.string()).optional(),
    projectId: optionalProject,
  }),
  split_phase: z.object({
    phaseId: z.string().min(1),
    parts: z
      .array(
        z.object({
          title: optionalString,
          description: z.string().min(1),
        }),
      )
      .min(2),
    projectId: optionalProject,
  }),
  set_phase_dependencies: z.object({
    phaseId: z.string().min(1),
    dependsOn: z.array(z.string().min(1)),
    projectId: optionalProject,
  }),
  start_development: z
    .object({
      runId: z.string().min(1),
      autoDesign: z.boolean().optional(),
      projectId: optionalProject,
    })
    .passthrough(),
  submit_review: z
    .object({
      runId: z.string().min(1),
      decision: z.enum(["approve", "request_changes"]),
      feedback: optionalString,
      projectId: optionalProject,
    })
    .passthrough(),
  advance_run: z
    .object({
      runId: z.string().min(1),
      projectId: optionalProject,
    })
    .passthrough(),
  retry_development: z
    .object({
      runId: z.string().min(1),
      projectId: optionalProject,
    })
    .passthrough(),
  retry_verify: z
    .object({
      runId: z.string().min(1),
      projectId: optionalProject,
    })
    .passthrough(),
  retry_root_verify: z
    .object({
      runId: z.string().min(1),
      projectId: optionalProject,
    })
    .passthrough(),
  retry_draft: z
    .object({
      runId: z.string().min(1),
      projectId: optionalProject,
    })
    .passthrough(),
  rerun_research: z
    .object({
      runId: z.string().min(1),
      projectId: optionalProject,
    })
    .passthrough(),
  discard_run: z
    .object({
      runId: z.string().min(1),
      reason: optionalString,
      projectId: optionalProject,
    })
    .passthrough(),
  stop_session: z.object({
    kind: z.enum(["ask", "agent", "design_loop", "plan_loop", "marketing_loop"]),
    id: z.string().min(1),
    projectId: optionalProject,
  }),
  list_runs: z.object({ projectId: optionalProject }).passthrough(),
  list_phases: z.object({ projectId: optionalProject }).passthrough(),
  design_library_publish: z.object({
    projectId: optionalProject,
    bump: z.enum(["patch", "minor", "major"]).optional(),
    propagate: z.boolean().optional(),
  }),
  project_workspace_package_publish: z.object({
    projectId: optionalProject,
    packagePath: z.string().min(1),
    bump: z.enum(["patch", "minor", "major"]).optional(),
    propagate: z.boolean().optional(),
    consumerProjectIds: z.array(z.string().min(1)).optional(),
  }),
  cross_project_wire_package: z.object({
    publisherProjectId: z.string().min(1),
    packagePath: z.string().min(1),
    consumerProjectIds: z.array(z.string().min(1)).min(1),
    bump: z.enum(["patch", "minor", "major"]).optional(),
    propagate: z.boolean().optional(),
  }),
  project_library_consume: z.object({
    projectId: optionalProject,
    packageName: z.string().min(1),
    version: optionalString,
    allowNew: z.boolean().optional(),
  }),
  npm_registry_publish: z.object({
    packageDir: optionalId,
    projectId: optionalProject,
    packagePath: optionalId,
    tag: optionalString,
  }),
  list_design_elements: z.object({
    projectId: optionalProject,
    includeRegistry: z.boolean().optional(),
  }),
  design_element_get: z.object({
    projectId: optionalProject,
    elementId: z.string().min(1),
    version: z.number().int().positive().optional(),
    origin: optionalString,
  }),
  list_extractable_design_elements: z.object({
    projectId: optionalProject,
    loopId: z.string().min(1),
    version: z.number().int().positive().optional(),
  }),
  design_element_extract: z.object({
    projectId: optionalProject,
    loopId: z.string().min(1),
    elementId: optionalId,
    version: z.number().int().positive().optional(),
    label: optionalString,
    kind: optionalString,
    publish: z.boolean().optional(),
    publishToRegistry: z.boolean().optional(),
  }),
  design_element_import: z.object({
    projectId: optionalProject,
    loopId: z.string().min(1),
    elementId: optionalId,
    version: z.number().int().positive().optional(),
    origin: optionalString,
  }),
  design_element_resync: z.object({
    projectId: optionalProject,
    elementId: z.string().min(1),
    version: z.number().int().positive().optional(),
  }),
  design_element_publish: z.object({
    projectId: optionalProject,
    elementId: z.string().min(1),
    spec: z.string().min(1),
    mockHtml: z.string().min(1),
    label: optionalString,
    kind: optionalString,
    tokensCss: optionalString,
    srcFiles: z.record(z.string(), z.string()).optional(),
    mountHints: z.array(z.string()).optional(),
    publishToRegistry: z.boolean().optional(),
  }),
  design_element_publish_npm: z.object({
    projectId: optionalProject,
    elementId: z.string().min(1),
    version: z.number().int().positive().optional(),
  }),
};

const CHAT_TOOL_DESCRIPTION: Record<string, string> = {
  get_run:
    "Get one run by runId (from list_runs). Requires runId. Returns research_conclusion (never truncated) when in_review — use instead of reading truncated research_output.",
  wait_for_run:
    "Poll a run until it leaves researching/drafting/designing/developing (or times out). Requires runId from list_runs or a just-started lifecycle tool. Use this instead of repeatedly calling get_run. When it returns a settled stage, brief the operator — do not invent progress.",
  get_run_steps:
    "Structured verify steps for one run. Requires runId.",
  get_phase_status:
    "Status and diagnosis for one phase. Requires phaseId. A request_changes revision that changes what the phase delivers updates phase.description to the revised intent contract. PHASE.md remains the execution contract (phase.success_criteria / get_run.phase_doc).",
  list_runs:
    "List runs for the project (id, stage, phase). Call this before get_run.",
  list_phases:
    "List phases for the project (id, status, title).",
  get_operator_suggestions:
    "Operator next-actions: blocked-run diagnosis, handoffFollowUps with ready start_change briefs, and estateNotes (research-surfaced constraints). Prefer this over ask when follow-up work is already in a completed phase handoff.",
  get_development_report:
    "Development report for a run. Prefer list_runs first, then pass runId.",
  get_ask:
    "One ask session. Pass askId, or omit to use this chat's latched ask. Returns latest messages, not the full history dump.",
  get_agent:
    "One agent session. Requires agentId from list_agents. Returns latest messages, not the full history dump.",
  design_loop_get:
    "One design loop. Pass loopId, or omit to use this chat's latched design loop (from design_loop_start/continue). Read-only status — when the operator gives visual feedback, call design_loop_continue (not design_loop_get). Do not poll while a design live turn is active. Use notes; do not paste HTML into the operator reply.",
  list_marketing_loops:
    "List marketing release loops for a project. Use before marketing_loop_get when loopId is unknown.",
  marketing_loop_get:
    "Read a marketing release loop: status, verdict, MARKETING.md, and after promote the schedule (readyPhaseIds, designReady, pendingLanding, nextStep). Start work only for readyPhaseIds. design_loop_continue composes the landing from the published elements and pinned logo seeded into the design loop. Omit loopId to use this chat's latched loop. When docTotalChars is larger than the returned doc, call again with offset. Do not poll while a marketing_loop live turn is active.",
  marketing_loop_start:
    "Start a marketing release loop (MARKETING.md: audience, competitors, claims, landing narrative, tracks). Requires brief — the operator's launch request. Use this instead of plan_loop_start or start_change when the operator wants to take the product to market or the landing loses to competitors. Notification-driven — do not poll marketing_loop_get.",
  marketing_loop_continue:
    "Revise MARKETING.md from operator feedback. Pass loopId or omit the latched loop, plus message. A sections continue must not drop existing claims or tracks. Pass baseVersion when the tip was truncated.",
  marketing_loop_acceptance:
    "Tick marketing acceptance items (audience, competitors, positioning, claims, landing, tracks). Does not accept by itself.",
  marketing_loop_accept:
    "Freeze a judge-clean MARKETING.md. Refuses scaffolds and gap or forbidden claims that lack tracks. On confirm with no ticks, the full checklist is accepted.",
  marketing_loop_promote:
    "After accept: open the landing design loop and create phases in track-dependency order. Returns designLoopId, phaseIds, readyPhaseIds, designReady, and pendingLanding. Research starts only for readyPhaseIds. The design loop is seeded with published landing elements and the pinned logo; design_loop_continue composes the landing from those (the first mock is a placeholder). Landing implementation stays pending until that design is accepted.",
  plan_loop_get:
    "One plan loop. Pass loopId, or omit to use this chat's latched plan loop (from plan_loop_start/continue). Returns nextStep and blockers. Read-only status check — when the operator wants to revise the plan, call plan_loop_continue (not plan_loop_get). Do not poll while a plan_loop live turn is active — wait for live_settled. Long plans may be sliced: a 'plan_slice: chars X..Y of Z' line means more plan remains — call again with offset=Y to fetch the next chunk (optional limit controls chunk size). Always read the whole plan before judging or accepting it.",
  plan_loop_start:
    "Start a multi-turn plan loop (structured PLAN.md). Requires brief — pass the operator's planning words in brief. Optional investigateTool: auto|mastra|pi. Thorough vs quick intent is LLM-classified. You'll be notified via live_settled when the turn completes — do not poll plan_loop_get.",
  plan_loop_continue:
    "Revise a plan loop from operator feedback. Pass loopId (or omit latched) and message — ALWAYS put the operator's actual feedback/decision in message; the call fails when there is no new feedback to revise from (it never regenerates from the stale brief). Pass baseVersion to fork from a specific earlier version (default: tip) — ESSENTIAL when the tip is truncated/regressed: pass the last intact version as a NUMBER parameter (e.g. baseVersion 3), do not just write it in message prose. Notification-driven — do not poll plan_loop_get while running.",
  plan_loop_acceptance:
    "Save acceptance checklist ticks (goal, scope, approach, areas, success, risks) before freezing the plan. Pass loopId (or omit latched) and acceptedFeatureIds or features[]. Does not accept the plan by itself.",
  plan_loop_accept:
    "Freeze the plan loop as accepted (requires a complete PLAN.md). Pass loopId (or omit latched). On operator confirm with no ticks, all checklist features are auto-ticked. Then call plan_loop_promote — not start_development directly.",
  plan_loop_promote:
    "Bind accepted plan to a new phase and start research (returns runId). Pass loopId (or omit latched). Fails (409) when the plan's open questions need an operator decision — answer each via plan_loop_continue with the decision in message, re-accept, then promote again. After research reaches in_review, use advance_run with that runId — plan_loop_promote does not start development.",
  design_loop_continue:
    "Revise the design-loop mock from operator visual feedback (new version). NOT for reviews — when the operator asks to review/audit/check the mock, use design_loop_get and analyze it yourself (a review message here is classified scope=review and returns the mock unchanged). Pass baseVersion to fork from a specific earlier version (default: tip) — ESSENTIAL when the tip is regressed/truncated: pass the last intact version, e.g. baseVersion 2. Pass loopId, or omit to use this chat's latched design loop. Global chat: always pass projectId, and pass loopId when more than one loop is open (list_design_loops first). Notification-driven when a live turn is active — do not poll design_loop_get.",
  design_loop_retry:
    "Regenerate the current design-loop version in place after a timeout/scaffold failure (no version bump). Pass loopId, or omit to use this chat's latched design loop. Global chat: always pass projectId, and pass loopId when more than one loop is open (list_design_loops first).",
  design_loop_start:
    "Start a look-and-feel design loop (mock HTML exploration). Requires brief — pass the operator's words in brief. In global chat always pass projectId. When several loops exist on a project, pass loopId on accept/discard/continue/get. Notification-driven when live turn active. If the project already has a finalized (implemented/accepted) design loop for the same surface, prefer design_loop_continue on that loop instead of starting a fresh one.",
  design_loop_accept:
    "Freeze the chosen design loop as accepted (requires ≥1 ticked feature — pass acceptedFeatureIds or features, e.g. palette/logo/applied_shell). Pass loopId, or omit to use this chat's latched design loop. Global chat: always pass projectId, and pass loopId when more than one loop is open (list_design_loops first). Updates the latch to accepted for the implement_design handoff — only design_loop_abandon clears it.",
  design_loop_acceptance:
    "Save accept-time feature checklist ticks (does not freeze the loop). Pass features[] with {id,label,accepted} or acceptedFeatureIds[]. Use before design_loop_accept, or pass the ticks directly to design_loop_accept.",
  design_loop_discard:
    "Soft-discard a bad mock VERSION (marks invalid; rewinds tip if it was latest). Pass version (e.g. 7), or omit to discard this chat's latched loop's currentVersion. Does NOT delete an entire loop — when the operator says the whole design is wrong, call design_loop_abandon instead. Global chat: always pass projectId.",
  design_loop_abandon:
    "Cancel a WHOLE design loop when the operator says the design is completely wrong. Pass loopId, or omit to use this chat's latched design loop; global chat must pass projectId. Clears this chat's design latch. Do NOT use design_loop_discard to cancel a loop — that only marks one VERSION invalid.",
  implement_design:
    "Bind the accepted design loop to a phase (writes UI-SPEC, tokens.css, design/mock.html, DESIGN_COMPLETE; starts research). Call this AFTER design_loop_accept. Pass loopId, or omit to use this chat's latched (just-accepted) loop; global chat must pass projectId. If the accept result surfaced an `evolve` directive: when it says COMPOSE <sub> inside <pinned>, mount <sub> inside the pinned shell (extract <sub> first only if it is not already in a library); when it says EVOLVE, run design_element_extract + design_library_publish (and pnpm add the new version in the consumer) BEFORE implement_design — do not implement the stale pinned version.",
  relaunch_design_research:
    "Recovery only after implement_design has already bound this loop. Errors when the loop is only accepted — call implement_design first. Then creates a new phase, rebinds mock + pack + UI-SPEC, and starts research. Pass loopId (or omit when this chat latched the loop); phaseId resolves the loop when loopId is omitted.",
  start_change:
    "Start research for a new phase. Requires description — pass the operator's full task definition (title, goal, affected areas, success criteria). Do not call with only projectId. Optional dependsOn for phase ordering. To start research on an existing draft phase (e.g. the sub-phases split_phase just created), pass phaseId — do NOT create a duplicate new phase.",
  split_phase:
    "Split one over-broad phase into N narrower phases. Requires phaseId and parts (at least 2 { title?, description }). Marks the original phase superseded and creates N fresh draft phases chained by dependsOn. The new sub-phases are empty drafts — start each one with start_change(phaseId=<sub-phase id>) (first the one with no dependencies), not a fresh start_change. Use when a plan was promoted too broadly and request_changes cannot trim the scope.",
  set_phase_dependencies:
    "Re-point a phase's dependsOn list (phase bookkeeping). Use to repair a broken dependency chain — e.g. after a duplicate phase, re-point the stale sub-phase's dependents to the canonical phase. Requires phaseId and the full new dependsOn array (may be empty).",
  ask: "Investigate the project (read source, explain why something is broken). Pass the operator's words through in message — do not replace a page/route/product-gap question with a source-claim checklist. Optional investigateTool: mastra (faster) | pi (thorough) | auto. Thorough vs quick intent in the operator message is classified by the LLM, never keyword-matched; with no expressed intent the fast mastra path runs. Prefer this over gated agent for read-only traces. Requires message. You may pass askId or newAsk; the chat service will choose continue vs a new ask so this never resumes some other open ask on the project.",
  project_set_ask_investigate_tool:
    "Set the project's default Ask walker: auto, mastra (fast), or pi (thorough). Requires tool. Bind the judge model with chat_function_bind function=judge.",
  agent:
    "Start a mutating coding-agent session. Do not use this to read source or explain a bug — use ask. Requires message.",
  start_development:
    "Start coding in a worktree. Requires runId. Confirming this (or advance_run) keeps walking the run until coding/design is actually running — including accepting in_review first. Stay in this chat; do not send the operator to the dashboard. Use submit_review request_changes to send the plan back.",
  advance_run:
    "Preferred proceed tool. Requires runId. Confirming it walks the current gate until work is running: in_review → approve review → start_development (or start_design if required). Use this when the operator says go ahead / accept / start development / continue. Never auto-merges. Stay in this chat.",
  submit_review:
    "Approve or request changes on an in_review research/draft. Requires runId and decision (approve | request_changes). For request_changes, feedback is optional — omit it or pass the operator's words (e.g. 'fix automated checks'); SlopControl composes revision brief from get_run phase_validation_issues and diagnosis. Never use retry_draft at in_review. Confirming approve keeps advancing until work runs (same as advance_run).",
  retry_development:
    "Re-run development after a failed, blocked, or interrupted run. Requires runId. Permitted from interrupted/blocked/failed — it re-runs the develop loop, and on green checks merges the phase worktree and stamps the phase complete. It is the only recovery verb that can complete an interrupted phase; interrupted itself is never coerced to complete.",
  retry_draft:
    "Re-run PHASE.md draft when stage is failed or interrupted and RESEARCH.md is solid. Requires runId. NOT for in_review — use submit_review(request_changes) to fix PHASE.md validation or content, then approve.",
  rerun_research:
    "Re-run research for a failed planning run (greenfield — always runs the research agent, bypassing the solid-RESEARCH skip). Requires runId.",
  discard_run:
    "Tombstone a phase that should not ship. Supersedes the phase, interrupts the run, and returns a design loop that had not finished development to accepted. Refuses a phase that already completed. Requires runId.",
  promote_ask:
    "Promote an ask into a phase. Pass askId, or omit to promote this chat's latched ask.",
  design_library_publish:
    "Publish a component-library PROJECT ROOT (componentLibrary:true): build → bump → publish → propagate to consumers. Requires projectId.",
  project_workspace_package_publish:
    "Publish a NESTED package inside an app project (e.g. packages/service-token). install → build → bump → npm publish → wire consumers. Pass projectId + packagePath. NOT for a componentLibrary root (use design_library_publish there).",
  cross_project_wire_package:
    "Master-chat cross-project wire: publish nested package from publisherProjectId/packagePath and pnpm-add on consumerProjectIds. Preferred one-shot after list_cross_project_deps.",
  project_library_consume:
    "Install/update a registry package on one consumer via its toolchain (pnpm add). Pass allowNew:true for first-time deps. Run npm_registry_ensure_rc first when scopes are missing.",
  npm_registry_publish:
    "Raw npm publish only (no build). Pass packageDir OR projectId+packagePath. Prefer project_workspace_package_publish for nested packages.",
  list_design_elements:
    "List shared design elements in the project library (.slopcontrol/elements) and the global registry (~/.slopcontrol/shared-elements). Use before design_element_import.",
  design_element_get:
    "Resolve and fetch a shared design element (meta, SPEC, mock snippet, hasCode). Pass elementId; optional version and origin (registry | project:<registered-name> | omit for resolve order).",
  list_extractable_design_elements:
    "List extractable shared-element candidates from a design-loop mock (data-element markers + known chrome: menubar, theme-toggle, user-pill, …). Use returned id/label with design_element_extract. Pass loopId explicitly — do NOT rely on this chat's design-loop latch. When the operator names a specific version (e.g. 'extract v9'), pass that version.",
  design_element_extract:
    "Extract a shared element from a design-loop mock and publish to the project library. Prefer list_extractable_design_elements first, then pass the listed elementId (and optional label). Without elementId, defaults to theme-toggle when present. Optional publishToRegistry. Pass loopId explicitly — do NOT rely on this chat's design-loop latch (it may point at a different project's loop). Works on any loop status (open/accepted/implemented) — no need to re-accept first. When the operator names a specific version (e.g. 'extract v9' / 'from the accepted v9'), pass that version — do NOT default to the current tip. Extracting an EXISTING elementId bumps it to the next version (evolve) — use this when a design_loop_accept result surfaces an `evolve` directive for a pinned element. Before extracting/evolving, read the consumer's actual composition and the project's own library (list_design_elements, list_extractable_design_elements, ask) — if a project-owned component already provides the capability, compose that component instead of extracting/evolving the pinned element.",
  design_element_import:
    "Import a resolved shared element into a design loop (pins META.elements + selection). Mock continues must embed it once. Pass loopId explicitly. origin e.g. project:<registered-name> or registry.",
  design_element_publish:
    "Publish a design element into the project library (A/C). Set publishToRegistry=true to also write the global registry (B). Provide elementId + spec + mockHtml; optional srcFiles for TS/JS.",
  design_element_publish_npm:
    "Scaffold @<scope>/<elementId> from a design element's src/ and publish it to the private npm registry. Prefer after design_element_extract/publish.",
  design_element_resync:
    "Re-sync an element's on-disk src/ (project library, latest or given version) into the project's element-library package — regenerates the components barrel WITHOUT re-publishing the element or needing its content. Use to repair generated files (e.g. a broken barrel) after a SlopControl generator fix. Requires elementId. When the result reports changedFiles, republish the library package with project_workspace_package_publish to propagate.",
  stop_session:
    "Interrupt a live ask/agent/design_loop/plan_loop/marketing_loop turn. Requires kind and id.",
  web_search:
    "Search the public web (Ollama Cloud when OLLAMA_API_KEY is set, else Exa when EXA_API_KEY is set). Use for current vendor docs, model catalogs, API differences. Prefer repo tools first; cite returned URLs.",
  fetch_url:
    "Fetch a public https:// URL and return truncated text (HTML stripped). Use for vendor docs, GitHub raw, API references. No Authorization headers; blocked for localhost/private IPs.",
  get_skill:
    "Fetch the full procedure for a named skill (from the Skills index in your instructions). Pass the skill name (e.g. extract-design-element). Returns the complete When-to-use / Procedure / Pitfalls / Verification body.",
  archive_decision:
    "Record a durable design decision / architectural note from this global chat into the global knowledge store (survives the finite chat history). Use when the operator settles a design choice, model binding, or cross-project convention worth keeping.",
};

function toolInputSchema(name: string): z.ZodType {
  return (
    CHAT_TOOL_INPUT_SCHEMA[name] ??
    z.object({ projectId: optionalProject }).passthrough()
  );
}

function toolDescription(name: string, gated: boolean): string {
  const extra = CHAT_TOOL_DESCRIPTION[name];
  const gate = gated
    ? " Mutating — requires operator confirmation before it executes."
    : " Read-only.";
  return extra ? `${extra}${gate}` : `SlopControl ${name}.${gate}`;
}

function previewArgs(args: Record<string, unknown>): string {
  const json = JSON.stringify(args);
  return json.length <= 400 ? json : `${json.slice(0, 400)}…`;
}

/**
 * Hard cap on tool-result text fed back into the agent loop. Lifecycle
 * payloads (development reports, run lists with stage timings) can run to
 * tens of KB each; untruncated they accumulate across steps and blow the
 * model's context — and they persist into the Memory thread, poisoning
 * every later turn of the conversation.
 */
export const CHAT_TOOL_RESULT_MAX_CHARS = 4_000;
/** Ask judge replies are long; a 4k clip made chat loop "continue the unclipped results". */
export const CHAT_ASK_TOOL_RESULT_MAX_CHARS = 16_000;
/**
 * plan_loop_get returns PLAN.md — the artifact the operator asks the agent to
 * review before accept. The generic 4k cap front-clipped it mid-Approach;
 * give it a real budget plus offset/limit paging for anything longer.
 */
export const CHAT_PLAN_TOOL_RESULT_MAX_CHARS = 12_000;

function clipChatToolText(
  text: string,
  max: number = CHAT_TOOL_RESULT_MAX_CHARS,
): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…(truncated ${text.length - max} chars — narrow the query or ask for a specific item)`;
}

/**
 * Ask/agent MCP payloads put the operator-facing `reply` after a session dump.
 * Truncating the raw JSON from the front drops the answer. Prefer `reply`.
 */
export function extractDispatchedReply(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  const envelope = splitMcpEnvelope(trimmed);
  if (envelope?.body) return envelope.body;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (typeof parsed.reply === "string" && parsed.reply.trim()) {
      return parsed.reply.trim();
    }
    if (typeof parsed.notes === "string" && parsed.notes.trim()) {
      return parsed.notes.trim();
    }
  } catch {
    /* not JSON */
  }
  return raw;
}

function splitMcpEnvelope(
  raw: string,
): { header: string; body: string } | null {
  const dashed = raw.indexOf("\n---\n");
  if (dashed < 0) return null;
  const header = raw.slice(0, dashed);
  if (!/^(askId|agentId|loopId):/m.test(header)) return null;
  return { header, body: raw.slice(dashed + 5).trim() };
}

function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…(clipped)`;
}

function messageText(row: unknown): string {
  if (!row || typeof row !== "object") return "";
  const m = row as { role?: unknown; content?: unknown };
  const role = typeof m.role === "string" ? m.role : "unknown";
  const content =
    typeof m.content === "string"
      ? m.content
      : m.content != null
        ? JSON.stringify(m.content)
        : "";
  const clipped = clipText(content.trim(), 1_500);
  if (!clipped) return "";
  return `${role}:\n${clipped}`;
}

function compactSession(
  session: Record<string, unknown>,
  kind: string,
): string {
  const id = typeof session.id === "string" ? session.id : "";
  const status = typeof session.status === "string" ? session.status : "";
  const title = typeof session.title === "string" ? session.title : "";
  const messages = Array.isArray(session.messages) ? session.messages : [];
  const latest = messages.slice(-2).map(messageText).filter(Boolean);
  return [
    `${kind} ${id}`.trim(),
    status ? `status: ${status}` : null,
    title ? `title: ${title}` : null,
    messages.length ? `messageCount: ${messages.length}` : null,
    latest.length ? `latest:\n${latest.join("\n\n")}` : "(no messages)",
  ]
    .filter(Boolean)
    .join("\n");
}

function compactHandoff(report: Record<string, unknown>): string {
  const lines: string[] = [];
  for (const key of ["outcome", "phaseId", "runId"] as const) {
    if (typeof report[key] === "string") lines.push(`${key}: ${report[key]}`);
  }
  if (typeof report.summary === "string" && report.summary.trim()) {
    lines.push("", report.summary.trim());
  }
  const reqs = Array.isArray(report.operatorRequirements)
    ? report.operatorRequirements.filter((x): x is string => typeof x === "string")
    : [];
  if (reqs.length) {
    lines.push("", "Operator requirements:");
    for (const r of reqs.slice(0, 12)) lines.push(`- ${r}`);
  }
  const next = Array.isArray(report.nextSteps)
    ? report.nextSteps.filter((x): x is string => typeof x === "string")
    : [];
  if (next.length) {
    lines.push("", "Next steps:");
    for (const r of next.slice(0, 12)) lines.push(`- ${r}`);
  }
  const merge =
    report.merge && typeof report.merge === "object" && !Array.isArray(report.merge)
      ? (report.merge as Record<string, unknown>)
      : null;
  if (merge) {
    lines.push("", "Merge:");
    if (typeof merge.autoMerged === "boolean") {
      lines.push(`- autoMerged: ${merge.autoMerged}`);
    }
    if (typeof merge.worktreePresent === "boolean") {
      lines.push(`- worktreePresent: ${merge.worktreePresent}`);
    }
    if (typeof merge.branch === "string" && merge.branch.trim()) {
      lines.push(`- branch: ${merge.branch}`);
    }
  }
  if (typeof report.checksSummary === "string" && report.checksSummary.trim()) {
    lines.push("", clipText(report.checksSummary.trim(), 800));
  }
  return lines.join("\n").trim();
}

function compactList(items: unknown, label: string): string | null {
  if (!Array.isArray(items)) return null;
  const rows = items.slice(0, 40).map((item) => {
    if (!item || typeof item !== "object") return String(item);
    const o = item as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id : "";
    const status = typeof o.status === "string" ? o.status : "";
    const title =
      typeof o.title === "string"
        ? o.title
        : typeof o.name === "string"
          ? o.name
          : "";
    const extra =
      typeof o.stage === "string"
        ? o.stage
        : typeof o.messageCount === "number"
          ? `${o.messageCount} msgs`
          : "";
    return `- ${id} ${status} ${title} ${extra}`.replace(/\s+/g, " ").trim();
  });
  return `${label} (${items.length}):\n${rows.join("\n")}`;
}

/**
 * Drop session dumps / HTML / nested reports so a 4k clip cannot hide the
 * operator-facing answer (same class of bug as agent `{ reply }` last).
 */
export function compactChatToolPayload(raw: string, toolName?: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  const max =
    toolName === "ask"
      ? CHAT_ASK_TOOL_RESULT_MAX_CHARS
      : toolName === "plan_loop_get" || toolName === "marketing_loop_get"
        ? CHAT_PLAN_TOOL_RESULT_MAX_CHARS
        : CHAT_TOOL_RESULT_MAX_CHARS;

  const envelope = splitMcpEnvelope(trimmed);
  if (envelope) {
    const header = envelope.header.trim();
    const body = envelope.body;
    if (!body) return header;
    const notesHit = /^notes:\s*(.+)$/m.exec(header);
    const notesLen = notesHit?.[1]?.length ?? 0;
    // plan_loop_get: never squeeze the plan body for long notes — the plan is
    // the payload the operator asked the agent to review.
    const bodyBudget =
      toolName === "plan_loop_get" || toolName === "marketing_loop_get"
        ? max - header.length - 16
        : notesLen >= 200
          ? Math.min(1_200, max)
          : max - header.length - 16;
    return `${header}\n---\n${clipText(body, Math.max(400, bodyBudget))}`;
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (toolName === "get_run" && parsed && typeof parsed === "object") {
      const runShaped = shapeGetRunForChat(parsed as Record<string, unknown>);
      if (runShaped) return runShaped;
    }
    if (toolName === "get_operator_suggestions" && parsed && typeof parsed === "object") {
      const sugShaped = shapeOperatorSuggestionsForChat(
        parsed as Record<string, unknown>,
      );
      if (sugShaped) return sugShaped;
    }
    const shaped = shapeJsonForChat(parsed);
    if (shaped) return shaped;
  } catch {
    /* not JSON */
  }

  return extractDispatchedReply(raw);
}

function shapeOperatorSuggestionsForChat(obj: Record<string, unknown>): string | null {
  const parts: string[] = [];
  if (typeof obj.message === "string" && obj.message.trim()) {
    parts.push(obj.message.trim());
  }
  const followUps = obj.handoffFollowUps;
  if (Array.isArray(followUps) && followUps.length > 0) {
    parts.push("Handoff follow-ups (prefer start_change over new ask):");
    for (const item of followUps.slice(0, 5)) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const step = typeof row.nextStep === "string" ? row.nextStep : "";
      const brief =
        typeof row.startChangeBrief === "string" ? row.startChangeBrief : "";
      if (step) parts.push(`- ${step}`);
      if (brief) parts.push(clipText(brief, 800));
    }
  }
  const estate = obj.estateNotes;
  if (Array.isArray(estate) && estate.length > 0) {
    parts.push("Estate constraints:");
    for (const note of estate) {
      if (typeof note === "string" && note.trim()) parts.push(`- ${note.trim()}`);
    }
  }
  const sug = obj.suggestions;
  if (sug && typeof sug === "object" && !Array.isArray(sug)) {
    const s = sug as Record<string, unknown>;
    if (typeof s.title === "string") parts.push(`Diagnosis: ${s.title}`);
    if (Array.isArray(s.actions)) {
      for (const a of s.actions.slice(0, 6)) {
        if (typeof a === "string") parts.push(`- ${a}`);
      }
    }
  }
  return parts.length > 0 ? parts.join("\n") : null;
}

function shapeGetRunForChat(obj: Record<string, unknown>): string | null {
  const researchConclusion =
    typeof obj.research_conclusion === "string" && obj.research_conclusion.trim()
      ? obj.research_conclusion.trim()
      : "";
  if (!researchConclusion) return null;
  const runId = typeof obj.id === "string" ? obj.id : "";
  const stage = typeof obj.stage === "string" ? obj.stage : "";
  const phaseId =
    typeof obj.phase_id === "string" ? obj.phase_id : "";
  const lines = [
    runId ? `run ${runId}${stage ? ` stage=${stage}` : ""}` : null,
    phaseId ? `phase ${phaseId}` : null,
    `Research conclusion: ${researchConclusion}`,
  ].filter(Boolean);
  const researchLen =
    typeof obj.research_output === "string" ? obj.research_output.length : 0;
  if (researchLen > 4_000) {
    lines.push(
      `(Full RESEARCH.md is ${researchLen} chars — conclusion above is authoritative; get_phase_status for phase doc.)`,
    );
  }
  return lines.join("\n");
}

function shapeJsonForChat(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== "object") return null;
  const obj = parsed as Record<string, unknown>;

  // Lifecycle responses carry {run|runId, stage}. The session shaping below
  // (ask/agent/…) would drop that envelope, so keep it extractable for the
  // chat service's await/follow-up machinery — the trailing JSON is read by
  // extractBusyRunFromLifecycleResult, so nothing before it may contain "{".
  const runObj =
    obj.run && typeof obj.run === "object" && !Array.isArray(obj.run)
      ? (obj.run as Record<string, unknown>)
      : null;
  const runId =
    (typeof runObj?.id === "string" && runObj.id) ||
    (typeof obj.runId === "string" && obj.runId) ||
    "";
  const runStage =
    (typeof runObj?.stage === "string" && runObj.stage) ||
    (typeof obj.stage === "string" && obj.stage) ||
    "";
  if (runId && runStage && isBusyRunStage(runStage)) {
    const askId =
      obj.ask && typeof obj.ask === "object"
        ? String((obj.ask as { id?: unknown }).id ?? "")
        : "";
    const phaseId =
      obj.phase && typeof obj.phase === "object"
        ? String((obj.phase as { id?: unknown }).id ?? "")
        : "";
    const refs = [
      askId ? `ask ${askId}` : null,
      phaseId ? `phase ${phaseId}` : null,
    ]
      .filter(Boolean)
      .join(" ");
    return `${refs ? `${refs} — ` : ""}run ${runId} is ${runStage}\n${JSON.stringify({ run: { id: runId, stage: runStage }, stage: runStage })}`;
  }

  if (typeof obj.reply === "string" && obj.reply.trim()) {
    const id =
      (typeof obj.askId === "string" && obj.askId) ||
      (typeof obj.agentId === "string" && obj.agentId) ||
      (typeof obj.loopId === "string" && obj.loopId) ||
      "";
    return id ? `${id}\n\n${obj.reply.trim()}` : obj.reply.trim();
  }

  if (obj.ask && typeof obj.ask === "object" && !Array.isArray(obj.ask)) {
    return compactSession(obj.ask as Record<string, unknown>, "ask");
  }
  if (obj.agent && typeof obj.agent === "object" && !Array.isArray(obj.agent)) {
    return compactSession(obj.agent as Record<string, unknown>, "agent");
  }
  if (Array.isArray(obj.messages) && typeof obj.id === "string") {
    return compactSession(obj, "session");
  }

  if (obj.report && typeof obj.report === "object" && !Array.isArray(obj.report)) {
    const handoff = compactHandoff(obj.report as Record<string, unknown>);
    if (handoff) {
      const msg =
        typeof obj.message === "string" && obj.message.trim()
          ? obj.message.trim()
          : "";
      return [msg, handoff].filter(Boolean).join("\n\n");
    }
  }
  if (typeof obj.message === "string" && obj.report === null) {
    return obj.message;
  }

  if (
    typeof obj.message === "string" &&
    typeof obj.runId === "string" &&
    typeof obj.settled === "boolean"
  ) {
    return obj.message;
  }

  if (typeof obj.notes === "string" && obj.notes.trim()) {
    const loopId =
      typeof obj.loopId === "string"
        ? obj.loopId
        : obj.loop && typeof obj.loop === "object"
          ? String((obj.loop as { id?: string }).id ?? "")
          : "";
    const plan =
      typeof obj.plan === "string" && obj.plan.trim() ? obj.plan.trim() : "";
    return [
      loopId ? `loopId: ${loopId}` : null,
      obj.notes.trim(),
      plan ? `---\n${clipText(plan, 2_500)}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  }

  for (const [key, label] of [
    ["asks", "asks"],
    ["agents", "agents"],
    ["loops", "loops"],
    ["phases", "phases"],
    ["runs", "runs"],
  ] as const) {
    const listed = compactList(obj[key], label);
    if (listed) return listed;
  }

  return null;
}

function startChangeDescriptionMissing(raw: string): boolean {
  return (
    /fieldErrors.*description/i.test(raw) ||
    /description is required/i.test(raw) ||
    /expected string, received undefined/i.test(raw)
  );
}

/** Plain operator text for common MCP/HTTP validation failures. */
export function humanizeChatToolError(raw: string, toolName?: string): string {
  const trimmed = raw.trim();
  if (toolName === "start_change" && startChangeDescriptionMissing(trimmed)) {
    const detail = trimmed.length <= 200 ? trimmed : `${trimmed.slice(0, 200)}…`;
    return (
      "start_change failed: no task description was sent. The chat should include your full brief, or the agent must pass it in description." +
      (detail ? `\n(${detail})` : "")
    );
  }
  if (
    toolName === "retry_draft" &&
    /retry_draft_not_allowed/i.test(trimmed) &&
    /"stage"\s*:\s*"in_review"/i.test(trimmed)
  ) {
    return (
      "retry_draft cannot run while the phase is in_review. " +
      "Use submit_review(request_changes) with feedback to fix PHASE.md (e.g. ## Automated Checks), then submit_review(approve) or advance_run."
    );
  }
  return trimmed;
}

/** Tool result text the chat operator model actually sees. */
export function formatChatDispatchResult(
  result: ChatToolResult,
  toolName?: string,
): string {
  const raw = result.content.map((c) => c.text).join("\n");
  const body = compactChatToolPayload(raw, toolName);
  const errorBody = result.isError ? humanizeChatToolError(body, toolName) : body;
  const prefixed = result.isError ? `ERROR:\n${errorBody}` : errorBody;
  const max =
    toolName === "ask"
      ? CHAT_ASK_TOOL_RESULT_MAX_CHARS
      : toolName === "plan_loop_get" || toolName === "marketing_loop_get"
        ? CHAT_PLAN_TOOL_RESULT_MAX_CHARS
        : CHAT_TOOL_RESULT_MAX_CHARS;
  return clipChatToolText(prefixed, max);
}

function formatWebSearchResult(result: WebSearchResult): string {
  if (!result.ok) {
    return `ERROR: web_search failed: ${result.error ?? "unknown error"}`;
  }
  const hits = (result.results ?? [])
    .map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`)
    .join("\n");
  return hits || "No results.";
}

function formatFetchUrlResult(result: FetchUrlResult): string {
  if (!result.ok) {
    return `ERROR: fetch_url failed: ${result.error ?? "unknown error"}`;
  }
  return result.text ?? "(empty response)";
}

/**
 * Build the Mastra tool set for one conversation. Project-scope
 * conversations get projectId pinned (agent cannot cross projects);
 * global-scope conversations pass projectId through explicitly.
 */
export function buildChatTools(opts: {
  dispatch: ChatToolDispatch;
  conversationId: string;
  /** Pinned project for project-scope chats; null for global scope. */
  projectId: string | null;
  requestConfirmation: (tool: string, args: Record<string, unknown>) => {
    token: string;
  };
  /**
   * Raw-result tap for free tools (they self-execute inside the agent loop,
   * so the service never post-processes them). Used to back wait_for_run's
   * "I'll let you know" with a real follow-up watcher.
   */
  onFreeToolResult?: (
    name: string,
    args: Record<string, unknown>,
    rawText: string,
    isError: boolean,
  ) => void;
  /** Persist a durable global-chat decision (archive_decision tool). */
  appendGlobalKnowledge?: (items: string[]) => Promise<void>;
  /** Directory of operator-authored procedural skills (get_skill tool). */
  skillsDir?: string;
}) {
  const { dispatch, projectId } = opts;
  const tools: Record<string, ReturnType<typeof createTool>> = {};

  const withPinnedProject = (args: Record<string, unknown>) =>
    projectId ? { ...args, projectId } : args;

  for (const name of chatFreeToolsForScope(projectId)) {
    tools[name] = createTool({
      id: name,
      description: toolDescription(name, false),
      inputSchema: toolInputSchema(name),
      execute: async (input) => {
        const args = withPinnedProject(
          (input ?? {}) as Record<string, unknown>,
        );
        // Internet research tools execute directly (not via MCP dispatch).
        if (name === "web_search") {
          const result = await webSearch(String(args.query ?? ""), {
            numResults: Number(args.numResults ?? 5),
          });
          return clipChatToolText(formatWebSearchResult(result));
        }
        if (name === "fetch_url") {
          const result = await fetchUrlContent(String(args.url ?? ""));
          return clipChatToolText(formatFetchUrlResult(result));
        }
        if (name === "get_skill") {
          const skillName = String(args.name ?? "").trim();
          if (!skillName) return "ERROR: get_skill requires a skill name";
          if (!opts.skillsDir) {
            return "ERROR: no skills directory configured";
          }
          const body = readSkill(opts.skillsDir, skillName);
          if (!body) {
            return `ERROR: skill "${skillName}" not found. Available skills are listed in the Skills index in your instructions.`;
          }
          return body;
        }
        if (name === "archive_decision") {
          const note = String(args.note ?? "").trim();
          if (!note) return "ERROR: archive_decision requires note";
          if (projectId !== null) {
            return "ERROR: archive_decision is only available in global chat";
          }
          if (!opts.appendGlobalKnowledge) {
            return "ERROR: archive_decision is unavailable (global knowledge store not configured)";
          }
          try {
            await opts.appendGlobalKnowledge([note]);
            return "Recorded decision in global knowledge.";
          } catch (error) {
            return `ERROR: archive_decision failed: ${error instanceof Error ? error.message : String(error)}`;
          }
        }
        // reconcile_blueprint is only free as a dry-run preview.
        if (name === "reconcile_blueprint") args.dryRun = true;
        const result = await dispatch(name, args);
        const rawText = result.content.map((c) => c.text).join("\n");
        try {
          opts.onFreeToolResult?.(name, args, rawText, Boolean(result.isError));
        } catch {
          /* observer must not break the tool */
        }
        return formatChatDispatchResult(result, name);
      },
    });
  }

  for (const name of CHAT_GATED_TOOLS) {
    tools[name] = createTool({
      id: name,
      description: toolDescription(name, true),
      inputSchema: toolInputSchema(name),
      execute: async (input) => {
        const args = withPinnedProject(
          (input ?? {}) as Record<string, unknown>,
        );
        const { token } = opts.requestConfirmation(name, args);
        return {
          status: "pending_confirmation",
          token,
          tool: name,
          argsPreview: previewArgs(args),
          message:
            "This action is parked until the operator confirms it in this chat. " +
            "Tell them what will happen and wait for their next message. " +
            "Do not send them to a dashboard, REST, or MCP confirm.",
        };
      },
    });
  }

  return tools;
}
