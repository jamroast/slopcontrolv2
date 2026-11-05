import assert from "node:assert/strict";
import { describe, it } from "../test-api.js";
import { RunStageSchema, type RunStage } from "@slopcontrol/types";
import {
  ADVANCE_EVENT_TYPES,
  decideAdvance,
  eventForType,
  parseAdvanceEvent,
  type AdvanceDecision,
  type AdvanceEventType,
} from "./lifecycle-policy.js";

type Expected = { kind: AdvanceDecision["kind"]; tool?: string };

const EXPECTED = {
  idle: {
    proceed: { kind: "stop" },
    command_ok: { kind: "stop" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  researching: {
    proceed: { kind: "working" },
    command_ok: { kind: "working" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  drafting: {
    proceed: { kind: "working" },
    command_ok: { kind: "working" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  in_review: {
    proceed: { kind: "dispatch", tool: "submit_review" },
    command_ok: { kind: "dispatch", tool: "submit_review" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  accepted: {
    proceed: { kind: "dispatch", tool: "start_development" },
    command_ok: { kind: "dispatch", tool: "start_development" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  designing: {
    proceed: { kind: "working" },
    command_ok: { kind: "working" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  design_complete: {
    proceed: { kind: "dispatch", tool: "start_development" },
    command_ok: { kind: "dispatch", tool: "start_development" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  developing: {
    proceed: { kind: "working" },
    command_ok: { kind: "working" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  complete: {
    proceed: { kind: "stop" },
    command_ok: { kind: "stop" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  blocked: {
    proceed: { kind: "stop" },
    command_ok: { kind: "stop" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  failed: {
    proceed: { kind: "stop" },
    command_ok: { kind: "stop" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
  interrupted: {
    proceed: { kind: "dispatch", tool: "retry_development" },
    command_ok: { kind: "dispatch", tool: "retry_development" },
    design_required: { kind: "dispatch", tool: "start_design" },
    review_required: { kind: "dispatch", tool: "submit_review" },
    already_running: { kind: "working" },
    planning_deadlock: { kind: "stop" },
    unknown_error: { kind: "stop" },
  },
} as const satisfies Record<RunStage, Record<AdvanceEventType, Expected>>;

describe("decideAdvance matrix", () => {
  it("covers every RunStage × AdvanceEvent", () => {
    for (const stage of RunStageSchema.options) {
      for (const eventType of ADVANCE_EVENT_TYPES) {
        const expected = EXPECTED[stage][eventType];
        const actual = decideAdvance(stage, eventForType(eventType));
        assert.equal(
          actual.kind,
          expected.kind,
          `${stage} + ${eventType} kind`,
        );
        if (expected.kind === "dispatch") {
          assert.equal(
            actual.kind === "dispatch" ? actual.tool : "",
            expected.tool,
            `${stage} + ${eventType} tool`,
          );
        }
      }
    }
  });

  it("proceed from accepted uses autoDesign", () => {
    const d = decideAdvance("accepted", { type: "proceed" });
    assert.equal(d.kind, "dispatch");
    if (d.kind === "dispatch") {
      assert.equal(d.args.autoDesign, true);
    }
  });

  it("interrupted recovery dispatches retry_development without completing", () => {
    for (const type of ["proceed", "command_ok"] as const) {
      const d = decideAdvance("interrupted", { type });
      assert.equal(d.kind, "dispatch");
      if (d.kind === "dispatch") {
        assert.equal(d.tool, "retry_development");
        // The dispatch never asks the run to complete; only the follow-up
        // develop loop (startDevelopment → finishDevelop("complete")) does.
        assert.notEqual(d.tool, "complete");
        assert.equal(d.args.stage, undefined);
      }
    }
    // A terminal interrupted run is never advanced to complete by policy.
    const complete = decideAdvance("interrupted", {
      type: "unknown_error",
      detail: "boom",
    });
    assert.equal(complete.kind, "stop");
    assert.equal(decideAdvance("complete", { type: "proceed" }).kind, "stop");
  });
});

describe("parseAdvanceEvent", () => {
  it("prefers structured error codes over free text", () => {
    assert.equal(
      parseAdvanceEvent('ERROR:\n{"error":"design_required"}').type,
      "design_required",
    );
    assert.equal(
      parseAdvanceEvent(JSON.stringify({ error: "development_in_progress" }))
        .type,
      "already_running",
    );
    assert.equal(
      parseAdvanceEvent(
        '{"error":"Phase must be accepted or design_complete before development can start","stage":"in_review"}',
      ).type,
      "review_required",
    );
    assert.equal(parseAdvanceEvent("nope").type, "unknown_error");
  });

  it("maps the planning_deadlock 409 to a deadlock event", () => {
    const event = parseAdvanceEvent(
      'ERROR:\n{"error":"planning_deadlock","message":"The planning loop is in a judgement deadlock"}',
    );
    assert.equal(event.type, "planning_deadlock");
  });
});

describe("planning deadlock policy", () => {
  it("stops and refuses another blind retry_draft", () => {
    const decision = decideAdvance(
      "failed",
      eventForType("planning_deadlock", "planning_deadlock 409"),
    );
    assert.equal(decision.kind, "stop");
    if (decision.kind === "stop") {
      assert.match(decision.reason, /Planning deadlock/);
      assert.match(decision.reason, /Do NOT call retry_draft/);
    }
  });
});
