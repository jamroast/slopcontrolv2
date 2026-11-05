/** Phase and research documents, including harvest and alignment. */

import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import {
  join,
} from "node:path";
import type {
  ProjectConfig,
} from "@slopcontrol/types";
import {
  resolveProjectToolchain,
  substituteCommandArgs,
} from "./build-toolchain.js";
import {
  type ChangeIntent,
  changeIntentIsBrandTheming,
  changeIntentIsThemeWiringOnly,
  extractJsonObject,
  formatChangeIntentPromptBlock,
  intentWatchPaths,
  isNotApplicableDesignSection,
  parseChangeIntentJson,
  readChangeIntent,
} from "./change-intent.js";
import {
  createDefaultCheckRegistry,
  extractCheckCells,
} from "./check-runners.js";
import {
  validateRuntimeClaimProofs,
} from "./claim-vs-proof.js";
import {
  collectProjectCssVarNames,
  extractMockCustomProperties,
} from "./css-tokens.js";
import {
  readPhaseDesignAcceptance,
} from "./design-loop.js";
import {
  readDesignPackComponentStyles,
  readPhaseDesignPack,
} from "./design-pack.js";
import {
  extractMarkdownDocument,
  extractSection,
  stripCompletionTokens,
} from "./markdown.js";
import {
  appendixPath,
  designDir,
  designStatusPath,
  ensureDesignDir,
  ensurePhaseDir,
  phaseDocPath,
  readProjectConfig,
  researchPath,
  slopcontrolRoot,
  tokensCssPath,
  uiSpecPath,
} from "./paths.js";
import {
  discoverBrandWordmarkTexts,
  discoverShellComponentPaths,
} from "./project-inventory.js";
import {
  findComposeFile,
} from "./test-services.js";

export function writePhaseDoc(
  projectRoot: string,
  phaseId: string,
  content: string,
): void {
  ensurePhaseDir(projectRoot, phaseId);
  writeFileSync(
    phaseDocPath(projectRoot, phaseId),
    extractMarkdownDocument(content) || stripCompletionTokens(content),
    "utf-8",
  );
}
/** Undo agent tool writes when harvest rejects a candidate (disk must match last good doc). */
export function restorePhaseDocSnapshot(
  projectRoot: string,
  phaseId: string,
  priorDoc: string,
): void {
  writePhaseDoc(projectRoot, phaseId, priorDoc);
}
/** Undo agent tool writes when RESEARCH harvest rejects a candidate. */
export function restoreResearchSnapshot(
  projectRoot: string,
  phaseId: string,
  priorDoc: string,
): void {
  writeResearch(projectRoot, phaseId, priorDoc);
}
/**
 * If the worktree PHASE.md validates and differs from the project canonical
 * copy, promote it (coding agent often fixes Automated Checks in-worktree).
 */
export function promotePhaseDocFromWorktree(opts: {
  projectRoot: string;
  worktreePath: string;
  phaseId: string;
}): { promoted: boolean; issues?: string[] } {
  const wtDoc = readPhaseDoc(opts.worktreePath, opts.phaseId);
  if (!wtDoc.trim()) {
    return { promoted: false };
  }
  const gate = validatePhaseDocForDev(wtDoc);
  if (!gate.ok) {
    return { promoted: false, issues: gate.issues };
  }
  const current = readPhaseDoc(opts.projectRoot, opts.phaseId);
  if (current === wtDoc) {
    return { promoted: false };
  }
  writePhaseDoc(opts.projectRoot, opts.phaseId, wtDoc);
  return { promoted: true };
}
export function readPhaseDoc(projectRoot: string, phaseId: string): string {
  const path = phaseDocPath(projectRoot, phaseId);
  if (!existsSync(path)) return "";
  return readFileSync(path, "utf-8");
}
/**
 * Remove a canonical PHASE.md that does not align with RESEARCH so the planner
 * cannot remix a retitled prior-phase plan via tools.
 */
