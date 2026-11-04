/**
 * Plan-loop discard: abort-then-discard + invalidated-loop promote guards.
 *
 * BD-PLANLOOP-DISCARD-ABORT — `plan_loop_discard` must abort an in-flight
 * `plan_loop` turn *before* invalidating the version, and say so in the
 * response. With no live turn the response shape stays
 * `{ loop, loopId, versions }`.
 *
 * BD-PLANLOOP-INVALID-GATE — accept/promote already fail closed for an
 * invalidated (discarded) or unreconciled version. These cases lock that
 * invariant with regression tests; valid promote behaviour is unchanged.
 *
 * The suite drives the real Express app (no stubbed harness): the app is
 * imported with `SLOPCONTROL_NO_LISTEN=1` and a throwaway
 * `SLOPCONTROL_DATA_DIR`, then bound to an ephemeral port.
 */
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  PLAN_LOOP_INVALID_VERSION_ACCEPT_ERROR,
  PLAN_LOOP_VERSION_DEFECT_ERROR,
  createPlanLoopMeta,
  readPlanLoopMeta,
  readPlanLoopVersionMeta,
  seedPlanLoopAcceptance,
  writePlanLoopMeta,
  writePlanLoopVersion,
} from "@slopcontrol/artifacts";
import { liveTurns } from "./live-turns.js";
import { describe, it } from "./test-api.js";

// Test-mode bootstrap must happen before the app module reads env.
process.env.SLOPCONTROL_DATA_DIR = mkdtempSync(
  join(tmpdir(), "slopcontrol-plan-loop-discard-data-"),
);
process.env.SLOPCONTROL_NO_LISTEN = "1";
const { app, store } = await import("./index.js");

const PLAN_MD = `# Plan — abort-then-discard

## Goal
Make plan-loop discard cancel an in-flight turn before invalidating the version.

## Constraints
- Backend only; no UI churn.

## In scope
- Discard route abort-then-discard.

## Out of scope
- Unrelated routes.

## Approach
- Stop the live turn, then mark the version invalid.

## Likely areas
- apps/server/src/index.ts

## Success criteria
- Discard returns a liveTurn snapshot when a turn was stopped.

## Risks & open questions
- No external risks — fixture plan only.

## Handoff notes
- Fixture plan for route tests.
`;

type Project = ReturnType<typeof store.createProject>;

function seedProject(name: string): Project {
  const rootPath = mkdtempSync(join(tmpdir(), `slopcontrol-${name}-`));
  return store.createProject({ name, rootPath });
}

function seedLoop(project: Project, version = 1): string {
  const meta = createPlanLoopMeta({
    projectId: project.id,
    brief: "Abort plan-loop discard before invalidating the version",
  });
  writePlanLoopVersion({
    projectRoot: project.rootPath,
    loopId: meta.id,
    version,
    plan: PLAN_MD,
  });
  writePlanLoopMeta(project.rootPath, { ...meta, currentVersion: version });
  seedPlanLoopAcceptance({
    projectRoot: project.rootPath,
    loopId: meta.id,
    version,
  });
  return meta.id;
}

