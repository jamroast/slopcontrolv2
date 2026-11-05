/** Blueprint and roadmap read, write, archive, and reconcile. */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  join,
} from "node:path";
import {
  probeProjectForDecisions,
} from "./blueprint-probes.js";
import {
  type ChangeIntent,
  extractLiveDecisions,
  readChangeIntent,
  reconcileBlueprintDecisions,
} from "./change-intent.js";
import {
  extractMarkdownDocument,
  extractSection,
} from "./markdown.js";
import {
  archiveDir,
  blueprintPath,
  ensureSlopcontrolDir,
  roadmapPath,
  slopcontrolRoot,
} from "./paths.js";

export function readBlueprint(projectRoot: string): string {
  const path = blueprintPath(projectRoot);
  if (!existsSync(path)) return "";
  return readFileSync(path, "utf-8");
}
export function writeBlueprint(projectRoot: string, content: string): void {
  ensureSlopcontrolDir(projectRoot);
  writeFileSync(
    blueprintPath(projectRoot),
    extractMarkdownDocument(content) || content.trim(),
    "utf-8",
  );
}
export function appendBlueprint(projectRoot: string, delta: string): void {
  const existing = readBlueprint(projectRoot);
  const separator = existing.trim() ? "\n\n---\n\n" : "";
  writeBlueprint(projectRoot, `${existing}${separator}${delta}`);
}
/**
 * Archive current BLUEPRINT.md to `.slopcontrol/archive/BLUEPRINT-<iso>.md`.
 * Returns archive path, or null if no blueprint existed.
 */
export function archiveBlueprint(projectRoot: string): string | null {
  const path = blueprintPath(projectRoot);
  if (!existsSync(path)) return null;

  ensureSlopcontrolDir(projectRoot);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dest = join(archiveDir(projectRoot), `BLUEPRINT-${stamp}.md`);
  renameSync(path, dest);
  return dest;
}
/**
 * Move planning artifacts into archive/reinit-<stamp>/ and recreate empty
 * phases/ + runs/ so ordinals restart at 01 (phase zero).
 * Preserves config.json. Archives BLUEPRINT.md and ROADMAP.md when present.
 */
export function resetProjectToPhaseZero(projectRoot: string): {
  archiveRoot: string;
  archivedBlueprint: boolean;
  archivedRoadmap: boolean;
  archivedPhaseDirs: number;
  archivedRunDirs: number;
} {
  ensureSlopcontrolDir(projectRoot);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const archiveRoot = join(archiveDir(projectRoot), `reinit-${stamp}`);
  mkdirSync(archiveRoot, { recursive: true });

  let archivedBlueprint = false;
  let archivedRoadmap = false;
  let archivedPhaseDirs = 0;
  let archivedRunDirs = 0;

  const bp = blueprintPath(projectRoot);
  if (existsSync(bp)) {
    renameSync(bp, join(archiveRoot, "BLUEPRINT.md"));
    archivedBlueprint = true;
  }

  const rm = roadmapPath(projectRoot);
  if (existsSync(rm)) {
    renameSync(rm, join(archiveRoot, "ROADMAP.md"));
    archivedRoadmap = true;
  }

  const phasesRoot = join(slopcontrolRoot(projectRoot), "phases");
  const phasesArchive = join(archiveRoot, "phases");
  if (existsSync(phasesRoot)) {
    mkdirSync(phasesArchive, { recursive: true });
    for (const name of readdirSync(phasesRoot)) {
      renameSync(join(phasesRoot, name), join(phasesArchive, name));
      archivedPhaseDirs += 1;
    }
    // recreate empty phases dir
    rmSync(phasesRoot, { recursive: true, force: true });
  }
  mkdirSync(phasesRoot, { recursive: true });

  const runsRoot = join(slopcontrolRoot(projectRoot), "runs");
  const runsArchive = join(archiveRoot, "runs");
  if (existsSync(runsRoot)) {
    mkdirSync(runsArchive, { recursive: true });
    for (const name of readdirSync(runsRoot)) {
      renameSync(join(runsRoot, name), join(runsArchive, name));
      archivedRunDirs += 1;
    }
    rmSync(runsRoot, { recursive: true, force: true });
  }
  mkdirSync(runsRoot, { recursive: true });

  writeRoadmap(
    projectRoot,
    "# Roadmap\n\n| Phase | Title | Status | Depends on |\n|-------|-------|--------|------------|\n",
  );

  return {
    archiveRoot,
    archivedBlueprint,
    archivedRoadmap,
    archivedPhaseDirs,
    archivedRunDirs,
  };
}
export function readRoadmap(projectRoot: string): string {
  const path = roadmapPath(projectRoot);
  if (!existsSync(path)) return "";
  return readFileSync(path, "utf-8");
}
export function writeRoadmap(projectRoot: string, content: string): void {
  ensureSlopcontrolDir(projectRoot);
  writeFileSync(
    roadmapPath(projectRoot),
    extractMarkdownDocument(content) || content.trim(),
    "utf-8",
  );
}
/** Roadmap titles must stay single-line table cells: collapse whitespace,
 * neutralize pipes, and cap runaway raw descriptions. */
