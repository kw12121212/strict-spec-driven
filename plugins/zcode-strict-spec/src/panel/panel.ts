/**
 * ZCode MCP Apps panel entry point for `ui://zcode-strict-spec/panel.html`.
 *
 * Connects to the ZCode host via `@modelcontextprotocol/ext-apps` `App`,
 * registers handlers before `connect()`, syncs dark/light theme and zh/en
 * locale from host context, and renders all strict workflow artifacts read-only
 * using plain-text DOM nodes only (zero innerHTML).
 */
import { App } from "@modelcontextprotocol/ext-apps";
import type { DocumentLoadResult, DocumentNode, DocumentRecord, TreeState } from "../model/nodes.ts";
import type { CandidateProbe, RootSource } from "../model/root.ts";
import { resolveHostLocale, resolveHostTheme } from "../view/hostContext.ts";
import type { HostContextLike } from "../view/hostContext.ts";
import { familyLabel, translate } from "../view/locales.ts";
import type { LocaleCode, LocaleKey } from "../view/locales.ts";
import { attachGroupChildren, clickOutcomeFor, flattenTreeRows, keyOutcomeFor, locateTargetAncestors } from "../view/treeRows.ts";
import type { TreeRow } from "../view/treeRows.ts";
import { createButton, createEl } from "./dom.ts";
import type { DomLikeElement } from "./dom.ts";
import { renderDedicatedOrGeneric, renderParseErrorView, renderReadErrorView, renderSourceView } from "./renderDocument.ts";

interface ViewerTargetPayload {
  readonly seq?: number;
  readonly path?: string;
  readonly anchor?: string;
  readonly note?: string;
}

interface WorkspaceTreeResponse {
  readonly ok: boolean;
  readonly root: string | null;
  readonly source: RootSource | null;
  readonly workspaceExists: boolean;
  readonly candidates: readonly CandidateProbe[];
  readonly rootError?: string;
  readonly emptyState: { readonly command: string } | null;
  readonly tree: TreeState;
  readonly pendingTarget?: ViewerTargetPayload;
}

interface ExpandGroupResponse {
  readonly ok: boolean;
  readonly path: string;
  readonly children?: readonly DocumentNode[];
  readonly truncated?: boolean;
  readonly documents?: Readonly<Record<string, DocumentRecord>>;
  readonly error?: string;
}

interface PanelState {
  locale: LocaleCode;
  viewId: string;
  loadingTree: boolean;
  loadingDoc: boolean;
  expandingGroup: string | null;
  customRoot: string | null;
  rootInput: string;
  resolvedRoot: string | null;
  rootSource: RootSource | null;
  rootError: string | null;
  candidates: readonly CandidateProbe[];
  emptyCommand: string;
  tree: TreeState;
  collapsedByRoot: Map<string, Set<string>>;
  expandedArchiveGroupsByRoot: Map<string, Set<string>>;
  focusedRowId: string | undefined;
  selectedPath: string | null;
  activeAnchor: string | undefined;
  agentNote: string | undefined;
  viewMode: "structured" | "source";
  openDoc: DocumentLoadResult | null;
  treeSeq: number;
  docSeq: number;
  lastAppliedTargetSeq: number;
}

const REPORT_DEBOUNCE_MS = 350;

const app = new App({ name: "zcode-strict-spec", version: "0.1.0" });

const state: PanelState = {
  locale: "en",
  viewId: `ss-${Math.random().toString(36).slice(2, 10)}`,
  loadingTree: true,
  loadingDoc: false,
  expandingGroup: null,
  customRoot: null,
  rootInput: "",
  resolvedRoot: null,
  rootSource: null,
  rootError: null,
  candidates: [],
  emptyCommand: "strict-spec-cli init",
  tree: { status: "loading", families: [], documents: {} },
  collapsedByRoot: new Map(),
  expandedArchiveGroupsByRoot: new Map(),
  focusedRowId: undefined,
  selectedPath: null,
  activeAnchor: undefined,
  agentNote: undefined,
  viewMode: "structured",
  openDoc: null,
  treeSeq: 0,
  docSeq: 0,
  lastAppliedTargetSeq: 0,
};

let reportTimer: ReturnType<typeof setTimeout> | null = null;
let pendingScrollAnchor: string | undefined;
let pendingScrollRowId: string | undefined;

