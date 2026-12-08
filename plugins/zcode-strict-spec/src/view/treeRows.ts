/**
 * Pure tree-flattening, keyboard/pointer interaction, and ancestor expansion helpers.
 */
import type { DocumentNode, FamilyId, NodeKind, TaskCompletion, TreeState } from "../model/nodes.ts";

export interface TreeRow {
  readonly id: string;
  readonly kind: NodeKind;
  readonly depth: number;
  readonly label: string;
  readonly path: string;
  readonly family: FamilyId;
  readonly archived: boolean;
  readonly loaded: boolean;
  readonly count?: number;
  readonly status?: string;
  readonly taskCompletion?: TaskCompletion;
  readonly open: boolean;
  readonly expandable: boolean;
  readonly document: boolean;
  readonly glyph: "family" | "folder" | "archive" | "index" | "spec" | "scene" | "roadmap" | "change" | "config" | "document" | "truncation";
}

function glyphForNode(node: DocumentNode, artifactType?: string): TreeRow["glyph"] {
  if (node.kind === "truncation") return "truncation";
  if (node.kind === "family") return "family";
  if (node.kind === "group") return node.archived && node.label === "archive" ? "archive" : "folder";
  if (node.label === "INDEX.yaml") return "index";
  switch (artifactType) {
    case "main_spec":
    case "spec_index":
    case "delta_spec":
      return "spec";
    case "scene":
    case "scenes_index":
    case "delta_scene":
      return "scene";
    case "roadmap_index":
    case "roadmap_milestone":
    case "planned_change":
      return "roadmap";
    case "change_proposal":
    case "change_design":
    case "task_list":
    case "question_list":
    case "change_evidence":
      return "change";
    case "workflow_config":
    case "architecture":
    case "design_system":
      return "config";
    default:
      return "document";
  }
}

/**
 * Flatten the tree into visible rows given the per-workspace collapsed group set.
 * A group is open when it is loaded AND not explicitly collapsed in `collapsedIds`.
 * Unloaded groups (such as deferred archive directories) always render closed and omit entry counts.
 */
export function flattenTreeRows(
  state: TreeState,
  collapsedIds: ReadonlySet<string> = new Set(),
): TreeRow[] {
  if (state.status !== "ready") {
    return [];
  }
  const rows: TreeRow[] = [];
  const visit = (nodes: readonly DocumentNode[], depth: number): void => {
    for (const node of nodes) {
      if (node.kind === "truncation") {
        rows.push({
          id: node.id,
          kind: "truncation",
          depth,
          label: node.label,
          path: node.path,
          family: node.family,
          archived: node.archived,
          loaded: true,
          open: false,
          expandable: false,
          document: false,
          glyph: "truncation",
        });
        continue;
      }
      const isGroup = node.kind === "family" || node.kind === "group";
      const open = isGroup && node.loaded && !collapsedIds.has(node.id);
      const children = node.children ?? [];
      const count = isGroup && node.loaded
        ? children.filter((child) => child.kind !== "truncation").length
        : undefined;
      const record = state.documents[node.path];
      rows.push({
        id: node.id,
        kind: node.kind,
        depth,
        label: node.label,
        path: node.path,
        family: node.family,
        archived: node.archived,
        loaded: node.loaded,
        count,
        status: node.kind === "document" ? record?.status : undefined,
        taskCompletion: isGroup && !node.archived ? state.changeCompletion?.[node.path] : undefined,
        open,
        expandable: isGroup,
        document: node.kind === "document",
        glyph: glyphForNode(node, record?.artifactType),
      });
      if (open && children.length > 0) {
        visit(children, depth + 1);
      }
    }
  };
  visit(state.families, 0);
  return rows;
}

export interface KeyOutcome {
  readonly focusId?: string;
  readonly activation?: "expand" | "collapse" | "open";
}

