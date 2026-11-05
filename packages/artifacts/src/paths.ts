/** Project, phase, run, and design paths under .slopcontrol. */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import {
  join,
} from "node:path";
import {
  type ProjectConfig,
  ProjectConfigSchema,
} from "@slopcontrol/types";

export const SLOP_DIR = ".slopcontrol";
export function slopcontrolRoot(projectRoot: string): string {
  return join(projectRoot, SLOP_DIR);
}
export function ensureSlopcontrolDir(projectRoot: string): string {
  const root = slopcontrolRoot(projectRoot);
  mkdirSync(join(root, "phases"), { recursive: true });
  mkdirSync(join(root, "runs"), { recursive: true });
  mkdirSync(join(root, "archive"), { recursive: true });
  mkdirSync(join(root, "learnings"), { recursive: true });
  mkdirSync(join(root, "asks"), { recursive: true });
  return root;
}
export function blueprintPath(projectRoot: string): string {
  return join(slopcontrolRoot(projectRoot), "BLUEPRINT.md");
}
export function roadmapPath(projectRoot: string): string {
  return join(slopcontrolRoot(projectRoot), "ROADMAP.md");
}
export function archiveDir(projectRoot: string): string {
  return join(slopcontrolRoot(projectRoot), "archive");
}
export function projectConfigPath(projectRoot: string): string {
  return join(slopcontrolRoot(projectRoot), "config.json");
}
export function phaseDir(projectRoot: string, phaseId: string): string {
  return join(slopcontrolRoot(projectRoot), "phases", phaseId);
}
export function phaseDocPath(projectRoot: string, phaseId: string): string {
  return join(phaseDir(projectRoot, phaseId), "PHASE.md");
}
export function researchPath(projectRoot: string, phaseId: string): string {
  return join(phaseDir(projectRoot, phaseId), "RESEARCH.md");
}
export function appendixPath(projectRoot: string, phaseId: string): string {
  return join(phaseDir(projectRoot, phaseId), "APPENDIX.md");
}
export function phaseStatusPath(projectRoot: string, phaseId: string): string {
  return join(phaseDir(projectRoot, phaseId), "status.json");
}
export function uiSpecPath(projectRoot: string, phaseId: string): string {
  return join(phaseDir(projectRoot, phaseId), "UI-SPEC.md");
}
export function designDir(projectRoot: string, phaseId: string): string {
  return join(phaseDir(projectRoot, phaseId), "design");
}
export function designStatusPath(projectRoot: string, phaseId: string): string {
  return join(designDir(projectRoot, phaseId), "STATUS.md");
}
export function tokensCssPath(projectRoot: string, phaseId: string): string {
  return join(designDir(projectRoot, phaseId), "tokens.css");
}
export function ensureDesignDir(projectRoot: string, phaseId: string): string {
  const dir = designDir(projectRoot, phaseId);
  mkdirSync(dir, { recursive: true });
  return dir;
}
export function runDir(projectRoot: string, runId: string): string {
  return join(slopcontrolRoot(projectRoot), "runs", runId);
}
export function runLogPath(projectRoot: string, runId: string): string {
  return join(runDir(projectRoot, runId), "log.txt");
}
export function runMemoryPath(projectRoot: string, runId: string): string {
  return join(runDir(projectRoot, runId), "memory.json");
}
/** Slugify a description into a short filesystem-safe token. */
export function slugify(input: string, maxLen = 40): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen)
    .replace(/-+$/g, "");
  return slug || "phase";
}
export function formatPhaseId(ordinal: number, slug: string): string {
  return `${String(ordinal).padStart(2, "0")}-${slug}`;
}
/**
 * Scan existing phase directories for the next ordinal.
 * Accepts both `01-slug` and legacy UUID folder names (UUIDs do not bump ordinal).
 */
