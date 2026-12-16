import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { detectE2eInvocation, detectPackageManager } from "./e2e-detect.js";

function withTempProject(fn: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "sc-e2e-detect-"));
  try {
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function writeManifest(root: string, manifest: unknown): void {
  writeFileSync(
    join(root, "package.json"),
    typeof manifest === "string" ? manifest : JSON.stringify(manifest),
  );
}

describe("detectPackageManager", () => {
  it("prefers the packageManager field over lockfiles", () => {
    withTempProject((root) => {
      writeManifest(root, { packageManager: "yarn@4.1.0" });
      writeFileSync(join(root, "pnpm-lock.yaml"), "");
      assert.equal(detectPackageManager(root), "yarn");
    });
  });

  it("falls back to pnpm-lock.yaml before yarn.lock", () => {
    withTempProject((root) => {
      writeFileSync(join(root, "pnpm-lock.yaml"), "");
      writeFileSync(join(root, "yarn.lock"), "");
      assert.equal(detectPackageManager(root), "pnpm");
    });
  });

  it("falls back to yarn.lock", () => {
    withTempProject((root) => {
      writeFileSync(join(root, "yarn.lock"), "");
      assert.equal(detectPackageManager(root), "yarn");
    });
  });

  it("defaults to npm when nothing is declared", () => {
    withTempProject((root) => {
      writeManifest(root, {});
      assert.equal(detectPackageManager(root), "npm");
    });
  });

  it("defaults to npm when package.json is missing or malformed", () => {
    withTempProject((root) => {
      assert.equal(detectPackageManager(root), "npm");
      writeManifest(root, "{ not json");
      assert.equal(detectPackageManager(root), "npm");
    });
  });
});

describe("detectE2eInvocation", () => {
  it("runs the project's own e2eCommand verbatim (first in resolution order)", () => {
    withTempProject((root) => {
      // Even when a script and a Playwright config exist, the explicit
      // config wins — the project documented how to run its own suite.
      writeManifest(root, { scripts: { "test:e2e": "node e2e.js" } });
      writeFileSync(join(root, "playwright.config.ts"), "");
      assert.deepEqual(
        detectE2eInvocation(root, { e2eCommand: "  make e2e  " }),
        { kind: "command", command: "make e2e" },
      );
    });
  });

  it("ignores a blank e2eCommand and falls through", () => {
    withTempProject((root) => {
      writeManifest(root, { scripts: { "test:e2e": "node e2e.js" } });
      assert.deepEqual(detectE2eInvocation(root, { e2eCommand: "   " }), {
        kind: "command",
        command: "npm run test:e2e",
      });
    });
  });

  it("resolves a test:e2e script through the detected package manager", () => {
    withTempProject((root) => {
      writeManifest(root, { packageManager: "pnpm@11.13.1", scripts: { "test:e2e": "playwright test" } });
      assert.deepEqual(detectE2eInvocation(root), {
        kind: "command",
        command: "pnpm run test:e2e",
      });
    });
  });

  it("uses the lockfile package manager for a test:e2e script", () => {
    withTempProject((root) => {
      writeManifest(root, { scripts: { "test:e2e": "node e2e.js" } });
      writeFileSync(join(root, "pnpm-lock.yaml"), "");
      assert.deepEqual(detectE2eInvocation(root), {
        kind: "command",
        command: "pnpm run test:e2e",
      });
    });
  });

  it("resolves a Playwright config via the package manager's exec runner", () => {
    for (const file of [
      "playwright.config.ts",
      "playwright.config.js",
      "playwright.config.mjs",
      "playwright.config.cjs",
    ]) {
      withTempProject((root) => {
        writeFileSync(join(root, file), "");
        assert.deepEqual(detectE2eInvocation(root), {
          kind: "command",
          command: "npm exec playwright test",
        });
      });
    }
  });

  it("prefers a test:e2e script over a Playwright config", () => {
    withTempProject((root) => {
      writeManifest(root, { scripts: { "test:e2e": "node e2e.js" } });
      writeFileSync(join(root, "playwright.config.ts"), "");
      assert.deepEqual(detectE2eInvocation(root), {
        kind: "command",
        command: "npm run test:e2e",
      });
    });
  });

  it("falls through to the Playwright branch when test:e2e is not a string", () => {
    withTempProject((root) => {
      writeManifest(root, { scripts: { "test:e2e": ["playwright", "test"] } });
      writeFileSync(join(root, "playwright.config.js"), "");
      assert.deepEqual(detectE2eInvocation(root), {
        kind: "command",
        command: "npm exec playwright test",
      });
    });
  });

  it("returns none when test:e2e is not a string and no Playwright config exists", () => {
    withTempProject((root) => {
      writeManifest(root, { scripts: { "test:e2e": 42 } });
      assert.deepEqual(detectE2eInvocation(root), { kind: "none" });
    });
  });

  it("returns none for a project with no E2E entrypoint", () => {
    withTempProject((root) => {
      writeManifest(root, { scripts: { test: "node --test" } });
      assert.deepEqual(detectE2eInvocation(root), { kind: "none" });
    });
  });

  it("never throws on a missing package.json", () => {
    withTempProject((root) => {
      assert.deepEqual(detectE2eInvocation(root), { kind: "none" });
      // ...and still honours an explicit e2eCommand without a manifest.
      assert.deepEqual(detectE2eInvocation(root, { e2eCommand: "make e2e" }), {
        kind: "command",
        command: "make e2e",
      });
    });
  });

  it("never throws on a malformed package.json", () => {
    withTempProject((root) => {
      writeManifest(root, "{ this is not json");
      assert.deepEqual(detectE2eInvocation(root), { kind: "none" });
    });
  });

  it("is deterministic — repeated calls resolve identically", () => {
    withTempProject((root) => {
      writeManifest(root, { scripts: { "test:e2e": "node e2e.js" } });
      const first = detectE2eInvocation(root);
      const second = detectE2eInvocation(root);
      assert.deepEqual(first, second);
      assert.deepEqual(first, { kind: "command", command: "npm run test:e2e" });
    });
  });
});
