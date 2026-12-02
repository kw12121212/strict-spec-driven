/**
 * MCP stdio server for the zcode-strict-spec ZCode plugin.
 *
 * Strictly read-only on the filesystem: lists and reads files exclusively under
 * `<workspaceRoot>/.strict-spec-driven/` through ReadOnlyFsPort (no symlinks,
 * no path escapes, no write APIs), and serves the self-contained MCP Apps panel
 * HTML at `ui://zcode-strict-spec/panel.html`.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import { expandTreeGroup, loadDocumentForViewer, loadWorkspaceTree } from "./model/discovery.ts";
import { realReadOnlyFsPort, workflowDirExistsAt } from "./model/fsPort.ts";
import type { ReadOnlyFsPort } from "./model/fsPort.ts";
import {
  collectCandidates,
  INIT_COMMAND,
  locateWorkspace,
  normalizePathInput,
  normalizeWorkflowRelativePath,
  parsePanelRoot,
} from "./model/root.ts";
import type { CandidateProbe, RootSource } from "./model/root.ts";

export const PLUGIN_ID = "zcode-strict-spec";
export const PLUGIN_VERSION = "0.1.1";
export const SURFACE_ID = "strict-spec-viewer";
export const PANEL_URI = `ui://${PLUGIN_ID}/panel.html`;
export const PANEL_MIME_TYPE = "text/html;profile=mcp-app";

export type JsonRecord = Record<string, unknown>;

export interface ViewerTarget {
  readonly seq: number;
  readonly path?: string;
  readonly anchor?: string;
  readonly note?: string;
}

export interface ViewerReport {
  readonly viewId: string;
  readonly root: string | null;
  readonly path: string | null;
  readonly artifactType: string | null;
  readonly anchor: string | null;
  readonly viewMode: string | null;
  readonly at: string;
}

export interface ViewerState {
  current: ViewerReport | null;
  target: ViewerTarget | null;
  nextTargetSeq: number;
}

export interface ServerDeps {
  readonly config: { readonly workspaceRoot?: unknown };
  readonly processCwd: string;
  readonly readPanelHtml: () => Promise<string>;
  readonly workflowExistsAt: (root: string) => Promise<boolean>;
  readonly createFsPort: (workspaceRoot: string) => ReadOnlyFsPort;
  readonly now: () => string;
}

export interface ToolOutcome {
  readonly result: JsonRecord;
  readonly uiSurface?: string;
  readonly uiNote?: string;
  readonly isError?: boolean;
}

export interface ToolRow {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: JsonRecord;
  readonly visibility: readonly ("model" | "app")[];
  readonly readOnly: boolean;
  readonly opensPanel?: boolean;
  readonly run: (args: JsonRecord) => Promise<ToolOutcome>;
}

interface ResolvedRoot {
  readonly ok: true;
  readonly root: string;
  readonly source: RootSource;
  readonly candidates: readonly CandidateProbe[];
}

interface MissingRoot {
  readonly ok: false;
  readonly root: string | null;
  readonly source: RootSource | null;
  readonly candidates: readonly CandidateProbe[];
  readonly rootError?: string;
}

async function resolveTargetRoot(
  deps: ServerDeps,
  rawPanelRoot: unknown,
): Promise<ResolvedRoot | MissingRoot> {
  const parsed = parsePanelRoot(rawPanelRoot);
  if (parsed.kind === "invalid") {
    return {
      ok: false,
      root: null,
      source: "panel-override",
      candidates: [],
      rootError: parsed.reason,
    };
  }
  if (parsed.kind === "ok") {
    const exists = await deps.workflowExistsAt(parsed.path);
    if (!exists) {
      return {
        ok: false,
        root: parsed.path,
        source: "panel-override",
        candidates: [],
        rootError: `No .strict-spec-driven/ directory found at ${parsed.path}`,
      };
    }
    return {
      ok: true,
      root: parsed.path,
      source: "panel-override",
      candidates: [],
    };
  }
  const candidates = collectCandidates(deps.config, deps.processCwd);
  const located = await locateWorkspace(candidates, deps.workflowExistsAt);
  if (located.root !== null && located.source !== null) {
    return {
      ok: true,
      root: located.root,
      source: located.source,
      candidates: located.candidates,
    };
  }
  return {
    ok: false,
    root: null,
    source: null,
    candidates: located.candidates,
  };
}

function toolError(message: string, code = "invalid-argument"): ToolOutcome {
  return { result: { ok: false, code, error: message }, isError: false };
}

function optionalString(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function optionalStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
}

export function createViewerState(): ViewerState {
  return { current: null, target: null, nextTargetSeq: 1 };
}

export function buildTools(deps: ServerDeps, viewer: ViewerState): ToolRow[] {
  return [
    {
      name: "workspace_status",
      description:
        "Check whether the active project (or configured workspaceRoot / explicit root override) holds a .strict-spec-driven/ workflow directory, returning the resolved root, source, and probed candidates.",
      inputSchema: {
        type: "object",
        properties: {
          root: { type: "string", description: "Optional absolute project directory override (no fallback when invalid or empty)." },
        },
        additionalProperties: false,
      },
      visibility: ["model", "app"],
      readOnly: true,
      async run(args) {
        const resolved = await resolveTargetRoot(deps, args.root);
        if (resolved.ok) {
          return {
            result: {
              ok: true,
              root: resolved.root,
              source: resolved.source,
              workspaceDir: path.join(resolved.root, ".strict-spec-driven"),
              workspaceExists: true,
              candidates: resolved.candidates,
              emptyState: null,
              ...(viewer.target !== null ? { pendingTarget: viewer.target } : {}),
            },
          };
        }
        return {
          result: {
            ok: true,
            root: resolved.root,
            source: resolved.source,
            workspaceDir: null,
            workspaceExists: false,
            candidates: resolved.candidates,
            ...(resolved.rootError !== undefined ? { rootError: resolved.rootError } : {}),
            emptyState: { command: INIT_COMMAND },
            ...(viewer.target !== null ? { pendingTarget: viewer.target } : {}),
          },
        };
      },
    },
    {
      name: "workspace_tree",
      description:
        "Load the read-only 10-family strict document tree for the resolved workspace. Archived groups stay collapsed and unread unless named in expandedGroups.",
      inputSchema: {
        type: "object",
        properties: {
          root: { type: "string", description: "Optional absolute project directory override." },
          expandedGroups: {
            type: "array",
            items: { type: "string" },
            description: "Optional list of workspace-relative archive group paths to include expanded.",
          },
        },
        additionalProperties: false,
      },
      visibility: ["model", "app"],
      readOnly: true,
      async run(args) {
        const resolved = await resolveTargetRoot(deps, args.root);
        if (!resolved.ok) {
          return {
            result: {
              ok: true,
              root: resolved.root,
              source: resolved.source,
              workspaceExists: false,
              candidates: resolved.candidates,
              ...(resolved.rootError !== undefined ? { rootError: resolved.rootError } : {}),
              emptyState: { command: INIT_COMMAND },
              tree: { status: "empty", families: [], documents: {} },
              ...(viewer.target !== null ? { pendingTarget: viewer.target } : {}),
            },
          };
        }
        const expandedGroups = optionalStringArray(args.expandedGroups);
        const port = deps.createFsPort(resolved.root);
        const tree = await loadWorkspaceTree(port, { expandedGroups });
        return {
          result: {
            ok: true,
            root: resolved.root,
            source: resolved.source,
            workspaceExists: tree.status !== "empty",
            candidates: resolved.candidates,
            emptyState: tree.status === "empty" ? { command: INIT_COMMAND } : null,
            tree,
            ...(viewer.target !== null ? { pendingTarget: viewer.target } : {}),
          },
        };
      },
    },
    {
      name: "expand_group",
      description:
        "Panel-only: lazily list one collapsed group (such as changes/archive or roadmap/archive) without reading archived file contents.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "Workspace-relative group path under .strict-spec-driven/" },
          root: { type: "string", description: "Optional absolute project directory override." },
        },
        required: ["path"],
        additionalProperties: false,
      },
      visibility: ["app"],
      readOnly: true,
      async run(args) {
        const validatedPath = normalizeWorkflowRelativePath(args.path);
        if (!validatedPath.ok) {
          return toolError(`Path must stay inside .strict-spec-driven/: ${String(args.path)}`, validatedPath.code);
        }
        const resolved = await resolveTargetRoot(deps, args.root);
        if (!resolved.ok) {
          return {
            result: {
              ok: false,
              code: resolved.rootError !== undefined ? "invalid-root" : "not-found",
              error: resolved.rootError ?? "No .strict-spec-driven/ workspace found",
            },
          };
        }
        const port = deps.createFsPort(resolved.root);
        const expanded = await expandTreeGroup(port, validatedPath.path);
        if (!expanded.ok) {
          return {
            result: {
              ok: false,
              path: expanded.path,
              code: expanded.code,
              error: expanded.message ?? expanded.code,
            },
          };
        }
        return {
          result: {
            ok: true,
            path: expanded.path,
            children: expanded.children,
            truncated: expanded.truncated,
            documents: expanded.documents,
          },
        };
      },
    },
    {
      name: "read_document",
      description:
        "Read and parse one strict YAML document under .strict-spec-driven/ using YAML 1.2 CORE_SCHEMA, returning parsed data, raw source text, and archived-milestone owned planned changes when applicable, or a located parse/read error.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "Workspace-relative document path under .strict-spec-driven/" },
          root: { type: "string", description: "Optional absolute project directory override." },
        },
        required: ["path"],
        additionalProperties: false,
      },
      visibility: ["model", "app"],
      readOnly: true,
      async run(args) {
        const validatedPath = normalizeWorkflowRelativePath(args.path);
        if (!validatedPath.ok) {
          return {
            result: {
              ok: false,
              path: typeof args.path === "string" ? args.path : "",
              error: { kind: "read", code: validatedPath.code, message: "Path must stay inside .strict-spec-driven/" },
            },
          };
        }
        const resolved = await resolveTargetRoot(deps, args.root);
        if (!resolved.ok) {
          return {
            result: {
              ok: false,
              path: validatedPath.path,
              ...(resolved.rootError !== undefined ? { rootError: resolved.rootError } : {}),
              error: {
                kind: "read",
                code: resolved.rootError !== undefined ? "invalid-root" : "not-found",
                message: resolved.rootError ?? "No .strict-spec-driven/ workspace found",
              },
            },
          };
        }
        const port = deps.createFsPort(resolved.root);
        const loaded = await loadDocumentForViewer(port, validatedPath.path);
        if (!loaded.ok) {
          return {
            result: {
              ok: false,
              root: resolved.root,
              source: resolved.source,
              path: loaded.path,
              error: loaded.error,
            },
          };
        }
        return {
          result: {
            ok: true,
            root: resolved.root,
            source: resolved.source,
            path: loaded.path,
            data: loaded.data,
            raw: loaded.raw,
            ...(loaded.artifactType !== undefined ? { artifactType: loaded.artifactType } : {}),
            ...(loaded.archivedOwned !== undefined ? { archivedOwned: loaded.archivedOwned } : {}),
            ...(loaded.archivedOwnedTruncated !== undefined ? { archivedOwnedTruncated: loaded.archivedOwnedTruncated } : {}),
          },
        };
      },
    },
    {
      name: "open_viewer",
      description:
        "Open the read-only Strict Docs panel in ZCode, optionally focusing a workspace-relative .strict-spec-driven/... document path and requirement anchor.",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "Optional workspace-relative path under .strict-spec-driven/" },
          anchor: { type: "string", description: "Optional stable requirement anchor id inside a spec document" },
          note: { type: "string", description: "Optional short note shown in the viewer header" },
        },
        additionalProperties: false,
      },
      visibility: ["model", "app"],
      readOnly: true,
      opensPanel: true,
      async run(args) {
        const rawPath = optionalString(args.path);
        let targetPath: string | undefined;
        if (rawPath !== undefined) {
          const validated = normalizeWorkflowRelativePath(rawPath);
          if (!validated.ok) {
            return toolError(`Path must stay inside .strict-spec-driven/: ${rawPath}`, validated.code);
          }
          targetPath = validated.path;
        }
        const anchor = optionalString(args.anchor);
        const note = optionalString(args.note);
        const seq = viewer.nextTargetSeq;
        viewer.nextTargetSeq += 1;
        viewer.target = {
          seq,
          ...(targetPath !== undefined ? { path: targetPath } : {}),
          ...(anchor !== undefined ? { anchor } : {}),
          ...(note !== undefined ? { note } : {}),
        };
        return {
          result: {
            ok: true,
            opened: true,
            surface: SURFACE_ID,
            seq,
            ...(targetPath !== undefined ? { path: targetPath } : {}),
            ...(anchor !== undefined ? { anchor } : {}),
            ...(note !== undefined ? { note } : {}),
          },
          uiSurface: SURFACE_ID,
          uiNote: note ?? (targetPath !== undefined ? `Open ${targetPath}` : "Open Strict Docs"),
        };
      },
    },
    {
      name: "show_in_viewer",
      description:
        "Point the read-only Strict Docs panel in ZCode at a specific .strict-spec-driven/... document path (and optional requirement anchor and note).",
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "Workspace-relative document path under .strict-spec-driven/" },
          anchor: { type: "string", description: "Optional stable requirement anchor id (e.g. strict-spec-req-<specId>-<reqId>)" },
          note: { type: "string", description: "Optional short note shown beside the opened document" },
        },
        required: ["path"],
        additionalProperties: false,
      },
      visibility: ["model", "app"],
      readOnly: true,
      opensPanel: true,
      async run(args) {
        const rawPath = optionalString(args.path);
        if (rawPath === undefined) {
          return toolError("path is required");
        }
        const validated = normalizeWorkflowRelativePath(rawPath);
        if (!validated.ok) {
          return toolError(`Path must stay inside .strict-spec-driven/: ${rawPath}`, validated.code);
        }
        const anchor = optionalString(args.anchor);
        const note = optionalString(args.note);
        const seq = viewer.nextTargetSeq;
        viewer.nextTargetSeq += 1;
        viewer.target = {
          seq,
          path: validated.path,
          ...(anchor !== undefined ? { anchor } : {}),
          ...(note !== undefined ? { note } : {}),
        };
        return {
          result: {
            ok: true,
            surface: SURFACE_ID,
            seq,
            path: validated.path,
            ...(anchor !== undefined ? { anchor } : {}),
            ...(note !== undefined ? { note } : {}),
          },
          uiSurface: SURFACE_ID,
          uiNote: note ?? `Show ${validated.path}`,
        };
      },
    },
    {
      name: "get_view",
      description:
        "Inspect what the operator is currently looking at in the Strict Docs panel: workspace root, open document path, declared artifact_type, requirement anchor, and view mode (structured or source).",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      visibility: ["model", "app"],
      readOnly: true,
      async run() {
        const report = viewer.current;
        return {
          result: {
            ok: true,
            hasPanel: report !== null,
            ...(report === null
              ? {}
              : {
                root: report.root,
                path: report.path,
                artifactType: report.artifactType,
                anchor: report.anchor,
                viewMode: report.viewMode,
                reportedAt: report.at,
              }),
            ...(viewer.target !== null ? { pendingTarget: viewer.target } : {}),
          },
        };
      },
    },
    {
      name: "report_view",
      description: "Panel-only: report the operator's currently viewed strict document so get_view can answer.",
      inputSchema: {
        type: "object",
        properties: {
          viewId: { type: "string" },
          root: { type: ["string", "null"] },
          path: { type: ["string", "null"] },
          artifactType: { type: ["string", "null"] },
          anchor: { type: ["string", "null"] },
          viewMode: { type: ["string", "null"] },
          ackTargetSeq: { type: "number" },
        },
        additionalProperties: false,
      },
      visibility: ["app"],
      readOnly: false,
      async run(args) {
        const viewId = optionalString(args.viewId) ?? "default";
        if (typeof args.ackTargetSeq === "number" && viewer.target !== null && viewer.target.seq <= args.ackTargetSeq) {
          viewer.target = null;
        }
        viewer.current = {
          viewId,
          root: typeof args.root === "string" ? args.root : null,
          path: typeof args.path === "string" ? args.path : null,
          artifactType: typeof args.artifactType === "string" ? args.artifactType : null,
          anchor: typeof args.anchor === "string" ? args.anchor : null,
          viewMode: typeof args.viewMode === "string" ? args.viewMode : null,
          at: deps.now(),
        };
        return { result: { ok: true } };
      },
    },
    {
      name: "release_view",
      description: "Panel-only: release a panel view report when the panel closes.",
      inputSchema: {
        type: "object",
        properties: {
          viewId: { type: "string" },
        },
        required: ["viewId"],
        additionalProperties: false,
      },
      visibility: ["app"],
      readOnly: false,
      async run(args) {
        const viewId = optionalString(args.viewId) ?? "";
        if (viewer.current?.viewId === viewId) {
          viewer.current = null;
        }
        return { result: { ok: true } };
      },
    },
  ];
}

export function createMcpServer(deps: ServerDeps): Server {
  const server = new Server(
    { name: PLUGIN_ID, version: PLUGIN_VERSION },
    { capabilities: { tools: {}, resources: {} } },
  );
  const viewer = createViewerState();
  const tools = buildTools(deps, viewer);

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: tools.map((row) => ({
      name: row.name,
      description: row.description,
      inputSchema: row.inputSchema,
      annotations: { readOnlyHint: row.readOnly },
      _meta: {
        ui: row.opensPanel === true
          ? { resourceUri: PANEL_URI, surface: SURFACE_ID, visibility: row.visibility }
          : { visibility: row.visibility },
      },
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const row = tools.find((candidate) => candidate.name === request.params.name);
    if (row === undefined) {
      return {
        content: [{ type: "text", text: `Unknown tool: ${request.params.name}` }],
        isError: true,
      };
    }
    const args = (request.params.arguments ?? {}) as JsonRecord;
    let outcome: ToolOutcome;
    try {
      outcome = await row.run(args);
    } catch (error) {
      outcome = toolError(error instanceof Error ? error.message : String(error), "internal-error");
    }
    return {
      content: [{ type: "text", text: JSON.stringify(outcome.result) }],
      structuredContent: outcome.result,
      ...(outcome.isError ? { isError: true } : {}),
    };
  });

  server.setRequestHandler(ListResourcesRequestSchema, () => ({
    resources: [
      {
        uri: PANEL_URI,
        name: "Strict Docs Panel",
        mimeType: PANEL_MIME_TYPE,
      },
    ],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    if (request.params.uri !== PANEL_URI) {
      throw new Error(`Unknown resource URI: ${request.params.uri}`);
    }
    const html = await deps.readPanelHtml();
    return {
      contents: [
        {
          uri: PANEL_URI,
          mimeType: PANEL_MIME_TYPE,
          text: html,
        },
      ],
    };
  });

  return server;
}

export function defaultServerDeps(): ServerDeps {
  const panelHtmlUrl = new URL("./panel.html", import.meta.url);
  const projectDir = normalizePathInput(process.env.ZCODE_WORKSPACE_ROOT) ?? process.cwd();
  return {
    config: { workspaceRoot: process.env.ZCODE_SS_WORKSPACE_ROOT },
    processCwd: projectDir,
    readPanelHtml: () => readFile(panelHtmlUrl, "utf8"),
    workflowExistsAt: workflowDirExistsAt,
    createFsPort: (workspaceRoot) => realReadOnlyFsPort(workspaceRoot),
    now: () => new Date().toISOString(),
  };
}

export async function startStdioServer(deps: ServerDeps = defaultServerDeps()): Promise<Server> {
  const server = createMcpServer(deps);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  return server;
}

const isEntrypoint = (() => {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  try {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isEntrypoint) {
  startStdioServer().catch((error) => {
    process.stderr.write(`[${PLUGIN_ID}] fatal: ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exit(1);
  });
}
