import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, after } from "node:test";
import {
  acceptPlanLoop,
  applyPlanAcceptanceTicks,
  assertPlanLoopVersionAcceptable,
  bindAcceptedPlanLoopToPhase,
  createPlanLoopMeta,
  defaultPlanScope,
  extractPlanDocument,
  failurePlanDocument,
  formatPlanWroteReply,
  formatPlanLoopReviseBlock,
  invalidatePlanLoopVersion,
  isPlanLoopFailureOrScaffoldDocument,
  PLAN_LOOP_SCAFFOLD_ACCEPT_ERROR,
  planDocumentSuspiciousShrink,
  scaffoldPlanDocument,
  readPlanLoopAcceptance,
  seedPlanLoopAcceptance,
  selectPlanLoopRead,
  summarizePlanLoopProgress,
  validatePlanDocument,
  writePlanLoopAcceptance,
  writePlanLoopMeta,
  writePlanLoopVersion,
} from "./plan-loop.js";
import { applyPlanContinueScope } from "./plan-continue-intent.js";
import {
  compilePlanPackFromAccept,
  formatPlanPackPromptBlock,
  formatPhaseBoundPlanPromptBlock,
  readPhasePlanPack,
  phaseDescriptionFromPlanPack,
} from "./plan-pack.js";

const GOOD_PLAN = `# Plan — composer submit

## Goal

Make the chat composer fill and submit reliably.

## Constraints

- Keep existing mount in chat-side-panel
- No brand redesign

## In scope

- Composer submit path
- Error surfacing

## Out of scope

- Marketing landing
- Theme toggle

## Approach

1. Trace submit handler
2. Fix toolName / fill path
3. Add regression check

## Likely areas

- src/components/chat/form-bubble.tsx
- src/components/chat/chat-side-panel.tsx

## Success criteria

- Fill + submit works at composer mount
- Automated check covers the path

## Risks & open questions

- Confirm AI SDK tool part shape in current deps

## Handoff notes

- Do not reinterpret Goal as a chip-only taxonomy change

PLAN_COMPLETE
`;