export function keyOutcomeFor(
  rows: readonly TreeRow[],
  focusedId: string | undefined,
  key: string,
): KeyOutcome | undefined {
  if (rows.length === 0) {
    return undefined;
  }
  const index = focusedId === undefined ? -1 : rows.findIndex((row) => row.id === focusedId);
  const focused = index >= 0 ? rows[index] : undefined;
  switch (key) {
    case "ArrowDown": {
      const next = index < 0 ? rows[0] : rows[index + 1];
      return next === undefined ? undefined : { focusId: next.id };
    }
    case "ArrowUp": {
      const previous = index < 0 ? rows[rows.length - 1] : rows[index - 1];
      return previous === undefined ? undefined : { focusId: previous.id };
    }
    case "Home":
      return { focusId: rows[0].id };
    case "End":
      return { focusId: rows[rows.length - 1].id };
    case "ArrowRight": {
      if (focused === undefined || !focused.expandable) {
        return undefined;
      }
      if (!focused.open) {
        return { activation: "expand" };
      }
      const next = rows[index + 1];
      return next !== undefined && next.depth > focused.depth ? { focusId: next.id } : undefined;
    }
    case "ArrowLeft": {
      if (focused === undefined) {
        return undefined;
      }
      if (focused.expandable && focused.open) {
        return { activation: "collapse" };
      }
      for (let candidate = index - 1; candidate >= 0; candidate -= 1) {
        if (rows[candidate].expandable && rows[candidate].depth < focused.depth) {
          return { focusId: rows[candidate].id };
        }
      }
      return undefined;
    }
    case "Enter":
    case " ":
    case "Spacebar": {
      if (focused === undefined) {
        return undefined;
      }
      if (focused.expandable) {
        return { activation: focused.open ? "collapse" : "expand" };
      }
      if (focused.document) {
        return { activation: "open" };
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

export function clickOutcomeFor(row: TreeRow): KeyOutcome | undefined {
  if (row.kind === "truncation") {
    return undefined;
  }
  if (row.expandable) {
    return { focusId: row.id, activation: row.open ? "collapse" : "expand" };
  }
  return row.document ? { focusId: row.id, activation: "open" } : { focusId: row.id };
}

/**
 * Find ancestor group ids leading to `targetPath` in `families`, and also
 * identify any unloaded archive group that must be lazily expanded to reach it.
 */
export function locateTargetAncestors(
  families: readonly DocumentNode[],
  targetPath: string,
): { readonly ancestorIds: readonly string[]; readonly unloadedGroupPath: string | null; readonly found: boolean } {
  const walk = (
    nodes: readonly DocumentNode[],
    trail: string[],
  ): { ancestorIds: string[]; unloadedGroupPath: string | null; found: boolean } | null => {
    for (const node of nodes) {
      if (node.kind === "document" && node.path === targetPath) {
        return { ancestorIds: trail, unloadedGroupPath: null, found: true };
      }
      if (node.kind === "family" || node.kind === "group") {
        if (!node.loaded && (targetPath === node.path || targetPath.startsWith(`${node.path}/`))) {
          return { ancestorIds: [...trail, node.id], unloadedGroupPath: node.path, found: false };
        }
        if (node.children && node.children.length > 0) {
          const hit = walk(node.children, [...trail, node.id]);
          if (hit !== null) {
            return hit;
          }
        }
      }
    }
    return null;
  };
  return walk(families, []) ?? { ancestorIds: [], unloadedGroupPath: null, found: false };
}

/**
 * Attach lazily loaded children onto a matching group node inside a cloned tree.
 */
export function attachGroupChildren(
  families: readonly DocumentNode[],
  groupPath: string,
  children: readonly DocumentNode[],
  truncated: boolean,
): DocumentNode[] {
  const update = (nodes: readonly DocumentNode[]): DocumentNode[] =>
    nodes.map((node) => {
      if (node.kind === "group" && node.path === groupPath) {
        return { ...node, children: [...children], loaded: true, truncated };
      }
      if (node.children && node.children.length > 0) {
        return { ...node, children: update(node.children) };
      }
      return node;
    });
  return update(families);
}
