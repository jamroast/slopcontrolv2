import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  allocateWorktreeDbPort,
  applyWorktreeComposeIsolation,
  changeIntentIsBrandTheming,
  clipBlueprintForPrompt,
  clipBlueprintForAskAlign,
  ensureChangeIntent,
  extractChangeIntent,
  extractLiveDecisions,
  finalizeChangeIntent,
  formatChangeIntentPromptBlock,
  parseChangeIntentJson,
  extractJsonObject,
  intentWatchPaths,
  resolveIntentFromAgentTurn,
  writeChangeIntent,
  snapshotFileStats,
  ChangeIntentLlmOutputSchema,
  interactionProofKind,
  isBackendNoUiAsk,
  isClickNavigateAsk,
  isSpecificationAsk,
  needsInteractionContract,
  garbageCollectSupersededMountBds,
  isChangeIntentWeak,
  isWorktreeIsolationPort,
  loadCanonicalRuntimeEnv,
  phaseDocAlignsWithChangeIntentAsync,
  intentAlignmentExcerptFromPhaseDoc,
  consolidateText,
  reconcileBlueprintDecisions,
  researchEngagementQualityAsync,
  restoreCanonicalRuntimeEnv,
  sanitizeComposeProjectName,
  sanitizeWorktreeEnvForRootSync,
  scrubIsolationKeysFromEnvRecord,
  snapshotCanonicalRuntimeEnv,
  tearDownAllProjectWorktreeCompose,
  verifyDatabaseArtifacts,
} from "./index.js";

