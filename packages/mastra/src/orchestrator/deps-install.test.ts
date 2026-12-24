import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultToolchainSpec, dependencyInstallRootIsSymlink } from "@slopcontrol/artifacts";
import { depsInstallCommand, needsDepsInstall } from "./deps-install.js";

describe("deps-install", () => {
  it("needsDepsInstall treats a symlinked install root as missing", () => {
    const root = mkdtempSync(join(tmpdir(), "sc-deps-symlink-"));
    const real = mkdtempSync(join(tmpdir(), "sc-deps-real-"));
    try {
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ name: "demo", packageManager: "pnpm@9" }),
      );
      writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
      mkdirSync(join(real, "node_modules"), { recursive: true });
      symlinkSync(join(real, "node_modules"), join(root, "node_modules"));

      assert.equal(dependencyInstallRootIsSymlink(root), true);
      assert.equal(needsDepsInstall(root), true);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(real, { recursive: true, force: true });
    }
  });

  it("needsDepsInstall accepts a real install directory", () => {
    const root = mkdtempSync(join(tmpdir(), "sc-deps-real-"));
    try {
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ name: "demo", packageManager: "pnpm@9" }),
      );
      writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
      mkdirSync(join(root, "node_modules"), { recursive: true });

      assert.equal(dependencyInstallRootIsSymlink(root), false);
      assert.equal(needsDepsInstall(root), false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("depsInstallCommand prefixes pnpm with CI=1", () => {
    const root = mkdtempSync(join(tmpdir(), "sc-deps-cmd-"));
    try {
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ name: "demo", packageManager: "pnpm@9" }),
      );
      writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
      assert.equal(
        depsInstallCommand(root),
        "CI=1 pnpm install --frozen-lockfile",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("depsInstallCommand uses the declared npm toolchain over an on-disk pnpm lockfile", () => {
    const root = mkdtempSync(join(tmpdir(), "sc-deps-declared-npm-"));
    try {
      // A stray/untracked pnpm-lock.yaml on an npm-only project: sniffing would
      // pick pnpm (pnpm wins) and mint another stray lockfile. The DECLARED
      // toolchain must win.
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ name: "demo" }),
      );
      writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
      const npm = defaultToolchainSpec("node-npm");
      assert.ok(npm);
      assert.equal(depsInstallCommand(root), "CI=1 pnpm install --frozen-lockfile");
      assert.equal(
        depsInstallCommand(root, npm),
        "npm ci --no-audit --no-fund",
      );
      // Null/undefined declared keeps the sniffing behavior byte-for-byte.
      assert.equal(
        depsInstallCommand(root, null),
        "CI=1 pnpm install --frozen-lockfile",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("depsInstallCommand derives the declared pnpm frozen install with CI=1", () => {
    const root = mkdtempSync(join(tmpdir(), "sc-deps-declared-pnpm-"));
    try {
      // No lockfile at all: sniffing falls back to a non-frozen `pnpm install`.
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ name: "demo", packageManager: "pnpm@9" }),
      );
      const pnpm = defaultToolchainSpec("node-pnpm");
      assert.ok(pnpm);
      assert.equal(depsInstallCommand(root), "CI=1 pnpm install");
      assert.equal(
        depsInstallCommand(root, pnpm),
        "CI=1 pnpm install --frozen-lockfile",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