export function clearMisalignedPhaseDoc(opts: {
  projectRoot: string;
  phaseId: string;
  research: string;
  description?: string;
}): { cleared: boolean; issues: string[] } {
  const existing = readPhaseDoc(opts.projectRoot, opts.phaseId);
  if (!existing.trim()) {
    return { cleared: false, issues: [] };
  }
  const align = phaseDocAlignsWithResearch(
    existing,
    opts.research,
    opts.description,
  );
  if (align.ok) {
    return { cleared: false, issues: [] };
  }
  try {
    rmSync(phaseDocPath(opts.projectRoot, opts.phaseId), { force: true });
  } catch {
    /* ignore */
  }
  return { cleared: true, issues: align.issues };
}
export function writeResearch(
  projectRoot: string,
  phaseId: string,
  content: string,
): void {
  ensurePhaseDir(projectRoot, phaseId);
  writeFileSync(
    researchPath(projectRoot, phaseId),
    extractMarkdownDocument(content) || stripCompletionTokens(content),
    "utf-8",
  );
}
export function readResearch(projectRoot: string, phaseId: string): string {
  const path = researchPath(projectRoot, phaseId);
  if (!existsSync(path)) return "";
  return readFileSync(path, "utf-8");
}
/** True when RESEARCH.md is substantial enough to draft from without re-research. */
export function researchLooksSolid(research: string): boolean {
  const body = (research ?? "").trim();
  return (
    body.length >= 400 &&
    (/RESEARCH_COMPLETE/i.test(body) || /^#\s+/m.test(body))
  );
}
/**
 * True when the planner returned chat refusal instead of a PHASE.md document.
 * Only applies when output lacks a valid phase doc structure.
 */
export function isPlannerRefusalOutput(text: string): boolean {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return false;
  const hasPhaseStructure =
    /^#\s+Phase\b/im.test(trimmed) && /^##\s+Scope\b/im.test(trimmed);
  if (hasPhaseStructure) return false;
  return (
    /I don'?t have (a )?phase/i.test(trimmed) ||
    /request came through empty/i.test(trimmed) ||
    (/Please provide/i.test(trimmed) && !/^#\s+/m.test(trimmed))
  );
}
export function appendAppendix(
  projectRoot: string,
  phaseId: string,
  content: string,
): void {
  ensurePhaseDir(projectRoot, phaseId);
  const path = appendixPath(projectRoot, phaseId);
  const existing = existsSync(path) ? readFileSync(path, "utf-8") : "# Appendix\n\n";
  const separator = existing.endsWith("\n") ? "" : "\n";
  writeFileSync(path, `${existing}${separator}${content}\n`, "utf-8");
}
export function readAppendix(projectRoot: string, phaseId: string): string {
  const path = appendixPath(projectRoot, phaseId);
  if (!existsSync(path)) return "";
  return readFileSync(path, "utf-8");
}
export function writeUiSpec(
  projectRoot: string,
  phaseId: string,
  content: string,
): void {
  ensurePhaseDir(projectRoot, phaseId);
  writeFileSync(
    uiSpecPath(projectRoot, phaseId),
    extractMarkdownDocument(content) || stripCompletionTokens(content),
    "utf-8",
  );
}
export function readUiSpec(projectRoot: string, phaseId: string): string {
  const path = uiSpecPath(projectRoot, phaseId);
  if (!existsSync(path)) return "";
  return readFileSync(path, "utf-8");
}
export function writeTokensCss(
  projectRoot: string,
  phaseId: string,
  content: string,
): void {
  ensureDesignDir(projectRoot, phaseId);
  writeFileSync(tokensCssPath(projectRoot, phaseId), content, "utf-8");
}
export function readTokensCss(projectRoot: string, phaseId: string): string {
  const path = tokensCssPath(projectRoot, phaseId);
  if (!existsSync(path)) return "";
  return readFileSync(path, "utf-8");
}
export function markDesignComplete(projectRoot: string, phaseId: string): void {
  ensureDesignDir(projectRoot, phaseId);
  writeFileSync(
    designStatusPath(projectRoot, phaseId),
    `# Design status\n\nDESIGN_COMPLETE\n`,
    "utf-8",
  );
}
export function isDesignComplete(projectRoot: string, phaseId: string): boolean {
  const path = designStatusPath(projectRoot, phaseId);
  if (!existsSync(path)) return false;
  return /DESIGN_COMPLETE/m.test(readFileSync(path, "utf-8"));
}
/**
 * True when the phase already has a usable logo mark: an operator-pinned
 * logo selection in the design pack, or any logo/mark file in the phase
 * design assets dir or the project brand dir. Lets the design stage skip
 * generative logo briefs for non-identity phases instead of failing closed.
 */
export function phaseHasUsableLogo(
  projectRoot: string,
  phaseId: string,
): boolean {
  try {
    const pack = readPhaseDesignPack(projectRoot, phaseId);
    if (pack?.selections?.some((s) => s.slot === "logo" && s.asset)) {
      return true;
    }
  } catch {
    /* fall through to filesystem probe */
  }
  const dirs = [
    join(projectRoot, ".slopcontrol", "phases", phaseId, "design", "assets"),
    join(projectRoot, "public", "brand"),
  ];
  for (const dir of dirs) {
    try {
      if (!existsSync(dir)) continue;
      const hit = readdirSync(dir).some(
        (n) =>
          /logo|wordmark|mark/i.test(n) &&
          /\.(png|svg|webp|jpe?g)$/i.test(n) &&
          !n.startsWith("."),
      );
      if (hit) return true;
    } catch {
      /* ignore */
    }
  }
  return false;
}
/** PHASE explicitly asks for a visual design pass (Brand / Assets / Requires yes). */
export function phaseForcesVisualDesign(phaseDoc: string): boolean {
  if (!phaseDoc.trim()) return false;
  if (/Requires\s+design\s+pass\s*:\s*yes/i.test(phaseDoc)) return true;
  if (/Requires\s+design\s+pass\s*:\s*no/i.test(phaseDoc)) return false;
  if (/^##\s+Brand\b/im.test(phaseDoc)) {
    const brand = extractSection(phaseDoc, "Brand") ?? "";
    if (!isNotApplicableDesignSection(brand)) return true;
  }
  if (/^##\s+Assets\b/im.test(phaseDoc)) {
    const assets = extractSection(phaseDoc, "Assets") ?? "";
    if (!isNotApplicableDesignSection(assets)) return true;
  }
  return false;
}
/**
 * True when this phase should run the design stage before coding.
 * Brand identity / sibling theming Intents need design. Theme-toggle wiring
 * alone does not. Stock component-library adoption is design-by-reference
 * (the design lives in the library) and skips the generative design pass.
 * chrome-hide / backend skip unless PHASE forces visuals.
 * Other kinds keep UI-SPEC / real Brand / Assets signals.
 */
export function phaseNeedsDesign(
  projectRoot: string,
  phaseId: string,
  config?: ProjectConfig | null,
): boolean {
  const cfg = config ?? readProjectConfig(projectRoot);
  if (cfg.enableDesignPass === false) return false;

  const phaseDoc = readPhaseDoc(projectRoot, phaseId);
  const forcedVisual = phaseForcesVisualDesign(phaseDoc);
  const intent = readChangeIntent(projectRoot, phaseId);
  const kind = intent?.changeKind;
  const brandAsk = intent ? changeIntentIsBrandTheming(intent) : false;
  const themeWiringOnly = intent ? changeIntentIsThemeWiringOnly(intent) : false;

  // Stock component-library adoption: the design already exists in the
  // library; coding adopts it. No generative design pass (unless PHASE was
  // explicitly written to force visuals for a genuinely generative sub-ask).
  if (intent?.stockAdoption === true) return forcedVisual;

  // Asset swap: wire/point at an EXISTING named asset — pure coding.
  if (intent?.assetSwap === true) return forcedVisual;

  // Brand identity / apply sibling theming needs design (even if mislabeled
  // backend). Theme toggle / data-theme wiring alone does not.
  if (brandAsk && !themeWiringOnly) return true;

  if (kind === "chrome-hide" || kind === "backend") {
    // Do not treat leftover UI-SPEC as requiring design for structural/non-UI work.
    return forcedVisual;
  }

  if (existsSync(uiSpecPath(projectRoot, phaseId))) return true;
  if (!phaseDoc.trim()) return false;
  return forcedVisual;
}
export interface DesignAssetBrief {
  name: string;
  prompt: string;
  filename: string;
  /**
   * Existing asset to DERIVE from (4th `Source` column in ## Assets tables).
   * Derivative briefs never hit generative image models — they run through
   * deterministic asset ops (alpha cut-out / icon pack resize).
   */
  source?: string;
}
/** Derivative ops: favicon pack / icon pack / circular mask / alpha / resize from an existing asset. */
const DERIVATIVE_ASSET_RE =
  /\b(?:icon\s*pack|favicon|maskable|\.ico|alpha(?:[- ]channel)?|transparent|cut\s*out|circular\s*(?:mask|cut[\s-]?out)|resize|sizes)\b/i;
/** Documentation-only rows: name or prompt marks the asset as reference. */
const REFERENCE_ROW_NAME_RE =
  /(?:\(|\b)(?:authority|reference|existing|pinned|do[- ]not[- ]generate)(?:\)|\b)/i;
const REFERENCE_ROW_PROMPT_RE =
  /\b(?:already\s+on\s+disk|do\s+not\s+generate|not\s+(?:to\s+be\s+)?(?:re)?-?generated?|reference\s+only|for\s+reference)\b/i;
/**
 * True when the brief describes deriving new files from an EXISTING asset
 * (icon pack, alpha cut-out, resize) rather than generating new artwork.
 */
export function isDerivativeAssetBrief(brief: {
  name: string;
  filename: string;
  prompt?: string;
  source?: string;
}): boolean {
  if (brief.source?.trim()) return true;
  return DERIVATIVE_ASSET_RE.test(`${brief.name} ${brief.filename}`);
}
/**
 * Parse asset rows from UI-SPEC or PHASE ## Assets tables / logo brief.
 * Caps at `max` entries (default 3).
 * Only reads the ## Assets section (and Logo brief fallback) — never Palette tables.
 * Optional 4th column `Source` names an existing asset to derive from.
 */
export function parseDesignAssetBriefs(
  markdown: string,
  max = 3,
): DesignAssetBrief[] {
  const briefs: DesignAssetBrief[] = [];
  const seen = new Set<string>();

  // Prefer ## Assets heading only — never scan Palette / other tables.
  const assetsSection = extractSection(markdown, "Assets");
  const tableSource = assetsSection?.trim() ? assetsSection : "";

  // Header-aware table gating: only tables with BOTH a Name and a
  // Filename/File column are generation-brief tables. Inventory tables
  // (Asset | Path | Status) document existing files — never briefs.
  const splitRow = (line: string): string[] =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());
  const isSeparatorRow = (line: string): boolean =>
    /^\|[\s:|-]+\|?\s*$/.test(line.trim()) && /-{2,}/.test(line);
  const PLACEHOLDER_CELL_RE = /^[-–—\s`]*$/;

  const lines = tableSource.split("\n");
  const briefRows: string[][] = [];
  for (let i = 0; i < lines.length; i++) {
    const headerLine = lines[i] ?? "";
    if (!headerLine.trim().startsWith("|")) continue;
    const sepLine = lines[i + 1] ?? "";
    if (!sepLine.trim().startsWith("|") || !isSeparatorRow(sepLine)) continue;
    const headers = splitRow(headerLine);
    const hasName = headers.some((h) => /^name$/i.test(h));
    const hasFile = headers.some((h) => /^file(?:name)?$/i.test(h));
    const body: string[][] = [];
    let j = i + 2;
    while (j < lines.length && (lines[j] ?? "").trim().startsWith("|")) {
      body.push(splitRow(lines[j] ?? ""));
      j++;
    }
    i = j - 1;
    if (!hasName || !hasFile) continue;
    briefRows.push(...body);
  }

  for (const cols of briefRows) {
    const col1 = cols[0] ?? "";
    const col2 = cols[1] ?? "";
    const col3 = cols[2] ?? "";
    const col4 = cols[3] ?? "";
    if (/^[-:]+$/.test(col1.replace(/\s/g, ""))) continue;
    // Placeholder rows ("— | — | No new assets …") are not briefs.
    if (PLACEHOLDER_CELL_RE.test(col1) || PLACEHOLDER_CELL_RE.test(col2)) {
      continue;
    }
    // Skip palette-ish rows that lack a filename and look like color tokens
    if (
      !/\.(png|svg|webp|jpe?g)$/i.test(`${col1} ${col2} ${col3}`) &&
      /^#?[0-9a-fA-F]{3,8}$/.test(col2)
    ) {
      continue;
    }

    const filenameGuess =
      [col1, col2, col3].find((c) => /\.(png|svg|webp|jpe?g)$/i.test(c)) ??
      `${slugifyAsset(col1) || "asset"}.png`;
    const prompt =
      [col3, col2, col1].find(
        (c) =>
          c &&
          !/\.(png|svg|webp|jpe?g)$/i.test(c) &&
          !/^name$/i.test(c) &&
          !/^#?[0-9a-fA-F]{3,8}$/.test(c),
      ) ?? col1;
    // Documentation rows (pinned/authority/reference/existing assets) are
    // not generation requests — skip them entirely.
    if (
      REFERENCE_ROW_NAME_RE.test(col1) ||
      REFERENCE_ROW_PROMPT_RE.test(prompt)
    ) {
      continue;
    }
    const name = col1 || filenameGuess;
    const col4Clean = col4.replace(/^`+|`+$/g, "").trim();
    const source = /\.(png|svg|webp|jpe?g)$/i.test(col4Clean)
      ? col4Clean
      : undefined;
    const key = filenameGuess.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    briefs.push({
      name,
      prompt: prompt || name,
      filename: filenameGuess.includes(".")
        ? filenameGuess
        : `${filenameGuess}.png`,
      ...(source ? { source } : {}),
    });
    if (briefs.length >= max) return briefs;
  }

  const logoBrief = extractSection(markdown, /Logo\s*brief/i);
  // Logo brief is a fallback only when ## Assets yielded nothing.
  if (logoBrief?.trim() && briefs.length === 0) {
    briefs.push({
      name: "logo",
      prompt: logoBrief.trim().slice(0, 500),
      filename: "logo.png",
    });
  }

  return briefs.slice(0, max);
}
/** Relative paths under phases/<id>/design/ for coding prompts. */
export function listDesignAssetPaths(
  projectRoot: string,
  phaseId: string,
): string[] {
  const dir = designDir(projectRoot, phaseId);
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  const walk = (abs: string, rel: string) => {
    let entries: string[];
    try {
      entries = readdirSync(abs);
    } catch {
      return;
    }
    for (const name of entries) {
      if (name === "." || name === ".." || name === "STATUS.md") continue;
      const childAbs = join(abs, name);
      const childRel = rel ? `${rel}/${name}` : name;
      try {
        const st = statSync(childAbs);
        if (st.isDirectory()) walk(childAbs, childRel);
        else if (st.isFile()) {
          out.push(
            `.slopcontrol/phases/${phaseId}/design/${childRel}`.replace(
              /\\/g,
              "/",
            ),
          );
        }
      } catch {
        /* skip */
      }
    }
  };
  walk(dir, "");
  return out.sort();
}
function slugifyAsset(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}
/**
 * Harvest UI-SPEC.md from agent output (markdown extract starting with # UI-SPEC).
 */
export function harvestUiSpecFromAgentOutput(agentOutput: string): string {
  const extracted = extractMarkdownDocument(agentOutput);
  if (/^#\s+UI-SPEC\b/im.test(extracted) || /^#\s+UI Spec\b/im.test(extracted)) {
    return stripCompletionTokens(extracted);
  }
  const fence = agentOutput.match(/```(?:markdown|md)\s*\n([\s\S]*?)```/i);
  if (fence?.[1] && /^#\s+UI-SPEC\b/im.test(fence[1])) {
    return stripCompletionTokens(fence[1].trim());
  }
  return "";
}
/**
 * Harvest a CSS tokens block from agent output (```css ... ``` preferred).
 */
export function harvestTokensCssFromAgentOutput(agentOutput: string): string {
  const cssFence = agentOutput.match(/```css\s*\n([\s\S]*?)```/i);
  if (cssFence?.[1]?.trim()) return cssFence[1].trim();
  const rootBlock = agentOutput.match(/(:root\s*\{[\s\S]*?\})/);
  return rootBlock?.[1]?.trim() ?? "";
}
export function fingerprintErrors(output: string): string {
  const errors = output
    .split("\n")
    .filter((line) =>
      /error|failed|cannot|not found|undefined|exception/i.test(line),
    )
    .map((line) =>
      line
        .replace(/\d+:\d+/g, "")
        .replace(/\/Users\/[^ ]*\//g, "")
        .replace(/\d+/g, "N"),
    )
    .sort()
    .join("\n");

  let hash = 0;
  for (let i = 0; i < errors.length; i++) {
    hash = ((hash << 5) - hash + errors.charCodeAt(i)) | 0;
  }
  return hash.toString(16);
}
export function countErrors(output: string): number {
  return output
    .split("\n")
    .filter((line) =>
      /error|failed|cannot|not found|undefined|exception/i.test(line),
    ).length;
}
/**
 * Sections that carry a phase's executable contract. Scope/Background prose is
 * deliberately excluded: a non-goal such as "no registry installs, npm link,
 * schema/drizzle migration" names the same keywords a DB phase uses, and
 * scanning the whole doc turned unrelated backend phases into DB phases that
 * then failed a DDL gate they never planned (database-artifacts exit 1).
 *
 * This is structural section extraction (`extractSection`) over the contract
 * the phase is executed against, not free-prose keyword matching.
 */
const DATABASE_PHASE_CONTRACT_SECTIONS = [
  /^##\s+File Changes\s*$/im,
  /^##\s+Success Criteria\s*$/im,
  /^##\s+Automated Checks\s*$/im,
];
/** Contract evidence a phase is executed against (whole doc when unscoped). */
function databasePhaseEvidence(phaseDoc: string): string {
  const evidence = DATABASE_PHASE_CONTRACT_SECTIONS.map(
    (title) => extractSection(phaseDoc, title) ?? "",
  )
    .filter((body) => body.trim().length > 0)
    .join("\n");
  return evidence.trim() ? evidence : phaseDoc;
}
/**
 * Structural: phase's executable contract affirmatively plans DB / DDL
 * artifacts (not bare "docker", and never a negation in Scope prose).
 */
export function isDatabasePhase(phaseDoc: string): boolean {
  const evidence = databasePhaseEvidence(phaseDoc);
  // Affirmative DDL signals only — "no docker compose" / negation must not match.
  if (/CREATE\s+TABLE/i.test(evidence)) return true;
  if (/init-db\.sql/i.test(evidence)) return true;
  if (/database tables/i.test(evidence)) return true;
  if (/\bpostgres(ql)?\b/i.test(evidence)) return true;
  // drizzle alone is weak; require schema/migrate/sql path context
  if (
    /\bdrizzle\b/i.test(evidence) &&
    /\b(schema|migrate|migration|\.sql)\b/i.test(evidence)
  ) {
    return true;
  }
  return false;
}
/**
 * Extract runnable check bodies from PHASE.md `## Automated Checks`.
 * One fence = one body (never split on newlines). Prefer {@link extractCheckCells}.
 */
export function extractAutomatedChecks(phaseDoc: string): string[] {
  return extractCheckCells(phaseDoc).map((c) => c.body);
}
/**
 * Extract the `## Success Criteria` section body from PHASE.md — the live
 * execution contract. The store's phase.description tracks the intent
 * contract (synced when a review revision changes what the phase delivers),
 * but criteria/checks can change without an intent change, so status and
 * verification paths must read the criteria from here (via this helper),
 * never from the stored description. Returns "" when the section is absent.
 */
export function extractPhaseSuccessCriteria(phaseDoc: string): string {
  const heading = /^##\s+Success Criteria\s*$/im.exec(phaseDoc);
  if (!heading) return "";
  const rest = phaseDoc.slice(heading.index + heading[0].length);
  const next = /^##\s+/im.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).trim();
}
const SECRET_PROBE_RE =
  /\b(curl|wget|httpie|fetch)\b[\s\S]{0,200}\b(Authorization|Bearer|API_KEY|OLLAMA_API_KEY|\$\{?OLLAMA)/i;
export function isSecretBearingCheck(command: string): boolean {
  return SECRET_PROBE_RE.test(command);
}
/**
 * True when a check command uses `|| echo FAIL` (always exits 0).
 * Prefer `|| exit 1` so the shell exit code reflects failure.
 */
export function isSoftFailEchoCheck(command: string): boolean {
  return /\|\|\s*echo\s+(['"]?)FAIL\b/i.test(command);
}
/**
 * Detect printed FAIL markers from soft-fail echo checks (exit code still 0).
 */
export function automatedCheckReportedFailure(output: string): boolean {
  return /(?:^|\n)\s*FAIL\b[:\s]/m.test(output);
}
/**
 * True when PHASE.md looks like planner chat preamble rather than a real phase doc.
 * Chatty-phrase sniff applies only to the **first non-empty line** (document start).
 * Scope may quote transcripts (`Here's what it needs:`) without failing the gate.
 */
export function isPhaseDocPreamble(phaseDoc: string): boolean {
  const trimmed = phaseDoc.trim();
  if (!trimmed) return true;
  if (!/^#\s+/m.test(trimmed)) return true;
  const firstLine =
    trimmed.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim() ?? "";
  if (
    /^(Let me |I'll |I will |Here(?:'s| is) |Now I |PHASE\.md has been written)/i.test(
      firstLine,
    )
  ) {
    return true;
  }
  return false;
}
/**
 * Automated Checks must not force free-tier Ollama Cloud / `:cloud` model IDs.
 * That anti-pattern "fixes" paid-tier 404s by regressing product to free tier.
 */
export function isFreeTierForceCheck(command: string): boolean {
  const c = command ?? "";
  if (/OLLAMA_TIER\s*=\s*free/i.test(c)) return true;
  if (/grep\b[^|\n]*OLLAMA_TIER=free/i.test(c)) return true;
  if (/AI_(CHAT|CODE|EMBEDDING)_MODEL=[^\s'"]*:cloud/i.test(c)) return true;
  if (/grep\b[^|\n]*:cloud[^\n]*AI_(CHAT|CODE|EMBEDDING)_MODEL/i.test(c)) {
    return true;
  }
  return false;
}
/**
 * Development gate: PHASE.md must declare runnable Automated Checks
 * (manual-only success criteria are not enough). Rejects secret-bearing probes.
 * Rejects truncated extracts that lack a real `# Phase` title / `## Scope`.
 */
export function validatePhaseDocForDev(
  phaseDoc: string,
  opts?: { projectRoot?: string; phaseId?: string },
): {
  ok: boolean;
  issues: string[];
} {
  const issues: string[] = [];
  if (isPhaseDocPreamble(phaseDoc)) {
    issues.push(
      "PHASE.md looks like planner chat preamble — rewrite starting with # and required sections",
    );
  }
  if (!/^#\s+Phase\b/im.test(phaseDoc.trim())) {
    issues.push(
      "PHASE.md must start with a `# Phase …` title (truncated extracts that begin with in-fence `#` comments are rejected)",
    );
  }
  if (!/^##\s+Scope\b/im.test(phaseDoc)) {
    issues.push("PHASE.md missing ## Scope section");
  }
  if (!/^##\s+Automated Checks\s*$/im.test(phaseDoc)) {
    issues.push(
      "PHASE.md missing ## Automated Checks section with runnable commands",
    );
  } else {
    const cells = extractCheckCells(phaseDoc);
    if (cells.length === 0) {
      issues.push(
        "## Automated Checks must include at least one runnable command (prefer a ```bash fence)",
      );
    }
    // Duplicate-infra guard: verify's test-services owns infra bring-up, so
    // PHASE checks that `docker compose up` a dockerized project's services
    // collide with the already-running containers (fixed container_name →
    // Conflict → trap teardown hang → CHECK_TIMEOUT). Reject at draft time.
    if (opts?.projectRoot && findComposeFile(opts.projectRoot)) {
      // Toolchain-rendered targeted-test example so non-node projects are
      // steered at their own runner instead of node-estate vocabulary.
      const targetedExample = (() => {
        try {
          const spec = resolveProjectToolchain({
            projectRoot: opts.projectRoot!,
            configured: readProjectConfig(opts.projectRoot!).toolchain,
          }).spec;
          return spec?.targetedTestCmd
            ? substituteCommandArgs(spec.targetedTestCmd, {
                ref: spec.kind.startsWith("node") ? "<file>" : "<ref>",
              }).join(" ")
            : null;
        } catch {
          return null;
        }
      })();
      const targetedHint = targetedExample
        ? `targeted \`${targetedExample}\``
        : "a targeted test";
      for (const cell of cells) {
        if (/docker\s+compose\s+up\b/i.test(cell.body)) {
          issues.push(
            `Broken Automated Check restarts infra with \`docker compose up\` — verify already brings up test-services (Postgres/Redis/…). Assume services are up: use migrate/seed/${targetedHint} or grep/build asserts instead: ${cell.body.replace(/\s+/g, " ").trim().slice(0, 120)}`,
          );
        } else if (/trap\s+['"]docker compose down/i.test(cell.body)) {
          issues.push(
            `Broken Automated Check tears down infra (\`trap 'docker compose down' EXIT\`) — teardown belongs to the verify lifecycle, not an individual check cell. Remove it: ${cell.body.replace(/\s+/g, " ").trim().slice(0, 120)}`,
          );
        }
      }
    }
    // Validation-only registry (run is unused)
    const registry = createDefaultCheckRegistry(async () => ({
      exitCode: 0,
      output: "",
    }));
    for (const cell of cells) {
      const command = cell.body;
      for (const issue of registry.validate(cell)) {
        issues.push(issue);
      }
      if (isSecretBearingCheck(command)) {
        issues.push(
          `Forbidden secret-bearing Automated Check (no curl/http with API keys): ${command.slice(0, 120)}`,
        );
      }
      if (isFreeTierForceCheck(command)) {
        issues.push(
          `Forbidden free-tier force Automated Check (do not require OLLAMA_TIER=free or :cloud model IDs): ${command.slice(0, 120)}`,
        );
      }
    }
  }
  if (!/^##\s+(File Changes|Success Criteria)\b/im.test(phaseDoc)) {
    issues.push(
      "PHASE.md missing required section (File Changes or Success Criteria)",
    );
  }
  if (
    /Update `\.?env\.docker`[^\n]{0,60}OLLAMA_TIER=free|change `OLLAMA_TIER=paid`\s*→\s*`OLLAMA_TIER=free`|OLLAMA_TIER=free` \(matching the free-tier/i.test(
      phaseDoc,
    )
  ) {
    issues.push(
      "PHASE.md must not mandate switching product env to OLLAMA_TIER=free / free-tier :cloud models — that is an operator entitlement decision, not a coding fix",
    );
  }
  for (const issue of validateRuntimeClaimProofs(phaseDoc, opts)) {
    issues.push(issue);
  }
  return { ok: issues.length === 0, issues };
}
export type FileStatSnapshot = Map<
  string,
  { mtimeMs: number; size: number } | null
>;
/** Snapshot mtime/size for paths (missing files → null). */
export function snapshotFileStats(paths: string[]): FileStatSnapshot {
  const map: FileStatSnapshot = new Map();
  for (const path of paths) {
    try {
      if (!existsSync(path)) {
        map.set(path, null);
        continue;
      }
      const st = statSync(path);
      map.set(path, { mtimeMs: st.mtimeMs, size: st.size });
    } catch {
      map.set(path, null);
    }
  }
  return map;
}
/** Paths that are new or changed since the snapshot. */
export function filesChangedSince(
  before: FileStatSnapshot,
  paths: string[],
): string[] {
  const changed: string[] = [];
  for (const path of paths) {
    const prev = before.get(path) ?? null;
    let next: { mtimeMs: number; size: number } | null = null;
    try {
      if (existsSync(path)) {
        const st = statSync(path);
        next = { mtimeMs: st.mtimeMs, size: st.size };
      }
    } catch {
      next = null;
    }
    if (!next) continue;
    if (
      !prev ||
      prev.mtimeMs !== next.mtimeMs ||
      prev.size !== next.size
    ) {
      changed.push(path);
    }
  }
  return changed;
}
/**
 * Paths the phase planner / review agent may write via tools
 * (canonical + common mistakes like project-root PHASE.md).
 */
export function phaseDocWatchPaths(
  projectRoot: string,
  phaseId: string,
): string[] {
  return [
    phaseDocPath(projectRoot, phaseId),
    join(projectRoot, "PHASE.md"),
    join(projectRoot, "phase.md"),
    join(slopcontrolRoot(projectRoot), "PHASE.md"),
  ];
}
export function researchDocWatchPaths(
  projectRoot: string,
  phaseId: string,
): string[] {
  return [
    researchPath(projectRoot, phaseId),
    join(projectRoot, "RESEARCH.md"),
    join(projectRoot, "research.md"),
    join(slopcontrolRoot(projectRoot), "RESEARCH.md"),
  ];
}
export function isThinResearch(doc: string): boolean {
  const trimmed = extractMarkdownDocument(doc).trim();
  if (!trimmed) return true;
  if (isPhaseDocPreamble(trimmed)) return true;
  if (trimmed.length < 400) return true;
  if (!/^#\s+/m.test(trimmed)) return true;
  return false;
}
// researchEngagementQuality (regex) removed — the overclaim question is now
// owned entirely by the LLM judge (see researchEngagementQualityAsync).

/** Structural verdict shape (mirrors @slopcontrol/llm research-engagement-llm). */
export type ResearchEngagementJudgeVerdict = {
  overclaims?: boolean;
  gaps?: string[];
  suggestedLines?: string[];
};
/**
 * Injected LLM judge. artifacts does NOT depend on @slopcontrol/llm — the
 * orchestrator binds judgeResearchEngagementViaLlm to endpoint/model.
 */
export type ResearchEngagementJudgeFn = (input: {
  intentBlock: string;
  researchExcerpt: string;
}) => Promise<ResearchEngagementJudgeVerdict>;
export type ResearchEngagementAsyncResult = {
  /** Overclaims reported by the judge (blockers). Empty when honest. */
  issues: string[];
  /** Reserved for logging; always empty in the pure-LLM path. */
  warnings: string[];
};
/**
 * Pure-LLM engagement-research overclaim check: a single judge call reads the
 * full RESEARCH.md + the authoritative intent and returns a holistic verdict
 * (overclaims + gaps + suggested fixes). There is no regex pre-filter.
 *
 * Chrome-hide / backend Intents skip this check (no fill/submit contract).
 * Fail-closed: a missing judge or a judge error returns a "could not verify"
 * issue (reject), never a silent pass.
 */
export async function researchEngagementQualityAsync(
  doc: string,
  intent: ChangeIntent | null | undefined,
  opts?: { judgeFn?: ResearchEngagementJudgeFn },
): Promise<ResearchEngagementAsyncResult> {
  if (
    !intent?.interaction ||
    intent.interaction.mount === "n/a" ||
    intent.changeKind === "chrome-hide" ||
    intent.changeKind === "backend" ||
    intent.changeKind === "specification"
  ) {
    return { issues: [], warnings: [] };
  }
  if (!opts?.judgeFn) {
    return {
      issues: [
        "Engagement research overclaim could not be verified (no LLM judge bound)",
      ],
      warnings: [],
    };
  }

  const researchExcerpt = extractMarkdownDocument(doc);
  const intentBlock = formatChangeIntentPromptBlock(intent);
  try {
    const verdict = await opts.judgeFn({
      intentBlock,
      researchExcerpt,
    });
    if (verdict.overclaims !== true) {
      return { issues: [], warnings: [] };
    }
    const gaps = verdict.gaps?.length
      ? verdict.gaps
      : [
          "Engagement research overclaims without residual risks (no gaps reported)",
        ];
    const suggested = verdict.suggestedLines ?? [];
    const issues = gaps.map((gap, i) => {
      const line = suggested[i]?.trim();
      return line
        ? `${gap}\n  Suggested residual-risk line (LLM judge): ${line}`
        : gap;
    });
    return { issues, warnings: [] };
  } catch {
    return {
      issues: [
        "Engagement research overclaim could not be verified (LLM judge failed)",
      ],
      warnings: [],
    };
  }
}
/**
 * Prefer a structure-valid PHASE.md from agent text and/or files the agent
 * wrote during the turn (tool write_file often lands at project-root PHASE.md).
 *
 * Every candidate must match the current phase id (or description). Stale
 * prior-phase docs at project-root PHASE.md must never win. When RESEARCH is
 * provided, candidates that ignore its focus (retitled prior plans) are skipped.
 */
export function resolvePhaseDocFromAgentTurn(opts: {
  projectRoot: string;
  phaseId: string;
  agentOutput: string;
  /** Snapshot taken before the agent ran */
  beforeStats: FileStatSnapshot;
  description?: string;
  /** When set, reject candidates that do not align with this RESEARCH.md */
  research?: string;
}): {
  doc: string;
  source: "agent_output" | "tool_write" | "none";
  path?: string;
  gate: ReturnType<typeof validatePhaseDocForDev>;
  alignIssues?: string[];
} {
  const canonical = phaseDocPath(opts.projectRoot, opts.phaseId);
  const watch = phaseDocWatchPaths(opts.projectRoot, opts.phaseId);
  const changed = new Set(filesChangedSince(opts.beforeStats, watch));
  const candidates: Array<{
    doc: string;
    source: "agent_output" | "tool_write";
    path?: string;
    priority: number;
  }> = [];
  const alignRejections: string[] = [];
  const claimOpts = {
    projectRoot: opts.projectRoot,
    phaseId: opts.phaseId,
  };

  const pathPriority = (path: string): number => {
    // A file written this turn on the canonical path outranks the reply.
    // An unchanged leftover — including a prior failed draft's canonical
    // PHASE.md — ranks below this turn's reply (priority 1) and below a
    // file written this turn. Otherwise a structurally valid stale doc wins
    // forever and the gate judges the file the agent did not just write.
    if (changed.has(path)) return path === canonical ? 0 : 2;
    return 4;
  };

  const acceptsContent = (doc: string): boolean => {
    if (!phaseDocMatchesPhase(doc, opts.phaseId, opts.description)) {
      return false;
    }
    if (opts.research !== undefined) {
      const align = phaseDocAlignsWithResearch(
        doc,
        opts.research,
        opts.description,
      );
      if (!align.ok) {
        alignRejections.push(...align.issues);
        return false;
      }
    }
    return true;
  };

  const pushFile = (path: string) => {
    try {
      const raw = readFileSync(path, "utf-8");
      const doc = extractMarkdownDocument(raw);
      if (!doc.trim()) return;
      if (!acceptsContent(doc)) return;
      candidates.push({
        doc,
        source: "tool_write",
        path,
        priority: pathPriority(path),
      });
    } catch {
      /* ignore */
    }
  };

  for (const path of changed) {
    pushFile(path);
  }

  const fromOutput = extractMarkdownDocument(opts.agentOutput);
  if (fromOutput.trim() && acceptsContent(fromOutput)) {
    candidates.push({
      doc: fromOutput,
      source: "agent_output",
      priority: 1,
    });
  }

  // Re-run safety: a prior failed draft may have left a valid PHASE.md that
  // did not change this turn. Fallback only — a phase-matching document in
  // this turn's reply, or a file written this turn, outranks it.
  for (const path of watch) {
    if (changed.has(path)) continue;
    if (!existsSync(path)) continue;
    pushFile(path);
  }

  candidates.sort((a, b) => a.priority - b.priority);

  for (const candidate of candidates) {
    if (!acceptsContent(candidate.doc)) {
      continue;
    }
    const gate = validatePhaseDocForDev(candidate.doc, claimOpts);
    if (gate.ok) {
      return {
        doc: candidate.doc,
        source: candidate.source,
        path: candidate.path,
        gate,
      };
    }
  }

  const fallback = candidates.find((c) => acceptsContent(c.doc));
  if (fallback) {
    return {
      doc: fallback.doc,
      source: fallback.source,
      path: fallback.path,
      gate: validatePhaseDocForDev(fallback.doc, claimOpts),
    };
  }

  const alignIssues = [...new Set(alignRejections)];
  return {
    doc: "",
    source: "none",
    gate: validatePhaseDocForDev("", claimOpts),
    ...(alignIssues.length > 0 ? { alignIssues } : {}),
  };
}
/**
 * Harvest a revised INTENT.json from an agent turn (tool write or output).
 * Prefers a tool-written canonical INTENT.json, then a JSON object in the
 * agent output. Validates against ChangeIntentSchema so a corrupt rewrite is
 * never accepted.
 */
export function resolveIntentFromAgentTurn(opts: {
  projectRoot: string;
  phaseId: string;
  agentOutput: string;
  beforeStats: FileStatSnapshot;
}): {
  intent: ChangeIntent | null;
  source: "agent_output" | "tool_write" | "none";
} {
  const watch = intentWatchPaths(opts.projectRoot, opts.phaseId);
  const changed = new Set(filesChangedSince(opts.beforeStats, watch));

  for (const path of changed) {
    const intent = readChangeIntent(opts.projectRoot, opts.phaseId);
    if (intent) return { intent, source: "tool_write" };
  }

  const json = extractJsonObject(opts.agentOutput);
  if (json) {
    const intent = parseChangeIntentJson(json);
    if (intent) return { intent, source: "agent_output" };
  }

  return { intent: null, source: "none" };
}
/**
 * True when the PHASE.md content is about this phase (not a stale prior phase).
 * Rejects H1 titles that embed a different numeric phase id (e.g. Phase 30 when
 * drafting 31-…).
 */
export function phaseDocMatchesPhase(
  doc: string,
  phaseId: string,
  description?: string,
): boolean {
  const targetNum = /^(\d+)/.exec(phaseId)?.[1];
  const h1 = /^#\s+(.+)$/m.exec(doc)?.[1] ?? "";
  const h1PhaseToken = /\b(\d{2,}-[a-z0-9-]{4,})/i.exec(h1)?.[1];
  const h1Num =
    /^(\d+)/.exec(h1PhaseToken ?? "")?.[1] ??
    /\bPhase\s+(\d+)\b/i.exec(h1)?.[1];
  // A phase id like "37-phase-36-…" carries a stale "phase-N" token in its
  // slug (the title number), distinct from the leading slot number. Accept an
  // H1 that matches either the slot number or the slug's phase token. The
  // token may sit mid-slug (e.g. "title-phase-74-d-…"), so do not anchor it.
  const slugPhaseNum = /phase-(\d+)/i.exec(
    phaseId.replace(/^\d+-/, ""),
  )?.[1];
  if (
    targetNum &&
    h1Num &&
    h1Num !== targetNum &&
    h1Num !== slugPhaseNum
  ) {
    return false;
  }

  const lower = doc.toLowerCase();
  if (lower.includes(phaseId.toLowerCase())) return true;
  // Same phase number in the H1 is enough (e.g. "# Phase 09: …" for 09-…).
  if (targetNum && h1Num && h1Num === targetNum) return true;
  const slug = phaseId.replace(/^\d+-/, "").toLowerCase();
  if (slug.length >= 12 && lower.includes(slug.slice(0, 16))) return true;
  if (!description?.trim()) return false;
  const words = description
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 5)
    .slice(0, 5);
  const hits = words.filter((w) => lower.includes(w)).length;
  return hits >= 2;
}
/** Theme scores used to catch retitled prior-phase plans. */
function themeScores(text: string): {
  modelNaming: number;
  hostRouting: number;
  codePaths: string[];
} {
  const t = text ?? "";
  const modelNaming = [
    /:cloud\b/i,
    /\bmodel-resolver\b/i,
    /\bresolveModelId\b/i,
    /\bverbatim\b/i,
    /\bstrip(?:ping|s)?\b.*:cloud|:cloud.*\bstrip/i,
    /\bAI_(CHAT|CODE|EMBEDDING)_MODEL\b/,
    /\bpass env model names\b/i,
  ].filter((re) => re.test(t)).length;

  const hostRouting = [
    /\bhost\.docker\.internal\b/i,
    /\bextra_hosts\b/i,
    /\bhost-gateway\b/i,
    /\b192\.168\.\d+\.\d+\b/,
    /\bbox[- ]?lan[- ]?ip\b/i,
    /\breplace box-lan/i,
  ].filter((re) => re.test(t)).length;

  const codePaths: string[] = [];
  for (const m of t.matchAll(
    /(?:^|[\s`"'(])((?:src|packages|app|lib|server)\/[\w./-]+\.(?:ts|tsx|js|jsx|mjs|cjs))/gim,
  )) {
    const path = m[1];
    if (path) codePaths.push(path.replace(/\\/g, "/"));
  }

  return { modelNaming, hostRouting, codePaths };
}
/**
 * Reject PHASE.md that keeps a prior phase's plan after retitling the H1.
 * Example: RESEARCH is model-resolver / :cloud passthrough, but PHASE is still
 * host.docker.internal / extra_hosts from the previous phase.
 */
export function phaseDocAlignsWithResearch(
  phaseDoc: string,
  research: string,
  description?: string,
): { ok: boolean; issues: string[] } {
  if (!phaseDoc.trim()) {
    return { ok: false, issues: ["PHASE.md is empty"] };
  }
  if (!research.trim()) {
    return { ok: true, issues: [] };
  }
  // Still align against short RESEARCH — theme drift can show up in thin docs.
  // Only skip chat-preamble garbage that is not real research.
  if (isPhaseDocPreamble(research)) {
    return { ok: true, issues: [] };
  }

  const researchTheme = themeScores(research);
  const phaseTheme = themeScores(phaseDoc);
  const issues: string[] = [];

  // Research focuses on model naming; phase is host-routing with no model work.
  if (
    researchTheme.modelNaming >= 2 &&
    phaseTheme.modelNaming === 0 &&
    phaseTheme.hostRouting >= 2
  ) {
    issues.push(
      "PHASE.md does not address RESEARCH (model naming / :cloud passthrough); it looks like a prior host-routing phase (host.docker.internal / extra_hosts)",
    );
  }

  // Research names product source files; phase File Changes ignore all of them
  // and instead center on docker/env host routing that research did not request.
  const researchPaths = [...new Set(researchTheme.codePaths.map((p) => p.toLowerCase()))];
  if (researchPaths.length > 0) {
    const phaseLower = phaseDoc.toLowerCase();
    const pathHits = researchPaths.filter((p) => phaseLower.includes(p));
    if (
      pathHits.length === 0 &&
      phaseTheme.hostRouting >= 2 &&
      researchTheme.hostRouting < phaseTheme.hostRouting &&
      researchTheme.modelNaming >= 1
    ) {
      issues.push(
        `PHASE.md never mentions RESEARCH source files (${researchPaths.slice(0, 3).join(", ")}) and instead plans host-routing work`,
      );
    }
  }

  // Description about model mapping but phase is host routing.
  if (description?.trim()) {
    const descTheme = themeScores(description);
    if (
      descTheme.modelNaming >= 1 &&
      phaseTheme.modelNaming === 0 &&
      phaseTheme.hostRouting >= 2
    ) {
      issues.push(
        "PHASE.md does not match the phase description (model mapping); body is host-routing from a prior phase",
      );
    }
  }

  return { ok: issues.length === 0, issues };
}
export function resolveResearchFromAgentTurn(opts: {
  projectRoot: string;
  phaseId: string;
  agentOutput: string;
  beforeStats: FileStatSnapshot;
}): {
  doc: string;
  source: "agent_output" | "tool_write" | "none";
  path?: string;
  thin: boolean;
} {
  const watch = researchDocWatchPaths(opts.projectRoot, opts.phaseId);
  const changed = filesChangedSince(opts.beforeStats, watch);
  const candidates: Array<{
    doc: string;
    source: "agent_output" | "tool_write";
    path?: string;
  }> = [];

  for (const path of changed) {
    try {
      const raw = readFileSync(path, "utf-8");
      const doc = extractMarkdownDocument(raw);
      if (doc.trim()) {
        candidates.push({ doc, source: "tool_write", path });
      }
    } catch {
      /* ignore */
    }
  }

  const fromOutput = extractMarkdownDocument(opts.agentOutput);
  if (fromOutput.trim()) {
    candidates.push({ doc: fromOutput, source: "agent_output" });
  }

  candidates.sort((a, b) => {
    if (a.source === b.source) return 0;
    return a.source === "tool_write" ? -1 : 1;
  });

  for (const candidate of candidates) {
    if (!isThinResearch(candidate.doc)) {
      return {
        doc: candidate.doc,
        source: candidate.source,
        path: candidate.path,
        thin: false,
      };
    }
  }

  const fallback = candidates[0];
  if (fallback) {
    return {
      doc: fallback.doc,
      source: fallback.source,
      path: fallback.path,
      thin: isThinResearch(fallback.doc),
    };
  }

  return { doc: "", source: "none", thin: true };
}
/** Clip long / chat-dump phase descriptions for scaffold Scope (keep schema-valid). */
export function clipPhaseDescriptionForScaffold(
  description: string,
  maxChars = 500,
): string {
  const t = description.trim();
  if (!t) return "";
  if (t.length <= maxChars) return t;
  const cut = t.slice(0, maxChars);
  const breakAt = Math.max(
    cut.lastIndexOf("\n\n"),
    cut.lastIndexOf(". "),
    cut.lastIndexOf(".\n"),
  );
  const body =
    breakAt > maxChars * 0.35
      ? cut.slice(0, breakAt + (cut[breakAt] === "." ? 1 : 0)).trimEnd()
      : cut.trimEnd();
  return `${body}\n\n_(description clipped for scaffold)_`;
}
/**
 * Last-resort PHASE.md so drafting can reach in_review when the LLM only
 * narrates / writes to the wrong path and repair still fails.
 */
export function scaffoldPhaseDoc(opts: {
  phaseId: string;
  description: string;
  research?: string;
  testCommand?: string;
  /** When set with interaction, prefer failing closed in the orchestrator instead. */
  intent?: ChangeIntent | null;
  /** When set, design-bound shell/theme acceptance drives shell scaffold checks. */
  projectRoot?: string;
}): string {
  const clipped = clipPhaseDescriptionForScaffold(opts.description);
  const title =
    clipped.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim().slice(0, 80) ||
    opts.phaseId;
  const testCmd = opts.testCommand?.trim() || "npm test";
  const engagement = Boolean(
    opts.intent?.interaction && opts.intent.interaction.mount !== "n/a",
  );

  const acceptance =
    opts.projectRoot != null
      ? readPhaseDesignAcceptance(opts.projectRoot, opts.phaseId)
      : null;
  const pack =
    opts.projectRoot != null
      ? readPhaseDesignPack(opts.projectRoot, opts.phaseId)
      : null;
  const designShellOrTheme = Boolean(
    acceptance?.features.some(
      (f) =>
        f.accepted && (f.id === "theme_modes" || f.id === "applied_shell"),
    ) ||
      pack?.inScope?.includes("theme_modes") ||
      pack?.inScope?.includes("applied_shell"),
  );
  const contentAlignedShell = Boolean(
    pack?.inScope?.includes("applied_shell") &&
      pack.shell?.some((s) =>
        /content-max|menubar__inner|inner bar|Landing menubar/i.test(s),
      ),
  );
  const designBoundShell = designShellOrTheme || contentAlignedShell;

  // Do not paste research dumps into Scope for design-bound scaffolds — they
  // re-trigger claim-vs-proof ThemeToggle/content-max without matching checks.
  const researchExcerpt = designBoundShell
    ? ""
    : (opts.research ?? "").trim().slice(0, 1200);

  const brand = Boolean(
    !designBoundShell &&
      opts.intent &&
      (opts.intent.changeKind === "other" || !opts.intent.changeKind) &&
      changeIntentIsBrandTheming(opts.intent),
  );
  const mount = opts.intent?.interaction?.mount ?? opts.intent?.uiMount ?? "n/a";

  const successBlock = engagement
    ? `- Fillable UI at locked mount (${mount}) with enabled input and submit
- Automated Checks prove fill+submit (chat mounts also prove live AI SDK \`type: tool-<name>\` name resolution via parseToolResult / extractActiveForm)
- Manual smoke of the reported failure path succeeds when applicable`
    : designBoundShell
      ? `- ThemeToggle mounted in shell menubar and visible (utilities / tokens resolve)
- Menubar mounted in playground App **or** product layout shell (marketing/portal)
- Landing/content-max menubar inner bar uses \`var(--content-max)\` when applied_shell requires it
- Build succeeds (\`pnpm build\` / \`next build\` / \`vite build\` as applicable)`
      : brand
        ? `- Brand tokens / logos applied; no SlopControl tile+circle fallback SVGs under public/brand/
- Shells reference the new lockup (not unused orphan files only)
- Token names match family or PHASE documents intentional remaps
- Manual visual smoke vs sibling brand when applicable`
        : `- Change is implemented and builds
- Automated Checks pass
- Manual smoke of the reported failure path succeeds when applicable`;

  // Shell paths come from project discovery (any layout), never hardcoded
  // project files. JamPress discovers jampress-menubar.tsx via the same
  // code path as any other project's shell components.
  const shellPaths = opts.projectRoot
    ? discoverShellComponentPaths(opts.projectRoot)
    : [];
  const shellTsx = shellPaths.filter((p) => /\.tsx$/.test(p));
  const playgroundApp = shellPaths.find((p) => /App\.tsx$/.test(p));
  const layoutShells = shellTsx.filter((p) =>
    /layout|shell|marketing|portal/i.test(p),
  );
  const globalsCss = shellPaths.filter((p) => /\.css$/.test(p));
  const brandWordmarks = opts.projectRoot
    ? discoverBrandWordmarkTexts(opts.projectRoot)
    : [];
  const wordmarkRejectLine = brandWordmarks.length
    ? `\n! grep -RqlE '${brandWordmarks.map((w) => `>${w}<`).join("|")}' public/brand 2>/dev/null || exit 1`
    : "";

  const themeGrepTarget =
    shellTsx.length > 0
      ? shellTsx.join(" ")
      : "src/components/shell/menubar.tsx src/components/layout/*menubar*.tsx";
  const menubarGrepTarget = [
    ...(layoutShells.length
      ? layoutShells
      : ["src/components/layout/*shell*.tsx", "src/components/shell/*.tsx"]),
    ...(playgroundApp ? [playgroundApp] : ["playground/src/App.tsx"]),
  ].join(" ");
  const cssGrepTarget = globalsCss.length
    ? globalsCss.join(" ")
    : "src/app/globals.css playground/src/index.css";

  // Style-fidelity gates (design-bound phases with pinned element styles):
  // assert the accepted mock's named classes survive into product code, and
  // that mock tokens absent from the project's CSS at scaffold time get wired.
  const fidelityCheckLines: string[] = [];
  if (designBoundShell && opts.projectRoot && pack) {
    const componentStyles = readDesignPackComponentStyles(
      opts.projectRoot,
      pack,
    );
    const seenClasses = new Set<string>();
    for (const styles of componentStyles) {
      const classes = [
        ...new Set(
          [...styles.css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!),
        ),
      ]
        // BEM roots first, shortest first — root classes are the stablest.
        .sort((a, b) => a.length - b.length)
        .slice(0, 3);
      for (const cls of classes) {
        if (seenClasses.has(cls)) continue;
        seenClasses.add(cls);
        fidelityCheckLines.push(
          `grep -rq '${cls}' src packages apps web 2>/dev/null || grep -rq '\\.${cls}' dist .next 2>/dev/null || exit 1`,
        );
        if (seenClasses.size >= 8) break;
      }
      if (seenClasses.size >= 8) break;
    }
    if (pack.tokens?.trim()) {
      const mockTokens = extractMockCustomProperties(
        `<style>${pack.tokens}</style>`,
      );
      const defined = collectProjectCssVarNames(opts.projectRoot);
      const missing = mockTokens
        .filter((t) => !defined.has(t.name))
        .slice(0, 10);
      for (const t of missing) {
        fidelityCheckLines.push(
          `grep -rqE -- '${t.name}[[:space:]]*:' src packages apps web 2>/dev/null || exit 1`,
        );
      }
    }
    if (pack.fonts?.length) {
      fidelityCheckLines.push(
        `grep -rqiE 'fontsource|fonts\\.googleapis|fonts\\.gstatic|@font-face' index.html src packages apps web 2>/dev/null || exit 1`,
      );
    }
  }
  const fidelityChecksSection = fidelityCheckLines.length
    ? `\n${fidelityCheckLines.join("\n")}`
    : "";

  const shellChecksBlock = `\`\`\`bash
${testCmd}
\`\`\`

Structural (design shell — mount + content-max + visibility):

\`\`\`bash
grep -rn '<ThemeToggle' ${themeGrepTarget} 2>/dev/null | head -1 || grep -rn '<ThemeToggle' src --include='*menubar*' | head -1 || exit 1
grep -rnE '--content-max|maxWidth.*content-max|max-w-\\[var\\(--content-max\\)\\]' ${themeGrepTarget} 2>/dev/null | head -1 || grep -rnE '--content-max|maxWidth.*content-max' src --include='*menubar*' | head -1 || exit 1
grep -rn 'Menubar' ${menubarGrepTarget} 2>/dev/null | head -1 || grep -rn 'Menubar' src/components/layout playground/src --include='*.tsx' | head -1 || exit 1
pnpm build || npm run build || npx next build || pnpm exec vite build || exit 1
grep -qE 'text-text-secondary|--text-secondary' ${cssGrepTarget} 2>/dev/null || exit 1${fidelityChecksSection}
\`\`\``;

  const checksBlock = engagement
    ? `\`\`\`bash
${testCmd}
\`\`\`

Structural (engagement — fill+submit at mount; chat mounts also prove live tool-part shape, not chip-only):

\`\`\`bash
grep -qE 'parseToolResult|extractActiveForm|tool-' . || exit 1
\`\`\``
    : designBoundShell
      ? shellChecksBlock
      : brand
        ? `\`\`\`bash
${testCmd}
\`\`\`

Structural (brand — reject design fallbacks + glued wordmarks):

\`\`\`bash
! grep -Rql 'Status:\\*\\* draft' public/brand 2>/dev/null || exit 1
! grep -RqlE '<circle[^>]+r="72".*<text' public/brand 2>/dev/null || exit 1${wordmarkRejectLine}
\`\`\``
        : `\`\`\`bash
${testCmd}
\`\`\``;

  const requiresDesign =
    brand || designBoundShell ? "Requires design pass: yes\n\n" : "";

  return `# Phase ${opts.phaseId}: ${title}

${requiresDesign}## Scope

${clipped || "Investigate and fix per the phase description."}

${
  researchExcerpt
    ? `### Research notes\n\n${researchExcerpt}\n`
    : designBoundShell
      ? "Implement accepted design shell/theme contract (DESIGN_PACK / mock). Do not invent competing chrome.\n"
      : "Investigate and fix per the phase description. Research was thin; re-check the codebase during implementation.\n"
}

${
  brand
    ? `## Brand

Port sibling theming; produce cleaner logo/wordmark set.

## Assets
| Name | Filename | Prompt |
| --- | --- | --- |
| logo | logo.png | Cleaner jam-family brand mark aligned with sibling craft |
`
    : ""
}## File Changes

- TBD during development (derive from Scope and Research)

## Success Criteria

${successBlock}

## Automated Checks

${checksBlock}

## Blueprint Deltas

None (scaffold — update during development if durable design changes are made).
`;
}
export function scaffoldResearch(opts: {
  phaseId: string;
  description: string;
}): string {
  return `# Research: ${opts.description.trim().slice(0, 80) || opts.phaseId}

## Summary

Scaffolded research — the research agent returned empty or chat-only output.
Re-run research or expand during phase review.

## Problem

${opts.description.trim()}

## Codebase notes

Not collected (agent output was thin). Coding should inspect relevant files before editing.

## Risks

- Incomplete context; verify assumptions against source before implementing.
`;
}
