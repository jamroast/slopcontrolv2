/** MCP tool schemas: registry. */
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export const MCP_TOOLS_REGISTRY: Tool[] = [
{
      name: "web_search_status",
      description:
        "Diagnostic: which web search providers are configured (Ollama Cloud OLLAMA_API_KEY, Exa EXA_API_KEY) and the fallback order from ~/.slopcontrol/web-search.json.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
{
      name: "npm_registry_status",
      description:
        "Status of SlopControl's private Verdaccio npm registry (url, up, scopes, packages). Auto-starts with the server unless SLOPCONTROL_NPM_REGISTRY=0.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
{
      name: "npm_registry_start",
      description: "Start the private Verdaccio registry under ~/.slopcontrol/npm-registry.",
      inputSchema: { type: "object", properties: {} },
    },
{
      name: "npm_registry_stop",
      description: "Stop the private Verdaccio registry process.",
      inputSchema: { type: "object", properties: {} },
    },
{
      name: "npm_registry_ensure_rc",
      description:
        "Write scoped @jam / @slopcontrol registry lines + auth token into a project's .npmrc so pnpm/npm can install private packages.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "npm_registry_list",
      description: "List packages published to the private registry storage.",
      inputSchema: { type: "object", properties: {} },
    },
{
      name: "npm_registry_publish",
      description:
        "npm publish a package to the local SlopControl registry (starts registry if needed). Prefer project_workspace_package_publish for nested packages (build+bump+propagate). Pass packageDir OR projectId+packagePath.",
      inputSchema: {
        type: "object",
        properties: {
          packageDir: {
            type: "string",
            description: "Absolute path to a folder with package.json",
          },
          projectId: {
            type: "string",
            description: "Registered project id when using packagePath",
          },
          packagePath: {
            type: "string",
            description: "Path relative to project root, e.g. packages/service-token",
          },
          tag: { type: "string" },
        },
      },
    },
{
      name: "design_element_publish_npm",
      description:
        "Scaffold @<scope>/<elementId> from a design element's src/ and publish it to the private npm registry. Prefer after design_element_extract/publish.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          elementId: { type: "string" },
          version: { type: "number" },
        },
        required: ["projectId", "elementId"],
      },
    },
{
      name: "design_library_publish",
      description:
        "Publish a component-library project (componentLibrary:true) to the private registry via its OWN toolchain: build (when dist stale) → semver bump → publish (409 → bump+retry), then propagate name@^version to all registered consumers so their lockfiles refresh natively.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          bump: {
            type: "string",
            enum: ["patch", "minor", "major"],
            description: "Version bump (default patch)",
          },
          propagate: {
            type: "boolean",
            description: "Update registered consumers (default true)",
          },
        },
        required: ["projectId"],
      },
    },
];
