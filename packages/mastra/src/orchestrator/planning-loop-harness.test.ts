import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, it } from "node:test";
import type { Agent } from "@mastra/core/agent";
import {
  readLatestDiagnosisForPhase,
  readPhaseDoc,
  validatePhaseDocForDev,
} from "@slopcontrol/artifacts";
import { LlmRegistry } from "@slopcontrol/llm";
import type { Phase, Project, Run } from "@slopcontrol/types";
import { ChangeOrchestrator, type OrchestratorAgents } from "./index.js";

/**
 * Planning-loop harness (no network, no real agents).
 *
 * Drives the real research → draft → judge legs with stub agents and a canned
 * judge queue, then asserts the loop machinery that failed phase 197:
 *   1. the judge receives the deterministic `Automated Check targets` block
 *      (existing paths grounded, File-Changes-declared paths marked NEW);
 *   2. a research-fault verdict is persisted and reaches the NEXT research
 *      prompt as numbered gaps (not silently dropped by a retry);
 *   3. a legitimate `|`-alternation grep is not rejected as a brittle chain;
 *   4. the loop converges to in_review once the draft satisfies the judge.
 */

const PHASE_ID = "01-demo";
const DESCRIPTION = "Add a status widget to the dashboard and prove it renders.";

const RESEARCH_MD = `# RESEARCH — Phase 01: status widget

Date: 2026-10-20

## Summary

The dashboard shell lives in \`src/dashboard.tsx\`; add the widget there.

## Relevant files

- \`src/dashboard.tsx\` — mount point
- \`tests/unit/widget.test.ts\` — new regression suite

## Check targets (verified)

- exists: src/dashboard.tsx
- exists: tests/unit/widget.test.ts
- exists: docs/llms-full.txt

RESEARCH_COMPLETE
`;

const RESEARCH_V2_MD = RESEARCH_MD.replace(
  "- exists: docs/llms-full.txt",
  '- exists: docs/llms-full.txt\n- literal string quoted: "status widget"',
);

const PHASE_MD = `# Phase 01 — Status widget

## Scope

Mount a status widget in the dashboard shell.

## File Changes

| Path | Action |
| --- | --- |
| src/dashboard.tsx | EDIT |
| tests/unit/widget.test.ts | NEW |

## Build Order

1. Export a \`StatusWidget\` component.
2. Mount it in \`src/dashboard.tsx\`.

## Success Criteria

- The dashboard renders \`StatusWidget\`.
- The regression suite passes and proves the render.

## Automated Checks

\`\`\`bash
set -euo pipefail
grep -qF 'StatusWidget' src/dashboard.tsx || exit 1
grep -qE 'AssertionError|expected .* to be|expected .* not to be' tests/unit/widget.test.ts || exit 1
npx vitest run tests/unit/widget.test.ts || exit 1
\`\`\`

## Blueprint Deltas

- **BD-01-1 — Dashboard widgets mount in the dashboard shell.** New widgets are composed in \`src/dashboard.tsx\`, never in the page router.

PHASE_COMPLETE
`;

/** Second-leg draft: judge-visible marker in Scope (any prompt variant sees it). */
const PHASE_MD_V2 = PHASE_MD.replace(
  "Mount a status widget in the dashboard shell.\n",
  "Mount a status widget in the dashboard shell. Widget state is read-only in v1.\n",
);

type JudgeVerdict = {
  ok: boolean;
  gaps?: string[];
  suggestedFixes?: string[];
  researchFaults?: string[];
  draftFaults?: string[];
  resolvedGaps?: string[];
  gapsDetailed?: Array<{ gap: string; section: string }>;
};

type Captured = { system: string; user: string };

/** Minimal Agent stub: mirrors write_file + final text like the real agent. */
function stubAgent(
  onGenerate: (prompt: string) => string,
  calls: string[],
  writeTo?: string,
): Agent {
  const run = (prompt: string) => {
    calls.push(prompt);
    const text = onGenerate(prompt);
    if (writeTo) {
      mkdirSync(dirname(writeTo), { recursive: true });
      writeFileSync(writeTo, text);
    }
    return { text, finishReason: "stop" };
  };
  return {
    id: "stub",
    name: "Stub Agent",
    model: { defaultParams: { maxTokens: 8192 } },
    generate: async (prompt: string) => run(prompt),
    stream: async (prompt: string) => run(prompt),
  } as unknown as Agent;
}

function fakeRegistry(dir: string, opts?: { withFallback?: boolean }): LlmRegistry {
  const path = join(dir, "endpoints.json");
  writeFileSync(
    path,
    JSON.stringify({
      endpoints: [
        {
          id: "fake",
          label: "fake",
          baseUrl: "http://127.0.0.1:9/v1",
          apiType: "openai-chat",
          modelId: "fake-model",
          capabilities: { chat: true, vision: false, imageGen: false },
        },
        // A distinct model the supervisor role binds to — resolves as the
        // judge fallback endpoint (the rejection arbiter's independent
        // second judgement). Absent unless the test opts in: production
        // behaviour with no fallback is "arbiter skipped, logged".
        ...(opts?.withFallback
          ? [
              {
                id: "fake-fallback",
                label: "fake-fallback",
                baseUrl: "http://127.0.0.1:9/v1",
                apiType: "openai-chat",
                modelId: "fake-fallback-model",
                capabilities: { chat: true, vision: false, imageGen: false },
              },
            ]
          : []),
      ],
      roles: {
        research: { endpointId: "fake" },
        planning: { endpointId: "fake" },
        classification: { endpointId: "fake" },
        judge: { endpointId: "fake" },
        ask: { endpointId: "fake" },
        supervisor: opts?.withFallback
          ? { endpointId: "fake-fallback" }
          : { endpointId: "fake" },
        coding: { endpointId: "fake" },
        design: { endpointId: "fake" },
      },
    }),
    "utf-8",
  );
  return LlmRegistry.fromFile(path);
}

function chatReply(content: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: { content: JSON.stringify(content) },
          finish_reason: "stop",
        },
      ],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

type GapMatchDecision = {
  verdict: "same" | "new" | "contradicts";
  /** 1-based PRIORS index (required for same/contradicts). */
  matchesPriorIndex?: number;
  note?: string;
};

/**
 * Route LLM calls by system prompt. The phase-quality verdict is a function of
 * the DRAFT CONTENT (like a real judge), so transport retries — which resend
 * the prompt with an added "fix your JSON" note — get the same verdict.
 *
 * The gap reconciler + arbiter default to legacy-preserving behaviour (every
 * finding "new", every contested finding reproduced) so pre-reconciler tests
 * run unchanged; self-heal tests program them via `matchGaps` / `arbitrate`.
 */
function installFetchStub(opts: {
  judge: (input: { user: string }) => JudgeVerdict;
  judgeCalls: Captured[];
  /** Per NEW finding (N-index order): its classification. Default: all "new". */
  matchGaps?: (input: { user: string; newCount: number }) => GapMatchDecision[];
  /** Per contested finding (C-index order): reproduced? Default: all true. */
  arbitrate?: (input: { user: string; contestedCount: number }) => boolean[];
  arbiterCalls?: Captured[];
}): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async (
    _input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as {
      messages?: Array<{ role: string; content: string }>;
    };
    const messages = body.messages ?? [];
    const system =
      messages.find((m) => m.role === "system" || m.role === "developer")
        ?.content ?? "";
    const user = messages.find((m) => m.role === "user")?.content ?? "";

    if (system.includes("PHASE.md quality judge")) {
      opts.judgeCalls.push({ system, user });
      return chatReply(opts.judge({ user }));
    }
    if (system.includes("planning-gap reconciler")) {
      // Count N-items from our own prompt format (structural parse).
      const newSection = user.split("NEW findings to classify:")[1] ?? "";
      const newCount = newSection
        .split("\n")
        .filter((line) => /^N\d+\. /.test(line)).length;
      const decisions: GapMatchDecision[] = opts.matchGaps
        ? opts.matchGaps({ user, newCount })
        : Array.from({ length: newCount }, () => ({
            verdict: "new" as const,
          }));
      return chatReply({
        matches: decisions.map((decision, i) => ({
          gapIndex: i + 1,
          verdict: decision.verdict,
          ...(decision.matchesPriorIndex !== undefined
            ? { matchesPriorIndex: decision.matchesPriorIndex }
            : {}),
          ...(decision.note ? { note: decision.note } : {}),
        })),
      });
    }
    if (system.includes("independent rejection arbiter")) {
      opts.arbiterCalls?.push({ system, user });
      const contestedSection = user.split("Contested findings to verify:")[1] ?? "";
      const contestedCount = contestedSection
        .split("\n")
        .filter((line) => /^C\d+\. /.test(line)).length;
      const reproduced = opts.arbitrate
        ? opts.arbitrate({ user, contestedCount })
        : Array.from({ length: contestedCount }, () => true);
      return chatReply({
        verdicts: reproduced.map((flag, i) => ({
          gapIndex: i + 1,
          reproduced: flag,
          reason: flag ? "objectively present and fatal" : "not reproduced",
        })),
      });
    }
    if (system.includes("Change Intent alignment judge")) {
      return chatReply({
        aligned: true,
        gaps: [],
        suggestedLines: [],
        faultLeg: "none",
      });
    }
    if (system.includes("RESEARCH.md quality judge")) {
      return chatReply({ ok: true, gaps: [], suggestedFixes: [] });
    }
    if (system.includes("RESEARCH.md explicitly contradicts")) {
      return chatReply({ conflicts: [] });
    }
    if (system.includes("classify a software change request")) {
      return chatReply({
        title: "Status widget",
        goal: DESCRIPTION,
        uiMount: "n/a",
        changeKind: "backend",
        needsInteraction: false,
        mustNot: [],
      });
    }
    // Dependency-intent classification fails open by design; give it a no-op.
    if (system.includes("classify operator messages about reusing")) {
      return chatReply({ dependencies: [] });
    }
    throw new Error(`unrouted LLM call: ${system.slice(0, 120)}`);
  }) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

