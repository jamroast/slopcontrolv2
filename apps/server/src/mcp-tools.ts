import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { formatDurationMs, log } from "@slopcontrol/types";
import {
  advanceRun,
  formatAdvanceRunResult,
  getWebSearchStatus,
  stageFromDispatchText,
} from "@slopcontrol/mastra";
import {
  type CreateSlopcontrolMcpServerOptions,
  askProgressLogLine,
  consumeAskSseStream,
  defaultSlopcontrolServerUrl,
  fetchRunningLiveTurn,
  formatAgentMcpEnvelope,
  formatAskMcpEnvelope,
  formatDesignLoopMcpEnvelope,
  formatMarketingLoopMcpEnvelope,
  formatPlanLoopMcpEnvelope,
  resolveLoopCurrentVersion,
  resolveMcpWaitMs,
  runLoopTurnTool,
} from "./mcp/format.js";
import { MCP_TOOLS_ASKS } from "./mcp/tools-asks.js";
import { MCP_TOOLS_DESIGN } from "./mcp/tools-design.js";
import { MCP_TOOLS_PLAN } from "./mcp/tools-plan.js";
import { MCP_TOOLS_PROJECTS } from "./mcp/tools-projects.js";
import { MCP_TOOLS_REGISTRY } from "./mcp/tools-registry.js";
import { MCP_TOOLS_RUNS } from "./mcp/tools-runs.js";

export {
  type BoundedLiveTurnResult,
  type CreateSlopcontrolMcpServerOptions,
  MCP_LIVE_WAIT_DEFAULT_MS,
  MCP_LIVE_WAIT_MAX_MS,
  consumeAskSseStream,
  consumeLiveTurnSseBounded,
  defaultSlopcontrolServerUrl,
  formatAgentMcpEnvelope,
  formatAskMcpEnvelope,
  formatDesignLoopMcpEnvelope,
  formatMarketingLoopMcpEnvelope,
  formatPlanLoopMcpEnvelope,
  formatRunningTurnEnvelope,
  parseSseDataLine,
  resolveMcpWaitMs,
  runLoopTurnTool,
} from "./mcp/format.js";

export const SLOPCONTROL_MCP_TOOLS: Tool[] = [
  ...MCP_TOOLS_PROJECTS.slice(0, 4),
  ...MCP_TOOLS_RUNS.slice(0, 3),
  ...MCP_TOOLS_PROJECTS.slice(4, 5),
  ...MCP_TOOLS_RUNS.slice(3, 5),
  ...MCP_TOOLS_PROJECTS.slice(5, 13),
  ...MCP_TOOLS_RUNS.slice(5, 21),
  ...MCP_TOOLS_DESIGN.slice(0, 16),
  ...MCP_TOOLS_REGISTRY,
  ...MCP_TOOLS_PROJECTS.slice(13, 23),
  ...MCP_TOOLS_DESIGN.slice(16, 17),
  ...MCP_TOOLS_PROJECTS.slice(23, 25),
  ...MCP_TOOLS_DESIGN.slice(17, 24),
  ...MCP_TOOLS_PLAN.slice(0, 9),
  ...MCP_TOOLS_RUNS.slice(21, 22),
  ...MCP_TOOLS_PLAN.slice(9, 17),
  ...MCP_TOOLS_DESIGN.slice(24, 29),
  ...MCP_TOOLS_ASKS.slice(0, 6),
  ...MCP_TOOLS_RUNS.slice(22, 23),
  ...MCP_TOOLS_ASKS.slice(6, 9),
  ...MCP_TOOLS_RUNS.slice(23, 26),
  ...MCP_TOOLS_ASKS.slice(9, 27),
];

export type DispatchSlopcontrolToolOptions = {
  serverUrl?: string;
  /** MCP `_meta.progressToken` from the incoming request, when present. */
  progressToken?: string | number;
  /** Progress-line sink (MCP logging when serving; omitted in-process). */
  sendLog?: (logger: string, line: string) => Promise<void>;
  /** MCP progress notification sink (only when progressToken is set). */
  sendProgress?: (
    progressToken: string | number,
    progress: number,
    message: string,
  ) => Promise<void>;
};

export type SlopcontrolToolResult = {
  content: { type: string; text: string }[];
  isError?: boolean;
};

/**
 * Single source of truth for every SlopControl tool: the MCP transport
 * (createSlopcontrolMcpServer) and in-process callers (the chat service)
 * both dispatch through here. Handlers call the REST API over loopback.
 */

/** 409 from start_development / start_design when the run is still in_review. */
export function isReviewRequiredConflict(status: number, body: string): boolean {
  if (status !== 409) return false;
  let error = body;
  let stage = "";
  let phaseStatus = "";
  try {
    const parsed = JSON.parse(body) as {
      error?: unknown;
      stage?: unknown;
      phaseStatus?: unknown;
    };
    if (typeof parsed.error === "string") error = parsed.error;
    if (typeof parsed.stage === "string") stage = parsed.stage;
    if (typeof parsed.phaseStatus === "string") phaseStatus = parsed.phaseStatus;
  } catch {
    /* raw body */
  }
  if (!/must be accepted or design_complete/i.test(error)) return false;
  return stage === "in_review" || phaseStatus === "in_review" || !stage;
}

/**
 * When coding/design is confirmed while research is still in_review, accept
 * the review then retry. Confirming start_development is accepting the plan.
 */
export async function retryAfterImpliedReviewApprove(opts: {
  firstStatus: number;
  firstBody: string;
  approve: () => Promise<{ status: number; body: string }>;
  retry: () => Promise<{ status: number; body: string }>;
}): Promise<{ status: number; body: string }> {
  if (!isReviewRequiredConflict(opts.firstStatus, opts.firstBody)) {
    return { status: opts.firstStatus, body: opts.firstBody };
  }
  const approved = await opts.approve();
  if (approved.status >= 400) return approved;
  return opts.retry();
}

