/** MCP tool schemas: plan. */
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export const MCP_TOOLS_PLAN: Tool[] = [
{
      name: "plan_loop_start",
      description:
        "Start a chat-driven plan loop: generates structured PLAN.md (no product edits). Returns loopId + plan + conceptualModel. Iterate with plan_loop_continue, tick acceptance, plan_loop_accept, then plan_loop_promote → research.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          brief: { type: "string" },
          askId: {
            type: "string",
            description: "Optional related ask session id",
          },
          scope: {
            type: "object",
            description:
              "Optional { kind: feature|bugfix|refactor|integration|spike, focus: string, preserve?: string[] }",
          },
        },
          waitMs: {
            type: "number",
            description:
              "Max ms to block before returning a resumable {status:'running', turnId} envelope (default 20000, max 45000). Poll with wait_for_live_turn.",
          },
        required: ["projectId", "brief"],
      },
    },
{
      name: "plan_loop_continue",
      description:
        "Revise a plan-loop PLAN.md from operator feedback (new version). Reopens accepted/promoted loops. message optional when plan loop CHAT.json has user feedback since the current version — server auto-composes; the call 400s when there is no new feedback to revise from (it never regenerates from the stale brief). Use this (not plan_loop_get) when the operator wants the plan updated. Pass baseVersion to fork from a specific earlier version (default: tip) — essential when the tip is truncated/regressed: pass the last intact version.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          message: {
            type: "string",
            description:
              "Operator revision feedback. Omit to synthesize from plan loop CHAT.json.",
          },
          baseVersion: {
            type: "number",
            description:
              "Version to revise from (default: tip / currentVersion). Pass the last intact version when the tip is truncated or regressed.",
          },
        },
          waitMs: {
            type: "number",
            description:
              "Max ms to block before returning a resumable {status:'running', turnId} envelope (default 20000, max 45000). Poll with wait_for_live_turn.",
          },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "list_marketing_loops",
      description: "List marketing release loops for a project.",
      inputSchema: {
        type: "object",
        properties: { projectId: { type: "string" } },
        required: ["projectId"],
      },
    },
{
      name: "marketing_loop_start",
      description:
        "Start a marketing release loop (MARKETING.md). Use for a launch or a landing that loses to competitors — not plan_loop_start. Requires brief.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          brief: { type: "string" },
        },
          waitMs: {
            type: "number",
            description:
              "Max ms to block before returning a resumable {status:'running', turnId} envelope (default 20000, max 45000). Poll with wait_for_live_turn.",
          },
        required: ["projectId", "brief"],
      },
    },
{
      name: "marketing_loop_continue",
      description:
        "Revise MARKETING.md. Pass message. Optional baseVersion when the tip was truncated.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          message: { type: "string" },
          baseVersion: { type: "number" },
        },
          waitMs: {
            type: "number",
            description:
              "Max ms to block before returning a resumable {status:'running', turnId} envelope (default 20000, max 45000). Poll with wait_for_live_turn.",
          },
        required: ["projectId", "loopId", "message"],
      },
    },
{
      name: "marketing_loop_get",
      description:
        "Read marketing-loop status, verdict, and MARKETING.md. Long docs page: pass offset and optional limit. docTotalChars tells you how much remains.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          version: { type: "number" },
          offset: { type: "number" },
          limit: { type: "number" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "marketing_loop_acceptance",
      description: "Tick marketing acceptance items without freezing the loop.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          acceptedFeatureIds: { type: "array", items: { type: "string" } },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "marketing_loop_accept",
      description:
        "Freeze a judge-clean MARKETING.md. Refuses scaffolds and claims without tracks. acceptAllFeatures ticks the full checklist.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          version: { type: "number" },
          acceptedFeatureIds: { type: "array", items: { type: "string" } },
          acceptAllFeatures: { type: "boolean" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "marketing_loop_promote",
      description:
        "Open the landing design loop and create phases in track-dependency order. Returns designLoopId, phaseIds, readyPhaseIds, designReady, and pendingLanding. Research starts only for readyPhaseIds. The design loop is seeded with the project's published landing elements and pinned logo; continue it to compose the landing from those. Landing implementation stays pending until that design is accepted.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          startResearch: { type: "boolean" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "plan_loop_get",
      description:
        "Read plan-loop status and PLAN.md (does NOT revise). When revisionRequired is true, call plan_loop_continue next. The body is included unless you pass includePlan=false (meta-only). planTotalChars is the on-disk length either way: 0 means the file is missing or empty, not that the body was hidden. Long plans page: pass offset (char index) + optional limit; keep reading with offset until you have the full plan.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          version: { type: "number" },
          includePlan: { type: "boolean" },
          offset: { type: "number" },
          limit: { type: "number" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "plan_loop_acceptance",
      description:
        "Save plan acceptance checklist ticks without freezing the loop (goal, scope, approach, areas, success, risks).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          acceptedFeatureIds: {
            type: "array",
            items: { type: "string" },
          },
          features: { type: "array", items: { type: "object" } },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "plan_loop_accept",
      description:
        "Freeze a plan-loop version + checklist as PLAN_PACK.json (requires complete PLAN sections). With no ticks, pass acceptAllFeatures:true to accept the full checklist. Rejects usedScaffold — call plan_loop_retry first. Then call plan_loop_promote (not start_development).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          version: { type: "number" },
          acceptedFeatureIds: {
            type: "array",
            items: { type: "string" },
          },
          features: { type: "array", items: { type: "object" } },
          acceptAllFeatures: { type: "boolean" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "plan_loop_promote",
      description:
        "Bind accepted PLAN.md + PLAN_PACK to a new phase and start research (default). Rejects usedScaffold / failure-scaffold plans — call plan_loop_retry first. Also rejects (409) plans whose open questions need an OPERATOR DECISION — answer each with plan_loop_continue (decision in message), re-accept, then promote; pass force: true only when the operator explicitly overrides. Research receives the plan contract as authoritative operator intent. Product code still only changes in start_development.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          startResearch: {
            type: "boolean",
            description: "Start research after bind (default true)",
          },
          dependsOn: {
            type: "array",
            items: { type: "string" },
          },
          force: {
            type: "boolean",
            description:
              "Override the operator-decision open-questions gate (default false).",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "plan_loop_retry",
      description:
        "Regenerate the tip plan version in place after scaffold/timeout.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "plan_loop_versions",
      description: "List plan-loop version tree (tip, parentVersion, status).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "plan_loop_discard",
      description:
        "Soft-discard a bad plan version (marks invalid; rewinds tip to parent when discarding tip).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          version: {
            type: "number",
            description:
              "Version number to discard. Defaults to loop currentVersion when omitted.",
          },
          reason: { type: "string" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "list_plan_loops",
      description: "List plan-loop sessions for a project.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
];