function makeProject(root: string): Project {
  return {
    id: "p1",
    name: "demo",
    rootPath: root,
    blueprintVersion: 1,
    createdAt: "",
    updatedAt: "",
  } as Project;
}

function makePhase(): Phase {
  return {
    id: PHASE_ID,
    title: "Status widget",
    description: DESCRIPTION,
  } as Phase;
}

function makeRun(): Run {
  const now = new Date().toISOString();
  return {
    id: "run-1",
    phaseId: PHASE_ID,
    projectId: "p1",
    stage: "researching",
    iterationCount: 0,
    createdAt: now,
    updatedAt: now,
    stageTimings: [],
  } as Run;
}

function writeFixture(root: string): void {
  const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
  mkdirSync(join(phaseDir, "plan"), { recursive: true });
  mkdirSync(join(root, ".slopcontrol", "runs", "run-1"), { recursive: true });
  writeFileSync(
    join(root, ".slopcontrol", "BLUEPRINT.md"),
    "# Blueprint\n\nDashboard shell in src/dashboard.tsx.\n",
  );
  writeFileSync(
    join(phaseDir, "INTENT.json"),
    `${JSON.stringify(
      {
        title: "Status widget",
        goal: DESCRIPTION,
        uiMount: "n/a",
        changeKind: "backend",
        refinementOf: [],
        supersedes: [],
        mustNot: [],
        rawDescription: DESCRIPTION,
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(join(phaseDir, "RESEARCH.md"), RESEARCH_MD);
  writeFileSync(
    join(phaseDir, "status.json"),
    `${JSON.stringify({ status: "draft" })}\n`,
  );
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(
    join(root, "src", "dashboard.tsx"),
    "export function Dashboard() {\n  return <main />;\n}\n",
  );
  writeFileSync(join(root, "docs", "llms-full.txt"), "status widget\n");
}

/* ------------------------------------------------------------------ */
/* Rust pilot: cargo project through the same planning loop.           */
/* ------------------------------------------------------------------ */

const RUST_DESCRIPTION =
  "Add a replay module that counts re-sent packets and prove it with a targeted cargo test.";

const RUST_RESEARCH_MD = `# RESEARCH — Phase 01: replay counter

Date: 2026-10-22

## Summary

The parser API lives in \`src/lib.rs\`. A replay counter belongs in a new
\`src/replay.rs\` module re-exported from the crate root.

## Check targets (verified)

- exists: src/lib.rs
- exists: Cargo.toml

RESEARCH_COMPLETE
`;

const RUST_PHASE_MD = `# Phase 01 — Replay counter

## Scope

Add \`src/replay.rs\` with \`replay_count(&[Packet]) -> usize\` and re-export it from \`src/lib.rs\`.

## File Changes

| Path | Action |
| --- | --- |
| src/lib.rs | EDIT |
| src/replay.rs | NEW |

## Build Order

1. Create \`src/replay.rs\`.
2. Wire \`pub mod replay;\` in \`src/lib.rs\`.

## Success Criteria

- \`replay_count\` counts exact duplicate packets.
- A targeted cargo test proves the counter.

## Automated Checks

\`\`\`bash
set -euo pipefail
grep -q 'pub fn parse_packet' src/lib.rs || exit 1
grep -q 'pub mod replay' src/lib.rs || exit 1
grep -q 'pub fn replay_count' src/replay.rs || exit 1
cargo check || exit 1
cargo test replay_counter_counts -- --exact || exit 1
\`\`\`

## Blueprint Deltas

- **BD-01-1 — Feature logic lives in its own module**, re-exported from the crate root.

PHASE_COMPLETE
`;

function writeRustFixture(root: string): void {
  const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
  mkdirSync(join(phaseDir, "plan"), { recursive: true });
  mkdirSync(join(root, ".slopcontrol", "runs", "run-1"), { recursive: true });
  writeFileSync(
    join(root, ".slopcontrol", "BLUEPRINT.md"),
    "# Blueprint\n\nSingle-crate Rust library; modules re-exported from src/lib.rs.\n",
  );
  writeFileSync(
    join(phaseDir, "INTENT.json"),
    `${JSON.stringify(
      {
        title: "Replay counter",
        goal: RUST_DESCRIPTION,
        uiMount: "n/a",
        changeKind: "backend",
        refinementOf: [],
        supersedes: [],
        mustNot: [],
        rawDescription: RUST_DESCRIPTION,
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(join(phaseDir, "RESEARCH.md"), RUST_RESEARCH_MD);
  writeFileSync(
    join(phaseDir, "status.json"),
    `${JSON.stringify({ status: "draft" })}\n`,
  );
  // Cargo project shape — toolchain detection keys off Cargo.toml (no
  // configured toolchain in config.json: the default-spec path).
  writeFileSync(
    join(root, "Cargo.toml"),
    '[package]\nname = "packetd"\nversion = "0.1.0"\nedition = "2021"\n',
  );
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(
    join(root, "src", "lib.rs"),
    "pub fn parse_packet(input: &str) -> Result<String, String> {\n    Ok(input.to_string())\n}\n",
  );
  // Declared conventions as onboarding would have extracted them.
  writeFileSync(
    join(root, ".slopcontrol", "CONVENTIONS.md"),
    "# Project verification conventions (declared)\n\n## AGENTS.md (verbatim)\n\nVerify changes with `cargo test <test_name> -- --exact`.\n",
  );
}

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("planning loop harness: research ⇄ draft ⇄ judge", () => {
  it("carries research faults into the next research leg and converges", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-loop-"));
    const judgeCalls: Captured[] = [];
    const restore = installFetchStub({
      judgeCalls,
      judge: ({ user }) =>
        user.includes("Widget state is read-only")
          ? { ok: true, gaps: [], suggestedFixes: [], researchFaults: [], draftFaults: [] }
          : {
              ok: false,
              gaps: [
                "RESEARCH does not quote docs/llms-full.txt wording, so the doc check is ungrounded",
              ],
              suggestedFixes: ["Quote the exact doc string in RESEARCH"],
              researchFaults: ["RESEARCH does not quote docs/llms-full.txt wording"],
              draftFaults: [],
            },
    });

    const researchCalls: string[] = [];
    const plannerCalls: string[] = [];
    try {
      writeFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          researchAgent: stubAgent(
            () => RESEARCH_V2_MD,
            researchCalls,
            join(phaseDir, "RESEARCH.md"),
          ),
          phasePlannerAgent: stubAgent(
            () =>
              plannerCalls.length <= 1 ? PHASE_MD : PHASE_MD_V2,
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      // Leg 1: the judge rejects the draft and blames RESEARCH.
      const first = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(first, "failed", "research-fault verdict must fail the leg");

      const diagnosis = readLatestDiagnosisForPhase(root, PHASE_ID);
      assert.ok(diagnosis, "draft failure must persist a diagnosis");
      assert.ok(
        (diagnosis!.issues ?? []).some((i) => i.includes("llms-full.txt")),
        `diagnosis must keep the structured gap, got: ${JSON.stringify(diagnosis!.issues)}`,
      );

      // Leg 2: research re-run must inherit those gaps.
      await orchestrator.startResearch({
        project,
        phase,
        run,
        description: DESCRIPTION,
        force: true,
      });
      assert.ok(researchCalls.length >= 1, "research agent should run once");
      const researchPrompt = researchCalls[0] ?? "";
      assert.match(researchPrompt, /PRIOR PLANNING GATE FEEDBACK/);
      assert.match(researchPrompt, /RESEARCH does not quote docs\/llms-full\.txt wording/);
      assert.match(researchPrompt, /## Check targets \(verified\)/);

      // Leg 3: the re-drafted PHASE satisfies the judge → in_review.
      const second = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(second, "in_review", "loop must converge, not exhaust rounds");

      // 1. Judge saw the deterministic target-existence block.
      assert.ok(judgeCalls.length >= 2, `expected ≥2 judge calls, got ${judgeCalls.length}`);
      const firstJudgeUser = judgeCalls[0]?.user ?? "";
      assert.match(firstJudgeUser, /Automated Check targets \(verified by SlopControl/);
      assert.match(firstJudgeUser, /- exists: src\/dashboard\.tsx/);
      assert.match(firstJudgeUser, /- NEW: tests\/unit\/widget\.test\.ts/);
      assert.doesNotMatch(firstJudgeUser, /Widget state is read-only/);
      // First judgement has no priors — no convergence block.
      assert.doesNotMatch(firstJudgeUser, /already rejected an earlier draft/);

      // 1b. A re-research leg invalidates the convergence seed: the old gap
      // was about RESEARCH facts that were regenerated, so the re-judged draft
      // must NOT be anchored on it (the gap still drove the research prompt).
      const reJudgements = judgeCalls.filter((c) =>
        c.user.includes("Widget state is read-only"),
      );
      assert.ok(reJudgements.length >= 1, "re-drafted PHASE must be judged");
      for (const call of reJudgements) {
        assert.doesNotMatch(call.user, /already rejected an earlier draft/);
        assert.doesNotMatch(
          call.user,
          /RESEARCH does not quote docs\/llms-full\.txt wording/,
        );
      }

      // The re-drafted document (not just its predecessor) reached the judge.
      assert.ok(
        judgeCalls.some((c) => c.user.includes("Widget state is read-only")),
        "re-drafted PHASE.md must be judged",
      );

      // 2. The alternation check survived the structural gate (no brittle false positive).
      const written = readPhaseDoc(root, PHASE_ID) ?? "";
      assert.match(written, /AssertionError\|expected \.\* to be/);
      const gate = validatePhaseDocForDev(written);
      assert.equal(gate.ok, true, `structural gate rejected the draft: ${gate.issues.join("; ")}`);
      assert.ok(
        !gate.issues.some((i) => /Brittle Automated Check/i.test(i)),
        gate.issues.join("; "),
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("grounds disk-real grep tokens deterministically instead of escalating to research", async () => {
    // Phase-29 grounding loop: the judge failed BRE-paren/dot tokens
    // (`isReadyMessage(event.data)`) as "never quoted in RESEARCH.md", each
    // miss routing to a full research rerun until the budget died. The
    // verified-tokens block must let the judge pass them in one draft leg.
    const root = mkdtempSync(join(tmpdir(), "planning-loop-grounded-"));
    const judgeCalls: Captured[] = [];
    const restore = installFetchStub({
      judgeCalls,
      judge: ({ user }) =>
        user.includes("## Verified grep tokens") &&
        user.includes("isReadyMessage(event.data)")
          ? { ok: true, gaps: [], suggestedFixes: [], researchFaults: [], draftFaults: [] }
          : {
              ok: false,
              gaps: [
                "RESEARCH.md never quotes the listener strings the checks grep for",
              ],
              suggestedFixes: ["Quote the exact strings in RESEARCH.md"],
              researchFaults: [
                "RESEARCH.md never quotes the listener strings the checks grep for",
              ],
              draftFaults: [],
            },
    });

    const ISLAND_PHASE_MD = `# Phase 01 — Consent-mandatory navigation

## Scope

Remove the silent timer redirect from the sign-in island.

## File Changes

| Path | Action |
| --- | --- |
| src/island.tsx | EDIT |

## Success Criteria

- Navigation only happens on an explicit click.

## Automated Checks

\`\`\`bash
set -euo pipefail
grep -q 'isReadyMessage(event.data)' src/island.tsx || exit 1
grep -q 'window.addEventListener("message", onMessage)' src/island.tsx || exit 1
\`\`\`

## Blueprint Deltas

- **BD-01-1 — Detection stays.** The ready-listener is untouched.

PHASE_COMPLETE
`;

    const researchCalls: string[] = [];
    const plannerCalls: string[] = [];
    try {
      writeFixture(root);
      // The island file exists with the exact strings, but RESEARCH.md (from
      // writeFixture) never quotes them.
      writeFileSync(
        join(root, "src", "island.tsx"),
        "const onMessage = (event: MessageEvent) => {\n" +
          "  if (!isReadyMessage(event.data)) return;\n" +
          "};\n" +
          'window.addEventListener("message", onMessage);\n',
      );
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          researchAgent: stubAgent(
            () => RESEARCH_V2_MD,
            researchCalls,
            join(phaseDir, "RESEARCH.md"),
          ),
          phasePlannerAgent: stubAgent(
            () => ISLAND_PHASE_MD,
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const result = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(
        result,
        "in_review",
        "disk-real tokens must ground in the first draft leg — no research-fault escalation",
      );
      assert.equal(
        researchCalls.length,
        0,
        "no research rerun may be triggered by disk-verified tokens",
      );
      assert.ok(judgeCalls.length >= 1, "judge must see the draft");
      const firstJudge = judgeCalls[0]!;
      assert.match(firstJudge.user, /## Verified grep tokens/);
      assert.match(firstJudge.user, /isReadyMessage\(event\.data\)/);
      assert.match(firstJudge.user, /window\.addEventListener/);
      assert.match(
        firstJudge.system,
        /Verified grep tokens.*confirmed verbatim on disk/s,
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("grounds research-quoted new-content tokens instead of failing them as unverifiable", async () => {
    // Phase-202 jamauth loop: the draft grepped exactly the literals
    // RESEARCH mandated for content the phase creates (a new table in an
    // existing file). Absent on disk by definition, they landed in the
    // "Unverifiable grep tokens" block — "these are real defects" — so no
    // draft could ever pass. The research-mandated partition must ground
    // them in one draft leg; negated greps and post-edit tokens in declared
    // files must never reach the mismatch block.
    const root = mkdtempSync(join(tmpdir(), "planning-loop-mandated-"));
    const judgeCalls: Captured[] = [];
    const restore = installFetchStub({
      judgeCalls,
      // Content-based verdict (harness contract: transport retries resend
      // the prompt and must get the same verdict). Pass only when the
      // research-mandated block carries the undeclared-file token AND no
      // Unverifiable residual remains (declared post-edit tokens and the
      // negated grep must be gone from the mismatch path entirely).
      judge: ({ user }) =>
        user.includes("## Research-mandated new-content tokens") &&
        user.includes("FEATURE_FLAG_WIDGETS") &&
        !user.includes("## Unverifiable grep tokens")
          ? { ok: true, gaps: [], suggestedFixes: [], researchFaults: [], draftFaults: [] }
          : {
              ok: false,
              gaps: [
                "Automated Checks grep unverified new-content tokens absent on disk",
              ],
              suggestedFixes: ["Ground the tokens"],
              researchFaults: [
                "Automated Checks grep unverified new-content tokens absent on disk",
              ],
              draftFaults: [],
            },
    });

    // jamauth shape: File Changes item 1 carries a mandated-implementation
    // fence; src/schema.ts is declared in item 2, AFTER that fence.
    const SCHEMA_PHASE_MD = `# Phase 01 — Status widget

## Scope

Declare the widgets table and mount a status widget.

## File Changes

1. **\`src/dashboard.tsx\`** — mount the widget.
   \`\`\`ts
   const mandated = render(<StatusWidget />);
   \`\`\`
2. **\`src/schema.ts\`** — add the \`widgets\` table (schema declaration only).

## Success Criteria

- The widgets table is declared with the mandated shape and no forbidden columns.

## Automated Checks

\`\`\`bash
set -euo pipefail
grep -q 'export const existing' src/schema.ts || exit 1
grep -q "pgTable('widgets'" src/schema.ts || exit 1
! grep -q "text('token')" src/schema.ts || exit 1
grep -q 'FEATURE_FLAG_WIDGETS' src/extra.ts || exit 1
\`\`\`

## Blueprint Deltas

- **BD-01-1 — Schema only.** The migration is a later approval stop.

PHASE_COMPLETE
`;

    const researchCalls: string[] = [];
    const plannerCalls: string[] = [];
    try {
      writeFixture(root);
      // Pre-development schema file: the mandated token is absent by design.
      writeFileSync(
        join(root, "src", "schema.ts"),
        "export const existing = 1;\n",
      );
      // An existing file the draft forgot to declare in File Changes: its
      // research-quoted post-edit token lands in the mandated block (the
      // partition class the declared-file exemption does not cover).
      writeFileSync(
        join(root, "src", "extra.ts"),
        "export const flags = {};\n",
      );
      // RESEARCH quotes the to-be-created literals (its §5 check targets).
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      writeFileSync(
        join(phaseDir, "RESEARCH.md"),
        RESEARCH_MD.replace(
          "- exists: docs/llms-full.txt",
          "- exists: docs/llms-full.txt\n" +
            "- to-be-created in `src/schema.ts`: `pgTable('widgets'` with `text('event_type')`\n" +
            "- to-be-created in `src/extra.ts`: `FEATURE_FLAG_WIDGETS`",
        ),
      );
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          researchAgent: stubAgent(
            () => RESEARCH_V2_MD,
            researchCalls,
            join(phaseDir, "RESEARCH.md"),
          ),
          phasePlannerAgent: stubAgent(
            () => SCHEMA_PHASE_MD,
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const result = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(
        result,
        "in_review",
        "research-mandated tokens must ground in the first draft leg — no research-fault escalation",
      );
      assert.equal(
        researchCalls.length,
        0,
        "no research rerun may be triggered by research-mandated tokens",
      );
      assert.ok(judgeCalls.length >= 1, "judge must see the draft");
      const firstJudge = judgeCalls[0]!;
      assert.match(firstJudge.user, /## Research-mandated new-content tokens/);
      assert.match(firstJudge.user, /FEATURE_FLAG_WIDGETS/);
      // The declared-file exemption (fence-stripped) and the negated-grep
      // skip leave no residual: no Unverifiable block at all.
      assert.ok(
        !firstJudge.user.includes("## Unverifiable grep tokens"),
        "declared post-edit tokens and negated greps must not reach the mismatch block",
      );
      // The verified-on-disk block still grounds the pre-existing token.
      assert.match(firstJudge.user, /## Verified grep tokens/);
      assert.match(firstJudge.user, /export const existing/);
      assert.match(
        firstJudge.system,
        /Research-mandated new-content tokens.*absence on disk is expected/s,
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("research self-heal regen prompt carries the verbatim-quote instruction", async () => {
    // When the judge flags "check greps a string RESEARCH never quoted", the
    // regen leg must be told to quote that exact string and to preserve the
    // prior doc's other quotes — otherwise each round fixes one gap and drops
    // or misses the next (the phase-29 loop shape).
    const root = mkdtempSync(join(tmpdir(), "planning-loop-regen-"));
    const judgeCalls: Captured[] = [];
    // Content-based verdict (harness contract: transport retries resend the
    // prompt and must get the same verdict): fail while the judged draft
    // lacks the v2 marker, pass once the re-draft carries it.
    const restore = installFetchStub({
      judgeCalls,
      judge: ({ user }) =>
        user.includes("Widget state is read-only")
          ? { ok: true, gaps: [], suggestedFixes: [], researchFaults: [], draftFaults: [], resolvedGaps: [] }
          : {
              ok: false,
              gaps: ["RESEARCH never quotes the listener string a check greps"],
              suggestedFixes: ["Quote the exact string in RESEARCH.md"],
              researchFaults: [
                "RESEARCH never quotes the listener string a check greps",
              ],
              draftFaults: [],
              resolvedGaps: [],
            },
    });

    const researchCalls: string[] = [];
    const plannerCalls: string[] = [];
    try {
      writeFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          researchAgent: stubAgent(
            () => RESEARCH_MD,
            researchCalls,
            join(phaseDir, "RESEARCH.md"),
          ),
          phasePlannerAgent: stubAgent(
            () => (plannerCalls.length <= 1 ? PHASE_MD : PHASE_MD_V2),
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const result = await orchestrator.startResearch({
        project,
        phase,
        run,
        description: DESCRIPTION,
        force: true,
      });
      assert.equal(result, "in_review", "one regen round must converge");

      const regenPrompt = researchCalls.find((p) =>
        p.includes("Regenerate the FULL RESEARCH.md from scratch"),
      );
      assert.ok(regenPrompt, "research-fault verdict must trigger a regen leg");
      assert.match(regenPrompt!, /RESEARCH never quotes the listener string/);
      assert.match(regenPrompt!, /verbatim-quote that exact string/);
      assert.match(regenPrompt!, /## Check targets \(verified\)/);
      assert.match(regenPrompt!, /Preserve every other quoted string/);
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("drops gaps the judge resolved and carries only the unresolved ones", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-converge-"));
    const judgeCalls: Captured[] = [];
    const gapA =
      "File Changes never declares the Verdict line the evidence check requires";
    const gapB =
      "The mount sentinel uses head -n1 and cannot prove 'mounted exactly once'";

    const v2 = PHASE_MD.replace(
      "Mount a status widget in the dashboard shell.\n",
      "Mount a status widget in the dashboard shell. Widget state is read-only in v1.\n",
    );
    const v3 = v2.replace(
      "Widget state is read-only in v1.\n",
      "Widget state is read-only in v1. Sentinels are count-exact.\n",
    );

    const restore = installFetchStub({
      judgeCalls,
      judge: ({ user }) => {
        if (user.includes("Sentinels are count-exact")) {
          return {
            ok: true,
            gaps: [],
            suggestedFixes: [],
            resolvedGaps: [gapB],
            researchFaults: [],
            draftFaults: [],
          };
        }
        if (user.includes("Widget state is read-only")) {
          return {
            ok: false,
            gaps: [gapB],
            suggestedFixes: ["Assert an exact match count"],
            resolvedGaps: [gapA],
            researchFaults: [],
            draftFaults: [gapB],
          };
        }
        return {
          ok: false,
          gaps: [gapA],
          suggestedFixes: ["Declare the Verdict line"],
          resolvedGaps: [],
          researchFaults: [],
          draftFaults: [gapA],
        };
      },
    });

    const plannerCalls: string[] = [];
    try {
      writeFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const variants = [PHASE_MD, v2, v3];
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          researchAgent: stubAgent(() => RESEARCH_MD, [], join(phaseDir, "RESEARCH.md")),
          phasePlannerAgent: stubAgent(
            () => variants[Math.min(plannerCalls.length - 1, variants.length - 1)]!,
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const stage = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(stage, "in_review", "a resolved gap must let the leg converge");

      // One judgement is fetched several times by the transport ladder, so
      // select by document marker (V2 / V3) rather than by call index.
      const judgedV2 = judgeCalls.find((c) =>
        c.user.includes("Widget state is read-only"),
      );
      const judgedV3 = judgeCalls.find((c) =>
        c.user.includes("Sentinels are count-exact"),
      );
      assert.ok(judgedV2, "the retried draft must be judged");
      assert.ok(judgedV3, "the second retried draft must be judged");

      // Second judgement: gap A is prior context and must be verified.
      assert.match(judgedV2!.user, /already rejected an earlier draft/);
      assert.ok(judgedV2!.user.includes(gapA), "gap A must be prior context");

      // Third judgement: A was resolved and must not be re-seeded as an OPEN
      // gap; B still is. (A legitimately appears in the judge's own RESOLVED
      // context — the anti-flip-flop "never re-report" list.)
      assert.match(judgedV3!.user, /already rejected an earlier draft/);
      const openGapSection = judgedV3!.user
        .split("with these gaps:")[1]
        ?.split("The draft was rewritten")[0] ?? "";
      assert.ok(
        openGapSection.includes(gapB),
        "unresolved gap B must be prior context",
      );
      assert.ok(
        !openGapSection.includes(gapA),
        "resolved gap A must not be re-asserted as an open gap",
      );
      assert.match(judgedV3!.user, /RESOLVED — never re-report/);

      const log = readFileSync(join(root, ".slopcontrol", "runs", "run-1", "log.txt"), "utf8");
      assert.match(log, /Phase quality judge resolved prior gaps/);
      assert.ok(log.includes(gapA), "resolved gaps are logged for observability");
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("accumulates a silently-dropped gap across the within-leg retry loop", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-loop-accumulate-"));
    const judgeCalls: Captured[] = [];
    const gapA = "File Changes never declares the Verdict line";
    const gapB = "The mount sentinel cannot prove count-exact mounting";

    const v2 = PHASE_MD.replace(
      "Mount a status widget in the dashboard shell.\n",
      "Mount a status widget in the dashboard shell. Widget state is read-only in v1.\n",
    );
    const v3 = v2.replace(
      "Widget state is read-only in v1.\n",
      "Widget state is read-only in v1. Sentinels are count-exact.\n",
    );

    // Judgement 2 raises a NEW gap B WITHOUT resolving or re-raising gap A —
    // the within-leg loop must accumulate A + B, not forget A.
    const restore = installFetchStub({
      judgeCalls,
      judge: ({ user }) => {
        if (user.includes("Sentinels are count-exact")) {
          return {
            ok: true,
            gaps: [],
            suggestedFixes: [],
            resolvedGaps: [gapA, gapB],
            researchFaults: [],
            draftFaults: [],
          };
        }
        if (user.includes("Widget state is read-only")) {
          return {
            ok: false,
            gaps: [gapB],
            suggestedFixes: ["Assert exact count"],
            resolvedGaps: [],
            researchFaults: [],
            draftFaults: [gapB],
          };
        }
        return {
          ok: false,
          gaps: [gapA],
          suggestedFixes: ["Declare the Verdict line"],
          resolvedGaps: [],
          researchFaults: [],
          draftFaults: [gapA],
        };
      },
    });

    const plannerCalls: string[] = [];
    try {
      writeFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const variants = [PHASE_MD, v2, v3];
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          phasePlannerAgent: stubAgent(
            () => variants[Math.min(plannerCalls.length - 1, variants.length - 1)]!,
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const stage = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(stage, "in_review", "the leg must converge");

      const judgedV3 = judgeCalls.find((c) =>
        c.user.includes("Sentinels are count-exact"),
      );
      assert.ok(judgedV3, "the final re-draft must be judged");
      // gapA was never resolved nor re-raised — it must still be prior context.
      assert.ok(
        judgedV3!.user.includes(gapA),
        "a silently-dropped gap must survive to the next judgement",
      );
      assert.ok(
        judgedV3!.user.includes(gapB),
        "the latest gap must also be prior context",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not seed research gaps into the draft loop (draft gaps still re-seed)", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-ledger-reseed-"));
    const judgeCalls: Captured[] = [];
    const gapDraft = "Check 7 uses bare npm test without a path";
    const gapResearch = "RESEARCH does not quote the exact doc string";

    const restore = installFetchStub({
      judgeCalls,
      judge: () => ({
        ok: false,
        gaps: [gapResearch, gapDraft],
        researchFaults: [gapResearch],
        draftFaults: [gapDraft],
        resolvedGaps: [],
      }),
    });

    try {
      writeFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          phasePlannerAgent: stubAgent(() => PHASE_MD, [], join(phaseDir, "PHASE.md")),
        } as unknown as OrchestratorAgents,
      });

      const first = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(first, "failed");
      const diagnosis = readLatestDiagnosisForPhase(root, PHASE_ID);
      assert.ok(diagnosis?.researchHash, "ledger diagnosis must stamp researchHash");

      // Touch RESEARCH.md with the SAME bytes (mtime churn, no content change).
      const researchPath = join(phaseDir, "RESEARCH.md");
      const sameContent = readFileSync(researchPath, "utf8");
      writeFileSync(researchPath, sameContent);

      const second = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(second, "failed");

      // Same content → the draft gap is re-seeded; the research-attributed gap
      // is never seeded into the draft loop (the drafter cannot fix it, and
      // re-asserting it every leg was the non-convergence loop).
      const reJudgement = judgeCalls[judgeCalls.length - 1]?.user ?? "";
      assert.ok(reJudgement.includes(gapDraft), "draft gap must be re-seeded");
      assert.ok(
        !reJudgement.includes(gapResearch),
        "research-attributed gap must not seed the draft loop",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("a judge-resolved gap is NOT resurrected by the next write", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-ledger-resurrection-"));
    const judgeCalls: Captured[] = [];
    const gapA = "File Changes never declares the Verdict line";
    const gapB = "The mount sentinel cannot prove count-exact mounting";

    const restore = installFetchStub({
      judgeCalls,
      judge: ({ user }) => {
        const seenA = user.includes(gapA);
        return seenA
          ? { ok: false, gaps: [gapB], researchFaults: [], draftFaults: [gapB], resolvedGaps: [gapA] }
          : { ok: false, gaps: [gapA], researchFaults: [], draftFaults: [gapA], resolvedGaps: [] };
      },
    });

    try {
      writeFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          phasePlannerAgent: stubAgent(() => PHASE_MD, [], join(phaseDir, "PHASE.md")),
        } as unknown as OrchestratorAgents,
      });

      await orchestrator.draftPhase({ project, phase, run });
      await orchestrator.draftPhase({ project, phase, run });

      const persisted = readLatestDiagnosisForPhase(root, PHASE_ID);
      assert.ok(persisted, "phase diagnosis must persist");
      assert.ok(
        persisted!.openIssues?.includes(gapB),
        "the unresolved second gap must persist",
      );
      assert.ok(
        !persisted!.openIssues?.includes(gapA),
        "the judge-resolved gap must NOT be resurrected by write-time union",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("infra-text never enters the ledger (phase-197 anchoring stays closed)", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-ledger-infra-"));
    const judgeCalls: Captured[] = [];
    const gapContent = "Check 7 uses bare npm test without a path";

    const restore = installFetchStub({
      judgeCalls,
      judge: ({ user }) =>
        user.includes("already rejected an earlier draft")
          ? { ok: false, gaps: [gapContent], researchFaults: [], draftFaults: [gapContent], resolvedGaps: [] }
          : {
              ok: false,
              gaps: ["expected object, received array"],
              researchFaults: [],
              draftFaults: [],
              resolvedGaps: [],
            },
    });

    try {
      writeFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          phasePlannerAgent: stubAgent(() => PHASE_MD, [], join(phaseDir, "PHASE.md")),
        } as unknown as OrchestratorAgents,
      });

      await orchestrator.draftPhase({ project, phase, run });
      const persisted = readLatestDiagnosisForPhase(root, PHASE_ID);
      assert.ok(persisted, "phase diagnosis must persist");
      assert.ok(
        !(persisted!.draftIssues ?? []).some((g) => g.includes("expected object")),
        "transport-shaped text must not enter the draft ledger",
      );
      assert.ok(
        !(persisted!.openIssues ?? []).some((g) => g.includes("expected object")),
        "transport-shaped text must not enter the open-issue ledger",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  /* ------------------------------------------------------------------ */
  /* Phase-30 identical-failure loop (10 drafting attempts, 9 identical  */
  /* fault-leg-both rejections). Gap texts genericized from the real     */
  /* persisted run diagnosis.                                            */
  /* ------------------------------------------------------------------ */

  const P30_RESEARCH_GAP =
    "RESEARCH.md does not verify how the embedded iframe authority is configured (env var/prop) or that `AUTH_IDP_ISSUER`/`AUTH_IDP_ID` control the `AuthProvider`/`<SignIn>` iframe src; the fenced e2e depends on this unverified wiring.";
  const P30_LIVE_E2E_GAP =
    "Automated Checks still includes a live Playwright run (`npx playwright test tests/e2e/embedded-signin.spec.ts`) as a runtime app proof against a booted app server (Playwright `webServer`), violating the Automated Checks rule 'app-runtime proofs use build/typecheck or a short Node one-shot'.";
  const P30_WIRING_GAP =
    "File Changes omits wiring `embedded-sign-in.tsx`/`page.tsx` to point the iframe to the local stub, so the fenced e2e cannot load the stub iframe.";
  const P30_STALE_E2E_VARIANT =
    "Automated Checks still includes a live Playwright run (`npx playwright test tests/e2e/embedded-signin.spec.ts || exit 1`) gated on operator-provisioned `E2E_BASE_URL`/`E2E_IDP_EMAIL`/`E2E_IDP_PASSWORD` — the operator-provisioned env is gone but the runtime app proof remains.";

  const seedPhase30Diagnosis = (
    root: string,
    over: Record<string, unknown>,
  ): void => {
    const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
    writeFileSync(
      join(phaseDir, "diagnosis.json"),
      `${JSON.stringify({
        audience: "coding",
        operatorActions: [],
        class: "process",
        confidence: "high",
        title: "Draft rejected: phase quality judge",
        rootCause: "x",
        evidence: "x",
        nextActions: "Retry draft.",
        fingerprint: "planning-draft-failed-p30",
        codingAgentShouldFix: true,
        tags: ["planning", "draft", "phase-quality", "fault-leg-both"],
        issues: [P30_RESEARCH_GAP, P30_LIVE_E2E_GAP, P30_WIRING_GAP],
        openIssues: [
          P30_RESEARCH_GAP,
          P30_STALE_E2E_VARIANT,
          P30_LIVE_E2E_GAP,
          P30_WIRING_GAP,
        ],
        researchIssues: [P30_RESEARCH_GAP],
        draftIssues: [P30_STALE_E2E_VARIANT, P30_LIVE_E2E_GAP, P30_WIRING_GAP],
        latestResearchIssues: [P30_RESEARCH_GAP],
        latestDraftIssues: [P30_LIVE_E2E_GAP, P30_WIRING_GAP],
        researchReruns: 1,
        phaseId: PHASE_ID,
        runId: "run-0",
        updatedAt: "2026-10-25T13:45:04.000Z",
        ...over,
      })}\n`,
    );
  };

  it("retry_draft routes open research-attributed gaps through the research leg first", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-retry-routes-research-"));
    const events: string[] = [];
    const researchCalls: string[] = [];
    const plannerCalls: string[] = [];
    const restore = installFetchStub({
      judgeCalls: [],
      judge: () => ({
        ok: true,
        gaps: [],
        researchFaults: [],
        draftFaults: [],
        resolvedGaps: [],
      }),
    });
    try {
      writeFixture(root);
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      writeFileSync(
        join(phaseDir, "RESEARCH.md"),
        `${RESEARCH_MD}\n${"evidence note\n".repeat(4)}`,
      );
      seedPhase30Diagnosis(root, {});
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          researchAgent: stubAgent(
            () => {
              events.push("research");
              return RESEARCH_V2_MD;
            },
            researchCalls,
          ),
          phasePlannerAgent: stubAgent(
            () => {
              events.push("draft");
              return PHASE_MD;
            },
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const stage = await orchestrator.retryDraft({ project, phase, run });
      assert.equal(stage, "in_review");
      assert.equal(
        researchCalls.length,
        1,
        "the research leg must re-run exactly once for the open research gap",
      );
      assert.equal(
        events[0],
        "research",
        "research must re-run BEFORE the next draft — a draft-only retry re-fails identically",
      );
      assert.ok(events.includes("draft"), "a draft follows the research leg");
      const researchPrompt = researchCalls[0] ?? "";
      assert.ok(
        researchPrompt.includes(P30_RESEARCH_GAP),
        "the research re-run is seeded with the open research-attributed gap",
      );
      assert.match(
        researchPrompt,
        /explicit negative finding/i,
        "the research re-run offers the lawful exit for repo-unverifiable gaps",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("research-rerun budget survives operator retries; exhaustion escalates, an informed retry unwedges", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-retry-budget-"));
    const researchCalls: string[] = [];
    const failingVerdict = {
      ok: false,
      gaps: [P30_RESEARCH_GAP, P30_LIVE_E2E_GAP],
      researchFaults: [P30_RESEARCH_GAP],
      draftFaults: [P30_LIVE_E2E_GAP],
      resolvedGaps: [] as string[],
    };
    let judgeImpl = (): JudgeVerdict & { resolvedGaps?: string[] } =>
      failingVerdict;
    const restore = installFetchStub({
      judgeCalls: [],
      judge: () => judgeImpl(),
    });
    try {
      writeFixture(root);
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      writeFileSync(
        join(phaseDir, "RESEARCH.md"),
        `${RESEARCH_MD}\n${"evidence note\n".repeat(4)}`,
      );
      // At the budget ceiling: the next retry must escalate, not loop.
      seedPhase30Diagnosis(root, { researchReruns: 2 });
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          researchAgent: stubAgent(() => RESEARCH_V2_MD, researchCalls),
          phasePlannerAgent: stubAgent(
            () => PHASE_MD,
            [],
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const first = await orchestrator.retryDraft({ project, phase, run });
      assert.equal(first, "failed");
      assert.equal(
        researchCalls.length,
        0,
        "budget exhausted — no blind research re-run (the phase-30 loop burned 9)",
      );
      const escalated = readLatestDiagnosisForPhase(root, PHASE_ID);
      assert.ok(escalated, "escalation diagnosis must persist");
      assert.equal(escalated!.title, "Research budget exhausted");
      assert.ok(
        (escalated!.tags ?? []).includes("research-budget"),
        "escalation is tagged so a later retry is treated as informed",
      );
      assert.deepEqual(
        escalated!.researchIssues,
        [P30_RESEARCH_GAP],
        "the escalation keeps the unresolved research gap actionable",
      );
      assert.equal(escalated!.researchReruns, 2, "the budget is NOT reset by the retry");

      // The operator reads the escalation and retries anyway (informed): the
      // wedge is unwound and the research leg gets exactly one more chance.
      judgeImpl = () => ({
        ok: true,
        gaps: [],
        researchFaults: [],
        draftFaults: [],
        resolvedGaps: [],
      });
      const second = await orchestrator.retryDraft({ project, phase, run });
      assert.equal(second, "in_review");
      assert.equal(
        researchCalls.length,
        1,
        "an informed retry resets the wedge and re-runs research once",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("retry_draft feeds the drafter the latest verdict's draft faults, not the cumulative ledger", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-retry-latest-split-"));
    const plannerCalls: string[] = [];
    const restore = installFetchStub({
      judgeCalls: [],
      judge: () => ({
        ok: true,
        gaps: [],
        researchFaults: [],
        draftFaults: [],
        resolvedGaps: [],
      }),
    });
    try {
      writeFixture(root);
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      writeFileSync(
        join(phaseDir, "RESEARCH.md"),
        `${RESEARCH_MD}\n${"evidence note\n".repeat(4)}`,
      );
      // No open research gaps → draft-only retry. The ledger carries a stale
      // reworded variant (operator-env era) that the CURRENT verdict dropped.
      seedPhase30Diagnosis(root, {
        researchIssues: [],
        latestResearchIssues: [],
        issues: [P30_LIVE_E2E_GAP, P30_WIRING_GAP],
        tags: ["planning", "draft", "phase-quality", "fault-leg-draft"],
      });
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          phasePlannerAgent: stubAgent(
            () => PHASE_MD,
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const stage = await orchestrator.retryDraft({ project, phase, run });
      assert.equal(stage, "in_review");
      const draftPrompt = plannerCalls[0] ?? "";
      assert.ok(
        draftPrompt.includes(P30_LIVE_E2E_GAP),
        "the current verdict's draft fault reaches the drafter",
      );
      assert.ok(
        draftPrompt.includes(P30_WIRING_GAP),
        "the current verdict's wiring fault reaches the drafter",
      );
      assert.ok(
        !draftPrompt.includes("operator-provisioned"),
        "stale ledger variants must NOT reach the drafter (18-entry contradictory pile-up)",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("retry_draft after budget exhaustion resets researchReruns but keeps the ledger", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-budget-reset-"));
    const restore = installFetchStub({
      judgeCalls: [],
      judge: () => ({
        ok: false,
        gaps: ["Check 7 uses bare npm test without a path"],
        researchFaults: [],
        draftFaults: ["Check 7 uses bare npm test without a path"],
        resolvedGaps: [],
      }),
    });
    try {
      writeFixture(root);
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      // Pad RESEARCH.md past the 400-char researchLooksSolid threshold (the
      // harness fixture is intentionally terse and is never retry_draft'd).
      writeFileSync(join(phaseDir, "RESEARCH.md"), `${RESEARCH_MD}\n${"evidence note\n".repeat(4)}`);
      // Seed a wedged phase: budget exhausted + an accumulated ledger.
      writeFileSync(
        join(phaseDir, "diagnosis.json"),
        `${JSON.stringify({
          audience: "coding",
          operatorActions: [],
          class: "process",
          confidence: "high",
          title: "Research budget exhausted",
          rootCause: "x",
          evidence: "x",
          nextActions: "Retry draft.",
          fingerprint: "planning-research-budget-abc",
          codingAgentShouldFix: true,
          tags: ["planning", "research", "research-budget"],
          issues: ["Check 7 uses bare npm test without a path"],
          openIssues: ["Check 7 uses bare npm test without a path"],
          draftIssues: ["Check 7 uses bare npm test without a path"],
          researchReruns: 3,
          phaseId: PHASE_ID,
          runId: "run-1",
          updatedAt: "2026-10-22T00:00:00.000Z",
        })}\n`,
      );

      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          phasePlannerAgent: stubAgent(() => PHASE_MD, [], join(phaseDir, "PHASE.md")),
        } as unknown as OrchestratorAgents,
      });

      // retry_draft must reset the budget (operator intent) and preserve the ledger.
      await orchestrator.retryDraft({ project, phase, run });
      const persisted = readLatestDiagnosisForPhase(root, PHASE_ID);
      assert.ok(persisted, "phase diagnosis must persist after retry_draft");
      assert.equal(persisted!.researchReruns, 0, "budget was reset by retry_draft");
      assert.ok(
        (persisted!.openIssues ?? []).some((g) => g.includes("npm test")),
        "ledger must survive the retry",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("carries a draft-mechanics gap across a research re-run via the open-issue ledger", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-ledger-"));
    const judgeCalls: Captured[] = [];
    const gapDraft = "Check 7 uses bare npm test without a path";
    const gapResearch = "RESEARCH does not quote the exact doc string";

    // A "both" fault returns immediately (no within-leg re-draft retry), so
    // each draftPhase yields exactly one judge call.
    const restore = installFetchStub({
      judgeCalls,
      judge: () => ({
        ok: false,
        gaps: [gapResearch, gapDraft],
        researchFaults: [gapResearch],
        draftFaults: [gapDraft],
        resolvedGaps: [],
      }),
    });

    try {
      writeFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          phasePlannerAgent: stubAgent(() => PHASE_MD, [], join(phaseDir, "PHASE.md")),
        } as unknown as OrchestratorAgents,
      });

      // Leg 1: draft fault → diagnosis persists the ledger with attribution split.
      const first = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(first, "failed");
      const diagnosis = readLatestDiagnosisForPhase(root, PHASE_ID);
      assert.ok(diagnosis, "draft failure must persist a diagnosis");
      assert.deepEqual(
        diagnosis!.researchIssues,
        [gapResearch],
        "research-attributed gap must be persisted on the ledger",
      );
      assert.deepEqual(
        diagnosis!.draftIssues,
        [gapDraft],
        "draft-attributed gap must be persisted on the ledger",
      );
      assert.ok(
        (diagnosis!.openIssues ?? []).includes(gapDraft),
        "openIssues is the union of the attribution buckets",
      );

      // Leg 2: regenerate RESEARCH.md directly (newer mtime than the verdict),
      // then re-draft. Bypasses startResearch so we exercise the cross-run
      // ledger (persisted diagnosis → next draftPhase seed), not the in-memory
      // self-heal outcome.
      writeFileSync(join(phaseDir, "RESEARCH.md"), RESEARCH_V2_MD);
      const second = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(second, "failed");

      // The re-judgement seeds the draft gap (survived research regen) but drops
      // the research gap (its facts were regenerated).
      const reJudgement = judgeCalls[judgeCalls.length - 1]?.user ?? "";
      assert.match(reJudgement, /already rejected an earlier draft/);
      assert.ok(reJudgement.includes(gapDraft), "draft gap must survive research regen");
      assert.ok(
        !reJudgement.includes(gapResearch),
        "research gap must be dropped once RESEARCH was regenerated",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rust pilot: drafter and judge both receive cargo vocabulary, converges to in_review", async () => {
    const root = mkdtempSync(join(tmpdir(), "planning-rust-"));
    const judgeCalls: Captured[] = [];
    const restore = installFetchStub({
      judgeCalls,
      judge: () => ({
        ok: true,
        gaps: [],
        suggestedFixes: [],
        researchFaults: [],
        draftFaults: [],
      }),
    });

    const plannerCalls: string[] = [];
    try {
      writeRustFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          researchAgent: stubAgent(() => RUST_RESEARCH_MD, []),
          phasePlannerAgent: stubAgent(
            () => RUST_PHASE_MD,
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const stage = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(stage, "in_review", `rust draft must pass the loop`);

      // Drafter prompt: cargo vocabulary from the detected toolchain, no
      // node-estate commands, and the project's declared conventions cited.
      const draftPrompt = plannerCalls[0] ?? "";
      assert.match(draftPrompt, /cargo test <test_name>/);
      assert.match(draftPrompt, /cargo check/);
      assert.match(draftPrompt, /The project's declared conventions/);
      assert.doesNotMatch(draftPrompt, /npx vitest run/);
      // UI guards are node-web-only — no estate shell/mock vocabulary leaks.
      assert.doesNotMatch(draftPrompt, /Shared shell regression guard|Menubar|App\.tsx|\.env-pane/);

      // Judge: the toolchain-aware §4 (judges against the embedded rules
      // block) and the rendered cargo rules embedded in the user message.
      assert.ok(judgeCalls.length >= 1, "phase-quality judge must run");
      const judgeSystem = judgeCalls[0]!.system;
      const judgeUser = judgeCalls[0]!.user;
      assert.match(judgeSystem, /project's check-authoring rules/);
      assert.doesNotMatch(judgeSystem, /grep\/build\/vitest one-shot/);
      assert.match(judgeUser, /cargo test <test_name>/);
      assert.doesNotMatch(judgeUser, /npx vitest run/);
      // Deterministic targets block is ecosystem-agnostic: exists + NEW.
      assert.match(judgeUser, /- exists: src\/lib\.rs/);
      assert.match(judgeUser, /- NEW: src\/replay\.rs/);
      // No test-services and no compose file → self-contained probe rule,
      // not the managed-infra ban.
      assert.match(judgeUser, /self-contained/);
      assert.doesNotMatch(judgeUser, /verify already brings up test-services/);

      // The draft on disk passed the structural gate.
      const written = readPhaseDoc(root, PHASE_ID) ?? "";
      const gate = validatePhaseDocForDev(written, { projectRoot: root });
      assert.equal(gate.ok, true, gate.issues.join("; "));
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  /* ------------------------------------------------------------------ */
  /* Self-heal convergence: semantic breaker, arbiter, deadlock, and     */
  /* targeted section repair (genericized 228 scenario).                 */
  /* ------------------------------------------------------------------ */

  it("reworded identical rejections share one semantic identity (breaker input survives judge drift)", async () => {
    // The judge rejects the same underlying fault with different words each
    // round. The reconciler folds the rewording into the prior gap's
    // canonical identity, so the persisted breaker fingerprint stays stable
    // across draft attempts instead of resetting every round.
    const root = mkdtempSync(join(tmpdir(), "planning-semantic-breaker-"));
    const gapV1 =
      "Automated Checks target tests/unit/widget.test.ts, which is not declared in ## File Changes";
    const gapV2 =
      "The check suite asserts tests/unit/widget.test.ts but that path never appears in the File Changes section";
    const restore = installFetchStub({
      judgeCalls: [],
      judge: ({ user }) =>
        user.includes("Widget state is read-only")
          ? {
              ok: false,
              gaps: [gapV2],
              suggestedFixes: ["Declare the test file"],
              researchFaults: [],
              draftFaults: [gapV2],
              resolvedGaps: [],
            }
          : {
              ok: false,
              gaps: [gapV1],
              suggestedFixes: ["Declare the test file"],
              researchFaults: [],
              draftFaults: [gapV1],
              resolvedGaps: [],
            },
      // Content-based (transport retries resend the same prompt): a verdict
      // with no open priors is fresh; once an open prior exists the reworded
      // finding is the SAME fault, matched to the first prior (P1).
      matchGaps: ({ user }) => {
        const priorsSection =
          user
            .split("PRIORS (open / resolved / fix / fact):")[1]
            ?.split("NEW findings")[0] ?? "";
        return /\[open\]/.test(priorsSection)
          ? [{ verdict: "same", matchesPriorIndex: 1 }]
          : [{ verdict: "new" }];
      },
    });
    const plannerCalls: string[] = [];
    try {
      writeFixture(root);
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      writeFileSync(
        join(phaseDir, "RESEARCH.md"),
        `${RESEARCH_MD}\n${"evidence note\n".repeat(4)}`,
      );
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const variants = [PHASE_MD, PHASE_MD_V2];
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          phasePlannerAgent: stubAgent(
            () =>
              variants[Math.min(plannerCalls.length - 1, variants.length - 1)]!,
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const first = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(first, "failed", "every verdict rejects in this scenario");
      const firstDiagnosis = readLatestDiagnosisForPhase(root, PHASE_ID)!;
      const identities = firstDiagnosis.gapIdentities ?? {};
      // Both wordings map to ONE canonical id — the semantic breaker input.
      const ids = new Set(Object.values(identities));
      assert.equal(
        ids.size,
        1,
        `reworded rejections must share one canonical id, got ${JSON.stringify(identities)}`,
      );
      assert.ok(firstDiagnosis.retryFingerprint, "breaker fingerprint persisted");

      // A second attempt rejecting the SAME fault (again reworded) must keep
      // the identical fingerprint — the pre-fix behaviour drifted every round.
      const second = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(second, "failed");
      const secondDiagnosis = readLatestDiagnosisForPhase(root, PHASE_ID)!;
      assert.equal(
        secondDiagnosis.retryFingerprint,
        firstDiagnosis.retryFingerprint,
        "semantic fingerprint must not drift across attempts",
      );
      assert.equal(
        Object.keys(secondDiagnosis.gapIdentities ?? {}).length,
        2,
        "both wordings stay mapped",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("judge flip-flop: the arbiter excludes a non-reproduced contradiction and the leg passes with a note", async () => {
    // The judge asserts a fact the deterministic blocks already settled
    // ("the file does not exist" — it does). The reconciler flags the
    // contradiction; the independent arbiter refuses to reproduce it; the
    // rejection stops binding and the loop passes — never a repair chasing a
    // phantom fault.
    const root = mkdtempSync(join(tmpdir(), "planning-arbiter-"));
    const flipFlopGap =
      "Automated Checks grep `StatusWidget` in src/dashboard.tsx but that file does not exist";
    const arbiterCalls: Captured[] = [];
    const restore = installFetchStub({
      judgeCalls: [],
      arbiterCalls,
      judge: () => ({
        ok: false,
        gaps: [flipFlopGap],
        suggestedFixes: ["Create src/dashboard.tsx"],
        researchFaults: [],
        draftFaults: [flipFlopGap],
        resolvedGaps: [],
      }),
      // One priors entry: the ground-truth fact "check target exists on
      // disk: src/dashboard.tsx" — P1 (no open/resolved/fix priors on the
      // first verdict).
      matchGaps: () => [
        {
          verdict: "contradicts",
          matchesPriorIndex: 1,
          note: "asserts a missing file the deterministic block confirmed exists",
        },
      ],
      arbitrate: () => [false],
    });
    const plannerCalls: string[] = [];
    try {
      writeFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        // The arbiter binds to the fallback endpoint (an independent second
        // judgement); without one production skips arbitration by design.
        registry: fakeRegistry(root, { withFallback: true }),
        agents: {
          phasePlannerAgent: stubAgent(
            () => PHASE_MD,
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const stage = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(
        stage,
        "in_review",
        "a non-reproduced rejection must not bind — the draft passes",
      );
      // (One logical arbitration is fetched several times by the transport
      // ladder, so assert presence, not an exact call count.)
      assert.ok(
        arbiterCalls.length >= 1,
        "the arbiter verifies the contradiction",
      );
      assert.ok(
        arbiterCalls[0]!.user.includes(flipFlopGap),
        "the arbiter sees the contested gap",
      );
      assert.equal(
        plannerCalls.length,
        1,
        "no repair leg runs for a contested-away rejection",
      );
      const log = readFileSync(
        join(root, ".slopcontrol", "runs", "run-1", "log.txt"),
        "utf8",
      );
      assert.match(log, /arbiter excluded 1 non-reproduced gap/);
      assert.match(log, /passed after arbitration excluded/);
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("cumulative planning budget + contradiction ledger escalate to a planning-deadlock blocked phase", async () => {
    // Attempts ceiling: a phase that already burned its cumulative draft
    // attempts never enters the loop — it blocks with a deadlock diagnosis.
    const rootAttempts = mkdtempSync(join(tmpdir(), "planning-deadlock-attempts-"));
    const restore = installFetchStub({
      judgeCalls: [],
      judge: () => ({
        ok: true,
        gaps: [],
        researchFaults: [],
        draftFaults: [],
        resolvedGaps: [],
      }),
    });
    try {
      writeFixture(rootAttempts);
      const phaseDirA = join(
        rootAttempts,
        ".slopcontrol",
        "phases",
        PHASE_ID,
      );
      writeFileSync(
        join(phaseDirA, "diagnosis.json"),
        `${JSON.stringify({
          audience: "coding",
          operatorActions: [],
          class: "process",
          confidence: "high",
          title: "Draft rejected: phase quality judge",
          rootCause: "x",
          evidence: "x",
          nextActions: "Retry draft.",
          fingerprint: "planning-draft-failed-dead",
          codingAgentShouldFix: true,
          tags: ["planning", "draft", "phase-quality"],
          issues: ["gap A"],
          openIssues: ["gap A"],
          draftIssues: ["gap A"],
          planningAttempts: 6,
          planningStartedAt: "2026-11-05T00:00:00.000Z",
          phaseId: PHASE_ID,
          runId: "run-0",
          updatedAt: "2026-11-05T01:00:00.000Z",
        })}\n`,
      );
      const orchestratorA = new ChangeOrchestrator({
        dataDir: rootAttempts,
        registry: fakeRegistry(rootAttempts),
        agents: {
          phasePlannerAgent: stubAgent(
            () => PHASE_MD,
            [],
            join(phaseDirA, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });
      const stageA = await orchestratorA.draftPhase({
        project: makeProject(rootAttempts),
        phase: makePhase(),
        run: makeRun(),
      });
      assert.equal(stageA, "blocked", "attempts ceiling blocks the phase");
      const deadlockA = readLatestDiagnosisForPhase(rootAttempts, PHASE_ID)!;
      assert.ok((deadlockA.tags ?? []).includes("planning-deadlock"));
      assert.match(deadlockA.title, /Planning deadlock \(attempts\)/);
      assert.ok(
        (deadlockA.operatorActions ?? []).some((a) =>
          /Do NOT call retry_draft again blindly/.test(a),
        ),
        "deadlock operator guidance steers away from blind retries",
      );
      const statusA = JSON.parse(
        readFileSync(join(phaseDirA, "status.json"), "utf8"),
      ) as { status: string };
      assert.equal(statusA.status, "blocked");

      // Contradiction ledger: three unarbitrated self-contradictions seeded
      // from prior attempts block the next attempt before any judge call.
      const rootContradictions = mkdtempSync(
        join(tmpdir(), "planning-deadlock-contradictions-"),
      );
      try {
        writeFixture(rootContradictions);
        const phaseDirC = join(
          rootContradictions,
          ".slopcontrol",
          "phases",
          PHASE_ID,
        );
        writeFileSync(
          join(phaseDirC, "diagnosis.json"),
          `${JSON.stringify({
            audience: "coding",
            operatorActions: [],
            class: "process",
            confidence: "high",
            title: "Draft rejected: phase quality judge",
            rootCause: "x",
            evidence: "x",
            nextActions: "Retry draft.",
            fingerprint: "planning-draft-failed-dead2",
            codingAgentShouldFix: true,
            tags: ["planning", "draft", "phase-quality"],
            contradictions: [1, 2, 3].map((n) => ({
              gap: `flip-flopped finding ${n}`,
              conflictsWith: `prior verdict ${n}`,
              source: "resolved-gap",
              leg: "draft",
              at: "2026-11-05T00:00:00.000Z",
            })),
            planningAttempts: 2,
            // Recent anchor: only the contradiction ledger may trip the gate
            // (a stale anchor would deadlock on cumulative-ms first).
            planningStartedAt: new Date().toISOString(),
            phaseId: PHASE_ID,
            runId: "run-0",
            updatedAt: "2026-11-05T01:00:00.000Z",
          })}\n`,
        );
        const orchestratorC = new ChangeOrchestrator({
          dataDir: rootContradictions,
          registry: fakeRegistry(rootContradictions),
          agents: {
            phasePlannerAgent: stubAgent(
              () => PHASE_MD,
              [],
              join(phaseDirC, "PHASE.md"),
            ),
          } as unknown as OrchestratorAgents,
        });
        const stageC = await orchestratorC.draftPhase({
          project: makeProject(rootContradictions),
          phase: makePhase(),
          run: makeRun(),
        });
        assert.equal(
          stageC,
          "blocked",
          "the contradiction ledger blocks the phase",
        );
        const deadlockC = readLatestDiagnosisForPhase(
          rootContradictions,
          PHASE_ID,
        )!;
        assert.ok((deadlockC.tags ?? []).includes("planning-deadlock"));
        assert.match(deadlockC.title, /Planning deadlock \(contradictions\)/);
        assert.equal(
          (deadlockC.contradictions ?? []).length,
          3,
          "the contradiction set rides the deadlock diagnosis",
        );
      } finally {
        rmSync(rootContradictions, { recursive: true, force: true });
      }
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(rootAttempts, { recursive: true, force: true });
    }
  });

  it("targeted section repair freezes verified sections byte-identical and fixes only the faulted one", async () => {
    // The judge attributes its one binding gap to ## Automated Checks. The
    // repair leg rewrites ONLY that section; every other section stays
    // byte-frozen (full-document rewrites were regressing corrected faults).
    const root = mkdtempSync(join(tmpdir(), "planning-section-repair-"));
    const checkGap =
      "Automated Checks never prove the widget renders — the greps only assert source text";
    const fixedCheckMarker = "npx vitest run tests/unit/widget.render.test.ts";
    const judgeCalls: Captured[] = [];
    const restore = installFetchStub({
      judgeCalls,
      judge: ({ user }) =>
        user.includes(fixedCheckMarker)
          ? {
              ok: true,
              gaps: [],
              suggestedFixes: [],
              researchFaults: [],
              draftFaults: [],
              resolvedGaps: [checkGap],
            }
          : {
              ok: false,
              gaps: [checkGap],
              suggestedFixes: ["Add a render-proving check"],
              researchFaults: [],
              draftFaults: [checkGap],
              resolvedGaps: [],
              gapsDetailed: [{ gap: checkGap, section: "Automated Checks" }],
            } as JudgeVerdict,
    });
    const plannerCalls: string[] = [];
    try {
      writeFixture(root);
      const project = makeProject(root);
      const phase = makePhase();
      const run = makeRun();
      const phaseDir = join(root, ".slopcontrol", "phases", PHASE_ID);
      const sectionReplacement = `## Automated Checks

\`\`\`bash
set -euo pipefail
grep -qF 'StatusWidget' src/dashboard.tsx || exit 1
grep -qE 'AssertionError|expected .* to be|expected .* not to be' tests/unit/widget.test.ts || exit 1
${fixedCheckMarker} || exit 1
\`\`\`

PHASE_COMPLETE
`;
      const orchestrator = new ChangeOrchestrator({
        dataDir: root,
        registry: fakeRegistry(root),
        agents: {
          phasePlannerAgent: stubAgent(
            (prompt) =>
              prompt.includes("Rewrite ONLY these sections")
                ? sectionReplacement
                : PHASE_MD,
            plannerCalls,
            join(phaseDir, "PHASE.md"),
          ),
        } as unknown as OrchestratorAgents,
      });

      const stage = await orchestrator.draftPhase({ project, phase, run });
      assert.equal(stage, "in_review", "the section repair closes the gap");

      // The repair leg ran the SECTION prompt, not a full rewrite.
      assert.equal(plannerCalls.length, 2, "draft + one section repair");
      assert.match(plannerCalls[1]!, /Rewrite ONLY these sections/);
      assert.match(plannerCalls[1]!, /FROZEN/);

      // The spliced doc: faulted section carries the fix; every other
      // section is byte-identical to the original draft.
      const written = readPhaseDoc(root, PHASE_ID) ?? "";
      assert.ok(written.includes(fixedCheckMarker));
      const originalScope = PHASE_MD.split("## Success Criteria")[0]!;
      assert.ok(
        written.startsWith(originalScope.replace(/\s+$/, "").slice(0, 400)),
        "preamble + Scope + File Changes stay byte-frozen",
      );
      const criteriaOf = (doc: string) =>
        doc
          .split("## Success Criteria")[1]!
          .split("## Automated Checks")[0]!;
      assert.equal(
        criteriaOf(written),
        criteriaOf(PHASE_MD),
        "Success Criteria must be byte-frozen",
      );
      const deltasOf = (doc: string) => doc.split("## Blueprint Deltas")[1]!;
      assert.equal(
        deltasOf(written).replace(/PHASE_COMPLETE\s*$/, "").trim(),
        deltasOf(PHASE_MD).replace(/PHASE_COMPLETE\s*$/, "").trim(),
        "Blueprint Deltas must be byte-frozen",
      );
    } finally {
      restore();
      globalThis.fetch = originalFetch;
      rmSync(root, { recursive: true, force: true });
    }
  });
});
