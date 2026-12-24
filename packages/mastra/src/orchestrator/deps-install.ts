import {
  dependencyInstallRootIsSymlink,
  toolchainInstallCmd,
} from "@slopcontrol/artifacts";
import type { BuildToolchainSpec } from "@slopcontrol/types";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export type PackageManager = "pnpm" | "yarn" | "npm";

/**
 * Detect the project package manager from package.json#packageManager
 * and/or lockfiles (pnpm > yarn > npm).
 */
export function detectPackageManager(cwd: string): PackageManager {
  try {
    const raw = readFileSync(join(cwd, "package.json"), "utf8");
    const pkg = JSON.parse(raw) as { packageManager?: string };
    const pm = String(pkg.packageManager ?? "");
    if (pm.startsWith("pnpm@")) return "pnpm";
    if (pm.startsWith("yarn@")) return "yarn";
    if (pm.startsWith("npm@")) return "npm";
  } catch {
    // fall through to lockfiles
  }
  if (existsSync(join(cwd, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(cwd, "yarn.lock"))) return "yarn";
  return "npm";
}

/**
 * Install command for the project's DECLARED build toolchain (frozen form).
 *
 * Declared toolchains are authoritative: a project that declares npm must not
 * be installed with pnpm just because a stray, untracked `pnpm-lock.yaml`
 * happens to sit on disk. Returns null when the spec declares no install
 * command, so callers can fall back to on-disk sniffing.
 */
function declaredInstallCommand(spec: BuildToolchainSpec): string | null {
  const frozen = toolchainInstallCmd(spec, { frozen: true });
  if (!frozen || frozen.length === 0) return null;
  const cmd = frozen.join(" ");
  if (spec.kind === "node-pnpm") {
    // CI=1 suppresses pnpm's interactive prompts (same reason as sniffed pnpm).
    return `CI=1 ${cmd}`;
  }
  if (spec.kind === "node-npm") {
    // npm-ci semantics: never prompt/audit/fund during orchestrated installs.
    return `${cmd} --no-audit --no-fund`;
  }
  return cmd;
}

/**
 * Install command for the project cwd (frozen when a lockfile is present).
 *
 * When `declared` is provided (the project's resolved build toolchain), its
 * frozen install command wins over on-disk lockfile sniffing. Without it the
 * behavior is unchanged: sniff `package.json#packageManager` then lockfiles.
 */
export function depsInstallCommand(
  cwd: string,
  declared?: BuildToolchainSpec | null,
): string {
  if (declared) {
    const declaredCmd = declaredInstallCommand(declared);
    if (declaredCmd) return declaredCmd;
  }
  const manager = detectPackageManager(cwd);
  if (manager === "pnpm") {
    const cmd = existsSync(join(cwd, "pnpm-lock.yaml"))
      ? "pnpm install --frozen-lockfile"
      : "pnpm install";
    // CI=1 suppresses pnpm's interactive "remove and reinstall?" prompt when
    // the install root is a broken symlink or otherwise inconsistent.
    return `CI=1 ${cmd}`;
  }
  if (manager === "yarn") {
    return existsSync(join(cwd, "yarn.lock"))
      ? "yarn install --frozen-lockfile"
      : "yarn install";
  }
  const useCi =
    existsSync(join(cwd, "package-lock.json")) ||
    existsSync(join(cwd, "npm-shrinkwrap.json"));
  return useCi
    ? "npm ci --no-audit --no-fund"
    : "npm install --no-audit --no-fund";
}

function manifestPaths(cwd: string): string[] {
  return [
    join(cwd, "package.json"),
    join(cwd, "pnpm-lock.yaml"),
    join(cwd, "yarn.lock"),
    join(cwd, "package-lock.json"),
    join(cwd, "npm-shrinkwrap.json"),
  ].filter((p) => existsSync(p));
}

/**
 * True when deps should be (re)installed before verify:
 * missing node_modules, forced, or package.json/lockfile newer than node_modules.
 */
export function needsDepsInstall(
  cwd: string,
  opts?: { force?: boolean; declared?: BuildToolchainSpec | null },
): boolean {
  if (!existsSync(join(cwd, "package.json"))) return false;
  if (opts?.force) return true;
  const nm = join(cwd, "node_modules");
  if (!existsSync(nm)) return true;
  // Symlinked install roots are not real installs — treat as missing.
  if (dependencyInstallRootIsSymlink(cwd)) return true;
  let nmMtime: number;
  try {
    nmMtime = statSync(nm).mtimeMs;
  } catch {
    return true;
  }
  for (const p of manifestPaths(cwd)) {
    try {
      if (statSync(p).mtimeMs > nmMtime) return true;
    } catch {
      // ignore unreadable path
    }
  }
  return false;
}