describe("worktree compose isolation", () => {
  it("allocates stable DB ports in 5500–5599", () => {
    const a = allocateWorktreeDbPort("08-want-me-to-promote");
    const b = allocateWorktreeDbPort("08-want-me-to-promote");
    assert.equal(a, b);
    assert.ok(a >= 5500 && a <= 5599);
  });

  it("writes COMPOSE_PROJECT_NAME and DB_PORT into worktree .env", () => {
    const dir = mkdtempSync(join(tmpdir(), "slop-iso-"));
    try {
      writeFileSync(
        join(dir, ".env"),
        "DB_PORT=5433\nDATABASE_URL=postgresql://app:app@localhost:5433/jamlite\n",
      );
      const r = applyWorktreeComposeIsolation({
        worktreePath: dir,
        phaseId: "08-want-me-to-promote-ask-this-into-a-full",
      });
      const body = readFileSync(join(dir, ".env"), "utf-8");
      assert.match(body, new RegExp(`DB_PORT=${r.dbPort}`));
      assert.match(body, new RegExp(`COMPOSE_PROJECT_NAME=${r.projectName}`));
      assert.match(body, new RegExp(`:${r.dbPort}/jamlite`));
      assert.ok(sanitizeComposeProjectName("08-Foo").startsWith("slopwt-"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("tearDownAllProjectWorktreeCompose walks worktree dirs", () => {
    const data = mkdtempSync(join(tmpdir(), "slop-data-"));
    try {
      const wt = join(data, "worktrees", "proj-1", "phase-a");
      mkdirSync(wt, { recursive: true });
      writeFileSync(
        join(wt, "docker-compose.yml"),
        "services:\n  noop:\n    image: alpine:3.19\n",
      );
      const r = tearDownAllProjectWorktreeCompose({
        dataDir: data,
        projectId: "proj-1",
      });
      assert.equal(r.attempted, true);
    } finally {
      rmSync(data, { recursive: true, force: true });
    }
  });
});

describe("canonical runtime env heal", () => {
  it("snapshot rejects isolation-range DB_PORT and restores 5433", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-canon-"));
    try {
      writeFileSync(
        join(root, "docker-compose.yml"),
        "services:\n  db:\n    ports:\n      - '${DB_PORT:-5433}:5432'\n",
      );
      writeFileSync(join(root, ".env"), "DB_PORT=5580\n");
      writeFileSync(
        join(root, ".env.local"),
        "DATABASE_URL=postgres://app:app@localhost:5580/jamlite\n",
      );
      const snap = snapshotCanonicalRuntimeEnv(root);
      assert.equal(snap.dbPort, 5433);
      assert.ok(!isWorktreeIsolationPort(snap.dbPort));
      assert.ok(loadCanonicalRuntimeEnv(root));

      const healed = restoreCanonicalRuntimeEnv(root);
      assert.ok(healed.restored.includes(".env"));
      assert.match(readFileSync(join(root, ".env"), "utf-8"), /DB_PORT=5433/);
      assert.match(
        readFileSync(join(root, ".env.local"), "utf-8"),
        /localhost:5433\/jamlite/,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("sanitizeWorktreeEnvForRootSync ignores poisoned live root 5580", () => {
    const out = sanitizeWorktreeEnvForRootSync(
      "COMPOSE_PROJECT_NAME=slopwt-x\nDB_PORT=5580\nDATABASE_URL=postgres://a:a@localhost:5580/db\nOTHER=1\n",
      "DB_PORT=5580\nDATABASE_URL=postgres://a:a@localhost:5580/db\n",
      { canonicalDbPort: 5433 },
    );
    assert.doesNotMatch(out, /COMPOSE_PROJECT_NAME/);
    assert.match(out, /DB_PORT=5433/);
    assert.match(out, /localhost:5433\/db/);
    assert.match(out, /OTHER=1/);
  });

  it("scrubIsolationKeysFromEnvRecord drops 55xx DB_PORT", () => {
    const scrubbed = scrubIsolationKeysFromEnvRecord({
      DB_PORT: "5580",
      COMPOSE_PROJECT_NAME: "slopwt-08",
      KEEP: "1",
      DATABASE_URL: "postgres://a:a@localhost:5580/db",
    });
    assert.equal(scrubbed.KEEP, "1");
    assert.equal(scrubbed.DB_PORT, undefined);
    assert.equal(scrubbed.COMPOSE_PROJECT_NAME, undefined);
    assert.equal(scrubbed.DATABASE_URL, undefined);
  });
});

describe("verifyDatabaseArtifacts fallthrough", () => {
  it("accepts extension-only init-db.sql when drizzle has CREATE TABLE", () => {
    const root = mkdtempSync(join(tmpdir(), "slop-db-"));
    try {
      writeFileSync(
        join(root, "init-db.sql"),
        "CREATE EXTENSION IF NOT EXISTS vector;\n",
      );
      mkdirSync(join(root, "drizzle"), { recursive: true });
      writeFileSync(
        join(root, "drizzle", "0000.sql"),
        "CREATE TABLE organizations (id uuid);\n",
      );
      const r = verifyDatabaseArtifacts(root);
      assert.equal(r.ok, true, r.output);
      assert.match(r.output, /drizzle\/0000/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("change intent", () => {
  it("extracts composer uiMount from move-to-chat-prompt language", () => {
    const intent = extractChangeIntent(
      "The forms look great in the bubble. Please move that form into the chat prompt / composer so I can fill it there.",
    );
    assert.equal(intent.uiMount, "composer");
    assert.ok(intent.mustNot.some((m) => /bubble/i.test(m)));
    const block = formatChangeIntentPromptBlock(intent);
    assert.match(block, /uiMount:\*\* composer/);
  });
  it("surfaces researchNote with precedence over conflicting intent wording", () => {
    const intent = extractChangeIntent("Tighten the sign-in copy.");
    const block = formatChangeIntentPromptBlock({
      ...intent,
      mustNot: ['Do not use "old wording" — research flags it as unsafe for this phase'],
      researchNote:
        'Research overrides intent wording "old wording" — cite only verified SHAs.',
    });
    assert.match(block, /researchNote \(overrides conflicting intent wording/);
    assert.match(block, /cite only verified SHAs/);
    assert.match(
      block,
      /researchNote overrides any conflicting wording in goal \/ mustNot \/ the phase description/,
    );
    assert.match(block, /never reproduce the superseded phrasing/);
  });

  it("matches plural chat bubbles and engagement → inherits composer", () => {
    const dir = mkdtempSync(join(tmpdir(), "slop-intent-"));
    try {
      const phaseDir = join(dir, ".slopcontrol", "phases", "54-prior");
      mkdirSync(phaseDir, { recursive: true });
      writeFileSync(
        join(phaseDir, "INTENT.json"),
        JSON.stringify({
          title: "prior",
          goal: "prior",
          uiMount: "composer",
          refinementOf: [],
          supersedes: ["BD-IN-BUBBLE-FORMS"],
          mustNot: [],
          rawDescription: "composer",
        }),
      );
      const intent = extractChangeIntent(
        'The new dynamic form capability is creating forms in chat bubbles. But I am unable to input data into these forms or submit them. The reason given on the screen is "Superseded by a newer form"',
        { projectRoot: dir, phaseId: "55-new" },
      );
      assert.equal(intent.uiMount, "composer");
      assert.deepEqual(intent.refinementOf, ["54-prior"]);
      assert.ok(intent.interaction);
      assert.match(intent.interaction!.primaryAction, /submit/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps a full operator goal instead of truncating mid-word at 400 chars", () => {
    const long =
      "I want a task that will add dynamic form capability to the chat process based on the data being gathered. " +
      "I want this to work for the workflow creation process first. Right now it is guiding through the process nicely. " +
      "But when it comes to say gathering a url for say the excel/csv skill, it just asks for the chat to be filled out. " +
      "When what should happen is the chat text area should be dynamically reformatted to display an appropriate form.";
    const intent = extractChangeIntent(
      `## Operator request\n\n${long}\n\n### Proposed approach\n\nIgnore this noise about bubble vs composer.`,
    );
    assert.ok(intent.goal.length > 400);
    assert.match(intent.goal, /reformatted to display an appropriate form/i);
    assert.doesNotMatch(intent.goal, /Proposed approach/);
  });

  it("ensureChangeIntent refreshes weak n/a engagement INTENT on disk", () => {
    const dir = mkdtempSync(join(tmpdir(), "slop-intent-refresh-"));
    try {
      const phaseId = "55-weak";
      const phaseDir = join(dir, ".slopcontrol", "phases", phaseId);
      mkdirSync(phaseDir, { recursive: true });
      writeFileSync(
        join(phaseDir, "INTENT.json"),
        JSON.stringify({
          title: "forms in chat bubbles",
          goal: "unable to input",
          uiMount: "n/a",
          refinementOf: [],
          supersedes: [],
          mustNot: [],
          rawDescription: "weak",
        }),
      );
      const desc =
        'The new dynamic form capability is creating forms in chat bubbles. But I am unable to input data into these forms or submit them. The reason given on the screen is "Superseded by a newer form"';
      const intent = ensureChangeIntent(dir, phaseId, desc);
      assert.equal(intent.uiMount, "composer");
      assert.ok(intent.interaction);
      assert.ok(intent.mustNot.length > 0);
      const stored = JSON.parse(
        readFileSync(join(phaseDir, "INTENT.json"), "utf-8"),
      );
      assert.equal(stored.uiMount, "composer");
      assert.ok(stored.interaction);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("researchEngagementQualityAsync drops a false-positive overclaim via the judge", async () => {
    const intent = extractChangeIntent(
      "Unable to submit the form in the composer.",
    );
    // The research overclaims "~90% already works" but also documents a
    // residual risk in a vocabulary the old regex missed.
    const doc = `# Research

The codebase already implements ~90% of this request. Forms already work.

## Notes
The submit handler still needs to be wired to the backend before the form is usable.
`;
    const refined = await researchEngagementQualityAsync(doc, intent, {
      judgeFn: async () => ({
        overclaims: false,
        gaps: [],
        suggestedLines: [],
      }),
    });
    assert.deepEqual(refined.issues, []);
    assert.deepEqual(refined.warnings, []);
  });

  it("researchEngagementQualityAsync keeps a genuine overclaim and fails closed", async () => {
    const intent = extractChangeIntent(
      "Unable to submit the form in the composer.",
    );
    const doc = `# Research

The codebase already implements ~90% of this request. Forms already work.

## Notes
Ship labels only.
`;
    // Judge reports an overclaim → issue kept.
    const confirmed = await researchEngagementQualityAsync(doc, intent, {
      judgeFn: async () => ({
        overclaims: true,
        gaps: ["Research overclaims ~90% already works with no residual risk"],
        suggestedLines: [],
      }),
    });
    assert.ok(confirmed.issues.some((i) => /overclaim/i.test(i)));
    assert.deepEqual(confirmed.warnings, []);

    // Judge throws → fail closed (reject with "could not verify").
    const failed = await researchEngagementQualityAsync(doc, intent, {
      judgeFn: async () => {
        throw new Error("judge down");
      },
    });
    assert.ok(failed.issues.some((i) => /could not be verified/i.test(i)));
    assert.deepEqual(failed.warnings, []);
  });

  it("garbage-collects superseded mount BDs", () => {
    const bp = `# Blueprint

## Decisions

- **BD-COMPOSER-FORM-MODE:** forms in composer.
- **BD-IN-BUBBLE-FORMS (supersedes …):** forms in bubble.
`;
    const cleaned = garbageCollectSupersededMountBds(bp);
    assert.match(cleaned, /~~\*\*BD-COMPOSER-FORM-MODE\*\*~~/);
  });

  it("intent-aware GC never strikes composer when uiMount=composer", () => {
    const bp = `# Blueprint

## Decisions

- **BD-COMPOSER-FORM-MODE:** forms in composer.
- **BD-IN-BUBBLE-FORMS (supersedes …):** forms in bubble.
`;
    const intent = extractChangeIntent("Put forms in the composer.");
    const cleaned = garbageCollectSupersededMountBds(bp, intent);
    assert.match(cleaned, /\*\*BD-COMPOSER-FORM-MODE/);
    assert.doesNotMatch(cleaned, /~~\*\*BD-COMPOSER-FORM-MODE\*\*~~/);
    assert.match(cleaned, /~~\*\*BD-IN-BUBBLE-FORMS\*\*~~/);
  });

  it("reconcile builds Live decisions and dedupes", () => {
    const bp = `# Blueprint

## Decisions

- **BD-COMPOSER-FORM-MODE:** forms in composer.
- **BD-COMPOSER-FORM-MODE:** forms in composer again.
- **BD-IN-BUBBLE-FORMS:** forms in bubble.
- **BD-ACTIVE-CHIP-REOPEN:** reopen chip.
`;
    const intent = extractChangeIntent("Fix unable to submit in composer.");
    const { blueprint, report } = reconcileBlueprintDecisions(bp, intent);
    assert.match(blueprint, /## Live decisions/);
    assert.match(blueprint, /BD-COMPOSER-FORM-MODE/);
    assert.match(blueprint, /~~\*\*BD-IN-BUBBLE-FORMS\*\*~~/);
    assert.ok(report.some((r) => /dedupe|live decisions|mount conflict/i.test(r)));
  });

  it("phase-56 style populate/submit ask locks composer + strips promote meta title", () => {
    const desc = `## Operator request

I want a task to promote to research. I want dynamic forms to be implemented as part of the data gathering process for the workflow definition. These forms must be built based on the requirements of the flow, and presented to the user. So if a user is using the CSV/Excel skill then a form gathering the data for this skill must be present showing source url, filename and row number. Which is on the skill. The user must then be able to populate it as part of the data gathering process and submit it upon which it must be validated, it would be great if the dynamic forms validated themselves as data is input.`;
    const intent = extractChangeIntent(desc);
    assert.equal(intent.uiMount, "composer");
    assert.equal(intent.changeKind, "engagement");
    assert.ok(intent.interaction);
    assert.match(intent.interaction!.primaryAction, /submit/i);
    assert.ok(intent.mustNot.some((m) => /chip/i.test(m)));
    assert.doesNotMatch(intent.title, /^I want a task to promote/i);
    assert.match(intent.title, /dynamic forms/i);
    assert.doesNotMatch(intent.goal, /^I want a task to promote to research\./i);
  });

  it("phase-57 style chrome-hide ask: no fill/submit interaction, strips status title", () => {
    const desc = `## Operator request

What phases are complete?

The dynamic forms for the chat are working. As I go through the process the chat window is replaced with appropriate form to gather data. This is tabbed nicely. Thank you. There are some problems with the design though. If there is nothing to gather for example free format text is required from the user rather than data to be validated. This happens when discussing the workflow definition and not a skills data or a connections settings. Then a blank form is present rather than just the chat window. If I click on the tab to go to the chat, it appears. It would be better not to display the tabs at this point but only display the chat text area. So tabs appear when we are gathering data for a dynamic form, and disappear when there is nothing to gather. Please can you give me a task for promotion to research

### Ask conversation context

**assistant:** phase 27 was later superseded by 28–29, which removed the local Ollama container.
`;
    const intent = extractChangeIntent(desc);
    assert.equal(intent.uiMount, "composer");
    assert.equal(intent.changeKind, "chrome-hide");
    assert.equal(intent.interaction, undefined);
    assert.doesNotMatch(intent.title, /what phases are complete/i);
    assert.match(intent.title, /blank form|tabs|nothing to gather|chat text area/i);
    assert.doesNotMatch(intent.goal, /give me a task for promotion/i);
    assert.ok(intent.mustNot.some((m) => /bubble/i.test(m)));
    assert.ok(!intent.mustNot.some((m) => /chip.*fill\/submit/i.test(m)));
    assert.match(formatChangeIntentPromptBlock(intent), /\*\*changeKind:\*\* chrome-hide/);
  });

  it("finalizeChangeIntent: engagement gets interaction; chrome-hide/backend never", () => {
    const engagement = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "Fix composer form submit",
        goal: "Users must fill and submit skill params in the composer.",
        uiMount: "composer",
        changeKind: "engagement",
        needsInteraction: true,
      }),
      { description: "Unable to submit form in composer" },
    );
    assert.equal(engagement.changeKind, "engagement");
    assert.ok(engagement.interaction);

    const chrome = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "Hide empty form tabs",
        goal: "Hide Form|Chat tabs when nothing to gather.",
        uiMount: "composer",
        changeKind: "chrome-hide",
        needsInteraction: true, // model mistake — finalize must ignore
      }),
      { description: "Hide blank form tabs" },
    );
    assert.equal(chrome.changeKind, "chrome-hide");
    assert.equal(chrome.interaction, undefined);

    const backend = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "Fix DB pool",
        goal: "Tune connection pool for API.",
        uiMount: "n/a",
        changeKind: "backend",
        needsInteraction: true,
      }),
      { description: "Fix database pool" },
    );
    assert.equal(backend.changeKind, "backend");
    assert.equal(backend.interaction, undefined);
  });

  it("finalizeChangeIntent coerces a 'Specify X' ask off the engagement contract", () => {
    const spec = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "End-user authentication layer",
        goal: "Specify the foundation end-user authentication layer.",
        uiMount: "page",
        changeKind: "engagement",
        needsInteraction: true,
      }),
      {
        description:
          "Specify the foundation end-user authentication layer for jamauth — self-service sign-up, password reset, email verification, session management, and TOTP MFA.",
      },
    );
    assert.equal(spec.changeKind, "specification");
    assert.equal(spec.uiMount, "n/a");
    assert.equal(spec.interaction, undefined);
  });

  it("finalizeChangeIntent coerces other+needsInteraction when the ask is Specify X", () => {
    const spec = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "End-user authentication layer",
        goal: "Specify the foundation end-user authentication layer.",
        uiMount: "page",
        changeKind: "other",
        needsInteraction: true,
      }),
      {
        description:
          "Specify the foundation end-user authentication layer — sign-up, password reset, email verification.",
      },
    );
    assert.equal(spec.changeKind, "specification");
    assert.equal(spec.interaction, undefined);
  });

  it("isSpecificationAsk detects spec-only asks", () => {
    assert.equal(
      isSpecificationAsk("Specify the foundation end-user authentication layer"),
      true,
    );
    assert.equal(isSpecificationAsk("Write a spec for the auth flows"), true);
    assert.equal(isSpecificationAsk("Build the sign-up form"), false);
  });

  it("extractChangeIntent classifies a 'Specify X' ask as specification with no interaction", () => {
    const intent = extractChangeIntent(
      "Specify the foundation end-user authentication layer — self-service sign-up, password reset, email verification, session management, and TOTP MFA.",
    );
    assert.equal(intent.changeKind, "specification");
    assert.equal(intent.uiMount, "n/a");
    assert.equal(intent.interaction, undefined);
  });

  it("finalizeChangeIntent coerces a backend/chat-tool ask before prior-mount inheritance", () => {
    const dir = mkdtempSync(join(tmpdir(), "slop-backend-intent-"));
    try {
      // Prior UI phase — must NOT be inherited as uiMount / refinementOf.
      const priorPhase = "01-composer-form";
      mkdirSync(join(dir, ".slopcontrol", "phases", priorPhase), {
        recursive: true,
      });
      writeFileSync(
        join(dir, ".slopcontrol", "phases", priorPhase, "INTENT.json"),
        JSON.stringify({
          title: "Composer form",
          goal: "Users fill and submit the composer form.",
          uiMount: "composer",
          changeKind: "engagement",
          refinementOf: [],
          supersedes: [],
          mustNot: [],
          rawDescription: "composer form",
        }),
      );
      const desc =
        "Add a chat tool and server-side tool registry — no web UI, dashboard files frozen — so the agent can list and run tools over the API. uiMount: n/a";
      assert.equal(isBackendNoUiAsk(desc), true);
      const intent = finalizeChangeIntent(
        ChangeIntentLlmOutputSchema.parse({
          title: "Add chat tool and tool registry",
          goal: "Register server-side chat tools so the agent can list and run them.",
          uiMount: "composer",
          changeKind: "engagement",
          needsInteraction: true,
        }),
        { description: desc, projectRoot: dir, phaseId: "02-backend" },
      );
      assert.equal(intent.changeKind, "backend");
      assert.equal(intent.uiMount, "n/a");
      assert.equal(intent.interaction, undefined);
      assert.deepEqual(intent.refinementOf, []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("isBackendNoUiAsk vetoes a strong-signal brief that also carries a /dashboard/chat form phrase", () => {
    const desc =
      "Add a chat tool and server-side tool registry — no web UI, dashboard files frozen — and write tools and typed-form CRUD at /dashboard/chat.";
    // Veto set must win over the strong backend signals.
    assert.equal(isBackendNoUiAsk(desc), false);
    const intent = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "Write tools and typed-form CRUD at /dashboard/chat",
        goal: "Users add write tools and edit typed forms at /dashboard/chat.",
        uiMount: "page",
        changeKind: "engagement",
        needsInteraction: true,
      }),
      { description: desc },
    );
    assert.equal(intent.uiMount, "page");
    assert.notEqual(intent.changeKind, "backend");
    assert.equal(interactionProofKind(intent), "form-submit");
  });

  it("/dashboard/chat write-tools + typed-form CRUD stays page + form-submit", () => {
    const desc =
      "Add server-side write tools and typed-form CRUD at /dashboard/chat.";
    assert.equal(isBackendNoUiAsk(desc), false);
    const intent = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "Write tools and typed-form CRUD at /dashboard/chat",
        goal: "Users add write tools and edit typed forms at /dashboard/chat.",
        uiMount: "page",
        changeKind: "engagement",
        needsInteraction: true,
      }),
      { description: desc },
    );
    assert.equal(intent.uiMount, "page");
    assert.equal(intent.changeKind, "engagement");
    assert.equal(interactionProofKind(intent), "form-submit");
  });

  it("finalizeChangeIntent: other trusts LLM needsInteraction (no description regex veto)", () => {
    const themeDesc =
      "Audit the existing light/dark theme toggle on the landing page and fix ThemeToggle / data-theme wiring.";
    const theme = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "Audit light/dark theme toggle on landing page",
        goal: "Verify ThemeToggle drives landing components via data-theme.",
        uiMount: "page",
        changeKind: "other",
        needsInteraction: false,
        themeWiringOnly: true,
        brandTheming: false,
      }),
      { description: themeDesc },
    );
    assert.equal(theme.changeKind, "other");
    assert.equal(theme.uiMount, "page");
    assert.equal(theme.themeWiringOnly, true);
    assert.equal(theme.interaction, undefined);

    const mistaken = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "Audit light/dark theme toggle on landing page",
        goal: "Verify ThemeToggle drives landing components via data-theme.",
        uiMount: "page",
        changeKind: "other",
        needsInteraction: true,
      }),
      { description: themeDesc },
    );
    // Success path trusts structured needsInteraction — no regex veto.
    assert.ok(mistaken.interaction);
  });

  it("theme toggle heuristic extract is other without interaction", () => {
    const intent = extractChangeIntent(
      "Audit the existing light/dark theme toggle implementation and verify it drives the landing page Hero and FeaturesGrid.",
    );
    assert.equal(intent.changeKind, "other");
    assert.equal(intent.interaction, undefined);
  });

  it("isChangeIntentWeak refreshes other Intent with spurious interaction", () => {
    const desc =
      "Audit the existing light/dark theme toggle on the landing page.";
    const weak = isChangeIntentWeak(
      {
        title: "Audit theme toggle",
        goal: "Fix theme toggle on landing.",
        uiMount: "page",
        changeKind: "other",
        refinementOf: [],
        supersedes: [],
        mustNot: [
          "do not treat summary chips or classification-only changes as satisfying fill/submit",
        ],
        rawDescription: desc,
        interaction: {
          mount: "page",
          primaryAction: "submit form",
          proof: ["interactive control at locked mount"],
          forbiddenSubstitutes: ["summary-chip-only"],
        },
      },
      desc,
    );
    assert.equal(weak, true);

    const strong = isChangeIntentWeak(
      {
        title: "Audit theme toggle",
        goal: "Fix theme toggle on landing.",
        uiMount: "page",
        changeKind: "other",
        refinementOf: [],
        supersedes: [],
        mustNot: [],
        rawDescription: desc,
      },
      desc,
    );
    assert.equal(strong, false);
  });

  it("isChangeIntentWeak flags a 'Specify X' ask stored as engagement", () => {
    const desc =
      "Specify the foundation end-user authentication layer — sign-up, password reset, email verification, session management, and TOTP MFA.";
    const weak = isChangeIntentWeak(
      {
        title: "End-user authentication layer",
        goal: "Specify the foundation end-user authentication layer.",
        uiMount: "page",
        changeKind: "engagement",
        refinementOf: [],
        supersedes: [],
        mustNot: [],
        rawDescription: desc,
        interaction: {
          mount: "page",
          primaryAction: "submit form",
          proof: ["interactive control at locked mount"],
          forbiddenSubstitutes: ["summary-chip-only"],
        },
      },
      desc,
    );
    assert.equal(weak, true);
  });

  it("isChangeIntentWeak flags a 'Specify X' ask stored as other with interaction", () => {
    const desc =
      "Specify the foundation end-user authentication layer — sign-up, password reset, email verification.";
    const weak = isChangeIntentWeak(
      {
        title: "End-user authentication layer",
        goal: "Specify the foundation end-user authentication layer.",
        uiMount: "page",
        changeKind: "other",
        refinementOf: [],
        supersedes: [],
        mustNot: [],
        rawDescription: desc,
        interaction: {
          mount: "page",
          primaryAction: "submit form",
          proof: ["interactive control at locked mount"],
          forbiddenSubstitutes: ["summary-chip-only"],
        },
      },
      desc,
    );
    assert.equal(weak, true);
  });

  it("populate/submit without chrome-hide still gets interaction", () => {
    const intent = extractChangeIntent(
      "Please implement dynamic forms so the user can populate and submit skill params in the composer.",
    );
    assert.equal(intent.uiMount, "composer");
    assert.equal(intent.changeKind, "engagement");
    assert.ok(intent.interaction);
  });

  const phase88Ask =
    'Investigate why the sign-in button (UserPill showing "?") on the landing page does nothing when clicked. Add onClick={() => router.push("/sign-in")}.';

  it("phase-88 click-to-navigate ask is other with no form contract", () => {
    assert.equal(isClickNavigateAsk(phase88Ask), true);
    assert.equal(needsInteractionContract(phase88Ask), false);
    const intent = extractChangeIntent(phase88Ask);
    assert.equal(intent.changeKind, "other");
    assert.equal(intent.interaction, undefined);
    assert.equal(interactionProofKind(intent), "none");
  });

  it("finalize coerces LLM engagement on a click-to-navigate ask off the form contract", () => {
    const intent = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "Wire landing UserPill to sign-in",
        goal: "Clicking UserPill should navigate to /sign-in.",
        uiMount: "page",
        changeKind: "engagement",
        needsInteraction: true,
      }),
      { description: phase88Ask },
    );
    assert.equal(intent.changeKind, "other");
    assert.equal(intent.interaction, undefined);
    assert.equal(intent.uiMount, "page");
  });

  it("inert button without form words does not invent a fill/submit contract", () => {
    const inertButton = "The landing Sign In control is inert and does nothing when clicked.";
    assert.equal(needsInteractionContract(inertButton), false);
    const intent = extractChangeIntent(inertButton);
    assert.equal(intent.interaction, undefined);
  });

  it("unable to submit the form still needs an interaction contract", () => {
    const formFail = "Unable to submit the form — stuck at superseded.";
    assert.equal(needsInteractionContract(formFail), true);
    const intent = extractChangeIntent(formFail);
    assert.equal(intent.changeKind, "engagement");
    assert.ok(intent.interaction);
    assert.match(intent.interaction!.primaryAction, /submit form/i);
  });

  it("async align drops a bubble-mount false positive via the LLM judge", async () => {
    const intent = extractChangeIntent(
      "The form in the assistant speech bubble is broken. Fix so I can fill and submit it.",
    );
    assert.equal(intent.uiMount, "bubble");
    assert.equal(interactionProofKind(intent), "form-submit");

    // A semantically-correct bubble-mount form using FormBubble / sendFormAnswer.
    const doc = `# Phase

## Scope
Fix the FormBubble form in the assistant speech bubble.

## Success Criteria
- The FormBubble accepts typed forms and confirms the round-trip via sendFormAnswer.

## Automated Checks
\`\`\`bash
grep -q 'sendFormAnswer' src/FormBubble.tsx || exit 1
grep -q 'composerMode' src/FormBubble.tsx || exit 1
\`\`\`

## Blueprint Deltas
- **BD-IN-BUBBLE-FORMS:** forms own the assistant speech bubble
`;
    // The judge reads the full doc and returns a holistic verdict: aligned.
    const refined = await phaseDocAlignsWithChangeIntentAsync(doc, intent, {
      judgeFn: async () => ({
        aligned: true,
        gaps: [],
        suggestedLines: [],
      }),
    });
    assert.deepEqual(refined.issues, []);
    assert.deepEqual(refined.warnings, []);
  });

  it("intentAlignmentExcerptFromPhaseDoc includes Scope and Blueprint Deltas", () => {
    const excerpt = intentAlignmentExcerptFromPhaseDoc(`# Phase

## Scope
FormBubble at /dashboard/chat page mount.

## Success Criteria
- Typed forms work

## Automated Checks
\`\`\`bash
grep -q FormBubble
\`\`\`

## Blueprint Deltas
- **BD-PAGE-FORM:** page mount only
`);
    assert.match(excerpt, /## Scope/);
    assert.match(excerpt, /dashboard\/chat/);
    assert.match(excerpt, /## Blueprint Deltas/);
    assert.match(excerpt, /BD-PAGE-FORM/);
  });

  it("consolidateText keeps head and tail, drops only the middle", () => {
    const text = "A".repeat(100) + "MIDDLE" + "Z".repeat(100);
    const out = consolidateText(text, 50);
    assert.ok(out.length <= 50);
    assert.match(out, /^A+/);
    assert.match(out, /Z+$/);
    assert.match(out, /truncated/);
    assert.ok(!out.includes("MIDDLE"));
  });

  it("consolidateText returns short text unchanged", () => {
    const text = "short text";
    assert.equal(consolidateText(text, 100), text);
  });

  it("intentAlignmentExcerptFromPhaseDoc preserves Blueprint Deltas on a long doc", () => {
    const longScope = "Scope detail. ".repeat(400);
    const longChecks = "grep -q token. ".repeat(400);
    const doc = `# Phase

## Scope
${longScope}

## Success Criteria
- Typed forms work

## Automated Checks
${longChecks}

## Blueprint Deltas
- **BD-PAGE-FORM:** page mount only
`;
    const excerpt = intentAlignmentExcerptFromPhaseDoc(doc);
    // Every section is represented, and the tail (Blueprint Deltas) survives.
    assert.match(excerpt, /## Scope/);
    assert.match(excerpt, /## Success Criteria/);
    assert.match(excerpt, /## Automated Checks/);
    assert.match(excerpt, /## Blueprint Deltas/);
    assert.match(excerpt, /BD-PAGE-FORM/);
    // Long sections are consolidated (head+tail), not silently head-truncated.
    assert.match(excerpt, /truncated/);
  });

  it("async align drops a page-mount false positive (phase-20 class)", async () => {
    const intent = finalizeChangeIntent(
      ChangeIntentLlmOutputSchema.parse({
        title: "Add org-scoped write tools + typed-form CRUD",
        goal: "Port JamPress management chat write tools and typed forms.",
        uiMount: "page",
        changeKind: "engagement",
        needsInteraction: true,
        interaction: {
          mount: "page",
          primaryAction: "submit form",
          proof: ["interactive control at locked mount"],
          forbiddenSubstitutes: ["summary-chip-only"],
        },
        refinementOf: [],
        supersedes: [],
        mustNot: [],
      }),
      {
        description:
          "Add write tools and typed-form CRUD to jamauth management chat at /dashboard/chat.",
      },
    );
    assert.equal(intent.uiMount, "page");
    assert.equal(interactionProofKind(intent), "form-submit");

    const doc = `# Phase 20 — Write tools + typed-form CRUD

## Scope
FormBubble at \`/dashboard/chat\` page mount (\`ChatClient variant="full"\`).

## Success Criteria
- Destructive ops require review/confirm round-trip (structural).
- Forms survive reloads via the loop-2 storage contract.

## Automated Checks
\`\`\`bash
grep -q "FormBubble" web/src/components/chat/chat-client.tsx || exit 1
grep -q "sendFormAnswer" web/src/components/chat/chat-session-provider.tsx || exit 1
grep -q "composerMode" web/src/components/chat/chat-session-provider.tsx || exit 1
\`\`\`

## Blueprint Deltas
- **BD-20-8:** FormBubble UI at page mount
`;
    const refined = await phaseDocAlignsWithChangeIntentAsync(doc, intent, {
      judgeFn: async (input) => {
        assert.match(input.phaseDocExcerpt, /dashboard\/chat/);
        assert.match(input.phaseDocExcerpt, /BD-20-8/);
        return {
          aligned: true,
          gaps: [],
          suggestedLines: [],
        };
      },
    });
    assert.deepEqual(refined.issues, []);
    assert.deepEqual(refined.warnings, []);
  });

  it("async align keeps a mount-conflict gap when judge sees Scope/BD excerpt", async () => {
    const intent = extractChangeIntent(
      "The form in the composer is broken. Fix so I can fill and submit it.",
    );
    assert.equal(intent.uiMount, "composer");
    const doc = `# Phase

## Scope
Lock forms inside the assistant speech bubble (not in the composer).

## Success Criteria
- fill and submit at composer

## Automated Checks
\`\`\`bash
grep -q 'fill' src/form.tsx && grep -q 'submit' src/form.tsx || exit 1
\`\`\`

## Blueprint Deltas
- **BD-IN-BUBBLE-FORMS:** mounts inside the assistant bubble
`;
    const refined = await phaseDocAlignsWithChangeIntentAsync(doc, intent, {
      judgeFn: async (input) => {
        assert.match(input.phaseDocExcerpt, /assistant speech bubble/i);
        return {
          aligned: false,
          gaps: [
            "Change Intent uiMount=composer but PHASE locks forms into the bubble",
          ],
          suggestedLines: [
            "grep -q 'composer-form' src/chat && grep -q 'submit' src/chat",
          ],
        };
      },
    });
    assert.ok(refined.issues.some((i) => /uiMount=composer/i.test(i)));
    assert.match(refined.issues[0] ?? "", /Suggested fix \(LLM judge\)/);
    assert.deepEqual(refined.warnings, []);
  });

  it("async align keeps a genuine gap and fails closed on judge error", async () => {
    const intent = extractChangeIntent(
      "Unable to submit the form in the composer. Fix so I can fill and submit.",
    );
    const doc = `# Phase

## Scope
Wire landing UserPill loggedOut onClick to router.push("/sign-in").

## Success Criteria
- Clicking the landing UserPill navigates to /sign-in

## Automated Checks
\`\`\`bash
grep -q 'onClick' src/components/layout/user-pill.tsx || exit 1
\`\`\`

## Blueprint Deltas
- **BD-88-USERPILL-SIGNIN:** landing UserPill navigates to /sign-in
`;
    // Judge reports a gap → issue kept.
    const confirmed = await phaseDocAlignsWithChangeIntentAsync(doc, intent, {
      judgeFn: async () => ({
        aligned: false,
        gaps: ["no fill+submit proof at the locked mount"],
        suggestedLines: [],
      }),
    });
    assert.ok(confirmed.issues.some((i) => /fill\+submit/i.test(i)));
    assert.deepEqual(confirmed.warnings, []);

    // Judge throws → fail closed (reject with "could not verify").
    const failed = await phaseDocAlignsWithChangeIntentAsync(doc, intent, {
      judgeFn: async () => {
        throw new Error("judge down");
      },
    });
    assert.ok(failed.issues.some((i) => /could not be verified/i.test(i)));
    assert.deepEqual(failed.warnings, []);
  });

  it("async align without a judge fails closed", async () => {
    const intent = extractChangeIntent(
      "Unable to submit the form in the composer. Fix so I can fill and submit.",
    );
    const doc = `# Phase

## Scope
Wire landing UserPill loggedOut onClick to router.push("/sign-in").

## Success Criteria
- Clicking the landing UserPill navigates to /sign-in

## Automated Checks
\`\`\`bash
grep -q 'onClick' src/components/layout/user-pill.tsx || exit 1
\`\`\`

## Blueprint Deltas
- **BD-88-USERPILL-SIGNIN:** landing UserPill navigates to /sign-in
`;
    const result = await phaseDocAlignsWithChangeIntentAsync(doc, intent);
    assert.ok(result.issues.some((i) => /could not be verified/i.test(i)));
    assert.deepEqual(result.warnings, []);
  });

  it("extractLiveDecisions reads verified + claimed sections", () => {
    const bp = `# Blueprint

## Live decisions — verified

- BD-COMPOSER-FORM-MODE: composer

## Live decisions — claimed unverified

- BD-MCP1: mcp

## Product summary

Hello
`;
    const live = extractLiveDecisions(bp);
    assert.match(live, /verified/i);
    assert.match(live, /BD-COMPOSER-FORM-MODE/);
    assert.match(live, /BD-MCP1/);
    const clip = clipBlueprintForPrompt(bp, 2000);
    assert.match(clip, /verified/i);
    assert.match(clip, /BD-COMPOSER-FORM-MODE/);
  });

  it("clipBlueprintForAskAlign prefers Product summary over Live decisions", () => {
    const bp = `# Blueprint

## Live decisions — verified

- BD-88-LANDING-SIGNIN-CLICK (new)

## Product summary

JamPress is an AI-powered data workflow builder.

## Skills / tools / workflows

excel-reader, marketplace connectors, chat authoring.

## Modules and key paths

src/app/product/page.tsx
`;
    const clip = clipBlueprintForAskAlign(bp, 4_000);
    assert.match(clip, /## Product summary/);
    assert.match(clip, /workflow builder/);
    assert.match(clip, /## Skills \/ tools \/ workflows/);
    assert.match(clip, /## Modules and key paths/);
    assert.doesNotMatch(clip, /BD-88-LANDING-SIGNIN-CLICK/);
    assert.doesNotMatch(clip, /Live decisions/);
  });

  it("stock adoption ask classifies stockAdoption, not brandTheming (heuristic)", () => {
    const intent = extractChangeIntent(
      "I need you to please review the menu bar. We are not using the correct menubar theming. Strip it away and use the stock menubar theming from the jamroast-components project. Keep the current logo and create an icon pack for it with an alpha channel.",
    );
    assert.equal(intent.stockAdoption, true);
    assert.equal(intent.brandTheming, false);
    assert.equal(changeIntentIsBrandTheming(intent), false);
  });

  it("sibling bespoke theme port stays brandTheming (not stockAdoption)", () => {
    const intent = extractChangeIntent(
      "Apply the same layout and look and feel from the JamPress and JamRoast projects to this app. We also need a new icon based on a similar concept.",
    );
    assert.equal(intent.stockAdoption, false);
    assert.equal(intent.brandTheming, true);
    assert.equal(changeIntentIsBrandTheming(intent), true);
  });

  it("changeIntentIsBrandTheming honors structured stockAdoption over brandTheming", () => {
    assert.equal(
      changeIntentIsBrandTheming({
        title: "Adopt stock menubar",
        goal: "Use stock jamroast-components menubar theming",
        uiMount: "page",
        changeKind: "other",
        brandTheming: true,
        stockAdoption: true,
        refinementOf: [],
        supersedes: [],
        mustNot: [],
        rawDescription: "use the stock menubar theming from jamroast-components",
      }),
      false,
    );
  });

  it("asset-swap ask classifies assetSwap, not brandTheming (heuristic)", () => {
    const intent = extractChangeIntent(
      "Please can you make sure the following log jamlight-circular-mark-v1.png is used rather than the alpha logo that is current on the site. It is the pinned one right now",
    );
    assert.equal(intent.assetSwap, true);
    assert.equal(intent.brandTheming, false);
    assert.equal(changeIntentIsBrandTheming(intent), false);
  });

  it("new-logo creation ask is NOT an asset swap", () => {
    const intent = extractChangeIntent(
      "I need you to design a new logo. Make it circular and symbolic, generate 7 different styles.",
    );
    assert.equal(intent.assetSwap, false);
    assert.equal(intent.brandTheming, true);
    assert.equal(changeIntentIsBrandTheming(intent), true);
  });

  it("changeIntentIsBrandTheming honors structured assetSwap over brandTheming", () => {
    assert.equal(
      changeIntentIsBrandTheming({
        title: "Swap menubar logo to pinned mark",
        goal: "Use jamlight-circular-mark-v1.png rather than the alpha variant",
        uiMount: "page",
        changeKind: "other",
        brandTheming: true,
        assetSwap: true,
        refinementOf: [],
        supersedes: [],
        mustNot: [],
        rawDescription: "use jamlight-circular-mark-v1.png rather than the alpha logo",
      }),
      false,
    );
  });

  it("isChangeIntentWeak flags brand-misclassified asset swap for refresh", () => {
    const existing = extractChangeIntent("Add a logo", {});
    const misclassified = {
      ...existing,
      brandTheming: true,
      assetSwap: undefined,
    };
    assert.equal(
      isChangeIntentWeak(
        misclassified,
        "Make sure jamlight-circular-mark-v1.png is used rather than the alpha logo currently on the site.",
      ),
      true,
    );
    const refreshed = { ...misclassified, brandTheming: false, assetSwap: true };
    assert.equal(
      isChangeIntentWeak(
        refreshed,
        "Make sure jamlight-circular-mark-v1.png is used rather than the alpha logo currently on the site.",
      ),
      false,
    );
  });

  it("isChangeIntentWeak flags brand-misclassified stock adoption for refresh", () => {
    const existing = extractChangeIntent("Add a logo", {});
    const misclassified = {
      ...existing,
      brandTheming: true,
      stockAdoption: undefined,
    };
    assert.equal(
      isChangeIntentWeak(
        misclassified,
        "Strip the custom menubar and use the stock menubar theming from the jamroast-components project.",
      ),
      true,
    );
    // Once refreshed to stockAdoption, no longer weak on that axis.
    const refreshed = { ...misclassified, brandTheming: false, stockAdoption: true };
    assert.equal(
      isChangeIntentWeak(
        refreshed,
        "Strip the custom menubar and use the stock menubar theming from the jamroast-components project.",
      ),
      false,
    );
  });
});

describe("intent revision harvest", () => {
  it("parseChangeIntentJson accepts a valid intent and rejects corruption", () => {
    const valid = JSON.stringify({
      title: "t",
      goal: "g",
      uiMount: "composer",
      refinementOf: [],
      supersedes: [],
      mustNot: [],
      rawDescription: "d",
    });
    const parsed = parseChangeIntentJson(valid);
    assert.ok(parsed);
    assert.equal(parsed.title, "t");
    assert.equal(parseChangeIntentJson("{ not json"), null);
    assert.equal(parseChangeIntentJson(JSON.stringify({ title: "t" })), null);
  });

  it("extractJsonObject pulls fenced and bare JSON", () => {
    const fenced = "here is the result:\n```json\n{\"a\":1}\n```\ndone";
    assert.equal(extractJsonObject(fenced), "{\"a\":1}");
    const bare = "prefix {\"a\":1} suffix";
    assert.equal(extractJsonObject(bare), "{\"a\":1}");
    assert.equal(extractJsonObject("no json here"), null);
    // Prose braces before the real object are skipped.
    const prose = "the set {a, b} is not JSON; here is {\"title\":\"t\"}";
    assert.equal(extractJsonObject(prose), "{\"title\":\"t\"}");
    // Braces inside strings do not confuse the balanced scan.
    const nested = "{\"goal\":\"use {braces} here\",\"title\":\"t\"}";
    assert.equal(extractJsonObject(nested), nested);
  });

  it("resolveIntentFromAgentTurn harvests a tool-written INTENT.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "intent-rev-"));
    const phaseId = "1-test";
    const intent = {
      title: "t",
      goal: "g",
      uiMount: "composer" as const,
      refinementOf: [],
      supersedes: [],
      mustNot: ["stale"],
      rawDescription: "d",
    };
    writeChangeIntent(dir, phaseId, intent);
    const before = snapshotFileStats(intentWatchPaths(dir, phaseId));
    writeChangeIntent(dir, phaseId, { ...intent, mustNot: [] });
    const resolved = resolveIntentFromAgentTurn({
      projectRoot: dir,
      phaseId,
      agentOutput: "",
      beforeStats: before,
    });
    assert.ok(resolved.intent);
    assert.equal(resolved.source, "tool_write");
    assert.deepEqual(resolved.intent.mustNot, []);
    rmSync(dir, { recursive: true, force: true });
  });

  it("resolveIntentFromAgentTurn harvests JSON from agent output", () => {
    const dir = mkdtempSync(join(tmpdir(), "intent-rev-"));
    const phaseId = "1-test";
    const before = snapshotFileStats(intentWatchPaths(dir, phaseId));
    const output =
      "```json\n" +
      JSON.stringify({
        title: "t",
        goal: "g",
        uiMount: "composer",
        refinementOf: [],
        supersedes: [],
        mustNot: [],
        rawDescription: "d",
      }) +
      "\n```";
    const resolved = resolveIntentFromAgentTurn({
      projectRoot: dir,
      phaseId,
      agentOutput: output,
      beforeStats: before,
    });
    assert.ok(resolved.intent);
    assert.equal(resolved.source, "agent_output");
    rmSync(dir, { recursive: true, force: true });
  });
});
