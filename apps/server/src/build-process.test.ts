import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
  readBuildProcessEvidence,
  readProjectConfig,
} from "@slopcontrol/artifacts";
import type { LlmEndpoint } from "@slopcontrol/types";
import {
  configureProjectBuildProcess,
  onboardProjectBuildProcess,
  suggestComponentLibrary,
} from "./build-process.js";

const ENDPOINT: LlmEndpoint = {
  id: "test",
  label: "test",
  baseUrl: "http://llm.test/v1",
  apiType: "openai-chat",
  modelId: "test-model",
  capabilities: { chat: true, vision: false, imageGen: false },
};

const REGISTRY_META = {
  url: "http://127.0.0.1:4873/",
  port: 4873,
  authToken: "tok-onboard-1",
};

const LLM_RESULT = {
  toolchain: {
    kind: "node-pnpm",
    buildCmd: ["pnpm", "run", "build"],
    installCmd: ["pnpm", "install"],
    bumpVersionCmd: ["pnpm", "version", "{bump}", "--no-git-tag-version"],
    publishCmd: [
      "pnpm",
      "publish",
      "--registry",
      "{registryUrl}",
      "--no-git-checks",
    ],
    consumeUpdateCmd: ["pnpm", "add", "{dep}"],
    lockfiles: ["pnpm-lock.yaml"],
    registryEnvKeys: ["SLOPCONTROL_NPM_REGISTRY_URL"],
  },
  gaps: ["no Dockerfile registry wiring"],
  changes: [
    {
      op: "write_file",
      path: ".npmrc",
      content: "@jamroast:registry=http://127.0.0.1:4873/\n",
      rationale: "commit the literal loopback registry",
    },
  ],
  notes: "configured",
  confidence: "high",
};

function tmp(name: string): string {
  return mkdtempSync(join(tmpdir(), `sc-onboard-${name}-`));
}

function seedNodeProject(root: string): void {
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "@acme/widgets",
      version: "1.2.3",
      scripts: { build: "tsc -p tsconfig.json" },
    }),
    "utf-8",
  );
  writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: 9\n", "utf-8");
  writeFileSync(join(root, ".gitignore"), "node_modules\n.env\n", "utf-8");
}

function seedCargoProject(root: string, opts: { lock?: boolean } = {}): void {
  writeFileSync(
    join(root, "Cargo.toml"),
    '[package]\nname = "demo"\nversion = "0.1.0"\n',
    "utf-8",
  );
  if (opts.lock) {
    writeFileSync(join(root, "Cargo.lock"), "version = 4\n", "utf-8");
  }
  writeFileSync(join(root, ".gitignore"), "/target\n", "utf-8");
}

const NODE_MISRESOLUTION = {
  toolchain: {
    kind: "node-npm",
    buildCmd: ["npm", "run", "build"],
    installCmd: ["npm", "install"],
    frozenInstallCmd: ["npm", "ci"],
    bumpVersionCmd: ["npm", "version", "{bump}", "--no-git-tag-version"],
    publishCmd: ["npm", "publish", "--registry", "{registryUrl}"],
    lockfiles: ["package-lock.json"],
  },
  gaps: [],
  changes: [
    {
      op: "write_file",
      path: "package.json",
      content: JSON.stringify({ name: "demo", version: "0.1.0" }),
      rationale: "add a Node manifest",
    },
  ],
  notes: "mis-resolved as node",
  confidence: "high",
};

function mockLlm(reply: unknown): () => void {
  const fetchMock = mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(reply) } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
  );
  return () => fetchMock.mock.restore();
}

