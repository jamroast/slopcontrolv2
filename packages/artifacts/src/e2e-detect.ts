/**
 * Generic browser E2E entrypoint detection.
 *
 * Resolution order (deterministic, first match wins):
 *   1. `config.e2eCommand` — the project's own documented invocation (it
 *      handles its own test DB / setup). Preferred over anything invented.
 *   2. `package.json#scripts["test:e2e"]` (string only) — a generic ecosystem
 *      convention, run through the detected package manager.
 *   3. A Playwright config file — run through the detected package manager's
 *      Playwright runner.
 *   4. `{ kind: "none" }` — the project has no E2E entrypoint; verify skips
 *      the step instead of failing.
 *
 * Missing / malformed `package.json` never throws: the detector falls through
 * to the later branches (or `none`).
 *
 * This module lives in `@slopcontrol/artifacts`, which must not import
 * `@slopcontrol/mastra` (mastra imports artifacts, not the reverse), so the
 * small package-manager detector is carried locally — mirroring
 * `verify-recovery-evidence.ts`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type E2eInvocation =
  | { kind: "none" }
  | { kind: "command"; command: string };

/** Generic ecosystem conventions — not project identifiers. */
const E2E_SCRIPT_NAME = "test:e2e";
const PLAYWRIGHT_CONFIG_FILES = [
  "playwright.config.ts",
  "playwright.config.js",
  "playwright.config.mjs",
  "playwright.config.cjs",
];

type PackageManifest = {
  packageManager?: unknown;
  scripts?: unknown;
};

function readPackageManifest(cwd: string): PackageManifest | null {
  try {
    const raw = readFileSync(join(cwd, "package.json"), "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as PackageManifest;
  } catch {
    // Missing or malformed manifest — caller decides the fallback.
    return null;
  }
}

/**
 * Detect the project's package manager: `package.json#packageManager` first,
 * then lockfiles (`pnpm-lock.yaml` > `yarn.lock`), defaulting to npm.
 */
export function detectPackageManager(cwd: string): "pnpm" | "yarn" | "npm" {
  const pkg = readPackageManifest(cwd);
  const declared =
    typeof pkg?.packageManager === "string" ? pkg.packageManager : "";
  if (declared.startsWith("pnpm@")) return "pnpm";
  if (declared.startsWith("yarn@")) return "yarn";
  if (declared.startsWith("npm@")) return "npm";
  if (existsSync(join(cwd, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(cwd, "yarn.lock"))) return "yarn";
  return "npm";
}

function declaredE2eScript(pkg: PackageManifest | null): string | null {
  const scripts = pkg?.scripts;
  if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) {
    return null;
  }
  const value = (scripts as Record<string, unknown>)[E2E_SCRIPT_NAME];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function hasPlaywrightConfig(cwd: string): boolean {
  return PLAYWRIGHT_CONFIG_FILES.some((file) => existsSync(join(cwd, file)));
}

/**
 * Resolve the browser E2E invocation for a project root.
 * Deterministic and fully generic; never throws.
 */
export function detectE2eInvocation(
  cwd: string,
  config: { e2eCommand?: string } = {},
): E2eInvocation {
  const explicit = config.e2eCommand?.trim();
  if (explicit) return { kind: "command", command: explicit };

  const pkg = readPackageManifest(cwd);

  if (declaredE2eScript(pkg)) {
    return {
      kind: "command",
      command: `${detectPackageManager(cwd)} run ${E2E_SCRIPT_NAME}`,
    };
  }

  if (hasPlaywrightConfig(cwd)) {
    return {
      kind: "command",
      command: `${detectPackageManager(cwd)} exec playwright test`,
    };
  }

  return { kind: "none" };
}
