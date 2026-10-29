import type { Response } from "express";
import { log } from "@slopcontrol/types";

/**
 * Terminal-write guard for the plan-loop JSON routes (BD-PLANLOOP-WRITE-GUARD).
 *
 * Copy-target: `mcp-http.ts` (`!res.headersSent`) and `live-turn-http.ts`
 * (`res.writableEnded`). This is a *write guard*, not a blanket catch-all:
 * there is no global Express error middleware and no process-level
 * `uncaughtException` / `unhandledRejection` handler in this app.
 *
 * - Recoverable (request-scoped): the error surfaces after the client already
 *   has its terminal response (`res.headersSent === true` or
 *   `res.writableEnded === true`) — e.g. a model-timeout rejection that fires
 *   after the happy path already called `res.status(201).json(...)` or
 *   `completeDone(...)`. Log at warn and return; never write twice. Keeping the
 *   throw inside this handled path stops `ERR_HTTP_HEADERS_SENT` from becoming
 *   an unhandled rejection that would kill the orchestrator process.
 * - Fatal (process-scoped): shared-state / store / event-loop corruption is not
 *   swallowed here. Only the request-scoped catch below is guarded; errors
 *   raised outside a request, or before this handler is reached, still escape
 *   so Node exits cleanly and the supervisor restarts.
 */
export function planLoopResponseTerminal(res: Response): boolean {
  return Boolean(res.headersSent || res.writableEnded);
}

/**
 * Guarded terminal JSON write. Returns false when the response was already
 * flushed by an earlier write (stream close, SSE `completeDone`, or a prior
 * json) so callers never trigger `ERR_HTTP_HEADERS_SENT`.
 */
export function writePlanLoopTerminalJson(
  res: Response,
  status: number,
  payload: unknown,
  ctx: { action: string; projectId?: string; loopId?: string },
): boolean {
  if (planLoopResponseTerminal(res)) {
    log.warn(
      "plan-loop",
      `${ctx.action} terminal write skipped — response already sent`,
      {
        projectId: ctx.projectId,
        loopId: ctx.loopId,
        status,
      },
    );
    return false;
  }
  res.status(status).json(payload);
  return true;
}

/**
 * Answer a failed plan-loop route without ever double-writing.
 * Recoverable post-response rejections are logged-and-continued; a pre-response
 * failure is surfaced as the route's 500. Fatal (non-request-scoped) errors are
 * deliberately not created or swallowed here — see the module comment.
 */
export function handlePlanLoopRouteError(opts: {
  res: Response;
  error: unknown;
  action: string;
  context?: { projectId?: string; loopId?: string };
  body: (errMsg: string) => unknown;
}): void {
  const errMsg =
    opts.error instanceof Error ? opts.error.message : String(opts.error);
  const context = {
    projectId: opts.context?.projectId,
    loopId: opts.context?.loopId,
    error: errMsg,
  };
  if (planLoopResponseTerminal(opts.res)) {
    // Recoverable: the client already has its terminal response. Log and
    // return without writing again — request-scoped only.
    log.warn(
      "plan-loop",
      `${opts.action} failed after the response was sent — recoverable, not writing again`,
      context,
    );
    return;
  }
  // Pre-response failure: report it on this request only. Shared-state / fatal
  // errors must still escape from wherever they are raised; this handler never
  // installs a process-level catch.
  log.error("plan-loop", `${opts.action} failed`, context);
  writePlanLoopTerminalJson(opts.res, 500, opts.body(errMsg), {
    action: opts.action,
    projectId: opts.context?.projectId,
    loopId: opts.context?.loopId,
  });
}