function t(key: LocaleKey, params?: Readonly<Record<string, string | number>>): string {
  return translate(state.locale, key, params);
}

function rootBucketKey(): string {
  return state.resolvedRoot ?? state.customRoot ?? "__default__";
}

function getCollapsedSet(): Set<string> {
  const key = rootBucketKey();
  let set = state.collapsedByRoot.get(key);
  if (set === undefined) {
    set = new Set<string>();
    state.collapsedByRoot.set(key, set);
  }
  return set;
}

function getExpandedArchivesSet(): Set<string> {
  const key = rootBucketKey();
  let set = state.expandedArchiveGroupsByRoot.get(key);
  if (set === undefined) {
    set = new Set<string>();
    state.expandedArchiveGroupsByRoot.set(key, set);
  }
  return set;
}

function detectLocale(): void {
  const host = app.getHostContext() as HostContextLike | undefined;
  state.locale = resolveHostLocale(host, typeof navigator !== "undefined" ? navigator.language : "en");
}

function applyTheme(): void {
  const host = app.getHostContext() as HostContextLike | undefined;
  const resolved = resolveHostTheme(host);
  document.documentElement.dataset.theme = resolved.theme;
  for (const [key, value] of resolved.variables) {
    document.documentElement.style.setProperty(key, value);
  }
}

async function callTool<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const response = await app.callServerTool({ name, arguments: args });
  const structured = (response as { structuredContent?: unknown }).structuredContent;
  if (structured !== undefined) {
    return structured as T;
  }
  const text = (response as { content?: Array<{ type?: string; text?: string }> }).content?.find((c) => c.type === "text")?.text;
  if (text !== undefined) {
    return JSON.parse(text) as T;
  }
  throw new Error(`Empty response from tool ${name}`);
}

function scheduleReport(ackTargetSeq?: number): void {
  if (reportTimer !== null) {
    clearTimeout(reportTimer);
  }
  reportTimer = setTimeout(() => {
    reportTimer = null;
    const artifactType = state.openDoc?.ok ? (state.openDoc.artifactType ?? null) : null;
    void callTool("report_view", {
      viewId: state.viewId,
      root: state.resolvedRoot,
      path: state.selectedPath,
      artifactType,
      anchor: state.activeAnchor ?? null,
      viewMode: state.viewMode,
      ...(ackTargetSeq !== undefined ? { ackTargetSeq } : {}),
    }).catch(() => {});
  }, ackTargetSeq !== undefined ? 0 : REPORT_DEBOUNCE_MS);
}

async function loadTree(preserveSelection = true): Promise<void> {
  const seq = ++state.treeSeq;
  state.loadingTree = true;
  render();
  try {
    const expandedGroups = [...getExpandedArchivesSet()];
    const payload = await callTool<WorkspaceTreeResponse>("workspace_tree", {
      ...(state.customRoot !== null ? { root: state.customRoot } : {}),
      ...(expandedGroups.length > 0 ? { expandedGroups } : {}),
    });
    if (seq !== state.treeSeq) {
      return;
    }
    state.resolvedRoot = payload.root;
    state.rootSource = payload.source;
    state.rootError = payload.rootError ?? null;
    state.candidates = payload.candidates ?? [];
    state.emptyCommand = payload.emptyState?.command ?? "strict-spec-cli init";
    state.tree = payload.tree;
    state.loadingTree = false;
    if (!preserveSelection) {
      state.selectedPath = null;
      state.openDoc = null;
      state.activeAnchor = undefined;
      state.agentNote = undefined;
      state.focusedRowId = undefined;
    }
    render();
    if (payload.pendingTarget?.path !== undefined && (payload.pendingTarget.seq ?? 0) > state.lastAppliedTargetSeq) {
      await applyTarget(payload.pendingTarget);
    } else if (preserveSelection && state.selectedPath !== null && state.tree.status === "ready") {
      await openDocumentPath(state.selectedPath, state.activeAnchor, false);
    } else {
      scheduleReport();
    }
  } catch (error) {
    if (seq !== state.treeSeq) {
      return;
    }
    state.loadingTree = false;
    state.tree = { status: "error", errorCode: error instanceof Error ? error.message : String(error), families: [], documents: {} };
    render();
  }
}

