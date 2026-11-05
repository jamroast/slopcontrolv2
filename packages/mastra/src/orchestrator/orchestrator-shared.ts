/** Shared orchestrator helpers used by stage modules. */
import {
  type ContinueIntent,
  type PersistedDiagnosis,
  applyProposedRoadmap,
  extractMarkdownDocument,
  readBlueprint,
  readRoadmap,
  writeBlueprint,
  writeRoadmap,
} from "@slopcontrol/artifacts";
import {
  type BlueprintStatus,
  type ProjectOpenMode,
} from "@slopcontrol/types";
import {
  randomUUID,
} from "node:crypto";

export const MAX_NO_PROGRESS = Number(process.env.SLOPCONTROL_MAX_NO_PROGRESS ?? 8);
export const MAX_ITERATIONS = 50;
/** Default OpenCode coding turn wall-clock (overridable via config / env). */
export const DEFAULT_CODING_TURN_MS = 600_000;

export function resolveCodingTurnTimeoutMs(config: {
  codingTurnTimeoutMs?: number;
}): number {
  if (
    typeof config.codingTurnTimeoutMs === "number" &&
    Number.isFinite(config.codingTurnTimeoutMs) &&
    config.codingTurnTimeoutMs > 0
  ) {
    return Math.floor(config.codingTurnTimeoutMs);
  }
  const fromEnv = Number(process.env.SLOPCONTROL_CODING_TURN_MS);
  if (Number.isFinite(fromEnv) && fromEnv > 0) {
    return Math.floor(fromEnv);
  }
  return DEFAULT_CODING_TURN_MS;
}

export type ComponentLibraryPublishOutcome = {
  ok: boolean;
  summary: string;
};

/** Map the server's publish report to a run-log outcome (pure, testable). */
export function summarizeLibraryPublishResponse(
  httpStatus: number,
  body: {
    name?: string;
    version?: string;
    propagation?: Array<{ ok: boolean }>;
    error?: string;
  },
): ComponentLibraryPublishOutcome {
  if (httpStatus < 200 || httpStatus >= 300) {
    return { ok: false, summary: body.error ?? `HTTP ${httpStatus}` };
  }
  const consumers = body.propagation ?? [];
  const failed = consumers.filter((c) => !c.ok).length;
  const consumerPart = consumers.length
    ? `; ${consumers.length - failed}/${consumers.length} consumers updated`
    : "; no registered consumers";
  return {
    ok: true,
    summary: `${body.name}@${body.version} published${consumerPart}`,
  };
}

/**
 * Advisory diagnosis written when the post-completion auto-publish fails.
 * The phase is already complete — this exists so the failure is visible via
 * get_run / operator suggestions instead of only the run log. Pure/testable.
 */
