import {
  existsSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import {
  join,
} from "node:path";
import {
  loadDotEnvFile,
} from "./dotenv.js";

export * from "./markdown.js";
export * from "./project-empty.js";
export * from "./blueprint-contract.js";
export * from "./project-inventory.js";
export * from "./blueprint-fallback.js";
export * from "./dependency-install-root.js";
export * from "./learnings.js";
export * from "./failure-classify.js";
export * from "./compose-teardown.js";
export * from "./change-intent.js";
export * from "./research-intent-reconcile.js";
export * from "./blueprint-probes.js";
export * from "./redact-secrets.js";
export * from "./plan-progress.js";
export * from "./verify-preflight.js";
export * from "./llm-test-env.js";
export * from "./project-env.js";
export * from "./sibling-brand-refs.js";
export * from "./shell-checks.js";
export * from "./check-runners.js";
export * from "./check-targets.js";
export * from "./claim-vs-proof.js";
export * from "./design-delivery.js";
export * from "./phase-complete-gate.js";
export * from "./development-handoff.js";
export * from "./ask-session.js";
export * from "./chat-task-description.js";
export * from "./agent-session.js";
export * from "./design-loop.js";
export * from "./project-capabilities.js";
export * from "./design-pack.js";
export * from "./design-conceptual-model.js";
export * from "./design-loop-selections.js";
export * from "./design-loop-continue.js";
export * from "./design-loop-versions.js";
export * from "./live-site-inventory.js";
export * from "./screen-content.js";
export * from "./continue-intent.js";
export * from "./design-share.js";
export * from "./design-element.js";
export * from "./npm-registry.js";
export * from "./npm-registry-mirror.js";
export * from "./build-toolchain.js";
export * from "./css-tokens.js";
export * from "./test-services.js";
export * from "./project-conventions.js";
export * from "./build-process-config.js";
export * from "./verify-recovery-execute.js";
export * from "./verify-recovery-evidence.js";
export * from "./e2e-detect.js";
export * from "./verify-doc-revision.js";
export * from "./revision-outcome.js";
export * from "./planning-gate.js";
export * from "./develop-fault-routing.js";
export * from "./ci-workflows.js";
export * from "./library-propagate.js";
export * from "./workspace-package.js";
export * from "./cross-project-catalog.js";
export * from "./sibling-code-refs.js";
export * from "./plan-loop.js";
export * from "./marketing-loop.js";
export * from "./marketing-design-basis.js";
export * from "./plan-pack.js";
export * from "./plan-continue-intent.js";
export * from "./plan-promote-gate.js";
export * from "./loop-chat.js";
export { loadDotEnvFile } from "./dotenv.js";
export type { PersistedDiagnosis, PlanningGapContradiction } from "./diagnosis.js";
export {
  mergePlanningIssueLedger,
  normalizeGap,
  sha256Hex,
  draftIssuesFingerprint,
  selectDraftRetryIssueSet,
  decideDraftRetryGate,
  DRAFT_RETRY_FINGERPRINT_LIMIT,
  canonicalGapId,
  applyGapIdentityMatches,
  semanticGapSetFingerprint,
  mergePlanningContradictions,
  decidePlanningDeadlock,
  decidePlanningDeadlockRetryGate,
  PLANNING_CONTRADICTION_DEADLOCK_LIMIT,
  type DraftRetryGateDecision,
  type PlanningIssueLedger,
  type PlanningDeadlockDecision,
  type PlanningDeadlockReason,
  type PlanningDeadlockRetryGateDecision,
  type PlanningDeadlockRetryRefusal,
} from "./diagnosis.js";
export * from "./paths.js";
export * from "./blueprint-roadmap.js";
export * from "./phase-doc.js";
export * from "./phase-records.js";

/**
 * When OLLAMA_BASE_URL points at Ollama Cloud (live smoke only), model IDs
 * should include a tag. Develop gates should use llmTestProfile=local/fixture
 * instead of free-tier cloud workarounds.
 */
export function verifyOllamaCloudModelIds(projectRoot: string): {
  ok: boolean;
  output: string;
  remediation: string[];
  env: Record<string, string>;
} {
  const dockerPath = join(projectRoot, ".env.docker");
  const localPath = join(projectRoot, ".env.local");
  const dockerEnv = loadDotEnvFile(dockerPath);
  const localEnv = loadDotEnvFile(localPath);
  const env =
    Object.keys(dockerEnv).length > 0
      ? { ...localEnv, ...dockerEnv }
      : { ...dockerEnv, ...localEnv };

  const base = env.OLLAMA_BASE_URL ?? "";
  if (!/ollama\.cloud|api\.ollama/i.test(base)) {
    return {
      ok: true,
      output: "Ollama Cloud model-id check skipped (not an Ollama Cloud base URL).",
      remediation: [],
      env,
    };
  }

  const bad: string[] = [];
  const remediation: string[] = [];
  for (const key of ["AI_CHAT_MODEL", "AI_CODE_MODEL"] as const) {
    const value = env[key]?.trim();
    if (!value) continue;
    if (!value.includes(":")) {
      bad.push(`${key}=${value}`);
      remediation.push(
        `For live cloud smoke, set ${key} to a tagged model id in .env.docker (e.g. glm-5.2:cloud). Prefer SlopControl llmTestProfile=local / llmSmokeMode=off for develop gates.`,
      );
    }
  }

  if (bad.length > 0) {
    remediation.push(
      "Do NOT have the coding agent curl Ollama with API keys.",
      "Do NOT switch product models to free-tier cloud IDs to pass verify.",
      "Use llmTestProfile=local (or fixture) and llmModelMap, or set pipeline OLLAMA_* env vars.",
      "For live runtime only: edit .env.docker, sync worktree env, recreate containers as needed.",
    );
    return {
      ok: false,
      output: [
        `Ollama Cloud model IDs missing a tag: ${bad.join(", ")}.`,
        ...remediation.map((r) => `- ${r}`),
      ].join("\n"),
      remediation,
      env,
    };
  }

  return {
    ok: true,
    output: "Ollama Cloud model IDs include a tag.",
    remediation: [],
    env,
  };
}

/**
 * Chat smoke against a resolved env (local test or live cloud).
 * Prefer gating via ProjectConfig.llmSmokeMode (default off).
 * Legacy skip: SLOPCONTROL_SKIP_OLLAMA_SMOKE=1.
 */
export async function verifyOllamaCloudChatAccess(
  projectRoot: string,
  opts?: {
    env?: Record<string, string>;
    label?: string;
  },
): Promise<{
  ok: boolean;
  output: string;
  remediation: string[];
}> {
  if (process.env.SLOPCONTROL_SKIP_OLLAMA_SMOKE === "1") {
    return {
      ok: true,
      output: "Ollama chat smoke skipped (SLOPCONTROL_SKIP_OLLAMA_SMOKE=1).",
      remediation: [],
    };
  }

  const label = opts?.label ?? "Ollama Cloud chat smoke";
  const staticCheck = opts?.env
    ? {
        ok: true as const,
        output: "",
        remediation: [] as string[],
        env: opts.env,
      }
    : verifyOllamaCloudModelIds(projectRoot);
  const env = staticCheck.env;
  const base = (env.OLLAMA_BASE_URL ?? "").replace(/\/$/, "");
  if (!base) {
    return {
      ok: false,
      output: `${label} FAILED: OLLAMA_BASE_URL missing.`,
      remediation: [
        "Set OLLAMA_BASE_URL via process.env, .env.test, or llmTestProfile=local defaults",
      ],
    };
  }

  if (!opts?.env && !/ollama\.cloud|api\.ollama/i.test(base)) {
    return {
      ok: true,
      output: `${label} skipped (not an Ollama Cloud base URL).`,
      remediation: [],
    };
  }

  if (!opts?.env && !staticCheck.ok) {
    return staticCheck;
  }

  const apiKey = env.OLLAMA_API_KEY?.trim();
  const model = env.AI_CHAT_MODEL?.trim();
  if (!apiKey) {
    return {
      ok: false,
      output: `${label} FAILED: OLLAMA_API_KEY missing.`,
      remediation: [
        "Set OLLAMA_API_KEY in process.env / .env.test (local) or .env.docker (live smoke only)",
        "Do not fall back to free-tier Ollama Cloud",
      ],
    };
  }
  if (!model) {
    return {
      ok: false,
      output: `${label} FAILED: AI_CHAT_MODEL missing.`,
      remediation: [
        "Set AI_CHAT_MODEL via process.env, .env.test, or llmModelMap",
      ],
    };
  }

  const url = `${base}/chat/completions`;
  const timeoutMs = Math.max(
    10_000,
    Number(process.env.SLOPCONTROL_OLLAMA_SMOKE_MS ?? 60_000) || 60_000,
  );
  const maxAttempts = Math.max(
    1,
    Number(process.env.SLOPCONTROL_OLLAMA_SMOKE_RETRIES ?? 2) || 2,
  );

  let lastError = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 4,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const bodyText = await res.text();
      const bodySafe = bodyText.replace(apiKey, "***").slice(0, 400);

      if (res.status === 200) {
        return {
          ok: true,
          output: `${label} OK for AI_CHAT_MODEL=${model} (key reaches API${attempt > 1 ? `, attempt ${attempt}` : ""}).`,
          remediation: [],
        };
      }

      if (res.status === 429) {
        return {
          ok: false,
          output: [
            `${label} FAILED: HTTP 429 (quota / rate limit) for AI_CHAT_MODEL=${model}.`,
            `API response (redacted): ${bodySafe}`,
            "- Infra: wait for quota reset, or use llmTestProfile=local / llmSmokeMode=off",
            "- Do NOT switch product models to free-tier cloud IDs",
          ].join("\n"),
          remediation: [
            "Set llmSmokeMode=off or llmTestProfile=local; do not burn iterations on free-tier model swaps",
          ],
        };
      }

      if (res.status === 401 || res.status === 403) {
        const subscription = /subscription|upgrade for access/i.test(bodyText);
        if (subscription) {
          const remediation = [
            `AI_CHAT_MODEL=${model} is not entitled on this account (403 subscription).`,
            "For develop/verify: use llmTestProfile=local with llmModelMap (or fixture) — do NOT switch to free-tier cloud models.",
            "For live runtime only: use an entitled cloud model in .env.docker and recreate containers.",
            "Do NOT have the coding agent curl with secrets — SlopControl already probed entitlement.",
          ];
          return {
            ok: false,
            output: [
              `${label} FAILED: model entitlement 403 for AI_CHAT_MODEL=${model}.`,
              `API response (redacted): ${bodySafe}`,
              ...remediation.map((r) => `- ${r}`),
            ].join("\n"),
            remediation,
          };
        }
        return {
          ok: false,
          output: [
            `${label} FAILED: HTTP ${res.status} (auth/key problem) for model=${model}.`,
            `API response (redacted): ${bodySafe}`,
            "- Check OLLAMA_API_KEY in process.env / .env.test / .env.docker",
            "- Ensure worktree sync copied env files from project root",
          ].join("\n"),
          remediation: [
            "Fix OLLAMA_API_KEY and re-sync worktree env; prefer local test profile for gates",
          ],
        };
      }

      return {
        ok: false,
        output: [
          `${label} FAILED: HTTP ${res.status} for AI_CHAT_MODEL=${model}.`,
          `API response (redacted): ${bodySafe}`,
          "- Prefer llmTestProfile=local + llmModelMap over free-tier cloud fallbacks",
        ].join("\n"),
        remediation: [
          "Use local Ollama / pipeline env; do not switch to free-tier cloud models",
        ],
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      lastError = message.replace(apiKey, "***");
      const isTimeout = /aborted|timeout|TimeoutError/i.test(message);
      if (isTimeout && attempt < maxAttempts) {
        continue;
      }
      if (isTimeout && process.env.SLOPCONTROL_OLLAMA_SMOKE_SOFT === "1") {
        return {
          ok: true,
          output: `${label} timed out after ${maxAttempts} attempt(s) (${timeoutMs}ms) — treating as soft OK (SLOPCONTROL_OLLAMA_SMOKE_SOFT=1). Last error: ${lastError}`,
          remediation: [],
        };
      }
      return {
        ok: false,
        output: [
          `${label} errored after ${attempt} attempt(s): ${lastError}`,
          `- Network/API issue — increase SLOPCONTROL_OLLAMA_SMOKE_MS (current ${timeoutMs}) or set llmSmokeMode=off`,
        ].join("\n"),
        remediation: [
          "Check endpoint reachability (local Ollama or cloud)",
          `Increase SLOPCONTROL_OLLAMA_SMOKE_MS (was ${timeoutMs})`,
          "Or set llmSmokeMode=off / SLOPCONTROL_SKIP_OLLAMA_SMOKE=1",
        ],
      };
    }
  }

  return {
    ok: false,
    output: `${label} errored: ${lastError}`,
    remediation: ["Check endpoint reachability"],
  };
}