async function expandGroup(groupPath: string): Promise<boolean> {
  state.expandingGroup = groupPath;
  render();
  try {
    const response = await callTool<ExpandGroupResponse>("expand_group", {
      path: groupPath,
      ...(state.customRoot !== null ? { root: state.customRoot } : {}),
    });
    state.expandingGroup = null;
    if (!response.ok || response.children === undefined) {
      render();
      return false;
    }
    state.tree = {
      ...state.tree,
      families: attachGroupChildren(state.tree.families, groupPath, response.children, response.truncated ?? false),
      documents: { ...state.tree.documents, ...(response.documents ?? {}) },
    };
    getCollapsedSet().delete(groupPath);
    getExpandedArchivesSet().add(groupPath);
    render();
    return true;
  } catch {
    state.expandingGroup = null;
    render();
    return false;
  }
}

async function revealPathInTree(targetPath: string): Promise<boolean> {
  const collapsed = getCollapsedSet();
  for (let pass = 0; pass < 4; pass += 1) {
    const located = locateTargetAncestors(state.tree.families, targetPath);
    if (located.found) {
      for (const ancestorId of located.ancestorIds) {
        collapsed.delete(ancestorId);
      }
      state.focusedRowId = targetPath;
      pendingScrollRowId = targetPath;
      return true;
    }
    if (located.unloadedGroupPath !== null) {
      for (const ancestorId of located.ancestorIds) {
        collapsed.delete(ancestorId);
      }
      const loaded = await expandGroup(located.unloadedGroupPath);
      if (!loaded) {
        return false;
      }
      continue;
    }
    return false;
  }
  return false;
}

async function openDocumentPath(
  targetPath: string,
  anchor?: string,
  reveal = true,
  ackTargetSeq?: number,
): Promise<void> {
  if (reveal && state.tree.status === "ready") {
    await revealPathInTree(targetPath);
  }
  const seq = ++state.docSeq;
  state.selectedPath = targetPath;
  state.activeAnchor = anchor;
  state.loadingDoc = true;
  pendingScrollAnchor = anchor;
  render();
  try {
    const result = await callTool<DocumentLoadResult>("read_document", {
      path: targetPath,
      ...(state.customRoot !== null ? { root: state.customRoot } : {}),
    });
    if (seq !== state.docSeq) {
      return;
    }
    state.loadingDoc = false;
    state.openDoc = result;
    render();
    scheduleReport(ackTargetSeq);
  } catch (error) {
    if (seq !== state.docSeq) {
      return;
    }
    state.loadingDoc = false;
    state.openDoc = {
      ok: false,
      path: targetPath,
      error: { kind: "read", code: "rpc-error", message: error instanceof Error ? error.message : String(error) },
    };
    render();
    scheduleReport(ackTargetSeq);
  }
}

async function applyTarget(target: ViewerTargetPayload): Promise<void> {
  if (target.seq !== undefined) {
    state.lastAppliedTargetSeq = Math.max(state.lastAppliedTargetSeq, target.seq);
  }
  state.agentNote = target.note;
  if (target.path !== undefined) {
    state.viewMode = "structured";
    await openDocumentPath(target.path, target.anchor, true, target.seq);
  } else {
    render();
    scheduleReport(target.seq);
  }
}

async function handleRowOutcome(row: TreeRow, activation?: "expand" | "collapse" | "open"): Promise<void> {
  if (activation === "collapse") {
    getCollapsedSet().add(row.id);
    render();
    return;
  }
  if (activation === "expand") {
    if (!row.loaded) {
      await expandGroup(row.path);
    } else {
      getCollapsedSet().delete(row.id);
      render();
    }
    return;
  }
  if (activation === "open") {
    state.agentNote = undefined;
    await openDocumentPath(row.path, undefined, false);
  }
}

function glyphText(glyph: TreeRow["glyph"]): string {
  switch (glyph) {
    case "family": return "◆";
    case "archive": return "◫";
    case "folder": return "▸";
    case "index": return "≡";
    case "spec": return "§";
    case "scene": return "▷";
    case "roadmap": return "◎";
    case "change": return "Δ";
    case "config": return "⚙";
    case "truncation": return "…";
    default: return "•";
  }
}

