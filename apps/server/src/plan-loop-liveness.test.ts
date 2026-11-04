import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, describe, it } from "./test-api.js";
import express from "express";
import {
  handlePlanLoopRouteError,
  writePlanLoopTerminalJson,
} from "./plan-loop-route-guard.js";

/**
 * Route-boundary liveness test (BD-PLANLOOP-WRITE-GUARD).
 *
 * Stubs the orchestrator call at the route boundary — the real
 * `orchestrator.planLoopGenerate` is not booted. The stub resolves, the route
 * writes its terminal `res.status(201).json(...)`, and then a model-timeout
 * rejection surfaces *after* the response was flushed (the production defect).
 * The guarded handler must not write a second time, must not raise
 * `ERR_HTTP_HEADERS_SENT` as an unhandled rejection, and the same process must
 * still answer `GET /health` with 200.
 */
const servers: Server[] = [];

after(async () => {
  for (const server of servers) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

function createStubOrchestrator(mode: "reject after flush" | "reject before write") {
  return {
    async planLoopGenerate() {
      if (mode === "reject before write") {
        // Pre-response failure: the route's guarded 500 is the only write.
        throw new Error("plan generate failed before any response write");
      }
      return { plan: "# Plan — guarded", version: 1, notes: "ok" };
    },
    async postResponseRejection() {
      // A model-timeout rejection can surface after the happy path flushed.
      throw new Error("ask agent timed out after 69000ms");
    },
  };
}

async function startHarness(mode: "reject after flush" | "reject before write") {
  const app = express();
  app.use(express.json());
  const orchestrator = createStubOrchestrator(mode);

  app.post("/projects/:id/plan-loops", async (req, res) => {
    try {
      const generated = await orchestrator.planLoopGenerate();
      const payload = {
        loopId: "loop-1",
        loop: { id: "loop-1", currentVersion: generated.version },
        version: generated.version,
        plan: generated.plan,
      };
      writePlanLoopTerminalJson(res, 201, payload, {
        action: "start",
        projectId: req.params.id,
        loopId: "loop-1",
      });
      // Post-response rejection: previously reached `res.status(500).json`
      // a second time and killed the process via ERR_HTTP_HEADERS_SENT.
      await orchestrator.postResponseRejection();
    } catch (error) {
      handlePlanLoopRouteError({
        res,
        error,
        action: "start",
        context: { projectId: req.params.id, loopId: "loop-1" },
        body: (errMsg) => ({ error: errMsg, loopId: "loop-1" }),
      });
    }
  });

  app.get("/health", (_req, res) => {
    res.status(200).json({ ok: true });
  });

  const server = createServer(app);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

describe("plan-loop route liveness", () => {
  it("survives a post-response model-timeout rejection (no double write, /health 200)", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      const base = await startHarness("reject after flush");
      const response = await fetch(`${base}/projects/p1/plan-loops`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ brief: "Fix the plan-loop write guard" }),
      });
      assert.equal(response.status, 201);
      const body = (await response.json()) as Record<string, unknown>;
      // The terminal payload from the happy path — not the second 500 write.
      assert.equal(body.loopId, "loop-1");
      assert.equal(body.error, undefined);
      assert.equal(body.version, 1);
      // Same process, after the rejected post-response promise.
      const health = await fetch(`${base}/health`);
      assert.equal(health.status, 200);
      assert.deepEqual(await health.json(), { ok: true });
      assert.deepEqual(unhandled, []);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("still answers a pre-response failure with exactly one 500", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      const base = await startHarness("reject before write");
      const response = await fetch(`${base}/projects/p1/plan-loops`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ brief: "Fix the plan-loop write guard" }),
      });
      assert.equal(response.status, 500);
      const body = (await response.json()) as Record<string, unknown>;
      assert.match(String(body.error), /before any response write/);
      const health = await fetch(`${base}/health`);
      assert.equal(health.status, 200);
      assert.deepEqual(unhandled, []);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