function mcpEditDistance(a: string, b: string): number {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  if (left === right) return 0;
  if (!left.length) return right.length;
  if (!right.length) return left.length;
  let prev = Array.from({ length: right.length + 1 }, (_, i) => i);
  let curr = new Array<number>(right.length + 1).fill(0);
  for (let i = 1; i <= left.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const cost = left.charAt(i - 1) === right.charAt(j - 1) ? 0 : 1;
      const deletion = (prev[j] ?? 0) + 1;
      const insertion = (curr[j - 1] ?? 0) + 1;
      const substitution = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(deletion, insertion, substitution);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[right.length] ?? 0;
}

function mcpCommonPrefixLength(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (
    i < limit &&
    a.charAt(i).toLowerCase() === b.charAt(i).toLowerCase()
  ) {
    i += 1;
  }
  return i;
}

/**
 * Near-miss suggestions for an unknown MCP tool (BD-MCP-NEAR-MISS).
 * Scores the registry names by edit distance, shared prefix, and substring
 * containment; always returns at least one candidate so the caller can see the
 * real tool ids. Accepts the `slopcontrol__<name>` form as input too.
 */
export function suggestSlopcontrolToolNames(name: string, limit = 3): string[] {
  const candidates = SLOPCONTROL_MCP_TOOLS.map((tool) => tool.name);
  if (candidates.length === 0) return [];
  const trimmed = name.trim().toLowerCase();
  const normalized = trimmed.startsWith("slopcontrol__")
    ? trimmed.slice("slopcontrol__".length)
    : trimmed;
  if (!normalized) return candidates.slice(0, Math.max(1, limit));
  const scored = candidates.map((candidate) => {
    const lower = candidate.toLowerCase();
    const distance = mcpEditDistance(normalized, lower);
    const prefix = mcpCommonPrefixLength(normalized, lower);
    const contains =
      normalized.length >= 3 &&
      (lower.includes(normalized) || normalized.includes(lower));
    return {
      name: candidate,
      score: distance - prefix * 0.5 - (contains ? 3 : 0),
    };
  });
  scored.sort(
    (a, b) => a.score - b.score || a.name.localeCompare(b.name),
  );
  return scored.slice(0, Math.max(1, limit)).map((entry) => entry.name);
}

export async function dispatchSlopcontrolTool(
  name: string,
  args: Record<string, unknown>,
  opts?: DispatchSlopcontrolToolOptions,
): Promise<SlopcontrolToolResult> {
  const SERVER_URL = opts?.serverUrl ?? defaultSlopcontrolServerUrl();
  const sendLog = opts?.sendLog;
  const sendProgress = opts?.sendProgress;
  const started = Date.now();
  log.info("mcp", `tool ${name}`, {
    projectId: typeof args.projectId === "string" ? args.projectId : undefined,
    rootPath: typeof args.rootPath === "string" ? args.rootPath : undefined,
  });

    const wrap = async (
      work: () => Promise<{ content: { type: string; text: string }[]; isError?: boolean }>,
    ) => {
      try {
        const result = await work();
        log.info("mcp", `tool ${name} done`, {
          ok: !result.isError,
          durationMs: Date.now() - started,
          duration: formatDurationMs(Date.now() - started),
        });
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.error("mcp", `tool ${name} failed`, {
          error: message,
          durationMs: Date.now() - started,
        });
        return {
          content: [{ type: "text" as const, text: message }],
          isError: true,
        };
      }
    };

    if (name === "get_health") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/health`);
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
        };
      });
    }

    if (name === "get_run") {
      return wrap(async () => {
        const runId = String(args.runId ?? "");
        const res = await fetch(`${SERVER_URL}/runs/${encodeURIComponent(runId)}`);
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "wait_for_run") {
      return wrap(async () => {
        const runId = String(args.runId ?? "");
        const timeoutMs =
          typeof args.timeoutMs === "number" ? args.timeoutMs : undefined;
        const res = await fetch(
          `${SERVER_URL}/runs/${encodeURIComponent(runId)}/wait`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ timeoutMs }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "get_run_steps") {
      return wrap(async () => {
        const runId = String(args.runId ?? "");
        const res = await fetch(
          `${SERVER_URL}/runs/${encodeURIComponent(runId)}/steps`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "get_phase_status") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const phaseId = String(args.phaseId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/phases/${encodeURIComponent(phaseId)}/status`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "get_operator_suggestions") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const qs = new URLSearchParams();
        if (typeof args.phaseId === "string" && args.phaseId) {
          qs.set("phaseId", args.phaseId);
        }
        if (typeof args.runId === "string" && args.runId) {
          qs.set("runId", args.runId);
        }
        const q = qs.toString();
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/operator-suggestions${q ? `?${q}` : ""}`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "get_development_report") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const qs = new URLSearchParams();
        if (typeof args.phaseId === "string" && args.phaseId) {
          qs.set("phaseId", args.phaseId);
        }
        if (typeof args.runId === "string" && args.runId) {
          qs.set("runId", args.runId);
        }
        const q = qs.toString();
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/development-report${q ? `?${q}` : ""}`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    const postRuns = async (payload: Record<string, unknown>) => {
      const res = await fetch(`${SERVER_URL}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      return { status: res.status, body: await res.text() };
    };
    const asToolResult = (result: { status: number; body: string }) => ({
      content: [{ type: "text" as const, text: result.body }],
      isError: result.status >= 400,
    });
    const withImpliedReview = (
      runId: unknown,
      payload: Record<string, unknown>,
      first: { status: number; body: string },
    ) =>
      retryAfterImpliedReviewApprove({
        firstStatus: first.status,
        firstBody: first.body,
        approve: () =>
          postRuns({
            action: "submit_review",
            runId,
            decision: "approve",
          }),
        retry: () => postRuns(payload),
      });

    if (name === "submit_review") {
      return wrap(async () => {
        const decision = args.decision;
        if (decision !== "approve" && decision !== "request_changes") {
          return {
            content: [
              {
                type: "text" as const,
                text: "decision must be approve or request_changes",
              },
            ],
            isError: true,
          };
        }
        return asToolResult(
          await postRuns({
            action: "submit_review",
            runId: args.runId,
            decision,
            feedback:
              typeof args.feedback === "string" ? args.feedback : undefined,
          }),
        );
      });
    }

    if (name === "advance_run") {
      return wrap(async () => {
        const runId = String(args.runId ?? "").trim();
        if (!runId) {
          return {
            content: [{ type: "text" as const, text: "runId is required" }],
            isError: true,
          };
        }
        const projectId =
          typeof args.projectId === "string" ? args.projectId : undefined;
        const advanced = await advanceRun({
          runId,
          projectId,
          getStage: async () => {
            const res = await fetch(
              `${SERVER_URL}/runs/${encodeURIComponent(runId)}`,
            );
            if (!res.ok) return undefined;
            return stageFromDispatchText(await res.text());
          },
          dispatch: async (tool, toolArgs) => {
            if (tool === "advance_run") {
              return {
                text: "advance_run cannot nest",
                isError: true,
              };
            }
            const nested = await dispatchSlopcontrolTool(tool, toolArgs, opts);
            return {
              text: nested.content.map((c) => c.text).join("\n"),
              isError: Boolean(nested.isError),
            };
          },
        });
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                ...advanced,
                message: formatAdvanceRunResult(advanced),
              }),
            },
          ],
          isError: advanced.kind === "error",
        };
      });
    }

    if (name === "start_design") {
      return wrap(async () => {
        const payload = {
          action: "start_design",
          runId: args.runId,
          force: args.force === true ? true : undefined,
        };
        const first = await postRuns(payload);
        return asToolResult(await withImpliedReview(args.runId, payload, first));
      });
    }

    if (name === "start_development") {
      return wrap(async () => {
        const payload = {
          action: "start_development",
          runId: args.runId,
          autoDesign: args.autoDesign === true,
        };
        const first = await postRuns(payload);
        return asToolResult(await withImpliedReview(args.runId, payload, first));
      });
    }

    if (name === "retry_development") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/runs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "retry_development",
            runId: args.runId,
          }),
        });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "retry_verify") {
      return wrap(async () => {
        const runId = String(args.runId ?? "");
        const res = await fetch(
          `${SERVER_URL}/runs/${encodeURIComponent(runId)}/retry-verify`,
          { method: "POST", headers: { "Content-Type": "application/json" } },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "retry_root_verify") {
      return wrap(async () => {
        const runId = String(args.runId ?? "");
        const res = await fetch(
          `${SERVER_URL}/runs/${encodeURIComponent(runId)}/retry-root-verify`,
          { method: "POST", headers: { "Content-Type": "application/json" } },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "retry_draft") {
      return wrap(async () => {
        const runId = String(args.runId ?? "");
        const res = await fetch(
          `${SERVER_URL}/runs/${encodeURIComponent(runId)}/retry-draft`,
          { method: "POST", headers: { "Content-Type": "application/json" } },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "rerun_research") {
      return wrap(async () => {
        const runId = String(args.runId ?? "");
        const res = await fetch(`${SERVER_URL}/runs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "rerun_research", runId }),
        });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "discard_run") {
      return wrap(async () => {
        const runId = String(args.runId ?? "");
        const reason =
          typeof args.reason === "string" ? args.reason : undefined;
        const res = await fetch(`${SERVER_URL}/runs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "discard_run",
            runId,
            ...(reason ? { reason } : {}),
          }),
        });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "open_project") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/projects/open`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rootPath: args.rootPath,
            name: args.name,
            intent: args.intent,
            forceRefresh: args.forceRefresh,
          }),
        });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "reinit_project") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/projects/reinit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId: args.projectId,
            rootPath: args.rootPath,
            notes: args.notes,
          }),
        });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "rename_project") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "").trim();
        const rootPath = String(args.rootPath ?? "").trim();
        const nextName = String(args.name ?? "").trim();
        if (!nextName) {
          return {
            content: [
              { type: "text", text: JSON.stringify({ error: "name is required" }) },
            ],
            isError: true,
          };
        }
        let id = projectId;
        if (!id && rootPath) {
          const list = await fetch(`${SERVER_URL}/projects`);
          if (list.ok) {
            const data = (await list.json()) as {
              projects?: Array<{ id: string; rootPath: string }>;
            };
            const normalized = rootPath.replace(/\/$/, "");
            id =
              data.projects?.find(
                (p) => p.rootPath.replace(/\/$/, "") === normalized,
              )?.id ?? "";
          }
        }
        if (!id) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: "projectId or rootPath is required (project not found)",
                }),
              },
            ],
            isError: true,
          };
        }
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(id)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: nextName }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "delete_project") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "").trim();
        const rootPath = String(args.rootPath ?? "").trim();
        const purgeArtifacts = Boolean(args.purgeArtifacts);
        if (!projectId && !rootPath) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: "projectId or rootPath is required",
                }),
              },
            ],
            isError: true,
          };
        }
        const qs = new URLSearchParams();
        if (purgeArtifacts) qs.set("purgeArtifacts", "true");
        if (!projectId && rootPath) qs.set("rootPath", rootPath);
        const path = projectId
          ? `${SERVER_URL}/projects/${encodeURIComponent(projectId)}?${qs}`
          : `${SERVER_URL}/projects?${qs}`;
        const res = await fetch(path, { method: "DELETE" });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "start_change") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/runs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "start_research",
            projectId: args.projectId,
            description: args.description,
            phaseId: args.phaseId,
            dependsOn: args.dependsOn,
          }),
        });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "split_phase") {
      return wrap(async () => {
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(String(args.projectId))}/phases/${encodeURIComponent(String(args.phaseId))}/split`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ parts: args.parts }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "set_phase_dependencies") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/runs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "set_phase_dependencies",
            phaseId: args.phaseId,
            dependsOn: args.dependsOn,
          }),
        });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "list_projects") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/projects`);
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "list_runs") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/runs`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "list_phases") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/phases`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "list_worktrees") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/worktrees`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "get_git_status") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/git`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "checkout_branch") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/git/checkout`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              branch: args.branch,
              create: args.create,
              stashDirty: args.stashDirty,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "remove_worktree") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const phaseId = String(args.phaseId ?? "");
        const qs =
          args.deleteBranch === true || args.deleteBranch === "true"
            ? "?deleteBranch=true"
            : "";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/worktrees/${encodeURIComponent(phaseId)}${qs}`,
          { method: "DELETE" },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "merge_phase") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const phaseId = String(args.phaseId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/phases/${encodeURIComponent(phaseId)}/merge`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              targetBranch: args.targetBranch,
              commitMessage: args.commitMessage,
              removeWorktree:
                args.removeWorktree === undefined ? true : args.removeWorktree,
              stashDirty: args.stashDirty,
              conflictStrategy: args.conflictStrategy,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "list_conflicts") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/conflicts`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "resolve_conflicts") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/conflicts/resolve`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              strategy: args.strategy,
              phaseId: args.phaseId,
              paths: args.paths,
              continueMerge: args.continueMerge,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "plan_loop_start") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const brief = String(args.brief ?? args.message ?? "").trim();
        if (!brief) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: "brief is required",
                  hint: "Pass the operator's planning message as brief.",
                }),
              },
            ],
            isError: true,
          };
        }
        return runLoopTurnTool({
          serverUrl: SERVER_URL,
          kind: "plan_loop",
          logger: "plan_loop",
          projectId,
          sessionId: "",
          getTool: "plan_loop_get",
          postUrl: `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/plan-loops?stream=1`,
          payload: {
            brief,
            askId: args.askId,
            scope: args.scope,
            investigateTool: args.investigateTool,
          },
          waitMs: resolveMcpWaitMs(args.waitMs),
          format: formatPlanLoopMcpEnvelope,
          sendLog,
        });
      });
    }
    if (name === "plan_loop_continue") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const payload: Record<string, unknown> = { message: args.message };
        if (args.baseVersion !== undefined && args.baseVersion !== null) {
          payload.baseVersion = Number(args.baseVersion);
        }
        return runLoopTurnTool({
          serverUrl: SERVER_URL,
          kind: "plan_loop",
          logger: "plan_loop",
          projectId,
          sessionId: loopId,
          getTool: "plan_loop_get",
          postUrl: `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/plan-loops/${encodeURIComponent(loopId)}/continue?stream=1`,
          payload,
          waitMs: resolveMcpWaitMs(args.waitMs),
          format: formatPlanLoopMcpEnvelope,
          sendLog,
        });
      });
    }
    if (name === "wait_for_live_turn") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        let turnId = String(args.turnId ?? "").trim();
        const kind = String(args.kind ?? "").trim();
        const loopId = String(args.loopId ?? "").trim();
        const timeoutMs = resolveMcpWaitMs(args.timeoutMs);
        if (!turnId) {
          const validKind =
            kind === "plan_loop" ||
            kind === "marketing_loop" ||
            kind === "design_loop";
          if (!projectId || !validKind || !loopId) {
            return {
              content: [{ type: "text", text: JSON.stringify({ error: "turnId is required, or pass projectId + kind + loopId", hint: "kind ∈ plan_loop | marketing_loop | design_loop" }) }],
              isError: true,
            };
          }
          const running = await fetchRunningLiveTurn(
            SERVER_URL,
            projectId,
            kind,
            loopId,
          );
          if (!running?.turnId) {
            return {
              content: [
                {
                  type: "text",
                  text: JSON.stringify({
                    status: "idle",
                    kind,
                    loopId,
                    nextStep: `No running turn. Read the loop with ${kind}_get.`,
                  }),
                },
              ],
              isError: false,
            };
          }
          turnId = String(running.turnId);
        }
        const res = await fetch(
          `${SERVER_URL}/live-turns/${encodeURIComponent(turnId)}/wait`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ timeoutMs }),
          },
        );
        const body = await res.text();
        if (!res.ok) {
          return {
            content: [{ type: "text", text: body }],
            isError: true,
          };
        }
        let parsed: {
          liveTurn?: { status?: string; turnId?: string; kind?: string; sessionId?: string; events?: unknown[] };
          running?: boolean;
        } = {};
        try {
          parsed = JSON.parse(body);
        } catch {
          return {
            content: [{ type: "text", text: body }],
            isError: false,
          };
        }
        const status = parsed.liveTurn?.status;
        const getTool =
          parsed.liveTurn?.kind === "marketing_loop"
            ? "marketing_loop_get"
            : parsed.liveTurn?.kind === "design_loop"
              ? "design_loop_get"
              : "plan_loop_get";
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ...parsed,
                nextStep:
                  status === "running"
                    ? `Still running after ${timeoutMs} ms. Call wait_for_live_turn again with turnId=${turnId} (do not start another turn).`
                    : `Turn ${status ?? "unknown"}. Read the result with ${getTool} (loopId ${parsed.liveTurn?.sessionId ?? (loopId || "?")}).`,
              }),
            },
          ],
          isError: false,
        };
      });
    }

    if (name === "plan_loop_get") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const qs = new URLSearchParams();
        if (args.version !== undefined && args.version !== null) {
          qs.set("version", String(args.version));
        }
        if (args.includePlan === false) qs.set("includePlan", "false");
        if (typeof args.offset === "number" && args.offset > 0) {
          qs.set("planOffset", String(Math.floor(args.offset)));
        }
        if (typeof args.limit === "number" && args.limit > 0) {
          qs.set("planLimit", String(Math.floor(args.limit)));
        }
        const q = qs.toString() ? `?${qs}` : "";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/plan-loops/${encodeURIComponent(loopId)}${q}`,
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatPlanLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "plan_loop_acceptance") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/plan-loops/${encodeURIComponent(loopId)}/acceptance`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              features: args.features,
              acceptedFeatureIds: args.acceptedFeatureIds,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "plan_loop_accept") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/plan-loops/${encodeURIComponent(loopId)}/accept`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              version: args.version,
              features: args.features,
              acceptedFeatureIds: args.acceptedFeatureIds,
              acceptAllFeatures: args.acceptAllFeatures,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatPlanLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "plan_loop_promote") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/plan-loops/${encodeURIComponent(loopId)}/promote`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              startResearch: args.startResearch,
              dependsOn: args.dependsOn,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatPlanLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "plan_loop_retry") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/plan-loops/${encodeURIComponent(loopId)}/retry`,
          { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatPlanLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "plan_loop_versions") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/plan-loops/${encodeURIComponent(loopId)}/versions`,
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "plan_loop_discard") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        let version = Number(args.version);
        if (!Number.isFinite(version) || version < 1) {
          version =
            (await resolveLoopCurrentVersion("plan", projectId, loopId, SERVER_URL)) ??
            Number.NaN;
        }
        if (!Number.isFinite(version) || version < 1) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({ error: "version (number) required" }),
              },
            ],
            isError: true,
          };
        }
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/plan-loops/${encodeURIComponent(loopId)}/versions/${encodeURIComponent(String(version))}/discard`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reason: args.reason }),
          },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "list_marketing_loops") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/marketing-loops`,
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "marketing_loop_start" || name === "marketing_loop_continue") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const isStart = name === "marketing_loop_start";
        return runLoopTurnTool({
          serverUrl: SERVER_URL,
          kind: "marketing_loop",
          logger: "marketing_loop",
          projectId,
          sessionId: isStart ? "" : loopId,
          getTool: "marketing_loop_get",
          postUrl: isStart
            ? `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/marketing-loops?stream=1`
            : `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/marketing-loops/${encodeURIComponent(loopId)}/continue?stream=1`,
          payload: {
            brief: args.brief,
            message: args.message,
            baseVersion: args.baseVersion,
          },
          waitMs: resolveMcpWaitMs(args.waitMs),
          format: formatMarketingLoopMcpEnvelope,
          sendLog,
        });
      });
    }
    if (name === "marketing_loop_get") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const qs = new URLSearchParams();
        if (typeof args.version === "number") qs.set("version", String(args.version));
        if (typeof args.offset === "number" && args.offset > 0) {
          qs.set("offset", String(Math.floor(args.offset)));
        }
        if (typeof args.limit === "number" && args.limit > 0) {
          qs.set("limit", String(Math.floor(args.limit)));
        }
        const q = qs.toString() ? `?${qs}` : "";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/marketing-loops/${encodeURIComponent(loopId)}${q}`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: formatMarketingLoopMcpEnvelope(body, res.ok) }],
          isError: !res.ok,
        };
      });
    }

    if (
      name === "marketing_loop_acceptance" ||
      name === "marketing_loop_accept" ||
      name === "marketing_loop_promote"
    ) {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const action =
          name === "marketing_loop_acceptance"
            ? "acceptance"
            : name === "marketing_loop_accept"
              ? "accept"
              : "promote";
        const method = name === "marketing_loop_acceptance" ? "PUT" : "POST";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/marketing-loops/${encodeURIComponent(loopId)}/${action}`,
          {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              acceptedFeatureIds: args.acceptedFeatureIds,
              acceptAllFeatures: args.acceptAllFeatures,
              version: args.version,
              startResearch: args.startResearch,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: formatMarketingLoopMcpEnvelope(body, res.ok) }],
          isError: !res.ok,
        };
      });
    }

    if (name === "list_plan_loops") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/plan-loops`,
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "design_loop_start") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        return runLoopTurnTool({
          serverUrl: SERVER_URL,
          kind: "design_loop",
          logger: "design_loop",
          projectId,
          sessionId: "",
          getTool: "design_loop_get",
          postUrl: `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops?stream=1`,
          payload: {
            brief: args.brief,
            phaseId: args.phaseId,
            askId: args.askId,
            scope: args.scope,
          },
          waitMs: resolveMcpWaitMs(args.waitMs),
          format: formatDesignLoopMcpEnvelope,
          sendLog,
        });
      });
    }
    if (name === "design_loop_continue") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const payload: Record<string, unknown> = { message: args.message };
        if (args.baseVersion !== undefined && args.baseVersion !== null) {
          payload.baseVersion = Number(args.baseVersion);
        }
        return runLoopTurnTool({
          serverUrl: SERVER_URL,
          kind: "design_loop",
          logger: "design_loop",
          projectId,
          sessionId: loopId,
          getTool: "design_loop_get",
          postUrl: `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/continue?stream=1`,
          payload,
          waitMs: resolveMcpWaitMs(args.waitMs),
          format: formatDesignLoopMcpEnvelope,
          sendLog,
        });
      });
    }
    if (name === "design_loop_get") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const params = new URLSearchParams();
        if (args.version !== undefined && args.version !== null) {
          params.set("version", String(args.version));
        }
        if (args.includeHtml === false || args.includeHtml === "false") {
          params.set("includeHtml", "false");
        }
        const qs = params.toString() ? `?${params}` : "";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}${qs}`,
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_site_inventory") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const params = new URLSearchParams();
        if (args.refresh === true || args.refresh === "true") {
          params.set("refresh", "true");
        }
        const qs = params.toString() ? `?${params}` : "";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/site-inventory${qs}`,
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "web_search_status") {
      return wrap(async () => {
        const status = getWebSearchStatus();
        return {
          content: [{ type: "text", text: JSON.stringify(status, null, 2) }],
          isError: false,
        };
      });
    }

    if (name === "npm_registry_status") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/npm-registry`);
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "npm_registry_start") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/npm-registry/start`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "npm_registry_stop") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/npm-registry/stop`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "npm_registry_ensure_rc") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/npm-registry/ensure-rc`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectId: args.projectId }),
        });
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "npm_registry_list") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/npm-registry/packages`);
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "npm_registry_publish") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/npm-registry/publish`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            packageDir: args.packageDir,
            projectId: args.projectId,
            packagePath: args.packagePath,
            tag: args.tag,
          }),
        });
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "design_element_publish_npm") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const elementId = String(args.elementId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-elements/${encodeURIComponent(elementId)}/publish-npm`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              version: args.version,
            }),
          },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "design_library_publish") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-library/publish`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              bump: args.bump,
              propagate: args.propagate !== false,
            }),
          },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "project_workspace_package_publish") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/workspace-package/publish`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              packagePath: args.packagePath,
              bump: args.bump,
              propagate: args.propagate,
              consumerProjectIds: args.consumerProjectIds,
            }),
          },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "cross_project_wire_package") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/cross-project/wire-package`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            publisherProjectId: args.publisherProjectId,
            packagePath: args.packagePath,
            consumerProjectIds: args.consumerProjectIds,
            bump: args.bump,
            propagate: args.propagate,
          }),
        });
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "project_build_process_state") {      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/build-process`,
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "project_build_process_audit") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/build-process/audit`,
          { method: "POST", headers: { "Content-Type": "application/json" } },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "project_build_process_configure") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/build-process/configure`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              runCommands: args.runCommands !== false,
            }),
          },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "project_library_consume") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-library/consume`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              packageName: args.packageName,
              ...(args.version ? { version: args.version } : {}),
              ...(args.allowNew === true ? { allowNew: true } : {}),
            }),
          },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "project_set_coding_tool") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/coding-tool`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ toolId: args.toolId }),
          },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "project_set_ask_investigate_tool") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/ask-investigate-tool`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tool: args.tool }),
          },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "project_env_sync") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/env/sync`,
          { method: "POST" },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "project_runs_compact") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/runs/compact`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ dryRun: args.dryRun === true }),
          },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "list_design_elements") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const params = new URLSearchParams();
        if (args.includeRegistry === false || args.includeRegistry === "false") {
          params.set("includeRegistry", "false");
        }
        const qs = params.toString() ? `?${params}` : "";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-elements${qs}`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "list_cross_project_deps") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const params = new URLSearchParams();
        if (typeof args.filterProjectId === "string" && args.filterProjectId) {
          params.set("projectId", args.filterProjectId);
        }
        const qs = params.toString() ? `?${params}` : "";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/cross-deps${qs}`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "resolve_dependency") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/resolve-dependency`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: args.text,
              elementId: args.elementId,
              packageName: args.packageName,
              fromName: args.fromName,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_element_get") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const elementId = String(args.elementId ?? "");
        const params = new URLSearchParams();
        if (typeof args.version === "number") {
          params.set("version", String(args.version));
        }
        if (typeof args.origin === "string" && args.origin) {
          params.set("origin", args.origin);
        }
        const qs = params.toString() ? `?${params}` : "";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-elements/${encodeURIComponent(elementId)}${qs}`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_element_resync") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const elementId = String(args.elementId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-elements/${encodeURIComponent(elementId)}/resync`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              version: typeof args.version === "number" ? args.version : undefined,
            }),
          },
        );
        const body = await res.text();
        return { content: [{ type: "text", text: body }], isError: !res.ok };
      });
    }

    if (name === "design_element_publish") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-elements/publish`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              elementId: args.elementId,
              spec: args.spec,
              mockHtml: args.mockHtml,
              label: args.label,
              kind: args.kind,
              tokensCss: args.tokensCss,
              srcFiles: args.srcFiles,
              mountHints: args.mountHints,
              publishToRegistry: args.publishToRegistry === true,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "list_extractable_design_elements") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const q =
          typeof args.version === "number"
            ? `?version=${encodeURIComponent(String(args.version))}`
            : "";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/elements/extractable${q}`,
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_element_extract") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/elements/extract`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              elementId: args.elementId,
              version: args.version,
              label: args.label,
              kind: args.kind,
              publish: args.publish !== false,
              publishToRegistry: args.publishToRegistry === true,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_element_import") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/elements/import`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              elementId: args.elementId ?? "theme-toggle",
              version: args.version,
              origin: args.origin,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_import_design") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/import-design`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(typeof args.fromProjectId === "string" && args.fromProjectId
                ? { fromProjectId: args.fromProjectId }
                : {}),
              ...(typeof args.fromRootPath === "string" && args.fromRootPath
                ? { fromRootPath: args.fromRootPath }
                : {}),
              ...(typeof args.fromName === "string" && args.fromName
                ? { fromName: args.fromName }
                : {}),
            }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_retry") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/retry`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              version: args.version,
              message: args.message,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_acceptance") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/acceptance`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              features: args.features,
              acceptedFeatureIds: args.acceptedFeatureIds,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_accept") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/accept`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              version: args.version,
              features: args.features,
              acceptedFeatureIds: args.acceptedFeatureIds,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_concepts") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/concepts`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_pin") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        if (!args.conceptId && !args.asset) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: "conceptId and/or asset required",
                }),
              },
            ],
            isError: true,
          };
        }
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/selections`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              slot: args.slot || "logo",
              conceptId: args.conceptId,
              asset: args.asset,
              label: args.label,
              excerpt: args.excerpt,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_unpin") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const qs =
          typeof args.slot === "string" && args.slot.trim()
            ? `?slot=${encodeURIComponent(String(args.slot).trim())}`
            : "";
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/selections${qs}`,
          { method: "DELETE" },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_versions") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/versions`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_discard") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "").trim();
        const loopId = String(args.loopId ?? "").trim();
        // Attributive errors: the agent cannot fix what it cannot see. A
        // bare "version required" sends it hunting for a version when the
        // real problem is a missing projectId or wrong loopId.
        if (!projectId) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error:
                    "projectId required — in global chat pass it explicitly on every design tool call",
                }),
              },
            ],
            isError: true,
          };
        }
        if (!loopId) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error:
                    "loopId required — call list_design_loops to find the loop on this project",
                }),
              },
            ],
            isError: true,
          };
        }
        let version = Number(args.version);
        if (!Number.isFinite(version) || version < 1) {
          version =
            (await resolveLoopCurrentVersion("design", projectId, loopId, SERVER_URL)) ??
            Number.NaN;
        }
        if (!Number.isFinite(version) || version < 1) {
          return {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: `could not resolve currentVersion for design loop ${loopId} on project ${projectId} — check the loop exists via list_design_loops, then pass version explicitly`,
                }),
              },
            ],
            isError: true,
          };
        }
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/versions/${encodeURIComponent(String(version))}/discard`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reason: args.reason }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "design_loop_abandon") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/abandon`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reason: args.reason }),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "implement_design") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const payload: Record<string, unknown> = {
          startResearch: args.startResearch,
          dependsOn: args.dependsOn,
        };
        if (args.phaseId) payload.phaseId = args.phaseId;
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/implement`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "relaunch_design_research") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId =
          typeof args.loopId === "string" ? args.loopId.trim() : "";
        const phaseId =
          typeof args.phaseId === "string" ? args.phaseId.trim() : "";
        const payload: Record<string, unknown> = {
          dependsOn: args.dependsOn,
        };
        if (loopId) payload.loopId = loopId;
        if (phaseId) payload.phaseId = phaseId;
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/relaunch-design-research`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        const body = await res.text();
        return {
          content: [
            { type: "text", text: formatDesignLoopMcpEnvelope(body, res.ok) },
          ],
          isError: !res.ok,
        };
      });
    }

    if (name === "list_design_loops") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "generate_design_image") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-images`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prompt: args.prompt,
              loopId: args.loopId,
              filename: args.filename,
              width: args.width,
              height: args.height,
              vectorize: args.vectorize === true,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "vectorize_design_image") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-images/vectorize`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              loopId: args.loopId,
              phaseId: args.phaseId,
              sourceFilename: args.sourceFilename,
              tokensCss: args.tokensCss,
              palette: args.palette,
              maxColors: args.maxColors,
              snap: args.snap,
              colorMap: args.colorMap,
              dropRegions: args.dropRegions,
              variants: args.variants,
              variantDrop: args.variantDrop,
              variantThicken: args.variantThicken,
              mats: args.mats,
              filename: args.filename,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "search_design_images") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-images/search`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: args.query,
              source: args.source,
              pageSize: args.pageSize,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "import_design_image") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-images/import`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              loopId: args.loopId,
              openverseId: args.openverseId,
              filename: args.filename,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "review_design_loop") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const loopId = String(args.loopId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(loopId)}/review`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ version: args.version }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "ask") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/asks?stream=1`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "text/event-stream",
            },
            body: JSON.stringify({
              message: args.message,
              askId: args.askId,
              title: args.title,
              newAsk: args.newAsk === true || args.newAsk === "true",
              ...(args.investigateTool
                ? { investigateTool: args.investigateTool }
                : {}),
            }),
          },
        );

        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("text/event-stream")) {
          const body = await res.text();
          return {
            content: [
              { type: "text", text: formatAskMcpEnvelope(body, res.ok) },
            ],
            isError: !res.ok,
          };
        }

        const progressToken = opts?.progressToken;
        let progressN = 0;

        const consumed = await consumeAskSseStream(res.body, async (event) => {
          const line = askProgressLogLine(event);
          if (line) {
            try {
              await sendLog?.("ask", line);
            } catch {
              /* client may not support logging */
            }
            if (progressToken !== undefined) {
              progressN += 1;
              try {
                await sendProgress?.(progressToken, progressN, line);
              } catch {
                /* optional */
              }
            }
          }
        });

        if (!consumed.ok || !consumed.done) {
          const errPayload = {
            error: consumed.errorText ?? "ask stream failed",
            code:
              typeof consumed.done?.code === "string"
                ? consumed.done.code
                : undefined,
            reply:
              typeof consumed.done?.reply === "string"
                ? consumed.done.reply
                : undefined,
            askId:
              typeof consumed.done?.askId === "string"
                ? consumed.done.askId
                : undefined,
            ask: consumed.done?.ask,
            hint:
              typeof consumed.done?.hint === "string"
                ? consumed.done.hint
                : undefined,
          };
          return {
            content: [
              {
                type: "text",
                text: formatAskMcpEnvelope(
                  JSON.stringify(errPayload),
                  false,
                ),
              },
            ],
            isError: true,
          };
        }

        const done = consumed.done;
        const okPayload = {
          ask: done.ask,
          askId: done.askId,
          reply: done.reply,
        };
        return {
          content: [
            {
              type: "text",
              text: formatAskMcpEnvelope(JSON.stringify(okPayload), true),
            },
          ],
          isError: false,
        };
      });
    }

    if (name === "list_asks") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/asks`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "get_ask") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const askId = String(args.askId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/asks/${encodeURIComponent(askId)}`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "fork_ask") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const askId = String(args.askId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/asks/${encodeURIComponent(askId)}/fork`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: args.title }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: formatAskMcpEnvelope(body, res.ok) }],
          isError: !res.ok,
        };
      });
    }

    if (name === "promote_ask") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const askId = String(args.askId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/asks/${encodeURIComponent(askId)}/promote`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              description: args.description,
              dependsOn: args.dependsOn,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "stop_session") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const kind = String(args.kind ?? "");
        const id = String(args.id ?? "");
        const pathByKind: Record<string, string> = {
          ask: `/projects/${encodeURIComponent(projectId)}/asks/${encodeURIComponent(id)}/stop`,
          agent: `/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(id)}/stop`,
          design_loop: `/projects/${encodeURIComponent(projectId)}/design-loops/${encodeURIComponent(id)}/stop`,
          plan_loop: `/projects/${encodeURIComponent(projectId)}/plan-loops/${encodeURIComponent(id)}/stop`,
          marketing_loop: `/projects/${encodeURIComponent(projectId)}/marketing-loops/${encodeURIComponent(id)}/stop`,
        };
        const path = pathByKind[kind];
        if (!path) {
          return {
            content: [
              {
                type: "text",
                text: `error: kind must be ask|agent|design_loop|plan_loop|marketing_loop`,
              },
            ],
            isError: true,
          };
        }
        const res = await fetch(`${SERVER_URL}${path}`, { method: "POST" });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "ask_sub_research") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const askId = String(args.askId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/asks/${encodeURIComponent(askId)}/sub-research`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              topics: args.topics,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "agent") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/agents?stream=1`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "text/event-stream",
            },
            body: JSON.stringify({
              message: args.message,
              agentId: args.agentId,
              title: args.title,
            }),
          },
        );

        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("text/event-stream")) {
          const body = await res.text();
          return {
            content: [{ type: "text", text: body }],
            isError: !res.ok,
          };
        }

        const progressToken = opts?.progressToken;
        let progressN = 0;

        const consumed = await consumeAskSseStream(res.body, async (event) => {
          const line = askProgressLogLine(event);
          if (line) {
            try {
              await sendLog?.("agent", line);
            } catch {
              /* ignore */
            }
            if (progressToken !== undefined) {
              progressN += 1;
              try {
                await sendProgress?.(progressToken, progressN, line);
              } catch {
                /* ignore */
              }
            }
          }
        });

        if (!consumed.ok || !consumed.done) {
          const errPayload = {
            error: consumed.errorText ?? "agent stream failed",
            code:
              typeof consumed.done?.code === "string"
                ? consumed.done.code
                : String(consumed.done?.type ?? "") === "interrupted"
                  ? "interrupted"
                  : undefined,
            reply:
              typeof consumed.done?.reply === "string"
                ? consumed.done.reply
                : undefined,
            agent: consumed.done?.agent,
          };
          return {
            content: [{ type: "text", text: JSON.stringify(errPayload) }],
            isError: true,
          };
        }

        return {
          content: [
            {
              type: "text",
              text: formatAgentMcpEnvelope({
                agent: consumed.done.agent,
                reply:
                  typeof consumed.done.reply === "string"
                    ? consumed.done.reply
                    : "",
              }),
            },
          ],
          isError: false,
        };
      });
    }

    if (name === "list_agents") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/agents`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "get_agent") {
      return wrap(async () => {
        const projectId = String(args.projectId ?? "");
        const agentId = String(args.agentId ?? "");
        const res = await fetch(
          `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(agentId)}`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (
      name === "preview_change_intent" ||
      name === "reconcile_blueprint" ||
      name === "audit_ui_gates"
    ) {
      return wrap(async () => {
        const payload: Record<string, unknown> = {
          action: name,
          projectId: args.projectId,
        };
        if (typeof args.description === "string") {
          payload.description = args.description;
        }
        if (typeof args.phaseId === "string") {
          payload.phaseId = args.phaseId;
        }
        if (name === "preview_change_intent") {
          payload.checkPhaseDoc = Boolean(args.checkPhaseDoc);
        }
        if (name === "reconcile_blueprint") {
          payload.dryRun =
            args.dryRun === undefined ? true : Boolean(args.dryRun);
        }
        const res = await fetch(`${SERVER_URL}/runs`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_start") {
      return wrap(async () => {
        const projectId = args.projectId as string | undefined;
        const endpointId = args.endpointId as string | undefined;
        const modelId = args.modelId as string | undefined;
        const url = projectId
          ? `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/chats`
          : `${SERVER_URL}/chats`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: args.title,
            modelOverride:
              endpointId && modelId ? { endpointId, modelId } : undefined,
          }),
        });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_list") {
      return wrap(async () => {
        const projectId = args.projectId as string | undefined;
        const status = args.status as string | undefined;
        const qs = status ? `?status=${encodeURIComponent(status)}` : "";
        let url: string;
        if (projectId) {
          url = `${SERVER_URL}/projects/${encodeURIComponent(projectId)}/chats${qs}`;
        } else if (args.global === true) {
          url = `${SERVER_URL}/chats${qs}`;
        } else {
          url = `${SERVER_URL}/chats?all=1${status ? `&status=${encodeURIComponent(status)}` : ""}`;
        }
        const res = await fetch(url);
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_get") {
      return wrap(async () => {
        const res = await fetch(
          `${SERVER_URL}/chats/${encodeURIComponent(args.conversationId as string)}`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_send") {
      return wrap(async () => {
        const res = await fetch(
          `${SERVER_URL}/chats/${encodeURIComponent(args.conversationId as string)}/messages`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "text/event-stream",
            },
            body: JSON.stringify({ message: args.message }),
          },
        );
        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("text/event-stream")) {
          const body = await res.text();
          return {
            content: [{ type: "text", text: body }],
            isError: !res.ok,
          };
        }

        // Consume the chat SSE stream: accumulate reply text, log progress,
        // and surface confirm_request tokens so the operator can approve.
        let reply = "";
        let lastError: string | undefined;
        const transcript: string[] = [];
        const confirmations: Record<string, unknown>[] = [];
        const body = res.body;
        if (body) {
          const reader = body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split("\n\n");
            buffer = frames.pop() ?? "";
            for (const frame of frames) {
              const dataLine = frame
                .split("\n")
                .find((l) => l.startsWith("data: "));
              if (!dataLine) continue;
              try {
                const event = JSON.parse(dataLine.slice(6)) as {
                  type?: string;
                  text?: string;
                  tool?: string;
                  summary?: string;
                  token?: string;
                  error?: string;
                };
                if (event.type === "delta" && event.text) {
                  reply += event.text;
                } else if (event.type === "tool_call") {
                  transcript.push(`→ ${event.tool}: ${event.summary ?? ""}`);
                  await sendLog?.("chat", `tool ${event.tool}: ${event.summary ?? ""}`);
                } else if (event.type === "confirm_request") {
                  transcript.push(
                    `⚠ confirmation required: ${event.tool} (token ${event.token})`,
                  );
                  confirmations.push({
                    token: event.token,
                    tool: event.tool,
                  });
                } else if (event.type === "pending_expired") {
                  transcript.push(
                    `⚠ confirmation expired without a decision: ${event.tool}`,
                  );
                } else if (event.type === "done" && event.text) {
                  reply = event.text;
                } else if (event.type === "error") {
                  lastError = event.error ?? "unknown";
                  transcript.push(`error: ${lastError}`);
                }
              } catch {
                /* ignore malformed frames */
              }
            }
          }
        }

        if (!reply.trim() && lastError) {
          reply = `The chat turn failed before a reply was generated: ${lastError}`;
        }

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  reply,
                  transcript,
                  pendingConfirmations: confirmations,
                  hint:
                    confirmations.length > 0
                      ? "Approve or deny with chat_confirm (conversationId + token + approve)."
                      : undefined,
                },
                null,
                2,
              ),
            },
          ],
        };
      });
    }

    if (name === "chat_confirm") {
      return wrap(async () => {
        const res = await fetch(
          `${SERVER_URL}/chats/${encodeURIComponent(args.conversationId as string)}/confirm`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token: args.token, approve: args.approve }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_close" || name === "chat_reopen" || name === "chat_delete") {
      return wrap(async () => {
        const id = encodeURIComponent(args.conversationId as string);
        const res =
          name === "chat_close"
            ? await fetch(`${SERVER_URL}/chats/${id}/close`, { method: "POST" })
            : name === "chat_reopen"
              ? await fetch(`${SERVER_URL}/chats/${id}/reopen`, { method: "POST" })
              : await fetch(`${SERVER_URL}/chats/${id}`, { method: "DELETE" });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_get_awaited_run") {
      return wrap(async () => {
        const res = await fetch(
          `${SERVER_URL}/chats/${encodeURIComponent(args.conversationId as string)}/awaited-runs`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_list_awaited_runs") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/chats/awaited-runs`);
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_get_run_status") {
      return wrap(async () => {
        const res = await fetch(
          `${SERVER_URL}/runs/${encodeURIComponent(args.runId as string)}/status`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_models_list") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/chats/function-mappings`);
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_model_set") {
      return wrap(async () => {
        const res = await fetch(
          `${SERVER_URL}/chats/${encodeURIComponent(args.conversationId as string)}/model`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              endpointId: args.endpointId,
              modelId: args.modelId,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "chat_function_bind") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/chats/function-mappings`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            function: args.function,
            modelId: args.modelId,
            ...(typeof args.provider === "string"
              ? { provider: args.provider }
              : {}),
            ...(typeof args.endpointId === "string"
              ? { endpointId: args.endpointId }
              : {}),
          }),
        });
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "provider_list") {
      return wrap(async () => {
        const res = await fetch(`${SERVER_URL}/config/providers`);
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "provider_set") {
      return wrap(async () => {
        const res = await fetch(
          `${SERVER_URL}/config/providers/${encodeURIComponent(args.name as string)}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              apiKey: args.apiKey,
              defaultBaseUrl: args.defaultBaseUrl,
              headers: args.headers,
              timeoutMs: args.timeoutMs,
              defaultParams: args.defaultParams,
            }),
          },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "provider_remove") {
      return wrap(async () => {
        const res = await fetch(
          `${SERVER_URL}/config/providers/${encodeURIComponent(args.name as string)}`,
          { method: "DELETE" },
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    if (name === "provider_test") {
      return wrap(async () => {
        const res = await fetch(
          `${SERVER_URL}/config/providers/${encodeURIComponent(args.name as string)}/test`,
        );
        const body = await res.text();
        return {
          content: [{ type: "text", text: body }],
          isError: !res.ok,
        };
      });
    }

    log.warn("mcp", `unknown tool ${name}`);
    const suggestions = suggestSlopcontrolToolNames(name);
    const closest = suggestions.length
      ? ` Closest registry tools: ${suggestions.join(", ")}.`
      : "";
    const example = suggestions[0] ?? "list_projects";
    return {
      content: [
        {
          type: "text",
          text: `Unknown tool: ${name}.${closest} SlopControl tools may be addressed as slopcontrol__<name> (e.g. slopcontrol__${example}).`,
        },
      ],
      isError: true,
    };
}

export function createSlopcontrolMcpServer(
  opts?: CreateSlopcontrolMcpServerOptions,
): Server {
  const server = new Server(
    {
      name: "slopcontrol",
      version: "0.1.0",
    },
    {
      capabilities: {
        tools: {},
        logging: {},
      },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: SLOPCONTROL_MCP_TOOLS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const progressToken = (
      request.params as { _meta?: { progressToken?: string | number } }
    )._meta?.progressToken;
    return dispatchSlopcontrolTool(
      request.params.name,
      (request.params.arguments ?? {}) as Record<string, unknown>,
      {
        serverUrl: opts?.serverUrl,
        progressToken,
        sendLog: async (logger, line) => {
          try {
            await server.sendLoggingMessage({
              level: "info",
              logger,
              data: line,
            });
          } catch {
            /* client may not support logging */
          }
        },
        sendProgress: async (token, progress, message) => {
          try {
            await server.notification({
              method: "notifications/progress",
              params: {
                progressToken: token,
                progress,
                total: undefined,
                message,
              },
            });
          } catch {
            /* optional */
          }
        },
      },
    );
  });

  return server;
}