describe("plan-loop", () => {
  const roots: string[] = [];
  after(() => {
    for (const r of roots) {
      try {
        rmSync(r, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
  });

  it("validatePlanDocument accepts complete plan", () => {
    const v = validatePlanDocument(GOOD_PLAN);
    assert.equal(v.ok, true);
  });

  it("validatePlanDocument rejects missing sections", () => {
    const v = validatePlanDocument("# Plan\n\n## Goal\n\nOnly goal\n");
    assert.equal(v.ok, false);
    assert.ok(v.missing.includes("In scope"));
  });

  it("extractPlanDocument finds fenced markdown", () => {
    const raw = `Here is the plan:\n\`\`\`markdown\n${GOOD_PLAN}\n\`\`\`\nPLAN_COMPLETE`;
    const plan = extractPlanDocument(raw);
    assert.ok(plan);
    assert.match(plan!, /## Goal/);
  });

  it("formatPlanLoopReviseBlock default cap fits a 13k plan uncut", () => {
    // Regression: the old 12k cap cut a 13,081-char plan mid-Risks and hid
    // Handoff notes entirely — the model then abbreviated what it couldn't see.
    const body = "- bullet with some text to pad the line out\n".repeat(300);
    const plan = `# Plan — x\n\n## Goal\n\nG\n\n## Approach\n\n${body}\n## Handoff notes\n\n- deps: @x/y@1.0.0\n`;
    assert.ok(plan.length > 12_000);
    const block = formatPlanLoopReviseBlock({ previousPlan: plan });
    assert.ok(block.includes("## Handoff notes"));
    assert.ok(block.includes("- deps: @x/y@1.0.0"));
    assert.ok(!block.includes("[truncated prior PLAN.md]"));
  });

  it("planDocumentSuspiciousShrink flags a gutted surgical continue", () => {
    // 78-line prior → 37-line incoming (the jamauth v3→v4 regression).
    const prior = `# Plan\n\n## Goal\n\nG\n${"- line\n".repeat(72)}`;
    const incoming = `# Plan\n\n## Goal\n\nG\n${"- line\n".repeat(31)}`;
    const res = planDocumentSuspiciousShrink({ incoming, prior });
    assert.equal(res.shrunk, true);
    assert.ok(res.lineRatio < 0.6);
    assert.ok(res.byteRatio < 0.6);
  });

  it("planDocumentSuspiciousShrink passes normal edits and tiny priors", () => {
    const prior = `# Plan\n\n## Goal\n\nG\n${"- line\n".repeat(72)}`;
    const edited = `# Plan\n\n## Goal\n\nG\n${"- line\n".repeat(70)}- new line\n- another\n`;
    assert.equal(
      planDocumentSuspiciousShrink({ incoming: edited, prior }).shrunk,
      false,
    );
    // Tiny priors are noisy — never guard them.
    const tiny = "# Plan\n\n## Goal\n\nG\n";
    assert.equal(
      planDocumentSuspiciousShrink({ incoming: "# Plan\n", prior: tiny }).shrunk,
      false,
    );
    // Missing sides never flag.
    assert.equal(
      planDocumentSuspiciousShrink({ incoming: "", prior }).shrunk,
      false,
    );
  });

  it("accept writes PLAN_PACK; bind copies to phase", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-plan-"));
    roots.push(root);
    const meta = createPlanLoopMeta({
      projectId: "p1",
      brief: "Fix composer submit",
    });
    writePlanLoopMeta(root, meta);
    writePlanLoopVersion({
      projectRoot: root,
      loopId: meta.id,
      version: 1,
      plan: GOOD_PLAN,
      notes: "ok",
      request: meta.brief,
    });
    seedPlanLoopAcceptance({
      projectRoot: root,
      loopId: meta.id,
      version: 1,
    });
    const accepted = acceptPlanLoop(root, meta.id, 1, {
      acceptedFeatureIds: ["goal", "scope", "success"],
    });
    assert.equal(accepted.status, "accepted");
    assert.equal(
      existsSync(
        join(root, ".slopcontrol", "plan-loops", meta.id, "PLAN_PACK.json"),
      ),
      true,
    );
    const pack = compilePlanPackFromAccept({
      projectRoot: root,
      loopId: meta.id,
      version: 1,
      acceptance: {
        version: 1,
        features: [
          { id: "goal", label: "Goal", accepted: true },
          { id: "scope", label: "Scope", accepted: true },
          { id: "success", label: "Success", accepted: true },
        ],
      },
    });
    assert.match(pack.goal, /composer/i);
    assert.ok(pack.likelyAreas.some((a) => /form-bubble/i.test(a)));
    assert.match(formatPlanPackPromptBlock(pack), /PLAN CONTRACT/);
    assert.match(phaseDescriptionFromPlanPack(pack), /Success criteria/);

    mkdirSync(join(root, ".slopcontrol", "phases", "01-composer"), {
      recursive: true,
    });
    bindAcceptedPlanLoopToPhase({
      projectRoot: root,
      loopId: meta.id,
      phaseId: "01-composer",
    });
    assert.equal(
      existsSync(
        join(
          root,
          ".slopcontrol",
          "phases",
          "01-composer",
          "plan",
          "PLAN.md",
        ),
      ),
      true,
    );
    const phasePack = readPhasePlanPack(root, "01-composer");
    assert.ok(phasePack);
    assert.match(phasePack!.planPath, /phases\/01-composer\/plan\/PLAN\.md/);
    const planBody = readFileSync(
      join(root, ".slopcontrol", "phases", "01-composer", "plan", "PLAN.md"),
      "utf-8",
    );
    assert.match(planBody, /## Success criteria/);
    const bound = formatPhaseBoundPlanPromptBlock({
      projectRoot: root,
      phaseId: "01-composer",
    });
    assert.match(bound, /PLAN CONTRACT/);
    assert.match(bound, /form-bubble/);
  });

  it("acceptAllFeatures ticks the full checklist when none were passed", () => {
    const root = mkdtempSync(join(tmpdir(), "plan-loop-accept-all-"));
    roots.push(root);
    const meta = createPlanLoopMeta({
      projectId: "p1",
      brief: "Fix composer submit",
    });
    writePlanLoopMeta(root, meta);
    writePlanLoopVersion({
      projectRoot: root,
      loopId: meta.id,
      version: 1,
      plan: GOOD_PLAN,
      notes: "ok",
      request: meta.brief,
    });
    seedPlanLoopAcceptance({
      projectRoot: root,
      loopId: meta.id,
      version: 1,
    });
    const accepted = acceptPlanLoop(root, meta.id, 1, {
      acceptAllFeatures: true,
    });
    assert.equal(accepted.status, "accepted");
  });

  it("summarizePlanLoopProgress guides open loops without ticks", () => {
    const meta = createPlanLoopMeta({ projectId: "p1", brief: "x" });
    const progress = summarizePlanLoopProgress({
      meta: { ...meta, currentVersion: 1 },
      acceptance: {
        version: 1,
        features: [{ id: "goal", label: "Goal", accepted: false }],
      },
      hasPlan: true,
    });
    assert.ok(progress.blockers.length > 0);
    assert.match(progress.nextStep, /plan_loop_continue/);
    assert.match(progress.nextStep, /plan_loop_accept/);
  });

  it("scaffoldPlanDocument includes required sections", () => {
    const s = scaffoldPlanDocument({
      brief: "Spike auth",
      scope: {
        kind: "spike",
        focus: "auth",
        preserve: ["billing"],
        source: "start",
      },
    });
    assert.equal(validatePlanDocument(s).ok, true);
  });

  it("rejects accept/bind when usedScaffold or failure plan fingerprints", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-plan-scaffold-"));
    roots.push(root);
    const fail = failurePlanDocument({
      brief: "Theme toggle on landing",
      errorDetail: "empty agent plan after repair",
    });
    assert.equal(isPlanLoopFailureOrScaffoldDocument(fail), true);
    assert.equal(validatePlanDocument(fail).ok, true);

    const meta = createPlanLoopMeta({
      projectId: "p1",
      brief: "Theme toggle on landing",
    });
    writePlanLoopMeta(root, meta);
    writePlanLoopVersion({
      projectRoot: root,
      loopId: meta.id,
      version: 1,
      plan: fail,
      notes: "Failure plan — empty agent output after repair",
      request: meta.brief,
      usedScaffold: true,
      error: "Failure plan — empty agent output after repair",
    });
    seedPlanLoopAcceptance({
      projectRoot: root,
      loopId: meta.id,
      version: 1,
    });
    assert.throws(
      () =>
        acceptPlanLoop(root, meta.id, 1, {
          acceptedFeatureIds: ["goal", "scope", "success"],
        }),
      (err: unknown) =>
        err instanceof Error &&
        err.message.includes(PLAN_LOOP_SCAFFOLD_ACCEPT_ERROR),
    );

    // Fingerprint alone (usedScaffold false) still blocks
    writePlanLoopVersion({
      projectRoot: root,
      loopId: meta.id,
      version: 2,
      plan: fail,
      notes: "fail",
      request: meta.brief,
      usedScaffold: false,
    });
    seedPlanLoopAcceptance({
      projectRoot: root,
      loopId: meta.id,
      version: 2,
    });
    assert.throws(
      () =>
        acceptPlanLoop(root, meta.id, 2, {
          acceptedFeatureIds: ["goal", "scope", "success"],
        }),
      /plan_loop_retry/,
    );

    // Force-accepted meta status + bind still rejects
    writePlanLoopMeta(root, {
      ...meta,
      status: "accepted",
      acceptedVersion: 1,
      currentVersion: 1,
      updatedAt: new Date().toISOString(),
    });
    mkdirSync(join(root, ".slopcontrol", "phases", "01-theme"), {
      recursive: true,
    });
    assert.throws(
      () =>
        bindAcceptedPlanLoopToPhase({
          projectRoot: root,
          loopId: meta.id,
          phaseId: "01-theme",
        }),
      /plan_loop_retry/,
    );
  });

  it('assertPlanLoopVersionAcceptable throws on a version whose meta has status: "invalid"', () => {
    const root = mkdtempSync(join(tmpdir(), "slop-plan-invalid-version-"));
    roots.push(root);
    const meta = createPlanLoopMeta({
      projectId: "p1",
      brief: "Fix composer submit",
    });
    writePlanLoopMeta(root, meta);
    writePlanLoopVersion({
      projectRoot: root,
      loopId: meta.id,
      version: 1,
      plan: GOOD_PLAN,
      notes: "ok",
      request: meta.brief,
    });
    invalidatePlanLoopVersion({
      projectRoot: root,
      loopId: meta.id,
      version: 1,
      reason: "operator discarded the version",
    });

    assert.throws(
      () => assertPlanLoopVersionAcceptable(root, meta.id, 1),
      (err: unknown) =>
        err instanceof Error &&
        /invalid/i.test(err.message) &&
        /plan_loop_retry/.test(err.message),
    );

    // Accept refuses the discarded version too (store-side choke point).
    assert.throws(
      () =>
        acceptPlanLoop(root, meta.id, 1, {
          acceptedFeatureIds: ["goal"],
        }),
      /invalid/i,
    );
  });

  it("a malformed features[] entry (missing/empty id) is rejected before writePlanLoopAcceptance", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-plan-malformed-features-"));
    roots.push(root);
    const meta = createPlanLoopMeta({
      projectId: "p1",
      brief: "Fix composer submit",
    });
    writePlanLoopMeta(root, meta);
    writePlanLoopVersion({
      projectRoot: root,
      loopId: meta.id,
      version: 1,
      plan: GOOD_PLAN,
      notes: "ok",
      request: meta.brief,
    });
    const acceptancePath = join(
      root,
      ".slopcontrol",
      "plan-loops",
      meta.id,
      "ACCEPTANCE.json",
    );

    // Missing id is rejected at the tick-shaping boundary.
    assert.throws(
      () =>
        applyPlanAcceptanceTicks({
          features: [],
          nextFeatures: [
            { label: "No id", accepted: true } as unknown as {
              id: string;
              label: string;
              accepted: boolean;
            },
          ],
        }),
      /Invalid acceptance features/,
    );

    // An empty id never reaches ACCEPTANCE.json.
    assert.equal(existsSync(acceptancePath), false);
    assert.throws(
      () =>
        writePlanLoopAcceptance(root, meta.id, {
          version: 1,
          features: [{ id: "   ", label: "Blank id", accepted: true }],
        }),
      /Invalid acceptance features/,
    );
    assert.equal(existsSync(acceptancePath), false);

    // acceptPlanLoop refuses malformed input before persisting it as a tick.
    assert.throws(
      () =>
        acceptPlanLoop(root, meta.id, 1, {
          features: [
            { id: "", label: "Blank id", accepted: true },
          ],
        }),
      /Invalid acceptance features/,
    );
    const persisted = readPlanLoopAcceptance(root, meta.id);
    assert.ok(
      (persisted?.features ?? []).every(
        (feature) => typeof feature.id === "string" && feature.id.trim(),
      ),
      JSON.stringify(persisted),
    );
  });

  it("defaultPlanScope ignores fix-the-catalogue in large feature briefs", () => {
    const brief =
      "Build provider config for JamPress. Fix the catalogue/registry auth mismatch for mcp-http connectors.";
    const scope = defaultPlanScope(brief, "start");
    assert.notEqual(scope.kind, "bugfix");
    assert.notEqual(scope.focus, "http");
    assert.equal(scope.focus, "provider-config");
  });

  it("selectPlanLoopRead keeps planTotalChars when the body is omitted", () => {
    const stored = "# Plan\n\n## Goal\nShip the mark.\n";
    const hidden = selectPlanLoopRead({
      storedPlan: stored,
      includePlan: false,
    });
    assert.equal(hidden.plan, null);
    assert.equal(hidden.planOmitted, true);
    assert.equal(hidden.planPresent, true);
    assert.equal(hidden.planTotalChars, stored.length);
    const missing = selectPlanLoopRead({
      storedPlan: null,
      includePlan: false,
    });
    assert.equal(missing.planTotalChars, 0);
    assert.equal(missing.planOmitted, false);
    assert.equal(missing.planPresent, false);
  });

  it("formatPlanWroteReply records the written length without pasting the plan", () => {
    const plan = "# Plan\n\n## Goal\nDo the thing.\n";
    const reply = formatPlanWroteReply(2, plan, "Summary only.");
    assert.match(reply, /Wrote PLAN.md v2 \(\d+ chars\)\./);
    assert.match(reply, /Summary only\./);
    assert.ok(!reply.includes("## Goal"));
  });

  it("continue scope keeps kind and focus when the message mentions api and oauth", () => {
    const current = {
      kind: "feature" as const,
      focus: "mcp-parity",
      preserve: [] as string[],
      source: "start" as const,
    };
    const message =
      "Rewrite the plan. Cover the /api/admin routes and oauth client rotation.";
    assert.match(message, /api/);
    assert.match(message, /oauth/);
    const kept = applyPlanContinueScope({
      current,
      intent: {
        scope: "full_revise",
        sections: ["Goal"],
        needsInvestigation: true,
        notes: message,
      },
    });
    assert.equal(kept.kind, "feature");
    assert.equal(kept.focus, "mcp-parity");
    const patched = applyPlanContinueScope({
      current,
      intent: {
        scope: "full_revise",
        sections: ["Goal"],
        focus: "scope-enforcement",
        needsInvestigation: true,
        notes: "",
      },
    });
    assert.equal(patched.kind, "feature");
    assert.equal(patched.focus, "scope-enforcement");
    assert.equal(patched.source, "continue");
  });

});