export function nextPhaseOrdinal(projectRoot: string): number {
  const phasesRoot = join(slopcontrolRoot(projectRoot), "phases");
  if (!existsSync(phasesRoot)) return 1;

  let max = 0;
  for (const name of readdirSync(phasesRoot)) {
    const match = /^(\d{2,})-/.exec(name);
    if (match) {
      max = Math.max(max, Number(match[1]));
    }
  }
  return max + 1;
}
/**
 * First meaningful content line of a phase description. Ask-derived
 * descriptions start with a "## Operator request" wrapper and may contain
 * markdown headings — skip those so titles and slugs reflect the actual ask.
 */
export function descriptionContentLine(
  description: string | undefined,
): string {
  const line = (description ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .filter((l) => !/^#+\s*operator request\s*$/i.test(l))
    .map((l) => l.replace(/^#+\s*/, ""))
    .find(Boolean);
  return (line ?? description ?? "").replace(/\s+/g, " ").trim();
}
/**
 * Strip a leading "Phase N —" / "Phase N:" title prefix so slugs and titles
 * reflect the actual ask, not a stale phase number that can drift from the
 * slot ordinal (e.g. "37-phase-36-…" when the operator titled the ask "Phase 36").
 */
export function stripPhaseNumberPrefix(line: string): string {
  return line.replace(/^phase\s+\d+\b\s*[-–—:]*\s*/i, "").trim();
}
/**
 * Renumber a leading "Phase N" title prefix to the given slot ordinal so the
 * H1 the planner emits matches the phase id (e.g. "Phase 36 — …" → "Phase 37 — …").
 * Only the first line-start "Phase N" is touched; later phase references are left alone.
 */
export function renumberPhaseTitle(
  description: string,
  ordinal: number,
): string {
  const target = `Phase ${String(ordinal).padStart(2, "0")}`;
  return description.replace(/^phase\s+\d+\b/im, target);
}
export function allocatePhaseId(
  projectRoot: string,
  description: string,
): { id: string; ordinal: number; slug: string } {
  ensureSlopcontrolDir(projectRoot);
  const ordinal = nextPhaseOrdinal(projectRoot);
  const slug = slugify(
    stripPhaseNumberPrefix(descriptionContentLine(description)),
  );
  return { id: formatPhaseId(ordinal, slug), ordinal, slug };
}
export function readProjectConfig(projectRoot: string): ProjectConfig {
  const path = projectConfigPath(projectRoot);
  if (!existsSync(path)) {
    return ProjectConfigSchema.parse({});
  }
  return ProjectConfigSchema.parse(JSON.parse(readFileSync(path, "utf-8")));
}
export function writeProjectConfig(
  projectRoot: string,
  config: ProjectConfig,
): void {
  ensureSlopcontrolDir(projectRoot);
  writeFileSync(
    projectConfigPath(projectRoot),
    JSON.stringify(config, null, 2),
    "utf-8",
  );
}
export function ensurePhaseDir(projectRoot: string, phaseId: string): string {
  const dir = phaseDir(projectRoot, phaseId);
  mkdirSync(dir, { recursive: true });
  return dir;
}
export function diagnosisPath(projectRoot: string, runId: string): string {
  return join(runDir(projectRoot, runId), "diagnosis.json");
}
export function phaseDiagnosisPath(projectRoot: string, phaseId: string): string {
  return join(phaseDir(projectRoot, phaseId), "diagnosis.json");
}
export function ensureRunDir(projectRoot: string, runId: string): string {
  const dir = runDir(projectRoot, runId);
  mkdirSync(dir, { recursive: true });
  return dir;
}
/** Directory for full success-check / verify dumps (analysis-friendly). */
export function runChecksDir(projectRoot: string, runId: string): string {
  return join(runDir(projectRoot, runId), "checks");
}
export function verifyStepsReportPath(
  projectRoot: string,
  runId: string,
): string {
  return join(runChecksDir(projectRoot, runId), "verify-steps.json");
}