describe("suggestComponentLibrary", () => {
  it("flags scoped public packages, not apps or private packages", () => {
    const root = tmp("suggest");
    try {
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({
          name: "@acme/widgets",
          version: "1.0.0",
          scripts: { build: "tsc" },
        }),
        "utf-8",
      );
      assert.equal(suggestComponentLibrary(root), true);

      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({
          name: "@acme/widgets",
          private: true,
          scripts: { build: "tsc" },
        }),
        "utf-8",
      );
      assert.equal(suggestComponentLibrary(root), false);

      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ name: "my-app", scripts: { build: "tsc" } }),
        "utf-8",
      );
      assert.equal(suggestComponentLibrary(root), false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("onboardProjectBuildProcess", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    process.env.TEST_LLM_KEY = "k";
  });
  afterEach(() => {
    restore?.();
    restore = null;
    delete process.env.TEST_LLM_KEY;
  });

  it("configures, persists toolchain, injects registry env, records status", async () => {
    const root = tmp("happy");
    try {
      seedNodeProject(root);
      restore = mockLlm(LLM_RESULT);

      const report = await onboardProjectBuildProcess({
        projectRoot: root,
        endpoint: ENDPOINT,
        registryMeta: REGISTRY_META,
        componentLibrary: true,
      });

      assert.equal(report.status, "applied");
      assert.equal(report.toolchainKind, "node-pnpm");
      assert.equal(report.suggestedComponentLibrary, true);
      assert.ok(report.envFiles.includes(".env"));

      // LLM-proposed .npmrc was applied through the guardrails.
      const npmrc = readFileSync(join(root, ".npmrc"), "utf-8");
      assert.match(npmrc, /@jamroast:registry=http:\/\/127\.0\.0\.1:4873\//);

      // Toolchain + componentLibrary persisted to project config.
      const config = readProjectConfig(root);
      assert.equal(config.toolchain?.kind, "node-pnpm");
      assert.equal(config.componentLibrary, true);

      // Deterministic env injection (token allowed: .env is gitignored).
      const envBody = readFileSync(join(root, ".env"), "utf-8");
      assert.match(envBody, /SLOPCONTROL_NPM_REGISTRY_TOKEN=tok-onboard-1/);

      // Onboarding status recorded in evidence.
      const evidence = readBuildProcessEvidence(root);
      assert.equal(evidence?.onboarding, "applied");
      assert.ok(evidence?.lastOnboardAt);
      assert.equal(evidence?.origin, "llm");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("CI fallback never overwrites an existing workflow", async () => {
    const root = tmp("cipreserve");
    try {
      seedNodeProject(root);
      mkdirSync(join(root, ".github", "workflows"), { recursive: true });
      const rich = "# rich project pipeline\nname: CI\non: {push: {branches: [main]}}\n";
      writeFileSync(join(root, ".github", "workflows", "ci.yml"), rich, "utf-8");
      restore = mockLlm(LLM_RESULT); // touches .npmrc only, not workflows

      const report = await onboardProjectBuildProcess({
        projectRoot: root,
        endpoint: ENDPOINT,
        registryMeta: REGISTRY_META,
      });

      assert.equal(report.status, "applied");
      assert.equal(
        readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf-8"),
        rich,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("CI fallback generates ci.yml with npmrc secrets step when no workflow exists", async () => {
    const root = tmp("cigen");
    try {
      seedNodeProject(root);
      restore = mockLlm(LLM_RESULT);

      const report = await onboardProjectBuildProcess({
        projectRoot: root,
        endpoint: ENDPOINT,
        registryMeta: REGISTRY_META,
      });

      assert.equal(report.status, "applied");
      const ci = readFileSync(
        join(root, ".github", "workflows", "ci.yml"),
        "utf-8",
      );
      assert.match(ci, /Generate \.npmrc from SlopControl secrets/);
      assert.match(ci, /secrets\.SLOPCONTROL_NPM_REGISTRY_TOKEN/);
      const npmrcIdx = ci.indexOf("Generate .npmrc");
      const installIdx = ci.indexOf("- name: Install");
      assert.ok(npmrcIdx !== -1 && installIdx !== -1 && npmrcIdx < installIdx);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("records audit-only when the LLM reports low confidence", async () => {
    const root = tmp("lowconf");
    try {
      seedNodeProject(root);
      restore = mockLlm({ ...LLM_RESULT, confidence: "low" });

      const report = await onboardProjectBuildProcess({
        projectRoot: root,
        endpoint: ENDPOINT,
        registryMeta: REGISTRY_META,
      });

      assert.equal(report.status, "audit-only");
      const evidence = readBuildProcessEvidence(root);
      assert.equal(evidence?.onboarding, "audit-only");
      // Nothing applied: no .npmrc written by the LLM change.
      assert.throws(() => readFileSync(join(root, ".npmrc"), "utf-8"));
      // Env injection still runs — the contract is deterministic.
      assert.ok(report.envFiles.includes(".env"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("never throws: LLM failure records onboarding failed", async () => {
    const root = tmp("llmfail");
    try {
      seedNodeProject(root);
      const fetchMock = mock.method(globalThis, "fetch", async () => {
        throw new Error("llm offline");
      });
      restore = () => fetchMock.mock.restore();

      const report = await onboardProjectBuildProcess({
        projectRoot: root,
        endpoint: ENDPOINT,
        registryMeta: REGISTRY_META,
      });

      assert.equal(report.status, "failed");
      assert.ok(report.error);
      const evidence = readBuildProcessEvidence(root);
      assert.equal(evidence?.onboarding, "failed");
      assert.match(evidence?.notes ?? "", /onboarding failed/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("configureProjectBuildProcess guardrail", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });

  it("overrides an LLM node-* resolution for a Cargo-only project", async () => {
    const root = tmp("cargo-guard");
    try {
      seedCargoProject(root);
      restore = mockLlm(NODE_MISRESOLUTION);

      const report = await configureProjectBuildProcess({
        projectRoot: root,
        endpoint: ENDPOINT,
        runCommands: false,
      });

      assert.equal(report.result.toolchain.kind, "rust-cargo");
      assert.equal(
        report.result.changes.some(
          (c) => "path" in c && c.path === "package.json",
        ),
        false,
      );
      assert.equal(existsSync(join(root, "package.json")), false);

      const config = readProjectConfig(root);
      assert.equal(config.toolchain?.kind, "rust-cargo");
      assert.equal(config.toolchain?.bumpVersionCmd, undefined);
      assert.equal(config.toolchain?.publishCmd, undefined);
      assert.deepEqual(config.toolchain?.frozenInstallCmd, [
        "cargo",
        "fetch",
      ]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps the LLM node-* result when no detected kind has a default", async () => {
    const root = tmp("empty-guard");
    try {
      restore = mockLlm({ ...NODE_MISRESOLUTION, changes: [] });

      const report = await configureProjectBuildProcess({
        projectRoot: root,
        endpoint: ENDPOINT,
        runCommands: false,
      });

      assert.equal(report.result.toolchain.kind, "node-npm");
      assert.equal(readProjectConfig(root).toolchain?.kind, "node-npm");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
