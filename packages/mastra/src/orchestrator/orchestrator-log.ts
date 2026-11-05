/** Run-log lines and persisted check reports. */
import {
  appendRunLog,
  writeCheckReport,
  writeVerifyStepsReport,
} from "@slopcontrol/artifacts";
import {
  COMPLETION_TOKENS,
  type Project,
  type Run,
  log as slog,
} from "@slopcontrol/types";
import type { SuccessCheckResult } from "./success-checks.js";

export function log(project: Project, run: Run | null, line: string): void {
  const trimmed = line.trim();
  // Mirror short status lines to stderr; skip dumping full agent markdown.
  if (
    trimmed.startsWith("---") ||
    trimmed.startsWith("===") ||
    trimmed.startsWith("[timing]") ||
    trimmed.startsWith("ERROR:") ||
    trimmed.startsWith("SUCCESS CHECKS") ||
    trimmed.startsWith("Changed files:") ||
    trimmed === COMPLETION_TOKENS.DEV_COMPLETE ||
    trimmed === COMPLETION_TOKENS.DEV_BLOCKED
  ) {
    slog.info("orchestrator", trimmed.slice(0, 500), {
      projectId: project.id,
      runId: run?.id,
    });
  } else if (trimmed.startsWith("[opencode:")) {
    slog.debug("orchestrator", trimmed.slice(0, 240), {
      projectId: project.id,
      runId: run?.id,
    });
  }
  if (!run) return;
  appendRunLog(project.rootPath, run.id, line);
}

/** Write full check output to runs/<id>/checks/ and note the path in the run log. */
export function persistCheckOutput(
  project: Project,
  run: Run,
  name: string,
  output: string,
  ok?: boolean,
  checks?: SuccessCheckResult,
): string {
  const path = writeCheckReport(project.rootPath, run.id, name, output);
  log(project, run, `--- Check report written: ${path} ---`);
  if (checks?.steps?.length) {
    const report = writeVerifyStepsReport(project.rootPath, run.id, checks);
    log(
      project,
      run,
      `--- Verify steps written (${report.steps.length} steps, ok=${report.ok})${
        report.firstFailure ? ` firstFailure=${report.firstFailure.id}` : ""
      } ---`,
    );
  }
  slog.info("orchestrator", `check report ${name}`, {
    projectId: project.id,
    runId: run.id,
    path,
    bytes: output.length,
    okHint:
      ok === undefined
        ? /SUCCESS CHECKS FAILED|FAILED:|chat smoke errored|printed FAIL|Merged OK .* but root tests/i.test(
            output,
          )
          ? "failed"
          : "ok"
        : ok
          ? "ok"
          : "failed",
  });
  return path;
}