export function sanitizeRoadmapTitle(title: string): string {
  const t = (title ?? "")
    .replace(/\|/g, "/")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > 160 ? `${t.slice(0, 159)}…` : t;
}
/**
 * Rows written before title sanitization broke across lines, leaving orphan
 * fragments (" | accepted | — |" and bare text). Once the table body starts,
 * only pipe-rows and heading lines are valid — drop the rest.
 */
export function dropBrokenRoadmapRowFragments(content: string): string {
  const lines = content.split("\n");
  const out: string[] = [];
  let inTable = false;
  for (const line of lines) {
    if (line.startsWith("|")) {
      inTable = true;
      out.push(line);
    } else if (!inTable || /^\s*#/.test(line)) {
      out.push(line);
    }
  }
  return out.join("\n");
}
export function upsertRoadmapEntry(
  projectRoot: string,
  phaseId: string,
  title: string,
  status: string,
  dependsOn: string[] = [],
): void {
  const depsLabel = dependsOn.length > 0 ? dependsOn.join(", ") : "—";
  const existing = readRoadmap(projectRoot);
  const line = `| ${phaseId} | ${sanitizeRoadmapTitle(title)} | ${status} | ${depsLabel} |`;
  const header =
    "# Roadmap\n\n| Phase | Title | Status | Depends on |\n|-------|-------|--------|------------|\n";

  if (!existing.trim()) {
    writeRoadmap(projectRoot, `${header}${line}\n`);
    return;
  }

  const lines = dropBrokenRoadmapRowFragments(existing).split("\n");
  const rowRe = new RegExp(
    `^\\|\\s*${phaseId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\|`,
  );
  let replaced = false;
  const next = lines.map((row) => {
    if (rowRe.test(row)) {
      replaced = true;
      return line;
    }
    return row;
  });

  if (!replaced) {
    if (!/^\| Phase \|/m.test(existing)) {
      writeRoadmap(projectRoot, `${existing.trim()}\n\n${header}${line}\n`);
      return;
    }
    // Upgrade old 3-column header if present
    const upgraded = next.map((row) => {
      if (/^\| Phase \| Title \| Status \|\s*$/.test(row)) {
        return "| Phase | Title | Status | Depends on |";
      }
      if (/^\|[-| ]+\|$/.test(row) && row.includes("Status") === false) {
        return "|-------|-------|--------|------------|";
      }
      return row;
    });
    upgraded.push(line);
    writeRoadmap(projectRoot, `${upgraded.join("\n").trim()}\n`);
    return;
  }
  writeRoadmap(projectRoot, `${next.join("\n").trim()}\n`);
}
/**
 * Merge an accepted phase into the living BLUEPRINT.md.
 * Prefers "## Blueprint Update" full replacement body, else "## Blueprint Deltas"
 * appended under ## Decisions, else a short pointer.
 * Always runs intent-aware reconcile (dedupe + Live decisions).
 */
export function mergePhaseIntoBlueprint(
  projectRoot: string,
  phaseId: string,
  phaseDoc: string,
  description: string,
): void {
  const trimmed = extractMarkdownDocument(phaseDoc);
  if (!trimmed) return;

  const intent = readChangeIntent(projectRoot, phaseId);

  const update = extractSection(trimmed, /Blueprint\s+Update/i);
  if (update) {
    const existing = readBlueprint(projectRoot);
    if (!existing.trim()) {
      writeBlueprint(projectRoot, update);
    } else {
      // Append update as a dated decisions block when a living blueprint exists
      const date = new Date().toISOString().split("T")[0];
      appendBlueprint(
        projectRoot,
        `## Decisions — ${phaseId} (${date})\n\n${update}\n`,
      );
    }
  } else {
    const deltaMatch = trimmed.match(
      /##\s*(Blueprint\s*Deltas?|Key\s*Decisions?|Architecture\s*Changes?)\s*\n([\s\S]*?)(?=\n##\s|$)/i,
    );

    const body = deltaMatch
      ? deltaMatch[2]?.trim()
      : `_Accepted phase_\n\n${description}\n\nSee \`.slopcontrol/phases/${phaseId}/PHASE.md\` for full detail.`;

    const date = new Date().toISOString().split("T")[0];
    appendBlueprint(
      projectRoot,
      `## Decisions — ${phaseId} (${date})\n\n${body ?? ""}\n`,
    );
  }

  const current = readBlueprint(projectRoot);
  const probes = probeProjectForDecisions(projectRoot);
  const { blueprint: cleaned } = reconcileBlueprintDecisions(
    current,
    intent,
    probes,
  );
  if (cleaned !== current) {
    writeBlueprint(projectRoot, cleaned);
  }
}
/**
 * Run Blueprint reconcile on an existing project without merging a phase
 * (e.g. one-time JamPress cleanup). Uses INTENT for phaseId when provided,
 * else defaults to prefer composer when live mount conflict exists.
 */