async function withApp<T>(fn: (base: string) => Promise<T>): Promise<T> {
  const server: Server = app.listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function post(
  base: string,
  path: string,
  body: Record<string, unknown> = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return {
    status: res.status,
    body: (await res.json()) as Record<string, unknown>,
  };
}

function discardPath(project: Project, loopId: string, version: number): string {
  return `/projects/${project.id}/plan-loops/${loopId}/versions/${version}/discard`;
}

describe("plan_loop_discard — abort-then-discard", () => {
  it("stops a running turn before invalidating and reports the cancellation", async () => {
    const project = seedProject("discard-live");
    const loopId = seedLoop(project);
    const turn = liveTurns.start({
      kind: "plan_loop",
      projectId: project.id,
      sessionId: loopId,
    });

    const { status, body } = await withApp((base) =>
      post(base, discardPath(project, loopId, 1), { reason: "discarded" }),
    );

    assert.equal(status, 200);
    const liveTurn = body.liveTurn as
      | { turnId: string; status: string; interruptReason?: string }
      | undefined;
    assert.ok(liveTurn, "discard must return a liveTurn snapshot");
    assert.equal(liveTurn?.turnId, turn.turnId);
    assert.equal(liveTurn?.status, "interrupted");
    assert.equal(liveTurn?.interruptReason, "discarded");
    assert.equal(
      liveTurns.getActive("plan_loop", loopId),
      undefined,
      "the aborted turn must no longer be active",
    );
    // The version really was invalidated after the abort.
    assert.equal(
      readPlanLoopVersionMeta(project.rootPath, loopId, 1)?.status,
      "invalid",
    );
  });

  it("keeps the legacy { loop, loopId, versions } shape when nothing was running", async () => {
    const project = seedProject("discard-idle");
    const loopId = seedLoop(project);

    const { status, body } = await withApp((base) =>
      post(base, discardPath(project, loopId, 1)),
    );

    assert.equal(status, 200);
    assert.equal("liveTurn" in body, false, "no liveTurn key without a turn");
    assert.deepEqual(Object.keys(body).sort(), ["loop", "loopId", "versions"]);
    assert.equal(
      (body.loop as { currentVersion?: number }).currentVersion,
      0,
    );
  });
});

describe("plan-loop invalidated-target guards", () => {
  it("refuses accept on a discarded version with 409 + plan_loop_retry", async () => {
    const project = seedProject("accept-discarded");
    const loopId = seedLoop(project);

    const accepted = await withApp((base) =>
      post(base, `/projects/${project.id}/plan-loops/${loopId}/accept`, {
        version: 1,
        acceptAllFeatures: true,
      }),
    );
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));

    const discarded = await withApp((base) =>
      post(base, discardPath(project, loopId, 1)),
    );
    assert.equal(discarded.status, 200);

    const retry = await withApp((base) =>
      post(base, `/projects/${project.id}/plan-loops/${loopId}/accept`, {
        version: 1,
        acceptAllFeatures: true,
      }),
    );

    assert.equal(retry.status, 409);
    assert.equal(retry.body.hint, "plan_loop_retry");
    const error = String(retry.body.error ?? "");
    assert.ok(
      error.includes(PLAN_LOOP_VERSION_DEFECT_ERROR) ||
        error.includes(PLAN_LOOP_INVALID_VERSION_ACCEPT_ERROR),
      `expected a plan-loop version gate error, got: ${error}`,
    );
  });

  it("refuses promote on a fully invalidated loop and creates no phase", async () => {
    const project = seedProject("promote-discarded");
    const loopId = seedLoop(project);

    const accepted = await withApp((base) =>
      post(base, `/projects/${project.id}/plan-loops/${loopId}/accept`, {
        version: 1,
        acceptAllFeatures: true,
      }),
    );
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    const discarded = await withApp((base) =>
      post(base, discardPath(project, loopId, 1)),
    );
    assert.equal(discarded.status, 200);

    // acceptedVersion still points at the now-invalid v1 — the defect the
    // promote guard must catch before any phase is created.
    assert.equal(
      readPlanLoopMeta(project.rootPath, loopId)?.acceptedVersion,
      1,
    );
    const phasesBefore = store.listPhases(project.id).length;

    const promoted = await withApp((base) =>
      post(base, `/projects/${project.id}/plan-loops/${loopId}/promote`, {
        startResearch: false,
      }),
    );

    assert.equal(promoted.status, 409);
    assert.equal(promoted.body.hint, "plan_loop_retry");
    assert.equal("phaseId" in promoted.body, false);
    assert.equal(store.listPhases(project.id).length, phasesBefore);
  });

  it("still promotes when the target version is valid (non-discarded)", async () => {
    const project = seedProject("promote-healthy");
    const loopId = seedLoop(project);

    // Discarding v1 leaves the loop usable: a fresh v2 is accepted + promoted.
    const discarded = await withApp((base) =>
      post(base, discardPath(project, loopId, 1)),
    );
    assert.equal(discarded.status, 200);
    writePlanLoopVersion({
      projectRoot: project.rootPath,
      loopId,
      version: 2,
      plan: PLAN_MD,
    });
    const meta = readPlanLoopMeta(project.rootPath, loopId);
    assert.ok(meta);
    writePlanLoopMeta(project.rootPath, { ...meta, currentVersion: 2 });
    seedPlanLoopAcceptance({
      projectRoot: project.rootPath,
      loopId,
      version: 2,
    });

    const accepted = await withApp((base) =>
      post(base, `/projects/${project.id}/plan-loops/${loopId}/accept`, {
        version: 2,
        acceptAllFeatures: true,
      }),
    );
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));

    const phasesBefore = store.listPhases(project.id).length;
    const promoted = await withApp((base) =>
      post(base, `/projects/${project.id}/plan-loops/${loopId}/promote`, {
        startResearch: false,
        force: true,
      }),
    );

    assert.equal(promoted.status, 202);
    assert.ok(
      typeof promoted.body.phaseId === "string" &&
        (promoted.body.phaseId as string).length > 0,
    );
    assert.equal(store.listPhases(project.id).length, phasesBefore + 1);
  });
});