function renderToolbar(): DomLikeElement {
  const sourceKey = state.rootSource !== null
    ? (`panel.toolbar.source.${state.rootSource}` as LocaleKey)
    : null;
  const rootInfo = createEl(
    document,
    "div",
    { class: "ss-root-info" },
    createEl(document, "strong", {}, t("panel.title")),
    sourceKey !== null ? createEl(document, "span", { class: "ss-badge" }, t(sourceKey)) : null,
    createEl(document, "span", { class: "ss-root-path", title: state.resolvedRoot ?? "" }, state.resolvedRoot ?? "—"),
    state.loadingTree ? createEl(document, "span", { class: "ss-muted" }, t("panel.reading")) : null,
  );

  const input = createEl(document, "input", {
    class: "ss-input",
    type: "text",
    placeholder: t("panel.toolbar.pathPlaceholder"),
  }) as unknown as HTMLInputElement;
  input.value = state.rootInput;
  input.addEventListener("input", () => {
    state.rootInput = input.value;
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      const next = state.rootInput.trim();
      state.customRoot = next.length > 0 ? next : null;
      void loadTree(false);
    }
  });

  const controls = createEl(
    document,
    "div",
    { class: "ss-toolbar-controls" },
    input as unknown as DomLikeElement,
    createButton(document, t("panel.toolbar.switch"), () => {
      const next = state.rootInput.trim();
      state.customRoot = next.length > 0 ? next : null;
      void loadTree(false);
    }),
    state.customRoot !== null
      ? createButton(document, t("panel.toolbar.restore"), () => {
        state.customRoot = null;
        state.rootInput = "";
        void loadTree(false);
      })
      : null,
    createButton(document, t("panel.refresh"), () => {
      void loadTree(true);
    }, { disabled: state.loadingTree }),
  );

  return createEl(document, "header", { class: "ss-toolbar" }, rootInfo, controls);
}

function renderEmptyOrError(): DomLikeElement {
  if (state.tree.status === "error") {
    return createEl(
      document,
      "div",
      { class: "ss-empty-box" },
      createEl(
        document,
        "div",
        { class: "ss-error-box" },
        createEl(document, "strong", {}, t("panel.error.title")),
        createEl(document, "p", { class: "ss-para ss-mono" }, state.tree.errorCode ?? "unknown"),
      ),
      createButton(document, t("panel.error.retry"), () => void loadTree(true)),
    );
  }
  const box = createEl(
    document,
    "div",
    { class: "ss-empty-box" },
    createEl(document, "h2", { class: "ss-title" }, t("panel.empty.title")),
    state.rootError !== null
      ? createEl(
        document,
        "div",
        { class: "ss-error-box" },
        createEl(document, "strong", {}, t("panel.empty.rootError")),
        createEl(document, "p", { class: "ss-para ss-mono" }, state.rootError),
      )
      : null,
    createEl(document, "p", { class: "ss-para" }, t("panel.empty.body")),
    createEl(document, "code", { class: "ss-code" }, state.emptyCommand),
  );
  if (state.candidates.length > 0) {
    const ul = createEl(document, "ul", { class: "ss-list" });
    for (const c of state.candidates) {
      ul.appendChild(createEl(document, "li", { class: "ss-mono ss-muted" }, `[${c.source}] ${c.path}`));
    }
    box.appendChild(createEl(document, "div", { class: "ss-kv-key" }, t("panel.empty.candidates")));
    box.appendChild(ul);
  }
  return box;
}

