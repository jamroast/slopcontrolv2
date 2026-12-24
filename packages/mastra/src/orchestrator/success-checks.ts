/** Shell command runners and PHASE.md success checks. */
import {
  type NarrationJudgeFn,
} from "./ask-stream.js";
import {
  depsInstallCommand,
  needsDepsInstall,
} from "./deps-install.js";
import {
  attemptVerifyRecovery,
} from "./verify-recovery.js";
import {
  type BuildFailureDiagnosisInput,
  type ClaimProofJudgeFn,
  type ClassifyVerifyFailureFn,
  type FailureDiagnosis,
  SLOPCONTROL_TEST_SERVICES_ENV,
  SLOPCONTROL_TEST_SERVICES_READY_ENV,
  applyHostVerifyEnvOverlay,
  automatedCheckReportedFailure,
  buildFailureDiagnosis,
  buildFailureDiagnosisAsync,
  checkCellLabel,
  collectImplementationStyleEvidence,
  componentStyleClassNames,
  createDefaultCheckRegistry,
  detectE2eInvocation,
  ensureTestServices,
  extractCheckCells,
  fileChangesDeclaresProductCode,
  isDatabasePhase,
  isMissingNodeBinFailure,
  mergeEnvOverlay,
  readDesignPackComponentStyles,
  readPhaseDesignPack,
  readProjectConfig,
  resolveLlmTestEnvWithProbe,
  resolveProjectEnv,
  resolveProjectToolchain,
  runVerifyPreflight,
  scrubIsolationKeysFromEnvRecord,
  scrubIsolationKeysFromProcessEnv,
  validatePhaseDocForDev,
  validateRuntimeClaimProofs,
  validateRuntimeClaimProofsAsync,
  verifyDatabaseArtifacts,
  verifyOllamaCloudChatAccess,
  verifyOllamaCloudModelIds,
} from "@slopcontrol/artifacts";
import {
  type LlmRegistry,
  classifyHostVerifyEnvViaLlm,
  classifyVerifyFailureViaLlm,
  judgeClaimProofViaLlm,
  judgeImplementationHonorViaLlm,
  judgeNarrationOnlyViaLlm,
} from "@slopcontrol/llm";
import {
  type Project,
  type Run,
  log as slog,
} from "@slopcontrol/types";
import { exec, spawn } from "node:child_process";
import { promisify } from "node:util";
import {
  existsSync,
} from "node:fs";
import {
  join,
} from "node:path";

const execAsync = promisify(exec);

export type CommandRunner = (
  command: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
) => Promise<{ output: string; exitCode: number }>;

/**
 * Default wall-clock budget for verify/check commands (ms).
 *
 * A real workspace `testCommand` (this repo's own full suite) runs ~65s on a
 * warm machine, so the old 60s ceiling killed a passing suite with exit 124
 * (CHECK_TIMEOUT) and got misread as a hung check. 300s keeps checks bounded
 * while leaving headroom for cold caches/slow CI. Override per host with
 * `SLOPCONTROL_CHECK_MS`.
 */
export const DEFAULT_CHECK_TIMEOUT_MS = 300_000;

export function resolveCheckTimeoutMs(): number {
  const n = Number(process.env.SLOPCONTROL_CHECK_MS ?? DEFAULT_CHECK_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_CHECK_TIMEOUT_MS;
}

/**
 * Run a shell command with a wall-clock budget. On timeout, kills the process
 * group (Unix) and returns exit 124 with a CHECK_TIMEOUT marker.
 */
export async function runCommandWithTimeout(
  command: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
  timeoutMs: number = resolveCheckTimeoutMs(),
): Promise<{ output: string; exitCode: number }> {
  if (!timeoutMs || timeoutMs <= 0) {
    return runCommand(command, cwd, env);
  }

  return new Promise((resolve) => {
    let settled = false;
    const chunks: Buffer[] = [];
    const child = spawn("/bin/sh", ["-c", command], {
      cwd,
      env: { ...process.env, ...(env ?? {}) },
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });

    const append = (d: Buffer) => {
      chunks.push(d);
    };
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);

    const finish = (exitCode: number, extra = "") => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        output: Buffer.concat(chunks).toString("utf8") + extra,
        exitCode,
      });
    };

    const timer = setTimeout(() => {
      const pid = child.pid;
      if (pid != null) {
        try {
          if (process.platform !== "win32") {
            process.kill(-pid, "SIGKILL");
          } else {
            child.kill("SIGKILL");
          }
        } catch {
          try {
            child.kill("SIGKILL");
          } catch {
            /* ignore */
          }
        }
      }
      finish(124, `\nCHECK_TIMEOUT after ${timeoutMs}ms\n`);
    }, timeoutMs);

    child.on("error", (err) => {
      finish(1, `\n${err.message}\n`);
    });
    child.on("close", (code) => {
      finish(code ?? 1);
    });
  });
}