export function reconcileProjectBlueprint(
  projectRoot: string,
  phaseId?: string,
  opts?: { dryRun?: boolean },
): {
  changed: boolean;
  report: string[];
  liveDecisions: string;
  dryRun: boolean;
  blueprintPreviewChars: number;
} {
  const intent: ChangeIntent | null = phaseId
    ? readChangeIntent(projectRoot, phaseId)
    : {
        title: "reconcile",
        goal: "reconcile",
        uiMount: "composer",
        refinementOf: [],
        supersedes: ["BD-IN-BUBBLE-FORMS"],
        mustNot: [],
        rawDescription: "",
      };
  const current = readBlueprint(projectRoot);
  if (!current.trim()) {
    return {
      changed: false,
      report: ["empty blueprint"],
      liveDecisions: "",
      dryRun: Boolean(opts?.dryRun),
      blueprintPreviewChars: 0,
    };
  }
  const probes = probeProjectForDecisions(projectRoot);
  const { blueprint, report } = reconcileBlueprintDecisions(
    current,
    intent,
    probes,
  );
  const verified =
    extractSection(blueprint, /Live decisions\s*[—-]\s*verified/i)?.trim() ??
    "";
  const claimed =
    extractSection(
      blueprint,
      /Live decisions\s*[—-]\s*claimed unverified/i,
    )?.trim() ?? "";
  const liveDecisions = [verified, claimed]
    .filter(Boolean)
    .join("\n\n")
    .trim() || extractLiveDecisions(blueprint);
  const changed = blueprint !== current;
  if (changed && !opts?.dryRun) {
    writeBlueprint(projectRoot, blueprint);
  }
  return {
    changed,
    report: [
      ...report,
      `probes: mount=${probes.mount}; evidence=${probes.evidence.slice(0, 3).join("; ") || "none"}`,
    ],
    liveDecisions,
    dryRun: Boolean(opts?.dryRun),
    blueprintPreviewChars: blueprint.length,
  };
}
/**
 * Extract ## Proposed Roadmap from a blueprint/research doc and write ROADMAP.md.
 * Always overwrites when a non-empty proposed roadmap section exists (fixes reinit stub bug).
 */
export function applyProposedRoadmap(
  projectRoot: string,
  markdown: string,
): boolean {
  const doc = extractMarkdownDocument(markdown);
  const roadmap = extractSection(doc, /^##\s+Proposed\s+Roadmap\s*$/i);
  if (!roadmap?.trim()) return false;
  writeRoadmap(
    projectRoot,
    roadmap.startsWith("#") ? roadmap : `# Roadmap\n\n${roadmap}`,
  );
  return true;
}
/**
 * If research contains "## Proposed Blueprint", write it as BLUEPRINT.md
 * (after optional archive). Also writes "## Proposed Roadmap" when present.
 */
export function bootstrapFromResearch(
  projectRoot: string,
  research: string,
  opts?: { archiveExisting?: boolean },
): { blueprintWritten: boolean; archivePath: string | null } {
  const doc = extractMarkdownDocument(research);
  const proposed =
    extractSection(doc, /Proposed\s+Blueprint/i) ??
    extractSection(doc, /Living\s+Blueprint/i);

  let archivePath: string | null = null;
  if (!proposed) {
    // Still try to apply roadmap from a full # Blueprint document
    applyProposedRoadmap(projectRoot, doc);
    return { blueprintWritten: false, archivePath: null };
  }

  if (opts?.archiveExisting && readBlueprint(projectRoot).trim()) {
    archivePath = archiveBlueprint(projectRoot);
  }

  writeBlueprint(
    projectRoot,
    proposed.startsWith("#") ? proposed : `# Blueprint\n\n${proposed}`,
  );

  applyProposedRoadmap(projectRoot, doc);

  return { blueprintWritten: true, archivePath };
}