export function buildLibraryPublishFailureDiagnosis(opts: {
  summary: string;
  phaseId: string;
  runId: string;
}): PersistedDiagnosis {
  return {
    audience: "operator",
    operatorActions: [
      `Component library auto-publish failed: ${opts.summary.slice(0, 300)}`,
      "Re-run via MCP design_library_publish (or POST /projects/:id/design-library/publish) — the registry freshness check will flag this library until then.",
    ],
    class: "process",
    confidence: "high",
    title: "Component library publish failed (phase complete)",
    rootCause: opts.summary.slice(0, 1_000),
    evidence: "Auto-publish hook after phase completion.",
    nextActions:
      "Re-run design_library_publish; the phase itself completed successfully.",
    fingerprint: "component-library-publish-failed",
    codingAgentShouldFix: false,
    phaseId: opts.phaseId,
    runId: opts.runId,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * True when a phase's changed files include env templates — the signal to
 * re-run the project-native env sync so gitignored runtime env files pick
 * up new template keys.
 */
export function phaseTouchedEnvTemplates(changedFiles: string[]): boolean {
  return changedFiles.some((f) => {
    const base = f.replace(/\\/g, "/").split("/").pop() ?? "";
    return (
      base === ".env.example" ||
      base === ".env.docker.example" ||
      base === ".env.test.example"
    );
  });
}

/**
 * Advisory diagnosis when the project-native env sync fails post-merge.
 * The phase is complete — this surfaces the drift so the operator can
 * re-run via POST /projects/:id/env/sync (or MCP project_env_sync).
 */
export function buildEnvSyncFailureDiagnosis(opts: {
  summary: string;
  phaseId: string;
  runId: string;
}): PersistedDiagnosis {
  return {
    audience: "operator",
    operatorActions: [
      `Project env sync failed: ${opts.summary.slice(0, 300)}`,
      "Re-run via MCP project_env_sync (or POST /projects/:id/env/sync) — runtime env files may be missing template keys until then.",
    ],
    class: "process",
    confidence: "high",
    title: "Project env sync failed (phase complete)",
    rootCause: opts.summary.slice(0, 1_000),
    evidence: "Post-merge env sync after env-template change.",
    nextActions:
      "Re-run project_env_sync; the phase itself completed successfully.",
    fingerprint: "project-env-sync-failed",
    codingAgentShouldFix: false,
    phaseId: opts.phaseId,
    runId: opts.runId,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Default auto-publish: server REST endpoint (orchestrator → server over
 * HTTP keeps packages/mastra decoupled from apps/server).
 */
export async function defaultPublishComponentLibrary(opts: {
  projectId: string;
  projectRoot: string;
}): Promise<ComponentLibraryPublishOutcome> {
  const base = `http://127.0.0.1:${process.env.SLOPCONTROL_PORT ?? 3020}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10 * 60_000);
  try {
    const res = await fetch(
      `${base}/projects/${encodeURIComponent(opts.projectId)}/design-library/publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: controller.signal,
      },
    );
    const body = (await res.json().catch(() => ({}))) as {
      name?: string;
      version?: string;
      propagation?: Array<{ ok: boolean }>;
      error?: string;
    };
    return summarizeLibraryPublishResponse(res.status, body);
  } finally {
    clearTimeout(timer);
  }
}

export interface OpenProjectResult {
  blueprintStatus: BlueprintStatus;
  mode: ProjectOpenMode;
  archivePath?: string | null;
  blueprintPreview: string;
  roadmapPreview: string;
  message?: string;
  suggestedNextChange?: string;
  durationMs?: number;
  duration?: string;
}

export function emptyOpenResult(
  status: BlueprintStatus,
  mode: ProjectOpenMode,
  message?: string,
): OpenProjectResult {
  return {
    blueprintStatus: status,
    mode,
    archivePath: null,
    blueprintPreview: "",
    roadmapPreview: "",
    message,
  };
}


export const REVERSE_ENGINEER_MAX_STEPS = 50;


/** Media tools from structured ContinueIntent (no chat regex). */
export function designLoopNeedsMediaTools(intent: ContinueIntent): boolean {
  return (
    intent.inventLogo ||
    intent.wantsAssetEdit ||
    (intent.assetOps?.length ?? 0) > 0 ||
    intent.targets.includes("logo") ||
    intent.scope === "assets_only" ||
    intent.scope === "logo_invent"
  );
}

/** Persist truncated provider/API detail — bare "Bad Request" is not actionable. */

export function writeBlueprintAndRoadmap(projectRoot: string, rawOutput: string): string {
  // Prefer an already-structured document (e.g. inventory synthesis) as-is.
  const trimmed = rawOutput.replace(/\r\n/g, "\n").trim();
  const doc =
    /^#\s+Blueprint\b/im.test(trimmed) && /^##\s+/m.test(trimmed)
      ? trimmed.replace(/^(BLUEPRINT_COMPLETE)\s*$/gm, "").trim()
      : extractMarkdownDocument(rawOutput);
  writeBlueprint(projectRoot, doc);
  // Always extract ## Proposed Roadmap (works even when a ROADMAP stub already exists)
  if (!applyProposedRoadmap(projectRoot, doc)) {
    applyProposedRoadmap(projectRoot, rawOutput);
  }
  if (!readRoadmap(projectRoot).trim()) {
    writeRoadmap(
      projectRoot,
      "# Roadmap\n\n| Phase | Title | Status | Depends on |\n|-------|-------|--------|------------|\n",
    );
  }
  return readBlueprint(projectRoot);
}

export function hasToken(output: string, token: string): boolean {
  return output.includes(token);
}

export function createIds() {
  return {
    phaseId: randomUUID(),
    runId: randomUUID(),
  };
}

export function nowIso(): string {
  return new Date().toISOString();
}