/** APPENDIX body when env/model gate fails. */
export function envModelFailureAppendix(verifyOutput: string): string {
  return `## Env / model gate failure

${verifyOutput}

Instructions for the coding tool (no live curls with secrets — SlopControl already probed):
1. Do **not** switch product models to free-tier Ollama Cloud IDs to pass verify.
2. Prefer SlopControl \`llmTestProfile=local\` (local Ollama + \`llmModelMap\`) or \`fixture\`; set \`OLLAMA_*\` via process.env / pipelines when needed.
3. Ensure gitignored \`.env*\` / \`.env.test\` are synced from project root into the worktree.
4. For live runtime only: fix \`.env.docker\` with an entitled model, then recreate containers.
5. Add/adjust local unit tests under the test profile; run Automated Checks.
`;
}

/**
 * Detect coding-session derail patterns (secret curls, long sleep+curl loops).
 * Must stay aligned with @slopcontrol/coding-tools probe-abuse
 * (Bearer only for non-local hosts; curl→URL shape for cloud).
 */
export function detectCodingProbeAbuse(text: string): string | null {
  if (!text) return null;

  const bearerSegments =
    text.match(/\bcurl\b[^\n]{0,400}Authorization:\s*Bearer[^\n]{0,400}/gi) ??
    [];
  const localHttp =
    /https?:\/\/(?:127\.0\.0\.1|localhost|host\.docker\.internal)(?::\d+)?(?:\/|\s|$|"|')|https?:\/\/ollama(?::\d+)?(?:\/|\s|$|"|')/i;
  const nonLocalHttp =
    /https?:\/\/(?!127\.0\.0\.1(?::\d+)?(?:\/|\s|$|"|')|localhost(?::\d+)?(?:\/|\s|$|"|')|host\.docker\.internal(?::\d+)?(?:\/|\s|$|"|')|ollama(?::\d+)?(?:\/|\s|$|"|'))[^\s"'\\]+/i;
  for (const segment of bearerSegments) {
    if (localHttp.test(segment)) continue;
    if (
      nonLocalHttp.test(segment) ||
      /api\.ollama\.cloud|ollama\.com/i.test(segment)
    ) {
      return "Coding session used curl with Authorization Bearer (secret probe). Abort and edit files instead.";
    }
  }

  if (/sleep\s+\d+\s*&&\s*curl\b/i.test(text)) {
    return "Coding session ran sleep+curl probe loops. Abort and edit files instead.";
  }
  if (
    /\bcurl\b\s+[^\n]{0,300}(?:session usage limit|upgrade for higher limits)/i.test(
      text,
    )
  ) {
    return "Coding session hit Ollama rate limits while probing. Abort; do not wait/retry live APIs.";
  }
  if (
    /\bcurl\b\s+[^\n]{0,200}https?:\/\/api\.ollama\.cloud\/v1\/(?:chat|models)/i.test(
      text,
    )
  ) {
    return "Coding session probed Ollama Cloud HTTP APIs. Abort and rely on local Automated Checks.";
  }
  return null;
}

/**
 * Verify DB phase artifacts: init-db.sql and/or drizzle must contain CREATE TABLE.
 * Extension-only init-db.sql (vector bootstrap) is allowed when drizzle has DDL.
 */
export function verifyDatabaseArtifacts(projectRoot: string): {
  ok: boolean;
  output: string;
} {
  const candidates = [
    join(projectRoot, "docker", "init-db.sql"),
    join(projectRoot, "init-db.sql"),
  ];

  const initNotes: string[] = [];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    const sql = readFileSync(path, "utf-8");
    if (/CREATE\s+TABLE/i.test(sql)) {
      return {
        ok: true,
        output: `Database DDL present in ${path} (CREATE TABLE found).`,
      };
    }
    initNotes.push(
      `${path} is present without CREATE TABLE (extension-only bootstrap OK if drizzle has DDL).`,
    );
  }

  const drizzleDir = join(projectRoot, "drizzle");
  if (existsSync(drizzleDir)) {
    for (const name of readdirSync(drizzleDir)) {
      if (!name.endsWith(".sql")) continue;
      const sql = readFileSync(join(drizzleDir, name), "utf-8");
      if (/CREATE\s+TABLE/i.test(sql)) {
        return {
          ok: true,
          output: [
            ...initNotes,
            `Database DDL present in drizzle/${name}.`,
          ]
            .filter(Boolean)
            .join(" "),
        };
      }
    }
  }

  return {
    ok: false,
    output: [
      ...initNotes,
      "No CREATE TABLE found in docker/init-db.sql, init-db.sql, or drizzle/*.sql — DB phase incomplete.",
    ]
      .filter(Boolean)
      .join(" "),
  };
}
