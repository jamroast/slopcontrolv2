/** MCP tool schemas: projects. */
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export const MCP_TOOLS_PROJECTS: Tool[] = [
{
      name: "open_project",
      description:
        "Open/bootstrap a project. Empty trees need intent (what to build). Existing trees reverse-engineer or validate BLUEPRINT.md.",
      inputSchema: {
        type: "object",
        properties: {
          rootPath: { type: "string" },
          name: { type: "string" },
          intent: {
            type: "string",
            description: "Required for empty/greenfield projects: what to build",
          },
          forceRefresh: { type: "boolean" },
        },
        required: ["rootPath"],
      },
    },
{
      name: "reinit_project",
      description:
        "Force reverse-engineer BLUEPRINT.md from source code, archive prior planning, and reset development to phase zero (next phase will be 01-…). Use for projects like basic-web-agent that need a clean blueprint rebuild.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          rootPath: {
            type: "string",
            description: "Absolute project path (used if projectId omitted)",
          },
          notes: {
            type: "string",
            description: "Optional notes to include while reverse-engineering",
          },
        },
      },
    },
{
      name: "rename_project",
      description:
        "Rename a project's display name (updates name only; rootPath/id and nested design-loop/phase URLs unchanged).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          rootPath: {
            type: "string",
            description: "Absolute project path (used if projectId omitted)",
          },
          name: { type: "string", description: "New display name" },
        },
        required: ["name"],
      },
    },
{
      name: "delete_project",
      description:
        "Unregister a project from SlopControl (removes store entry, phases, runs, and worktrees). Does not delete source files under rootPath. Set purgeArtifacts=true to also remove <root>/.slopcontrol.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          rootPath: {
            type: "string",
            description: "Absolute project path (used if projectId omitted)",
          },
          purgeArtifacts: {
            type: "boolean",
            description:
              "If true, delete only <rootPath>/.slopcontrol (never the whole source tree)",
          },
        },
      },
    },
{
      name: "list_projects",
      description:
        "List all registered projects (no arguments). Returns { projects: [...] } with id, name, rootPath, buildProcessConfigured, codingToolId and askInvestigateTool. Use it to discover projectId values before calling any project-scoped tool (list_runs, list_phases, start_change, ask, ...).",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
{
      name: "list_worktrees",
      description:
        "List phase git worktrees for a project (paths under ~/.slopcontrol/worktrees, dirty/uncommitted status). Use this to see where development work actually lives before merging.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "get_git_status",
      description:
        "Show which branch is checked out in the project folder, whether it is dirty, and list local branches (including slop/* phase branches).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "checkout_branch",
      description:
        "Check out a branch in the project folder (not a phase worktree). Optionally create the branch. Dirty files are stashed by default.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          branch: { type: "string", description: "Branch name, e.g. main" },
          create: {
            type: "boolean",
            description: "Create the branch from HEAD if missing (default false)",
          },
          stashDirty: {
            type: "boolean",
            description: "Stash dirty project-root files before checkout (default true)",
          },
        },
        required: ["projectId", "branch"],
      },
    },
{
      name: "remove_worktree",
      description:
        "Delete an old phase worktree under ~/.slopcontrol/worktrees. Optionally also delete the local slop/<phaseId> branch.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          phaseId: { type: "string" },
          deleteBranch: {
            type: "boolean",
            description: "Also delete local branch slop/<phaseId> (default false)",
          },
        },
        required: ["projectId", "phaseId"],
      },
    },
{
      name: "merge_phase",
      description:
        "Commit any uncommitted work in a phase worktree (if dirty), then merge branch slop/<phaseId> into the project root (default: current branch, usually main). Dirty files in the project root are stashed automatically (stashDirty defaults true) and restored after merge. Merge and stash-pop conflicts are auto-resolved preferring phase / post-merge content (conflictStrategy defaults prefer_phase). Removes the phase worktree by default (removeWorktree defaults true).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          phaseId: {
            type: "string",
            description: "Phase id, e.g. 03-i-want-a-set-of-scripts-to-manage-the-lo",
          },
          targetBranch: {
            type: "string",
            description: "Branch in the project root to merge into (default: current branch)",
          },
          commitMessage: {
            type: "string",
            description: "Commit message if the worktree has uncommitted changes",
          },
          removeWorktree: {
            type: "boolean",
            description: "Remove the worktree after a successful merge (default true)",
          },
          stashDirty: {
            type: "boolean",
            description:
              "Stash dirty project-root files before merge (default true). Set false to refuse when dirty.",
          },
          conflictStrategy: {
            type: "string",
            enum: ["prefer_phase", "abort"],
            description:
              "On merge conflicts: prefer_phase (default) takes phase content and continues; abort restores previous behavior.",
          },
        },
        required: ["projectId", "phaseId"],
      },
    },
{
      name: "list_conflicts",
      description:
        "List unmerged/conflicted files in a project's git working tree (e.g. leftover stash-pop or merge conflicts).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "resolve_conflicts",
      description:
        "Resolve git conflicts in the project root. Strategies: auto (default — prefer phase / post-merge 'ours' for stash conflicts), phase (take slop/<phaseId> blob), ours, theirs. Use after a merge left conflict markers, or call list_conflicts first.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          strategy: {
            type: "string",
            enum: ["ours", "theirs", "phase", "auto"],
            description: "Resolution strategy (default auto)",
          },
          phaseId: {
            type: "string",
            description: "Phase id for strategy=phase or auto (slop/<phaseId> blob)",
          },
          paths: {
            type: "array",
            items: { type: "string" },
            description: "Optional subset of conflicted paths to resolve",
          },
          continueMerge: {
            type: "boolean",
            description:
              "If a merge is in progress and all conflicts clear, create the merge commit (default true)",
          },
        },
        required: ["projectId"],
      },
    },
{
      name: "get_health",
      description: "Check SlopControl server health (includes Mastra LibSQL storage probe)",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
{
      name: "project_workspace_package_publish",
      description:
        "Publish a NESTED workspace package from an app project (e.g. packages/service-token → @<scope>/service-token): install → build → semver bump → npm publish → optional propagate/wire to consumer projects. Use when componentLibrary is false but a packages/* folder should feed other apps. NOT for a componentLibrary root — use design_library_publish there.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          packagePath: {
            type: "string",
            description: "Relative to project root, e.g. packages/service-token",
          },
          bump: {
            type: "string",
            enum: ["patch", "minor", "major"],
          },
          propagate: { type: "boolean" },
          consumerProjectIds: {
            type: "array",
            items: { type: "string" },
            description:
              "Wire these consumer projects (pnpm add) even if they do not yet declare the dep",
          },
        },
        required: ["projectId", "packagePath"],
      },
    },
{
      name: "cross_project_wire_package",
      description:
        "Master-chat orchestration: publish a nested package from publisherProjectId/packagePath and install it on consumerProjectIds (ensure .npmrc scopes + pnpm add). Use after list_cross_project_deps / npm_registry_list confirms the package name. Then continue consumer phases with start_change/advance_run.",
      inputSchema: {
        type: "object",
        properties: {
          publisherProjectId: { type: "string" },
          packagePath: { type: "string" },
          consumerProjectIds: {
            type: "array",
            items: { type: "string" },
          },
          bump: {
            type: "string",
            enum: ["patch", "minor", "major"],
          },
          propagate: { type: "boolean" },
        },
        required: ["publisherProjectId", "packagePath", "consumerProjectIds"],
      },
    },
{
      name: "project_library_consume",
      description:
        "Update this project to a published library version from the local SlopControl registry via the project's own toolchain (e.g. pnpm add @<scope>/components@^x.y.z) and commit the bump. Version defaults to the registry's latest. Pass allowNew:true to add a package not yet in package.json (after npm_registry_ensure_rc).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          packageName: { type: "string" },
          version: {
            type: "string",
            description: "Target version (default: registry latest)",
          },
          allowNew: {
            type: "boolean",
            description: "Install even when package.json has no existing dep",
          },
        },
        required: ["projectId", "packageName"],
      },
    },
{
      name: "project_build_process_state",
      description:
        "Read a project's build-process state: resolved BuildToolchain (commands as data) + recorded BUILD_PROCESS.json evidence. No LLM call.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "project_build_process_audit",
      description:
        "LLM audit of a project's build process against the SlopControl capability checklist (build → publish → consume → docker → CI). Reports gaps + proposed changes; applies nothing.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "project_build_process_configure",
      description:
        "LLM configurator: resolve the project's BuildToolchain (npm/pnpm/rust/python/...) and apply guardrailed build-process changes, then persist the toolchain. Idempotent; low-confidence results are audit-only.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          runCommands: {
            type: "boolean",
            description: "Execute allowlisted toolchain commands (default true)",
          },
        },
        required: ["projectId"],
      },
    },
{
      name: "project_set_coding_tool",
      description:
        "Switch the coding agent used for a project's development/design loops (opencode|pi). Takes effect on the next coding session.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          toolId: {
            type: "string",
            description: "Registered coding tool id (opencode|pi)",
          },
        },
        required: ["projectId", "toolId"],
      },
    },
{
      name: "project_set_ask_investigate_tool",
      description:
        "Switch the Ask investigation walker for a project: auto (heuristic), mastra (faster Mastra tools), or pi (thorough read-only walk). Takes effect on the next ask. Bind the judge model separately with chat_function_bind function=judge.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          tool: {
            type: "string",
            enum: ["auto", "mastra", "pi"],
            description: "auto | mastra | pi",
          },
        },
        required: ["projectId", "tool"],
      },
    },
{
      name: "project_env_sync",
      description:
        "Run the project-native env sync (toolchain envSyncCmd) at the project root: merges gitignored runtime env files (.env.local/.env.docker) from the project's templates, preserving existing values. Fails with a hint when the project has no envSyncCmd.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "project_runs_compact",
      description:
        "Flatten a project's old terminal runs into a single archive run: digests + unified change stats are kept, raw run dirs are tar.gz'd under .slopcontrol/archive, and the runs list collapses to one synthetic archive row. Never touches active runs or the latest run per phase. Pass dryRun=true to preview the merge set.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          dryRun: {
            type: "boolean",
            description: "Preview the merge set without writing (default false)",
          },
        },
        required: ["projectId"],
      },
    },
{
      name: "list_cross_project_deps",
      description:
        "Unified catalog: design elements (local/registry/siblings), private npm packages (@jam/@slopcontrol), and registered project summaries. Prefer this before inventing shared UI or recommending npm link. After resolve, use design_element_import / npm_registry_ensure_rc / pnpm add.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          filterProjectId: {
            type: "string",
            description: "Optional filter by registered project id or name",
          },
        },
        required: ["projectId"],
      },
    },
{
      name: "resolve_dependency",
      description:
        "Resolve free-text or structured element/package/from-project into recommended actions (ensure_rc, import_element, pnpm_add). Never recommends npm link. Then call list_design_elements / design_element_import / npm_registry_* as needed.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          text: { type: "string" },
          elementId: { type: "string" },
          packageName: { type: "string" },
          fromName: { type: "string" },
        },
        required: ["projectId"],
      },
    },
];
