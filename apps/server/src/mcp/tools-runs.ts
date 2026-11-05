/** MCP tool schemas: runs. */
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export const MCP_TOOLS_RUNS: Tool[] = [
{
      name: "start_change",
      description:
        "Start research for a new ordered phase on an opened project (project-scoped). Optional dependsOn: phase ids that must be complete before development. Pass phaseId to start research on an existing draft phase instead of creating a new one (use this for the draft sub-phases split_phase just created — do not re-create them).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          description: { type: "string" },
          phaseId: {
            type: "string",
            description:
              "Optional existing draft phase id to start research on (e.g. a sub-phase from split_phase). Omit to create a new phase.",
          },
          dependsOn: {
            type: "array",
            items: { type: "string" },
            description: "Optional phase ids this phase depends on",
          },
        },
        required: ["projectId", "description"],
      },
    },
{
      name: "split_phase",
      description:
        "Split one over-broad phase into N narrower phases. Marks the original phase superseded and creates N fresh draft phases chained by dependsOn (the first inherits the original's dependencies; each subsequent depends on the previous). Use when a plan was promoted too broadly and request_changes cannot trim the scope.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          phaseId: { type: "string" },
          parts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                description: { type: "string" },
              },
              required: ["description"],
            },
            description: "The N narrower phases to create (at least 2)",
          },
        },
        required: ["projectId", "phaseId", "parts"],
      },
    },
{
      name: "set_phase_dependencies",
      description:
        "Re-point a phase's dependsOn list (phase bookkeeping). Use to repair a broken dependency chain — e.g. after a duplicate phase, re-point the stale sub-phase's dependents to the canonical phase. Requires phaseId and the full new dependsOn array (may be empty).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          phaseId: { type: "string" },
          dependsOn: {
            type: "array",
            items: { type: "string" },
            description: "The full new dependency list (may be empty)",
          },
        },
        required: ["projectId", "phaseId", "dependsOn"],
      },
    },
{
      name: "list_runs",
      description: "List runs for a single project (required projectId)",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "list_phases",
      description: "List phases for a single project",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "get_run",
      description:
        "Get a run by id (stage, phase, log tail metadata, diagnosis with failingStep.stepId, operator_suggestions, verify_steps / verify_first_failure when develop verify has run).",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
        },
        required: ["runId"],
      },
    },
{
      name: "wait_for_run",
      description:
        "Poll a run until it leaves researching/drafting/designing/developing (or times out). Use after start_change / start_development / start_design instead of repeating get_run. Returns the settled stage (in_review, complete, blocked, failed, …) or timedOut still busy.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
          timeoutMs: {
            type: "number",
            description: "How long to wait (default 90000, max 180000).",
          },
        },
        required: ["runId"],
      },
    },
{
      name: "get_run_steps",
      description:
        "List structured develop verify steps for a run (id, name, command, exitCode, ok, outputExcerpt) plus firstFailure. Prefer this over scraping logs after a blocked/failed develop verify. Diagnose, then call retry_verify (full suite) or retry_development (coding+verify+merge).",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
        },
        required: ["runId"],
      },
    },
{
      name: "get_phase_status",
      description:
        "Phase status + design completeness (needed/complete/hasUiSpec) + latest failure diagnosis / operator suggestions + handoff summary for a project phase. A request_changes revision that changes what the phase delivers updates phase.description to the revised intent contract. PHASE.md remains the execution contract (phase.success_criteria / get_run.phase_doc).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          phaseId: { type: "string" },
        },
        required: ["projectId", "phaseId"],
      },
    },
{
      name: "get_operator_suggestions",
      description:
        "Structured operator actions for the latest blocked/failed develop run (or a specific phase/run). Also returns handoffFollowUps from completed phases (ready start_change briefs) and estateNotes (research-surfaced constraints). Use this to tell the human how to fix env/keys/services — do not invent worktree-only product workarounds.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          phaseId: { type: "string" },
          runId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "get_development_report",
      description:
        "Post-dev status report after develop completes, blocks, or is interrupted: requirements met/unmet, operator requirements, knowledge, next steps, merge state. Call after start_development finishes to brief the human. Prefer runId when known.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          phaseId: { type: "string" },
          runId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "submit_review",
      description:
        "Approve or request changes on an in_review research/draft. decision=approve accepts PHASE.md so coding can start. decision=request_changes LLM-classifies feedback to RESEARCH.md and/or PHASE.md, verifies edits landed, and persists revision_outcome on the run (get_run.revision_outcome) plus planning diagnosis when revision fails. Chat should call this (gated) instead of sending the operator to the dashboard. Confirming start_development while still in_review also accepts the review, then starts coding.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
          decision: {
            type: "string",
            enum: ["approve", "request_changes"],
          },
          feedback: {
            type: "string",
            description: "Required context when requesting changes.",
          },
        },
        required: ["runId", "decision"],
      },
    },
{
      name: "advance_run",
      description:
        "Walk a parked run until work is actually running. in_review → approve review → start_development (start_design if required). Use when the operator says go ahead / accept / start development / continue. Does not auto-merge. Stops at researching/drafting/designing/developing, complete, blocked, failed, or interrupted.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
        },
        required: ["runId"],
      },
    },
{
      name: "start_design",
      description:
        "Optional design stage for UI/brand phases: UI-SPEC/tokens + Ollama image gen + vision review (capability-routed). Ends in design_complete (not accepted). Skip for non-visual phases. Run after approve, before start_development (path B). Idempotent when design is already complete unless force=true. If the run is still in_review, this accepts the review first.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
          force: {
            type: "boolean",
            description:
              "When true, re-run design even if DESIGN_COMPLETE + UI-SPEC already exist.",
          },
        },
        required: ["runId"],
      },
    },
{
      name: "start_development",
      description:
        "Starts coding from accepted (path A, no design) or design_complete (path B). If the run is still in_review, this accepts the research review first, then starts coding — the operator does not need a separate dashboard Approve. For UI/brand phases still lacking design, run start_design first (or pass autoDesign: true). Returns design_required if design is needed and incomplete. After it finishes, call get_development_report for operator requirements and knowledge. Use submit_review when they only want to approve or request changes without coding.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
          autoDesign: {
            type: "boolean",
            description:
              "When true, run the design stage first if the phase needs it, then coding.",
          },
        },
        required: ["runId"],
      },
    },
{
      name: "retry_development",
      description:
        "Retry development for a blocked/interrupted/failed run (coding + verify + merge). For re-running Automated Checks only after a diagnose pass, use retry_verify instead.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
        },
        required: ["runId"],
      },
    },
{
      name: "retry_verify",
      description:
        "Re-run the full develop verify suite in the phase worktree (no coding agent, no merge). Allowed when stage is blocked/failed/interrupted. Returns ok, firstFailure, stepsSummary, and steps. Use get_run_steps to inspect; use retry_development when coding or merge is needed.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
        },
        required: ["runId"],
      },
    },
{
      name: "retry_root_verify",
      description:
        "Re-run post-merge success checks on the project root only (no coding, no merge). Use when handoff.merge.autoMerged is true but root verify failed after merge. Allowed when stage is blocked/failed/interrupted. Returns ok, stage, firstFailure, stepsSummary, and steps.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
        },
        required: ["runId"],
      },
    },
{
      name: "retry_draft",
      description:
        "Retry the failing planning leg(s) when RESEARCH.md is solid. If the persisted diagnosis has open research-attributed gaps (faultLeg research/both), the research leg re-runs first (budget-gated, seeded with those gaps), then the draft; otherwise it re-runs the PHASE.md draft only. Allowed when run stage is failed or interrupted. Prefer this over rerun_research when research succeeded but draft failed.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
        },
        required: ["runId"],
      },
    },
{
      name: "rerun_research",
      description:
        "Re-run research (and draft) for an existing failed/interrupted planning run. Greenfield — always runs the research agent, bypassing the solid-RESEARCH skip. Returns 202 with stage researching/drafting.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
        },
        required: ["runId"],
      },
    },
{
      name: "discard_run",
      description:
        "Tombstone a phase that should not ship. Supersedes the phase, interrupts the run, and returns a design loop that had not finished development to accepted. Refuses a completed phase.",
      inputSchema: {
        type: "object",
        properties: {
          runId: { type: "string" },
          reason: { type: "string" },
        },
        required: ["runId"],
      },
    },
{
      name: "wait_for_live_turn",
      description:
        "Bounded wait for a running plan/marketing/design turn after a loop start/continue returned {status:'running'}. Pass turnId, or projectId + kind + loopId (kind: plan_loop | marketing_loop | design_loop). Default 25000 ms, max 45000. Returns liveTurn.status + recent progress; when status is done, read the loop with plan_loop_get / marketing_loop_get / design_loop_get. Never starts or aborts a turn.",
      inputSchema: {
        type: "object",
        properties: {
          turnId: {
            type: "string",
            description: "Turn id from a running envelope (or plan_loop_get liveTurn.turnId).",
          },
          projectId: { type: "string" },
          kind: {
            type: "string",
            description: "plan_loop | marketing_loop | design_loop",
          },
          loopId: { type: "string" },
          timeoutMs: { type: "number" },
        },
        required: [],
      },
    },
{
      name: "stop_session",
      description:
        "Interrupt an in-flight interactive turn (ask, agent, design_loop, or plan_loop). Use when the turn is looping, too slow, or the operator wants to redirect. Returns immediately; the streaming tool call ends with code interrupted.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          kind: {
            type: "string",
            enum: ["ask", "agent", "design_loop", "plan_loop", "marketing_loop"],
          },
          id: {
            type: "string",
            description: "askId / agentId / loopId for that kind",
          },
        },
        required: ["projectId", "kind", "id"],
      },
    },
{
      name: "preview_change_intent",
      description:
        "Dry-run Change Intent extraction (uiMount, engagement, interaction contract). With checkPhaseDoc:true, runs LLM-refined PHASE↔Intent alignment (judgeIntentAlignmentViaLlm on classification role; deterministic regex flags candidates, judge arbitrates). Response phaseAlign includes ok, issues (blockers), and warnings (deterministic gaps rejected by the judge). Does not write files.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          description: {
            type: "string",
            description: "Operator request text to score",
          },
          phaseId: {
            type: "string",
            description: "Optional phase for refinementOf exclude + PHASE align",
          },
          checkPhaseDoc: {
            type: "boolean",
            description:
              "When true, run phaseDocAlignsWithChangeIntentAsync on PHASE.md (LLM judge when classification role is bound)",
          },
        },
        required: ["projectId", "description"],
      },
    },
{
      name: "reconcile_blueprint",
      description:
        "Reconcile BLUEPRINT.md (dedupe BDs, intent-aware mount GC, rebuild Live decisions). Defaults to dryRun=true (no write).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          phaseId: {
            type: "string",
            description: "Optional phase INTENT for mount preference",
          },
          dryRun: {
            type: "boolean",
            description: "Default true — set false to write BLUEPRINT.md",
          },
        },
        required: ["projectId"],
      },
    },
{
      name: "audit_ui_gates",
      description:
        "Operator smoke for UI engagement gates: Intent preview, PHASE alignment, dry-run Blueprint reconcile, pass/fail checks. Does not write files.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          description: {
            type: "string",
            description: "Optional operator text (else uses phase description)",
          },
          phaseId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
];
