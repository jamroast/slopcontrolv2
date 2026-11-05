/** HTTP routes: config */
import type { Express } from "express";
import {
  defaultDataDir,
} from "../store.js";
import {
  defaultProvidersPath,
  loadEndpointsConfig,
  loadProvidersConfig,
  mergeProviderUpdate,
  resolveEndpointSecrets,
} from "@slopcontrol/llm";
import {
  clearSlopcontrolRuntimeCache,
} from "@slopcontrol/mastra";
import {
  writeFileSync,
} from "node:fs";
import {
  join,
} from "node:path";

function providersPath(): string {
  return defaultProvidersPath(defaultDataDir());
}

function redactProviders(config: ReturnType<typeof loadProvidersConfig>) {
  const redacted: Record<string, Record<string, unknown>> = {};
  for (const [name, entry] of Object.entries(config.providers)) {
    redacted[name] = {
      ...entry,
      apiKey: entry.apiKey ? "***" : null,
    };
  }
  return { providers: redacted };
}


export function registerConfig(app: Express): void {
app.get("/config/endpoints", (_req, res) => {
  const config = loadEndpointsConfig(join(defaultDataDir(), "endpoints.json"));
  res.json(config);
});

// ---- provider config (providers.json) ----

app.get("/config/providers", (_req, res) => {
  const config = loadProvidersConfig(providersPath());
  res.json(redactProviders(config));
});

app.put("/config/providers/:name", (req, res) => {
  const { name } = req.params;
  const body = req.body ?? {};
  const config = loadProvidersConfig(providersPath());
  config.providers[name] = mergeProviderUpdate(config.providers[name], body);
  const path = providersPath();
  writeFileSync(path, JSON.stringify(config, null, 2), "utf-8");
  clearSlopcontrolRuntimeCache();
  res.json({ ok: true, provider: name });
});

app.delete("/config/providers/:name", (req, res) => {
  const { name } = req.params;
  const config = loadProvidersConfig(providersPath());
  if (!(name in config.providers)) {
    res.status(404).json({ error: `Provider not found: ${name}` });
    return;
  }
  delete config.providers[name];
  const path = providersPath();
  writeFileSync(path, JSON.stringify(config, null, 2), "utf-8");
  clearSlopcontrolRuntimeCache();
  res.json({ ok: true, removed: name });
});

// Test connectivity for a provider by listing its models
app.get("/config/providers/:name/test", async (req, res) => {
  const { name } = req.params;
  const config = loadProvidersConfig(providersPath());
  const provider = config.providers[name];
  if (!provider) {
    res.status(404).json({ error: `Provider not found: ${name}` });
    return;
  }
  const synthetic = resolveEndpointSecrets(
    {
      id: name,
      label: name,
      baseUrl: provider.defaultBaseUrl ?? "",
      provider: name,
      apiType: "openai-chat",
      modelId: "test",
    },
    config,
  );
  const baseUrl = synthetic.baseUrl?.trim() ?? "";
  if (!baseUrl) {
    res.status(400).json({ error: `Provider ${name} has no defaultBaseUrl configured` });
    return;
  }
  const apiKey = synthetic.apiKey?.trim() ?? "";
  try {
    const url = `${baseUrl.replace(/\/$/, "")}/models`;
    const res2 = await fetch(url, {
      headers: {
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        ...synthetic.headers,
        ...provider.headers,
      },
      signal: AbortSignal.timeout(synthetic.timeoutMs ?? provider.timeoutMs ?? 10_000),
    });
    if (!res2.ok) {
      res.json({ ok: false, error: `HTTP ${res2.status} from ${url}`, provider: name });
      return;
    }
    const data = (await res2.json()) as { data?: { id?: string }[] };
    const models = (data.data ?? []).map((m) => m.id).filter(Boolean);
    res.json({ ok: true, provider: name, models, count: models.length });
  } catch (err) {
    res.json({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      provider: name,
    });
  }
});
}