function renderTreePane(): DomLikeElement {
  const pane = createEl(
    document,
    "aside",
    { class: "ss-tree-pane" },
    createEl(
      document,
      "div",
      { class: "ss-pane-header" },
      createEl(document, "span", {}, t("panel.tree.title")),
      state.expandingGroup !== null ? createEl(document, "span", { class: "ss-muted" }, t("panel.tree.loadingGroup")) : null,
    ),
  );
  const rows = flattenTreeRows(state.tree, getCollapsedSet());
  const list = createEl(document, "div", { class: "ss-tree-scroll", role: "tree", tabindex: "0" });
  if (state.tree.rootTruncated) {
    list.appendChild(createEl(document, "div", { class: "ss-warn-box" }, t("panel.tree.rootTruncated")));
  }
  list.addEventListener("keydown", (rawEvent) => {
    const event = rawEvent as KeyboardEvent;
    const outcome = keyOutcomeFor(rows, state.focusedRowId, event.key);
    if (outcome === undefined) {
      return;
    }
    event.preventDefault();
    if (outcome.focusId !== undefined) {
      state.focusedRowId = outcome.focusId;
      pendingScrollRowId = outcome.focusId;
      render();
      return;
    }
    if (outcome.activation !== undefined && state.focusedRowId !== undefined) {
      const target = rows.find((candidate) => candidate.id === state.focusedRowId);
      if (target !== undefined) {
        void handleRowOutcome(target, outcome.activation);
      }
    }
  });

  for (const row of rows) {
    const displayLabel = row.kind === "family"
      ? familyLabel(state.locale, row.family)
      : row.kind === "truncation"
        ? t("panel.tree.truncated")
        : row.label;
    const rowEl = createEl(document, "div", {
      class: "ss-tree-row",
      role: "treeitem",
      "data-row-id": row.id,
      "data-kind": row.kind,
      "data-selected": row.document && state.selectedPath === row.path ? "true" : "false",
      "data-focused": state.focusedRowId === row.id ? "true" : "false",
      ...(row.expandable ? { "aria-expanded": row.open ? "true" : "false" } : {}),
    });
    rowEl.style?.setProperty("--depth", String(row.depth));
    if (row.expandable) {
      rowEl.appendChild(createEl(document, "span", { class: "ss-tree-chevron" }, row.open ? "▾" : "▸"));
    } else {
      rowEl.appendChild(createEl(document, "span", { class: "ss-tree-chevron" }, ""));
    }
    rowEl.appendChild(createEl(document, "span", { class: "ss-tree-glyph" }, glyphText(row.glyph)));
    rowEl.appendChild(createEl(document, "span", { class: "ss-tree-label", title: row.path }, displayLabel));
    if (row.count !== undefined) {
      rowEl.appendChild(createEl(document, "span", { class: "ss-tree-count" }, `(${row.count})`));
    }
    if (row.status !== undefined) {
      rowEl.appendChild(createEl(document, "span", { class: "ss-badge" }, row.status));
    }
    if (row.taskCompletion !== undefined) {
      rowEl.appendChild(
        createEl(
          document,
          "span",
          { class: row.taskCompletion.done === row.taskCompletion.total ? "ss-badge ss-badge-success" : "ss-badge ss-badge-accent" },
          `${row.taskCompletion.done}/${row.taskCompletion.total}`,
        ),
      );
    }
    if (row.kind !== "truncation") {
      rowEl.addEventListener("click", () => {
        const outcome = clickOutcomeFor(row);
        if (outcome === undefined) {
          return;
        }
        if (outcome.focusId !== undefined) {
          state.focusedRowId = outcome.focusId;
        }
        void handleRowOutcome(row, outcome.activation);
      });
    }
    list.appendChild(rowEl);
  }

  pane.appendChild(list);
  return pane;
}