/** Wrap a runner with a wall-clock budget (process-group kill for default path). */
export function withCommandTimeout(
  runner: CommandRunner,
  timeoutMs: number = resolveCheckTimeoutMs(),
): CommandRunner {
  return async (command, cwd, env) => {
    if (!timeoutMs || timeoutMs <= 0) {
      return runner(command, cwd, env);
    }
    if (runner === runCommand) {
      return runCommandWithTimeout(command, cwd, env, timeoutMs);
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        runner(command, cwd, env).finally(() => {
          if (timer) clearTimeout(timer);
        }),
        new Promise<{ output: string; exitCode: number }>((resolve) => {
          timer = setTimeout(() => {
            resolve({
              output: `CHECK_TIMEOUT after ${timeoutMs}ms\n`,
              exitCode: 124,
            });
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

export async function runCommand(
  command: string,
  cwd: string,
  env?: NodeJS.ProcessEnv,
): Promise<{ output: string; exitCode: number }> {
  try {
    const { stdout, stderr } = await execAsync(command, {
      cwd,
      maxBuffer: 10 * 1024 * 1024,
      env: env ?? process.env,
    });
    return { output: stdout + stderr, exitCode: 0 };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; code?: number };
    return {
      output: (err.stdout ?? "") + (err.stderr ?? ""),
      exitCode: err.code ?? 1,
    };
  }
}

/** Wrap a runner so every invocation gets the LLM test env overlay. */
export function withEnvOverlay(
  runner: CommandRunner,
  overlay: Record<string, string>,
): CommandRunner {
  return (command, cwd, env) =>
    runner(command, cwd, mergeEnvOverlay(env ?? process.env, overlay));
}

async function runBuild(
  project: Project,
  cwd: string,
  runner: CommandRunner = runCommand,
): Promise<{ output: string; exitCode: number }> {
  const config = readProjectConfig(project.rootPath);
  // Fast-fail precondition: a worktree that lost its manifest (e.g. only
  // .env*/phase docs survived) must not reach the build command, where it
  // surfaces as an opaque `npm` ENOENT / exit 254. Name the worktree path and
  // the missing manifest explicitly instead. `verify`-only paths never reach
  // runBuild (the build step runs for mode full/build only).
  if (!existsSync(join(cwd, "package.json"))) {
    return {
      output: [
        "Build precondition failed: no package.json in the worktree.",
        `worktree: ${cwd}`,
        "missing manifest: package.json",
        `buildCommand not run: ${config.buildCommand}`,
        "Re-provision the phase worktree so it contains the project manifest, then retry.",
        "(A worktree missing package.json cannot build — do not symlink or copy it from the main tree.)",
      ].join("\n"),
      exitCode: 1,
    };
  }
  return runner(config.buildCommand, cwd);
}

export type SuccessCheckMode = "full" | "verify" | "build";

export type SuccessCheckStep = {
  name: string;
  command?: string;
  exitCode: number;
  output: string;
};

export type SuccessCheckResult = {
  ok: boolean;
  /** Full concatenated log (for check dumps). */
  output: string;
  steps: SuccessCheckStep[];
  firstFailure?: SuccessCheckStep;
  /** Short card for agents: failing step + exit + last lines of that step only. */
  summary: string;
  /** Structural flag: harness recovery already ran this verify pass. */
  recoveryAttempted?: boolean;
};

function lastNLines(text: string, n: number): string {
  const lines = (text ?? "").replace(/\r\n/g, "\n").split("\n");
  return lines.slice(-n).join("\n");
}

export function buildCheckSummary(
  ok: boolean,
  steps: SuccessCheckStep[],
  firstFailure?: SuccessCheckStep,
): string {
  if (ok) {
    return `Verify OK (${steps.length} steps).`;
  }
  if (!firstFailure) {
    return "Verify failed (no step detail).";
  }
  return [
    `FAILING STEP: ${firstFailure.name}`,
    firstFailure.command
      ? `command: ${firstFailure.command.slice(0, 200)}`
      : null,
    `exitCode: ${firstFailure.exitCode}`,
    "",
    lastNLines(firstFailure.output, 40),
  ]
    .filter((l) => l !== null)
    .join("\n");
}

function failResult(
  parts: string[],
  steps: SuccessCheckStep[],
  failure: SuccessCheckStep,
): SuccessCheckResult {
  const stepsWithFailure = [...steps, failure];
  const output = [...parts, `${failure.name}${failure.command ? ` (${failure.command})` : ""}:\n${failure.output}`].join(
    "\n\n",
  );
  return {
    ok: false,
    output,
    steps: stepsWithFailure,
    firstFailure: failure,
    summary: buildCheckSummary(false, stepsWithFailure, failure),
  };
}

/** Cwd where verify failed — root for post-merge steps, worktree otherwise. */
export function verifyCwdForFailureStep(
  step: SuccessCheckStep,
  projectRoot: string,
  worktreePath: string,
): string {
  if (/^post-merge-root-verify/i.test(step.name)) return projectRoot;
  return worktreePath;
}

export function mergeRecoveryIntoChecks(
  checks: SuccessCheckResult,
  recoveryLog: string,
): SuccessCheckResult {
  const mergedOutput = `${checks.output}\n\n${recoveryLog}`;
  const firstFailure = checks.firstFailure
    ? {
        ...checks.firstFailure,
        output: `${checks.firstFailure.output}\n\n${recoveryLog}`,
      }
    : checks.firstFailure;
  return {
    ...checks,
    recoveryAttempted: true,
    output: mergedOutput,
    firstFailure,
  };
}

export function isExit127CommandNotFoundFailure(
  checks: SuccessCheckResult,
): boolean {
  const fail = checks.firstFailure;
  if (!fail) return false;
  // Only auto deps-install for missing package bins — not host utilities (timeout).
  return isMissingNodeBinFailure({
    name: fail.name,
    command: fail.command,
    exitCode: fail.exitCode,
    output: fail.output,
  });
}

/**
 * Gates for marking development complete.
 * - full: build + phase-doc validation + tests + automated checks + verify + DB
 * - build: build + phase-doc validation only (legacy / explicit callers)
 * - verify: tests + automated checks + verify + DB (project root after merge)
 */
export async function runSuccessChecks(
  project: Project,
  phaseDoc: string,
  cwd: string,
  opts?: {
    mode?: SuccessCheckMode;
    runner?: CommandRunner;
    /** Skip PHASE.md Automated Checks presence validation (default false) */
    skipPhaseDocValidation?: boolean;
    /**
     * Worktree full gate already passed — root verify is confirmatory only
     * (testCommand + env; skip duplicate PHASE automated checks / smoke).
     */
    confirmatory?: boolean;
    /**
     * Always run package-manager install before testCommand (e.g. post-merge
     * root verify — gitignored node_modules never arrives via merge).
     */
    forceDepsInstall?: boolean;
    /**
     * Verify mode only: run the project build before testCommand.
     *
     * Post-merge root confirmation needs this. Build output (`dist`) is
     * gitignored, so a merge never carries it: the root tree keeps whatever the
     * last local build produced, and tests that import sibling workspace
     * packages then fail on exports the merged sources already have ("does not
     * provide an export named ..."). Rebuilding on the root first makes the
     * confirmatory verify self-consistent instead of failing on stale,
     * merge-invisible artifacts.
     */
    rebuildBeforeTest?: boolean;
    /** When set, claim-vs-proof can read phase design ACCEPTANCE / mock. */
    phaseId?: string;
    /** When set, claim-vs-proof gate issues are refined by the LLM judge. */
    registry?: LlmRegistry;
    /** True after one verify-recovery re-run to prevent loops. */
    recoveryAttempted?: boolean;
  },
): Promise<SuccessCheckResult> {
  const mode = opts?.mode ?? "full";
  const config = readProjectConfig(project.rootPath);
  // The DECLARED build toolchain wins over on-disk lockfile sniffing: an npm
  // project must not be installed with pnpm (which would mint a stray
  // pnpm-lock.yaml) just because a lockfile is lying around. `source ===
  // "none"` resolves to null → helpers fall back to sniffing.
  const declaredToolchain = resolveProjectToolchain({
    projectRoot: project.rootPath,
    configured: config.toolchain,
  }).spec;
  const parts: string[] = [];
  const steps: SuccessCheckStep[] = [];
  const runBuildStep = mode === "full" || mode === "build";
  const rebuildForVerify =
    mode === "verify" && opts?.rebuildBeforeTest === true;
  const runTestStep = mode === "full" || mode === "verify";

  // Resolve full project env + LLM test profile (technology-agnostic passthrough).
  let llmOverlay: Record<string, string> = {};
  let baseRunner = opts?.runner ?? runCommand;
  let runner = baseRunner;
  if (runTestStep) {
    const projectEnv = resolveProjectEnv({
      projectRoot: project.rootPath,
      config,
      processEnv:
        mode === "verify"
          ? scrubIsolationKeysFromProcessEnv(process.env)
          : process.env,
    });
    const llm = await resolveLlmTestEnvWithProbe({
      projectRoot: project.rootPath,
      config,
    });
    // LLM profile overlay wins for its keys; project env provides everything else
    llmOverlay = { ...projectEnv.env, ...llm.env };
    if (mode === "verify") {
      llmOverlay = scrubIsolationKeysFromEnvRecord(llmOverlay);
    }
    if (mode === "verify" || mode === "full") {
      // LLM evaluates which env values point at compose-internal services;
      // deterministic validation applies only accepted rewrites. Fail closed
      // (no overlay) when the classification role is unbound.
      const evaluateHostEnv = (() => {
        try {
          const { endpoint, modelId } =
            opts?.registry?.resolveEndpointForRole("classification") ?? {};
          if (!endpoint) return undefined;
          return (input: {
            env: Record<string, string>;
            services: string[];
            publishedPorts: Record<string, number>;
            canonicalDbPort: number;
          }) =>
            classifyHostVerifyEnvViaLlm({
              endpoint,
              modelId,
              env: input.env,
              services: input.services,
              publishedPorts: input.publishedPorts,
              canonicalDbPort: input.canonicalDbPort,
              timeoutMs: 90_000,
            });
        } catch {
          return undefined;
        }
      })();
      const hostOverlay = await applyHostVerifyEnvOverlay(
        project.rootPath,
        llmOverlay,
        evaluateHostEnv,
      );
      llmOverlay = hostOverlay.env;
      for (const note of hostOverlay.notes) {
        parts.push(`Env note: ${note}`);
      }
    }
    // Wall-clock budget for deps/test/Automated Checks (not build — that keeps baseRunner).
    const budgetMs = resolveCheckTimeoutMs();
    const budgetedBase: CommandRunner =
      baseRunner === runCommand
        ? (command, cwd, env) =>
            runCommandWithTimeout(command, cwd, env, budgetMs)
        : withCommandTimeout(baseRunner, budgetMs);
    runner = withEnvOverlay(budgetedBase, llmOverlay);
    parts.push(
      [
        `Project env: ${Object.keys(projectEnv.env).length} key(s) from [${projectEnv.fromFiles.join(", ") || "none"}]`,
        ...projectEnv.notes.map((n) => `Env note: ${n}`),
        `LLM test profile: ${llm.profile} (source=${llm.source})`,
        llm.probeOk
          ? `LLM probe: ${llm.probeDetail}`
          : `LLM probe failed → fixture fallback: ${llm.probeDetail}`,
        ...llm.notes.map((n) => `LLM note: ${n}`),
      ].join("\n"),
    );
    steps.push({
      name: "project-env",
      exitCode: 0,
      output: parts[parts.length - 1] ?? "",
    });
  }

  // Install when node_modules is missing/stale or forceDepsInstall — before
  // build (worktree build gate) and before tests (verify). At most once per pass.
  let depsInstalledThisPass = false;
  const tryDepsInstall = async (): Promise<SuccessCheckResult | null> => {
    if (depsInstalledThisPass) return null;
    if (
      !needsDepsInstall(cwd, {
        force: opts?.forceDepsInstall === true,
        declared: declaredToolchain ?? undefined,
      })
    ) {
      return null;
    }
    const installCmd = depsInstallCommand(cwd, declaredToolchain ?? undefined);
    const install = await runner(installCmd, cwd);
    const installStep: SuccessCheckStep = {
      name: "deps-install",
      command: installCmd,
      exitCode: install.exitCode,
      output: install.output,
    };
    parts.push(`deps-install (${installCmd}):\n${install.output.slice(-2000)}`);
    if (install.exitCode !== 0) {
      const failureStep: SuccessCheckStep = {
        ...installStep,
        output: `Dependency install failed.\n${install.output}`,
      };
      if (!opts?.recoveryAttempted && opts?.registry) {
        // Classify the install failure (LLM) to decide recovery eligibility —
        // never a step-name regex.
        const installDiagnosis = await diagnoseVerifyFailureLlmFirst(
          opts.registry,
          {
            output: failureStep.output,
            firstFailure: failureStep,
            sourcePhaseId: opts?.phaseId,
          },
        );
        const recovery = await attemptVerifyRecovery({
          projectRoot: project.rootPath,
          verifyCwd: cwd,
          step: failureStep,
          registry: opts.registry,
          diagnosis: installDiagnosis,
        });
        if (recovery.kind === "executed" && recovery.exitCode === 0) {
          return runSuccessChecks(project, phaseDoc, cwd, {
            ...opts,
            recoveryAttempted: true,
          });
        }
        if (recovery.kind === "executed" || recovery.kind === "rejected") {
          return {
            ...failResult(parts.slice(0, -1), steps, {
              ...failureStep,
              output: `${failureStep.output}\n\n${recovery.log}`,
            }),
            recoveryAttempted: true,
          };
        }
        // skipped / not_applicable / investigate_failed — surface the reason so
        // operator-facing suggestions can explain why recovery did not run.
        const reason =
          recovery.kind === "not_applicable"
            ? "not a harness-recoverable step"
            : recovery.reason;
        // NB: must not contain VERIFY_RECOVERY_MARKER — that string drives the
        // exhausted-recovery block path in the develop loop.
        return failResult(parts.slice(0, -1), steps, {
          ...failureStep,
          output: `${failureStep.output}\n\nVerify harness recovery skipped — ${reason}`,
        });
      }
      return failResult(parts.slice(0, -1), steps, failureStep);
    }
    steps.push(installStep);
    depsInstalledThisPass = true;
    return null;
  };

  if (runBuildStep || rebuildForVerify) {
    const installFail = await tryDepsInstall();
    if (installFail) return installFail;
    const build = await runBuild(project, cwd, baseRunner);
    const step: SuccessCheckStep = {
      name: "build",
      command: config.buildCommand,
      exitCode: build.exitCode,
      output: build.output,
    };
    if (build.exitCode !== 0) {
      return failResult(parts, steps, {
        ...step,
        output: `Build failed.\n${build.output}`,
      });
    }
    steps.push(step);
    parts.push(`Build OK.\n${build.output.slice(-500)}`);
  }

  if (!opts?.skipPhaseDocValidation) {
    const phaseGate = validatePhaseDocForDev(phaseDoc, {
      projectRoot: project.rootPath,
      phaseId: opts?.phaseId,
    });
    const refined = opts?.registry
      ? await refineClaimProofGateIssues(
          opts.registry,
          phaseDoc,
          phaseGate.issues,
          { projectRoot: project.rootPath, phaseId: opts?.phaseId },
        )
      : { issues: phaseGate.issues, warnings: [] as string[] };
    if (refined.issues.length > 0) {
      const msg = `PHASE.md validation failed:\n${refined.issues.map((i) => `- ${i}`).join("\n")}`;
      parts.push(msg);
      return failResult(parts, steps, {
        name: "phase-doc-validation",
        exitCode: 1,
        output: msg,
      });
    }
  }

  if (mode === "build") {
    parts.push(
      "Worktree build gate OK (tests deferred to project root after merge).",
    );
    return {
      ok: true,
      output: parts.join("\n\n"),
      steps,
      summary: buildCheckSummary(true, steps),
    };
  }

  if (runTestStep) {
    const preflight = await runVerifyPreflight(
      cwd,
      config.verifyPreflightCommand,
      runner,
    );
    parts.push(preflight.output);
    const pfStep: SuccessCheckStep = {
      name: "verify-preflight",
      command: config.verifyPreflightCommand,
      exitCode: preflight.ok ? 0 : 1,
      output: preflight.output,
    };
    steps.push(pfStep);
    if (!preflight.ok) {
      return failResult(parts.slice(0, -1), steps.slice(0, -1), pfStep);
    }
  }

  // Verify-only (no build): still install before test/checks.
  let testServicesEnv: Record<string, string> = {};
  if (runTestStep) {
    const installFail = await tryDepsInstall();
    if (installFail) return installFail;

    // Bring up declared/infra test backing services (db, redis, …) so a
    // stopped container does not fail tests with ECONNREFUSED.
    if (opts?.runner === undefined) {
      const svc = await ensureTestServices({
        projectRoot: project.rootPath,
        configured: config.testServices,
      });
      if (svc.attempted) {
        const step: SuccessCheckStep = {
          name: "test-services",
          command: `docker compose up -d --wait ${svc.services.join(" ")}`,
          exitCode: svc.ok ? 0 : 1,
          output: svc.detail,
        };
        parts.push(`test-services: ${svc.detail}`);
        steps.push(step);
        if (!svc.ok) {
          return failResult(parts.slice(0, -1), steps.slice(0, -1), step);
        }
        // Expose to PHASE Automated Checks: infra is already up — do not
        // `docker compose up` these services again inside check cells.
        testServicesEnv = {
          [SLOPCONTROL_TEST_SERVICES_READY_ENV]: "1",
          [SLOPCONTROL_TEST_SERVICES_ENV]: svc.services.join(","),
        };
      }
    }
  }

  if (
    runTestStep &&
    config.runTestsOnComplete !== false &&
    config.testCommand?.trim()
  ) {
    const tests = await runner(config.testCommand, cwd);
    const step: SuccessCheckStep = {
      name: "testCommand",
      command: config.testCommand,
      exitCode: tests.exitCode,
      output: tests.output,
    };
    parts.push(`testCommand (${config.testCommand}):\n${tests.output}`);
    if (tests.exitCode !== 0) {
      return failResult(
        parts.slice(0, -1),
        steps,
        step,
      );
    }
    steps.push(step);
  }

  // Browser E2E suite: resolved generically (project e2eCommand → test:e2e
  // script → Playwright config). Runs in BOTH the worktree full gate and the
  // post-merge confirmatory root verify — a project's browser specs must not
  // merge unrun. A failing suite fails verify; no entrypoint only notes it.
  if (runTestStep && config.runTestsOnComplete !== false) {
    const e2e = detectE2eInvocation(cwd, config);
    if (e2e.kind === "command") {
      const e2eRun = await runner(e2e.command, cwd);
      const step: SuccessCheckStep = {
        name: "e2e",
        command: e2e.command,
        exitCode: e2eRun.exitCode,
        output: e2eRun.output,
      };
      parts.push(`e2e (${e2e.command}):\n${e2eRun.output}`);
      if (e2eRun.exitCode !== 0) {
        return failResult(parts.slice(0, -1), steps, step);
      }
      steps.push(step);
    } else {
      const note =
        "E2E suite skipped: no E2E entrypoint detected — no e2eCommand configured, no test:e2e script in package.json, and no Playwright config file present (the project has no browser E2E suite to run).";
      parts.push(note);
      steps.push({ name: "e2e", exitCode: 0, output: note });
    }
  }

  if (runTestStep && opts?.confirmatory) {
    parts.push(
      "Confirmatory root verify — worktree full gate already passed; running testCommand with root env overlay (skipping duplicate PHASE Automated Checks / verifyCommand / LLM smoke).",
    );
    steps.push({
      name: "confirmatory-root-verify",
      exitCode: 0,
      output: parts[parts.length - 1] ?? "",
    });
  }

  if (runTestStep && !opts?.confirmatory) {
    const cells = extractCheckCells(phaseDoc);
    // Guard: zero check cells for a phase that declares product code = a
    // green verify that proves nothing (deliverables can ship unchecked).
    if (cells.length === 0 && fileChangesDeclaresProductCode(phaseDoc)) {
      const emptySuite: SuccessCheckStep = {
        name: "automatedCheck-empty-suite",
        command: "<none>",
        exitCode: 1,
        output:
          "Phase declares file changes in ## File Changes but ## Automated Checks has zero runnable cells — passing is vacuous. Add at least one finite automated check covering the declared change (per the phase check-authoring rules), or the revision must declare the phase code-free in ## File Changes.",
      };
      parts.push(
        "Automated Checks EMPTY-SUITE REJECTED: zero check cells with declared product changes.",
      );
      return failResult(parts, steps, emptySuite);
    }
    const checkRegistry = createDefaultCheckRegistry(runner);
    const checkEnv = {
      ...(Object.keys(llmOverlay).length > 0
        ? mergeEnvOverlay(process.env, llmOverlay)
        : process.env),
      ...testServicesEnv,
    } as NodeJS.ProcessEnv;
    for (const cell of cells) {
      const label = checkCellLabel(cell);
      const result = await checkRegistry.run(cell, {
        cwd,
        env: checkEnv,
      });
      // Attribution: multi-line cells must surface the FULL body on failure —
      // labeling by the first line alone misattributes the failing command
      // and sends the failure classifier chasing the wrong cause.
      const bodyLines = cell.body.split("\n").filter((l) => l.trim()).length;
      const fullBody = cell.body.trim().slice(0, 600);
      const stepCommand =
        bodyLines > 1 ? `${label}\n--- full check body ---\n${fullBody}` : label;
      const step: SuccessCheckStep = {
        name: "automatedCheck",
        command: stepCommand,
        exitCode: result.exitCode,
        output: result.output,
      };
      parts.push(`automatedCheck (${label}):\n${result.output}`);
      if (result.exitCode !== 0) {
        if (bodyLines > 1) {
          step.output = [
            result.output,
            `Check cell (${bodyLines} lines) exited ${result.exitCode}; the failing line is the LAST command before any || exit 1 / echo — full body above.`,
          ].join("\n");
        }
        return failResult(parts.slice(0, -1), steps, step);
      }
      if (automatedCheckReportedFailure(result.output)) {
        const soft: SuccessCheckStep = {
          name: "automatedCheck-soft-fail",
          command: label,
          exitCode: 1,
          output: [
            result.output,
            `Automated check printed FAIL (exit was ${result.exitCode}). Prefer \`|| exit 1\` instead of \`|| echo FAIL\`.`,
          ].join("\n"),
        };
        return failResult(parts.slice(0, -1), steps, soft);
      }
      steps.push(step);
    }
    if (cells.length > 0) {
      parts.push(`Automated Checks OK (${cells.length}).`);
    }

    // Post-implementation honor judge: design-bound phases whose pack carries
    // component styles get an LLM fidelity verdict after the deterministic
    // checks pass. Fails open when the judge/endpoint is unavailable.
    if (opts?.phaseId && opts.registry) {
      const honorPack = readPhaseDesignPack(project.rootPath, opts.phaseId);
      const honorStyles = readDesignPackComponentStyles(
        project.rootPath,
        honorPack,
      );
      if (honorPack && honorStyles.length > 0) {
        try {
          const { endpoint, modelId } =
            opts.registry.resolveEndpointForRole("classification") ?? {};
          if (endpoint) {
            const classes = [
              ...new Set(
                honorStyles.flatMap((s) => componentStyleClassNames(s.css)),
              ),
            ];
            const evidence = collectImplementationStyleEvidence({
              root: cwd,
              classes,
            });
            const verdict = await judgeImplementationHonorViaLlm({
              endpoint,
              modelId,
              elementIds: honorStyles.map((s) => s.elementId),
              mockSnippets: honorStyles
                .map(
                  (s) =>
                    `### ${s.elementId}@${s.version} (${s.cssPath})\n${s.css}`,
                )
                .join("\n\n"),
              implementationSnippets: evidence,
            });
            const honorOutput = [
              `fidelity=${verdict.fidelity} confidence=${verdict.confidence}`,
              verdict.notes.trim(),
              verdict.missingStyles.length
                ? `missing styles: ${verdict.missingStyles.join("; ")}`
                : "",
              verdict.missingTokens.length
                ? `missing tokens: ${verdict.missingTokens.join("; ")}`
                : "",
            ]
              .filter(Boolean)
              .join("\n");
            parts.push(`Implementation honor:\n${honorOutput}`);
            if (verdict.fidelity === "low" && verdict.confidence === "high") {
              return failResult(parts.slice(0, -1), steps, {
                name: "implementation-honor",
                exitCode: 1,
                output: [
                  honorOutput,
                  "The implementation does not carry the accepted mock's component styling. Port the element styles.css rules (listed above) into the consumer instead of approximating with generic utility classes.",
                ].join("\n"),
              });
            }
            steps.push({
              name: "implementation-honor",
              exitCode: 0,
              output: honorOutput,
            });
          }
        } catch (error) {
          // Fail open — deterministic checks remain the hard gate.
          parts.push(
            `Implementation honor judge skipped (${error instanceof Error ? error.message : String(error)}).`,
          );
        }
      }
    }

    if (config.verifyCommand?.trim()) {
      const verify = await runner(config.verifyCommand, cwd);
      const step: SuccessCheckStep = {
        name: "verifyCommand",
        command: config.verifyCommand,
        exitCode: verify.exitCode,
        output: verify.output,
      };
      parts.push(`verifyCommand:\n${verify.output}`);
      if (verify.exitCode !== 0) {
        return failResult(parts.slice(0, -1), steps, step);
      }
      steps.push(step);
    }

    const smokeMode = config.llmSmokeMode ?? "off";
    if (smokeMode === "off") {
      const msg =
        "LLM chat smoke skipped (llmSmokeMode=off). Tests use llmTestProfile overlay — not free-tier Ollama Cloud.";
      parts.push(msg);
      steps.push({ name: "ollama-chat-smoke", exitCode: 0, output: msg });
    } else if (smokeMode === "live") {
      const ollamaModels = verifyOllamaCloudModelIds(project.rootPath);
      parts.push(ollamaModels.output);
      if (!ollamaModels.ok) {
        return failResult(parts.slice(0, -1), steps, {
          name: "ollama-model-ids",
          exitCode: 1,
          output: ollamaModels.output,
        });
      }
      steps.push({
        name: "ollama-model-ids",
        exitCode: 0,
        output: ollamaModels.output,
      });

      const smoke = await verifyOllamaCloudChatAccess(project.rootPath, {
        label: "Ollama Cloud live smoke",
      });
      parts.push(smoke.output);
      if (!smoke.ok) {
        return failResult(parts.slice(0, -1), steps, {
          name: "ollama-chat-smoke",
          exitCode: 1,
          output: smoke.output,
        });
      }
      steps.push({
        name: "ollama-chat-smoke",
        exitCode: 0,
        output: smoke.output,
      });
    } else {
      // local smoke against resolved test env
      const smoke = await verifyOllamaCloudChatAccess(project.rootPath, {
        env: llmOverlay,
        label: "Ollama local test smoke",
      });
      parts.push(smoke.output);
      if (!smoke.ok) {
        return failResult(parts.slice(0, -1), steps, {
          name: "ollama-chat-smoke",
          exitCode: 1,
          output: smoke.output,
        });
      }
      steps.push({
        name: "ollama-chat-smoke",
        exitCode: 0,
        output: smoke.output,
      });
    }
  }

  if (runTestStep && opts?.confirmatory && isDatabasePhase(phaseDoc)) {
    parts.push(
      "Confirmatory root verify: database-artifacts check skipped (worktree full gate already passed).",
    );
    steps.push({
      name: "database-artifacts",
      exitCode: 0,
      output: parts[parts.length - 1] ?? "",
    });
  } else if (isDatabasePhase(phaseDoc)) {
    const db = verifyDatabaseArtifacts(cwd);
    parts.push(db.output);
    if (!db.ok) {
      const dbMain = verifyDatabaseArtifacts(project.rootPath);
      parts.push(`main tree: ${dbMain.output}`);
      if (!dbMain.ok) {
        return failResult(parts.slice(0, -2), steps, {
          name: "database-artifacts",
          exitCode: 1,
          output: `${db.output}\nmain tree: ${dbMain.output}`,
        });
      }
    }
    steps.push({
      name: "database-artifacts",
      exitCode: 0,
      output: db.output,
    });
  }

  return {
    ok: true,
    output: parts.join("\n\n"),
    steps,
    summary: buildCheckSummary(true, steps),
  };
}

/** Bind the LLM verify-failure classifier to the classification role; null when unbound. */
function tryBindVerifyFailureClassifier(
  registry: LlmRegistry,
): ClassifyVerifyFailureFn | null {
  try {
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    return (input) =>
      classifyVerifyFailureViaLlm({
        endpoint,
        modelId,
        output: input.output,
        stepName: input.stepName,
        command: input.command,
        exitCode: input.exitCode,
        signals: input.signals,
        timeoutMs: 90_000,
      });
  } catch {
    return null;
  }
}

/**
 * LLM-first failure diagnosis: deterministic fast-path → LLM classifier →
 * regex-tree fallback. Falls back to the fully sync path when no
 * classification endpoint is bound.
 */
export async function diagnoseVerifyFailureLlmFirst(
  registry: LlmRegistry,
  input: BuildFailureDiagnosisInput,
): Promise<FailureDiagnosis> {
  const classifyFn = tryBindVerifyFailureClassifier(registry);
  if (!classifyFn) return buildFailureDiagnosis(input);
  const diagnosis = await buildFailureDiagnosisAsync(input, { classifyFn });
  const tags = diagnosis.tags ?? [];
  if (tags.includes("llm-fallback")) {
    slog.warn("verify", "failure classification LLM failed; regex fallback", {
      class: diagnosis.class,
      fingerprint: diagnosis.fingerprint,
    });
  } else if (tags.includes("llm")) {
    slog.info("verify", "failure classified via llm", {
      class: diagnosis.class,
      confidence: diagnosis.confidence,
      fingerprint: diagnosis.fingerprint,
    });
  }
  return diagnosis;
}

/** Bind the LLM claim-proof judge to the classification role; null when unbound. */
function tryBindClaimProofJudge(registry: LlmRegistry): ClaimProofJudgeFn | null {
  try {
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    return (input) =>
      judgeClaimProofViaLlm({
        endpoint,
        modelId,
        claim: input.claim,
        issue: input.issue,
        phaseDocExcerpt: input.phaseDocExcerpt,
        timeoutMs: 90_000,
      });
  } catch {
    return null;
  }
}

/** Bind the LLM narration judge to the classification role; null when unbound. */
export function tryBindNarrationJudge(registry: LlmRegistry): NarrationJudgeFn | null {
  try {
    const { endpoint, modelId } =
      registry.resolveEndpointForRole("classification");
    return (input) =>
      judgeNarrationOnlyViaLlm({
        endpoint,
        modelId,
        reply: input.reply,
        toolCallCount: input.toolCallCount,
        timeoutMs: 90_000,
      });
  } catch {
    return null;
  }
}

/**
 * Refine the claim-vs-proof subset of phase-doc gate issues with the LLM
 * judge: deterministic validators flag, the judge arbitrates. Issues not
 * produced by validateRuntimeClaimProofs pass through untouched; a missing
 * endpoint keeps the deterministic set (fail closed).
 */
export async function refineClaimProofGateIssues(
  registry: LlmRegistry,
  phaseDoc: string,
  issues: string[],
  opts?: { projectRoot?: string; phaseId?: string },
): Promise<{ issues: string[]; warnings: string[] }> {
  const deterministic = validateRuntimeClaimProofs(phaseDoc, opts);
  if (deterministic.length === 0) return { issues, warnings: [] };
  const judgeFn = tryBindClaimProofJudge(registry);
  if (!judgeFn) return { issues, warnings: [] };
  const refined = await validateRuntimeClaimProofsAsync(phaseDoc, {
    ...opts,
    judgeFn,
  });
  const claimSet = new Set(deterministic);
  const passthrough = issues.filter((i) => !claimSet.has(i));
  if (refined.warnings.length > 0) {
    slog.info("verify", "claim-vs-proof gap rejected by llm judge", {
      phaseId: opts?.phaseId,
      warnings: refined.warnings,
    });
  }
  return { issues: [...passthrough, ...refined.issues], warnings: refined.warnings };
}
