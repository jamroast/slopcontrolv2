/** MCP tool schemas: design. */
import type { Tool } from "@modelcontextprotocol/sdk/types.js";

export const MCP_TOOLS_DESIGN: Tool[] = [
{
      name: "design_loop_start",
      description:
        "Start a chat-driven look-and-feel loop: generates self-contained mock HTML (no product edits). Returns loopId + html + transcript + conceptualModel (scope/theme). Optional scope narrows the conceptual model (e.g. component+chat.composer). Briefs that ask to pull current/existing theming or design concepts seed PRIOR_DESIGN from the latest accepted/implemented loop (or phase design) and ground v1 on that mock — prefer design_loop_continue when iterating the same dirty loop. If the project already has a finalized (implemented/accepted) loop for the same surface, prefer design_loop_continue on it rather than starting a fresh loop. If usedScaffold/timeout, call design_loop_retry. Iterate with design_loop_continue, freeze with design_loop_accept, then implement_design.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          brief: {
            type: "string",
            description: "Look-and-feel brief (e.g. match JamPress header / dark chrome)",
          },
          phaseId: {
            type: "string",
            description: "Optional phase to attach when implementing later",
          },
          askId: {
            type: "string",
            description: "Optional related ask session id",
          },
          scope: {
            type: "object",
            description:
              "Optional conceptual-model scope override: { kind: product|shell|screen|component|flow, focus: string, preserve?: string[] }",
            properties: {
              kind: {
                type: "string",
                enum: ["product", "shell", "screen", "component", "flow"],
              },
              focus: { type: "string" },
              preserve: {
                type: "array",
                items: { type: "string" },
              },
            },
          },
        },
          waitMs: {
            type: "number",
            description:
              "Max ms to block before returning a resumable {status:'running', turnId} envelope (default 20000, max 45000). Poll with wait_for_live_turn.",
          },
        required: ["projectId", "brief"],
      },
    },
{
      name: "design_loop_continue",
      description:
        "Revise a design-loop mock from operator feedback (new version). NOT for reviews — a review/audit request is classified scope=review and returns the mock unchanged (no version bump); use design_loop_get to fetch the mock and review it yourself. Works on open loops, and also reopens accepted/implemented loops so you can iterate (e.g. v2) without starting a new loop. Pass baseVersion to fork from a specific active version (default: tip). On usedScaffold/timeout, call design_loop_retry. Does not edit product code — accept + implement_design to re-bind.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          message: {
            type: "string",
            description: "Feedback for the next mock revision",
          },
          baseVersion: {
            type: "number",
            description:
              "Active version to revise from (default: tip / currentVersion). Use after discarding a bad tip to continue from its parent.",
          },
        },
          waitMs: {
            type: "number",
            description:
              "Max ms to block before returning a resumable {status:'running', turnId} envelope (default 20000, max 45000). Poll with wait_for_live_turn.",
          },
        required: ["projectId", "loopId", "message"],
      },
    },
{
      name: "design_loop_get",
      description:
        "Fetch a design loop meta, chat transcript (TRANSCRIPT.md), mock HTML, notes, ACCEPTANCE feature checklist, conceptualModel (kind/focus/theme), siteInventory summary (nav/routes/logos), and usedScaffold for a version. Pass includeHtml=false when you only need chat.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          version: {
            type: "number",
            description: "Optional version number (default: accepted or current)",
          },
          includeHtml: {
            type: "boolean",
            description: "Include mock HTML (default true). Set false for transcript-only.",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_site_inventory",
      description:
        "Read-only live site inventory for a design loop: nav labels/hrefs from header/nav source, CTAs, app routes, token files, logos, public assets. Optional refresh=true rebuilds SITE_INVENTORY.json from the project tree.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          refresh: {
            type: "boolean",
            description: "Rebuild inventory from project source (default false)",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_import_design",
      description:
        "Import theme/logos from another project into this loop (design share). Resolves fromProjectId/fromRootPath/fromName (registered project name or literal sibling folder). Copies logos into the loop and ranks the SHARED DESIGN block above LIVE SITE for palette/logos on continue.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          fromProjectId: { type: "string", description: "Registered source project id" },
          fromRootPath: { type: "string", description: "Absolute path to source project" },
          fromName: { type: "string", description: "Source registered project name or sibling folder basename" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_acceptance",
      description:
        "Save accept-time feature checklist ticks (before or after drafting ticks; does not freeze the loop). Pass features[] with {id,label,accepted} or acceptedFeatureIds[].",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          features: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                label: { type: "string" },
                accepted: { type: "boolean" },
              },
            },
            description: "Full feature list with accepted flags",
          },
          acceptedFeatureIds: {
            type: "array",
            items: { type: "string" },
            description: "Ids to mark accepted (others become unchecked)",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_retry",
      description:
        "Regenerate a design-loop version in place (overwrite mock/NOTES) after timeout/scaffold failure. Uses stored REQUEST.md or optional message override. Does not bump version. Loop must be open.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          version: {
            type: "number",
            description: "Version to regenerate (default: currentVersion)",
          },
          message: {
            type: "string",
            description: "Optional prompt override instead of stored REQUEST.md",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_accept",
      description:
        "Freeze a design-loop version + feature checklist as the visual contract (requires ≥1 ticked feature). Then call implement_design. Pass features or acceptedFeatureIds. If status is implemented, call design_loop_continue first to reopen.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          version: {
            type: "number",
            description: "Version to accept (default: current)",
          },
          features: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                label: { type: "string" },
                accepted: { type: "boolean" },
              },
            },
          },
          acceptedFeatureIds: {
            type: "array",
            items: { type: "string" },
            description: "Feature ids to accept (e.g. palette, logo, applied_shell)",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_concepts",
      description:
        "List design-loop concept catalog + current pinned selections (logo/palette/type/shell/…). Use before design_loop_pin to discover conceptId/asset names. Also returned on design_loop_get.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_pin",
      description:
        "Pin a concept/asset as authoritative for a slot (default logo). Continue/retry must keep pinned assets; icon packs prefer pinned / true RGBA. Pass conceptId (e.g. Concept C / concept-c) and/or asset filename (e.g. ember-monogram-alpha.png).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          slot: {
            type: "string",
            description: "Selection slot (default logo). Also: palette, type, shell, content.",
          },
          conceptId: {
            type: "string",
            description: "Concept id or label (e.g. concept-c, Concept C)",
          },
          asset: {
            type: "string",
            description: "Asset filename under the loop assets/ folder",
          },
          label: { type: "string" },
          excerpt: { type: "string" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_unpin",
      description:
        "Unpin a design-loop selection slot (default: clear all pins). Pass slot=logo to clear only the logo pin.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          slot: {
            type: "string",
            description: "Slot to unpin (omit to clear all selections)",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_versions",
      description:
        "List design-loop version tree: tip, acceptedVersion, versions[] (parentVersion, status active|invalid), and tree children. Use before discard or continue with baseVersion.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_discard",
      description:
        "Soft-discard a bad design-loop version (marks invalid; keeps files). If it is the tip, rewinds currentVersion to parentVersion. Cannot discard the accepted version. Then continue with baseVersion=parent or tip.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          version: {
            type: "number",
            description:
              "Version number to discard (e.g. 8). Defaults to loop currentVersion when omitted.",
          },
          reason: {
            type: "string",
            description: "Optional reason recorded on the version + transcript",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_loop_abandon",
      description:
        "Abandon a WHOLE design loop (operator: 'this design is completely wrong — cancel it'). Marks the loop abandoned; versions stay on disk. Do NOT use design_loop_discard to cancel a loop — that only marks one VERSION invalid. Requires projectId + loopId (list_design_loops first when unsure).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          reason: {
            type: "string",
            description: "Optional reason recorded on the loop + transcript",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "implement_design",
      description:
        "Bind an accepted design-loop mock + ACCEPTANCE checklist to a phase: writes UI-SPEC, tokens.css, design/mock.html, design/ACCEPTANCE.json, DESIGN_COMPLETE. Creates a new phase and starts research when phaseId is omitted — including after a prior implement on the same loop (even if the old phase is still incomplete). Pass phaseId only to force rebind onto an existing phase (no automatic new research unless that creates a new phase). Product code still only changes in start_development.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          phaseId: {
            type: "string",
            description:
              "Force rebind onto this existing phase (skips opening a new phase). Omit (recommended) so each implement after accept gets a new phase + research.",
          },
          startResearch: {
            type: "boolean",
            description:
              "When creating a new phase, start research (default true). Set false to only bind design artifacts.",
          },
          dependsOn: {
            type: "array",
            items: { type: "string" },
            description: "Optional phase ids when creating a new phase",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "relaunch_design_research",
      description:
        "Recovery only after implement_design has already bound this loop (phaseId set, or status implemented). Returns an error when the loop is only accepted — call implement_design instead. Then creates a new phase, rebinds the mock + DESIGN_PACK + UI-SPEC, and starts research. Pass loopId and/or phaseId. Product code still only changes after review → start_development.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: {
            type: "string",
            description: "Design loop id (preferred when known)",
          },
          phaseId: {
            type: "string",
            description:
              "Stuck phase that was bound from implement_design — used to find the design loop when loopId is omitted",
          },
          dependsOn: {
            type: "array",
            items: { type: "string" },
            description: "Optional phase ids for the new research phase",
          },
        },
        required: ["projectId"],
      },
    },
{
      name: "list_design_elements",
      description:
        "List shared design elements in the project library (.slopcontrol/elements) and the global registry (~/.slopcontrol/shared-elements). Use before design_element_import.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          includeRegistry: {
            type: "boolean",
            description: "Include global registry (default true)",
          },
        },
        required: ["projectId"],
      },
    },
{
      name: "design_element_get",
      description:
        "Resolve and fetch a shared design element (meta, SPEC, mock snippet, hasCode). origin: registry | project:<registered-name> | omit for resolve order.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          elementId: { type: "string" },
          version: { type: "number" },
          origin: { type: "string" },
        },
        required: ["projectId", "elementId"],
      },
    },
{
      name: "design_element_publish",
      description:
        "Publish a design element into the project library (A/C). Set publishToRegistry=true to also write the global registry (B). Provide elementId + spec + mockHtml; optional srcFiles for TS/JS.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          elementId: { type: "string" },
          spec: { type: "string" },
          mockHtml: { type: "string" },
          label: { type: "string" },
          kind: {
            type: "string",
            description: "control | shell | pattern",
          },
          tokensCss: { type: "string" },
          srcFiles: {
            type: "object",
            description: "Map of relative path → source text under element src/",
          },
          mountHints: { type: "array", items: { type: "string" } },
          publishToRegistry: { type: "boolean" },
        },
        required: ["projectId", "elementId", "spec", "mockHtml"],
      },
    },
{
      name: "design_element_resync",
      description:
        "Re-sync an element's on-disk src/ (project library, latest or given version) into the project's element-library package — regenerates the components barrel WITHOUT re-publishing the element or round-tripping its content. Use to repair generated files (e.g. a broken barrel) after a SlopControl generator fix. Requires elementId; optional version. When the result reports changedFiles, republish the library package with project_workspace_package_publish to propagate.",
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
      name: "list_extractable_design_elements",
      description:
        "List extractable shared-element candidates from a design-loop mock (data-element markers + known chrome: menubar, theme-toggle, user-pill, …). Use returned id/label with design_element_extract. Pass loopId explicitly — do NOT rely on this chat's design-loop latch. When the operator names a specific version (e.g. 'extract v9'), pass that version.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: {
            type: "string",
            description:
              "Design loop to list from. Pass explicitly — do NOT rely on the chat's design-loop latch.",
          },
          version: {
            type: "number",
            description:
              "Mock version to list from (default: current). Pass the version the operator named, e.g. 9 for 'extract v9'.",
          },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_element_extract",
      description:
        "Extract a shared element from a design-loop mock and publish to the project library. Prefer list_extractable_design_elements first, then pass the listed elementId (and optional label). Without elementId, defaults to theme-toggle when present. Optional publishToRegistry. Pass loopId explicitly — do NOT rely on this chat's design-loop latch (it may point at a different project's loop). Works on any loop status (open/accepted/implemented) — no need to re-accept first. When the operator names a specific version (e.g. 'extract v9' / 'from the accepted v9'), pass that version — do NOT default to the current tip. Before extracting/evolving, read the consumer's actual composition and the project's own library (list_design_elements, list_extractable_design_elements, ask) — if a project-owned component already provides the capability, compose that component instead of extracting/evolving the pinned element.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: {
            type: "string",
            description:
              "Design loop to extract from. Pass explicitly — do NOT rely on the chat's design-loop latch.",
          },
          elementId: {
            type: "string",
            description:
              "Id from list_extractable_design_elements (e.g. menubar, theme-toggle)",
          },
          version: {
            type: "number",
            description:
              "Mock version to extract from (default: current tip). Pass the version the operator named, e.g. 9 for 'extract v9'.",
          },
          label: { type: "string" },
          kind: { type: "string" },
          publish: {
            type: "boolean",
            description: "Publish after extract (default true)",
          },
          publishToRegistry: { type: "boolean" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "design_element_import",
      description:
        "Import a resolved shared element into a design loop (pins META.elements + selection). Mock continues must embed it once. origin e.g. project:<registered-name> or registry.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          elementId: {
            type: "string",
            description: "Default theme-toggle",
          },
          version: { type: "number" },
          origin: { type: "string" },
        },
        required: ["projectId", "loopId"],
      },
    },
{
      name: "list_design_loops",
      description:
        "List design-loop sessions for a project. Each entry has an `id` (the loopId to pass to other tools) and a `brief` (the human-readable brief/title). Match the loop the operator names by its `brief` (e.g. 'the sign-in design' / 'pull out the current theme'), then use that entry's `id` for design_loop_get / design_element_extract / etc. Do NOT ask the operator for the raw id hash.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "generate_design_image",
      description:
        "Generate a raster (logo/icon/hero) via roles.designImage (openai-images / Flux). Prefer attaching loopId for design-loop assets. Hard-fails if designImage is unbound.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          prompt: { type: "string" },
          loopId: { type: "string" },
          filename: { type: "string" },
          width: { type: "number" },
          height: { type: "number" },
          vectorize: {
            type: "boolean",
            description:
              "When filename ends .svg, generate the raster then trace it to that svg.",
          },
        },
        required: ["projectId", "prompt"],
      },
    },
{
      name: "vectorize_design_image",
      description:
        "Trace an existing raster design asset (PNG/WebP/JPEG) into a flat production SVG: palette/tokens.css colours, tight viewBox, retraced 16/32 variants, validation and preview PNGs. Pass an .svg sourceFilename to validate an existing SVG only. Never invents a mark.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          phaseId: { type: "string" },
          sourceFilename: { type: "string" },
          tokensCss: {
            type: "string",
            description:
              "Project-relative tokens.css; :root hex vars become the palette",
          },
          palette: { type: "array", items: { type: "string" } },
          maxColors: { type: "number" },
          snap: { type: "string", enum: ["tokens", "tokens+extra"] },
          colorMap: {
            type: "array",
            items: {
              type: "object",
              properties: {
                from: { type: "string" },
                to: { type: "string" },
              },
            },
          },
          dropRegions: { type: "array", items: { type: "object" } },
          variants: { type: "array", items: { type: "number" } },
          variantDrop: { type: "array", items: { type: "string" } },
          variantThicken: { type: "array", items: { type: "string" } },
          mats: {
            type: "object",
            properties: {
              dark: { type: "string" },
              light: { type: "string" },
            },
          },
          filename: { type: "string" },
        },
        required: ["projectId"],
      },
    },
{
      name: "search_design_images",
      description:
        "Search Openverse (open-licensed Wikimedia / Flickr CC / museums) for reference or stock images. Returns ids — use import_design_image to materialize into a design loop.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          query: { type: "string" },
          source: {
            type: "string",
            description: "Optional Openverse source filter (e.g. wikimedia)",
          },
          pageSize: { type: "number" },
        },
        required: ["projectId", "query"],
      },
    },
{
      name: "import_design_image",
      description:
        "Import an Openverse image id into a design-loop assets folder (with attribution sidecar).",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          openverseId: { type: "string" },
          filename: { type: "string" },
        },
        required: ["projectId", "loopId", "openverseId"],
      },
    },
{
      name: "review_design_loop",
      description:
        "Screenshot the design-loop mock.html and critique look-and-feel via roles.designVision. Writes vN/REVIEW.md.",
      inputSchema: {
        type: "object",
        properties: {
          projectId: { type: "string" },
          loopId: { type: "string" },
          version: { type: "number" },
        },
        required: ["projectId", "loopId"],
      },
    },
];