function renderDocPane(): DomLikeElement {
  const pane = createEl(document, "main", { class: "ss-doc-pane" });
  const header = createEl(
    document,
    "div",
    { class: "ss-doc-header" },
    createEl(document, "span", { class: "ss-doc-path" }, state.selectedPath ?? t("panel.doc.selectPrompt")),
  );
  if (state.openDoc?.ok) {
    const modes = createEl(
      document,
      "div",
      { class: "ss-doc-modes" },
      state.openDoc.artifactType !== undefined
        ? createEl(document, "span", { class: "ss-badge ss-mono" }, state.openDoc.artifactType)
        : null,
      createButton(document, t("panel.doc.modeStructured"), () => {
        state.viewMode = "structured";
        render();
        scheduleReport();
      }, { class: state.viewMode === "structured" ? "ss-btn ss-btn-active" : "ss-btn" }),
      createButton(document, t("panel.doc.modeSource"), () => {
        state.viewMode = "source";
        render();
        scheduleReport();
      }, { class: state.viewMode === "source" ? "ss-btn ss-btn-active" : "ss-btn" }),
    );
    header.appendChild(modes);
  }
  pane.appendChild(header);

  const scroll = createEl(document, "div", { class: "ss-doc-scroll" });
  if (state.agentNote !== undefined) {
    scroll.appendChild(
      createEl(document, "div", { class: "ss-notice", style: "margin-bottom:10px" }, `${t("panel.doc.notePrefix")}: ${state.agentNote}`),
    );
  }
  if (state.loadingDoc) {
    scroll.appendChild(createEl(document, "p", { class: "ss-muted" }, t("panel.doc.loading")));
  } else if (state.openDoc === null) {
    scroll.appendChild(createEl(document, "p", { class: "ss-muted" }, t("panel.doc.selectPrompt")));
  } else if (!state.openDoc.ok) {
    scroll.appendChild(
      state.openDoc.error.kind === "parse"
        ? renderParseErrorView(document, state.openDoc.error, state.locale)
        : renderReadErrorView(document, state.openDoc.error, state.locale),
    );
  } else {
    const isArchived = state.tree.documents[state.openDoc.path]?.archived === true
      || state.openDoc.path.includes("/archive/");
    if (isArchived) {
      scroll.appendChild(createEl(document, "div", { class: "ss-warn-box", style: "margin-bottom:10px" }, t("panel.doc.archivedNotice")));
    }
    if (state.viewMode === "source") {
      scroll.appendChild(renderSourceView(document, state.openDoc.raw));
    } else {
      scroll.appendChild(
        renderDedicatedOrGeneric(
          {
            doc: document,
            locale: state.locale,
            path: state.openDoc.path,
            archived: isArchived,
            documents: state.tree.documents,
            activeAnchor: state.activeAnchor,
            archivedOwned: state.openDoc.archivedOwned,
            archivedOwnedTruncated: state.openDoc.archivedOwnedTruncated,
            onNavigate: (targetPath, anchor) => {
              state.agentNote = undefined;
              state.viewMode = "structured";
              void openDocumentPath(targetPath, anchor, true);
            },
          },
          state.openDoc.data,
          state.openDoc.artifactType,
        ),
      );
    }
  }
  pane.appendChild(scroll);
  return pane;
}

function render(): void {
  const rootEl = document.getElementById("root");
  if (rootEl === null) {
    return;
  }
  while (rootEl.firstChild !== null) {
    rootEl.removeChild(rootEl.firstChild);
  }
  rootEl.appendChild(renderToolbar() as unknown as Node);
  if (state.tree.status === "loading" && state.tree.families.length === 0) {
    rootEl.appendChild(createEl(document, "div", { class: "ss-empty-box ss-muted" }, t("panel.loading")) as unknown as Node);
    return;
  }
  if (state.tree.status === "empty" || state.tree.status === "error") {
    rootEl.appendChild(renderEmptyOrError() as unknown as Node);
    return;
  }
  const main = createEl(document, "div", { class: "ss-main" }, renderTreePane(), renderDocPane());
  rootEl.appendChild(main as unknown as Node);

  if (pendingScrollRowId !== undefined) {
    const targetRowId = pendingScrollRowId;
    pendingScrollRowId = undefined;
    const rowEl = rootEl.querySelector(`[data-row-id="${CSS.escape(targetRowId)}"]`);
    if (rowEl !== null && "scrollIntoView" in rowEl) {
      rowEl.scrollIntoView({ block: "nearest" });
    }
  }
  if (pendingScrollAnchor !== undefined) {
    const targetAnchor = pendingScrollAnchor;
    pendingScrollAnchor = undefined;
    const anchorEl = document.getElementById(targetAnchor);
    if (anchorEl !== null) {
      anchorEl.scrollIntoView({ block: "center" });
    }
  }
}

async function boot(): Promise<void> {
  // Register handlers BEFORE connect() per MCP Apps contract.
  app.ontoolresult = (result) => {
    const structured = (result as { structuredContent?: ViewerTargetPayload & { surface?: string } }).structuredContent;
    if (structured?.surface === "strict-spec-viewer") {
      void applyTarget(structured);
    }
  };
  app.onhostcontextchanged = () => {
    detectLocale();
    applyTheme();
    render();
  };
  await app.connect();
  detectLocale();
  applyTheme();
  render();
  await loadTree(false);

  const release = (): void => {
    void callTool("release_view", { viewId: state.viewId }).catch(() => {});
  };
  window.addEventListener("pagehide", release);
  window.addEventListener("beforeunload", release);
}

declare global {
  interface Window {
    __SS_PANEL_TEST__?: boolean;
  }
}

if (typeof window === "undefined" || window.__SS_PANEL_TEST__ !== true) {
  void boot();
}
