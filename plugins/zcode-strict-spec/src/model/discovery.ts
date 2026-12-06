/**
 * Read-only workspace discovery, lazy archive expansion, and archived-milestone ownership resolution.
 *
 * - Presents the 10 canonical strict artifact families in fixed order, omitting absent families.
 * - Keeps archive directories (`roadmap/archive`, `changes/archive`) collapsed and unread by default.
 * - Reads non-archived files with bounded concurrency to populate declared labels, statuses,
 *   roadmap/spec cross-document indices, and active change task completion counts.
 * - Never reads archived file contents during tree listing or archive expansion; only reads
 *   archived planned-change files on demand when an archived roadmap milestone is explicitly opened.
 */
import { isKnownArtifactType } from "./classifier.ts";
import type { DirEntry, ReadOnlyFsPort } from "./fsPort.ts";
import { deriveDocumentLabel, deriveDocumentStatus, deriveRoadmapFacts, deriveSpecFacts, filenameLabel } from "./labels.ts";
import { loadDocument } from "./loader.ts";
import { FAMILY_ORDER, FAMILY_SOURCES } from "./nodes.ts";
import type { DocumentLoadResult, DocumentNode, DocumentRecord, FamilyId, OwnedPlannedChangeEntry, TaskCompletion, TreeState } from "./nodes.ts";
import { WORKFLOW_ROOT } from "./root.ts";
import { parentDirectory, taskCompletion } from "./taskCompletion.ts";

const ARCHIVE_DIR_NAME = "archive";
const ARCHIVED_PLANNED_CHANGES_DIR = `${WORKFLOW_ROOT}/roadmap/archive/planned-changes`;
const DEFAULT_CONCURRENCY = 8;

export interface FamilyPresence {
  readonly present: readonly FamilyId[];
  readonly absent: readonly FamilyId[];
}

function joinPath(dir: string, name: string): string {
  return dir === "" ? name : `${dir}/${name}`;
}

export function resolveFamilyPresence(rootEntries: readonly DirEntry[]): FamilyPresence {
  const names = new Set(rootEntries.map((entry) => entry.name));
  const present: FamilyId[] = [];
  const absent: FamilyId[] = [];
  for (const family of FAMILY_ORDER) {
    const sources = FAMILY_SOURCES[family];
    if (sources.some((name) => names.has(name))) {
      present.push(family);
    } else {
      absent.push(family);
    }
  }
  return { present, absent };
}

/** Bounded-concurrency, order-preserving async map helper. */
export async function mapBounded<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: limit }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  });
  await Promise.all(runners);
  return results;
}

function truncationMarker(dirPath: string, family: FamilyId, archived: boolean): DocumentNode {
  return {
    id: `${dirPath === "" ? WORKFLOW_ROOT : dirPath}::truncated`,
    kind: "truncation",
    path: dirPath,
    family,
    label: "",
    archived,
    loaded: true,
    truncated: true,
  };
}

function groupNode(
  dirPath: string,
  family: FamilyId,
  archived: boolean,
  loaded: boolean,
  children: DocumentNode[] = [],
): DocumentNode {
  return {
    id: dirPath,
    kind: "group",
    path: dirPath,
    family,
    label: filenameLabel(dirPath),
    archived,
    children,
    loaded,
    truncated: false,
  };
}

function documentNode(filePath: string, family: FamilyId, archived: boolean): DocumentNode {
  return {
    id: filePath,
    kind: "document",
    path: filePath,
    family,
    label: filenameLabel(filePath),
    archived,
    loaded: true,
    truncated: false,
  };
}

function withChildren(group: DocumentNode, children: DocumentNode[], truncated: boolean): DocumentNode {
  const fullChildren = truncated ? [...children, truncationMarker(group.path, group.family, group.archived)] : children;
  return { ...group, children: fullChildren, truncated };
}

interface WalkedDirectory {
  readonly children: DocumentNode[];
  readonly truncated: boolean;
}

async function walkDirectory(
  port: ReadOnlyFsPort,
  dirPath: string,
  family: FamilyId,
  archived: boolean,
  expandedGroups: ReadonlySet<string>,
): Promise<WalkedDirectory> {
  const listed = await port.listDir(dirPath);
  if (!listed.ok) {
    return { children: [], truncated: false };
  }
  const children: DocumentNode[] = [];
  for (const entry of listed.listing.entries) {
    const entryPath = joinPath(listed.listing.path, entry.name);
    if (entry.type === "directory") {
      const isArchiveRoot = entry.name === ARCHIVE_DIR_NAME && !archived;
      if (isArchiveRoot && !expandedGroups.has(entryPath)) {
        children.push(groupNode(entryPath, family, true, false));
        continue;
      }
      const nextArchived = archived || isArchiveRoot;
      const walked = await walkDirectory(port, entryPath, family, nextArchived, expandedGroups);
      children.push(withChildren(groupNode(entryPath, family, nextArchived, true), walked.children, walked.truncated));
      continue;
    }
    if (entry.type === "file") {
      children.push(documentNode(entryPath, family, archived));
    }
  }
  return { children, truncated: listed.listing.truncated };
}

async function loadFamilyNode(
  port: ReadOnlyFsPort,
  family: FamilyId,
  rootEntries: readonly DirEntry[],
  expandedGroups: ReadonlySet<string>,
): Promise<DocumentNode> {
  const familyNode: DocumentNode = {
    id: `${WORKFLOW_ROOT}/${family}`,
    kind: "family",
    path: `${WORKFLOW_ROOT}/${family}`,
    family,
    label: family,
    archived: false,
    children: [],
    loaded: true,
    truncated: false,
  };
  const sources = FAMILY_SOURCES[family];
  const children: DocumentNode[] = [];
  for (const source of sources) {
    const entry = rootEntries.find((candidate) => candidate.name === source);
    if (!entry) {
      continue;
    }
    if (entry.type === "file") {
      children.push(documentNode(joinPath(WORKFLOW_ROOT, source), family, false));
      continue;
    }
    if (entry.type === "directory") {
      const sourcePath = joinPath(WORKFLOW_ROOT, source);
      const walked = await walkDirectory(port, sourcePath, family, false, expandedGroups);
      const group = withChildren(groupNode(sourcePath, family, false, true), walked.children, walked.truncated);
      children.push(...(group.children ?? []));
    }
  }
  return { ...familyNode, children };
}

function collectDocuments(nodes: readonly DocumentNode[], out: DocumentNode[]): void {
  for (const node of nodes) {
    if (node.kind === "document") {
      out.push(node);
    } else if (node.children) {
      collectDocuments(node.children, out);
    }
  }
}

/**
 * Load the workspace tree, reading non-archived documents for labels/badges/indices
 * while leaving collapsed archive groups completely unread.
 */
export async function loadWorkspaceTree(
  port: ReadOnlyFsPort,
  options: { readonly expandedGroups?: readonly string[]; readonly concurrency?: number } = {},
): Promise<TreeState> {
  const expandedSet = new Set(options.expandedGroups ?? []);
  const rootListed = await port.listDir(WORKFLOW_ROOT);
  if (!rootListed.ok) {
    if (rootListed.code === "not-found" || rootListed.code === "not-directory" || rootListed.code === "outside-workspace") {
      return { status: "empty", families: [], documents: {} };
    }
    return { status: "error", errorCode: rootListed.code, families: [], documents: {} };
  }
  const presence = resolveFamilyPresence(rootListed.listing.entries);
  const families: DocumentNode[] = [];
  for (const family of presence.present) {
    families.push(await loadFamilyNode(port, family, rootListed.listing.entries, expandedSet));
  }

  const allDocNodes: DocumentNode[] = [];
  collectDocuments(families, allDocNodes);

  const documents: Record<string, DocumentRecord> = {};
  const changeCompletion: Record<string, TaskCompletion> = {};

  // Archived files are never read during tree loading — label from filename only.
  const nonArchivedNodes: DocumentNode[] = [];
  for (const node of allDocNodes) {
    if (node.archived) {
      documents[node.path] = {
        path: node.path,
        family: node.family,
        label: node.label,
        known: false,
        archived: true,
      };
    } else {
      nonArchivedNodes.push(node);
    }
  }

  const loadedDocs = await mapBounded(
    nonArchivedNodes,
    options.concurrency ?? DEFAULT_CONCURRENCY,
    async (node) => ({ node, loaded: await loadDocument(port, node.path) }),
  );

  for (const { node, loaded } of loadedDocs) {
    if (!loaded.ok) {
      documents[node.path] = {
        path: node.path,
        family: node.family,
        label: node.label,
        known: false,
        archived: false,
      };
      continue;
    }
    const artifactType = loaded.artifactType;
    const known = isKnownArtifactType(artifactType);
    const label = deriveDocumentLabel(node.path, loaded.data, artifactType);
    const status = deriveDocumentStatus(loaded.data, artifactType);
    const roadmap = deriveRoadmapFacts(loaded.data, artifactType);
    const spec = deriveSpecFacts(loaded.data, artifactType);

    node.label = label;
    documents[node.path] = {
      path: node.path,
      family: node.family,
      label,
      ...(artifactType !== undefined ? { artifactType } : {}),
      known,
      ...(status !== undefined ? { status } : {}),
      ...(roadmap.milestoneId !== undefined ? { milestoneId: roadmap.milestoneId } : {}),
      ...(roadmap.milestoneOrder !== undefined ? { milestoneOrder: roadmap.milestoneOrder } : {}),
      ...(roadmap.plannedChangeId !== undefined ? { plannedChangeId: roadmap.plannedChangeId } : {}),
      ...(roadmap.plannedChangeMilestone !== undefined ? { plannedChangeMilestone: roadmap.plannedChangeMilestone } : {}),
      ...(spec.specId !== undefined ? { specId: spec.specId } : {}),
      ...(spec.requirementIds !== undefined ? { requirementIds: spec.requirementIds } : {}),
      archived: false,
    };

    if (node.family === "changes" && artifactType === "task_list") {
      const completion = taskCompletion(loaded.data);
      if (completion !== undefined) {
        changeCompletion[parentDirectory(node.path)] = completion;
      }
    }
  }

  return {
    status: "ready",
    families,
    documents,
    changeCompletion,
    ...(rootListed.listing.truncated ? { rootTruncated: true } : {}),
  };
}

export interface ExpandGroupResult {
  readonly ok: true;
  readonly path: string;
  readonly children: readonly DocumentNode[];
  readonly truncated: boolean;
  readonly documents: Readonly<Record<string, DocumentRecord>>;
}

export interface ExpandGroupError {
  readonly ok: false;
  readonly path: string;
  readonly code: string;
  readonly message?: string;
}

/**
 * Infer the family of a workflow-relative path under `.strict-spec-driven/`.
 */
export function inferFamilyOfPath(workflowPath: string): FamilyId | null {
  const prefix = `${WORKFLOW_ROOT}/`;
  if (!workflowPath.startsWith(prefix)) {
    return null;
  }
  const rest = workflowPath.slice(prefix.length);
  const first = rest.split("/")[0];
  for (const family of FAMILY_ORDER) {
    if (FAMILY_SOURCES[family].includes(first)) {
      return family;
    }
  }
  return null;
}

/**
 * Lazily list one collapsed group (typically an archive directory).
 * Archived files are labeled from their names alone and never read.
 */
export async function expandTreeGroup(
  port: ReadOnlyFsPort,
  groupPath: string,
): Promise<ExpandGroupResult | ExpandGroupError> {
  const family = inferFamilyOfPath(groupPath);
  if (family === null) {
    return { ok: false, path: groupPath, code: "unknown-family", message: `cannot infer artifact family for ${groupPath}` };
  }
  const listed = await port.listDir(groupPath);
  if (!listed.ok) {
    return { ok: false, path: groupPath, code: listed.code, message: listed.message };
  }
  const archived = groupPath.includes(`/${ARCHIVE_DIR_NAME}`) || groupPath.endsWith(`/${ARCHIVE_DIR_NAME}`);
  const walked = await walkDirectory(port, groupPath, family, archived, new Set([groupPath]));
  const wrapped = withChildren(groupNode(groupPath, family, archived, true), walked.children, walked.truncated);
  const children = wrapped.children ?? [];
  const docs: DocumentNode[] = [];
  collectDocuments(children, docs);
  const documents: Record<string, DocumentRecord> = {};
  for (const node of docs) {
    documents[node.path] = {
      path: node.path,
      family: node.family,
      label: node.label,
      known: false,
      archived: node.archived,
    };
  }
  return {
    ok: true,
    path: groupPath,
    children,
    truncated: walked.truncated,
    documents,
  };
}

function declaredMilestoneOfPlannedChange(data: unknown): string | undefined {
  if (typeof data !== "object" || data === null) {
    return undefined;
  }
  const pc = (data as Record<string, unknown>).planned_change;
  if (typeof pc !== "object" || pc === null) {
    return undefined;
  }
  const milestone = (pc as Record<string, unknown>).milestone;
  return typeof milestone === "string" && milestone.trim().length > 0 ? milestone : undefined;
}

function declaredIdentityOfPlannedChange(data: unknown): { readonly id?: string; readonly status?: string } {
  const result: { id?: string; status?: string } = {};
  if (typeof data !== "object" || data === null) {
    return result;
  }
  const record = data as Record<string, unknown>;
  if (typeof record.status === "string" && record.status.trim().length > 0) {
    result.status = record.status;
  }
  const pc = record.planned_change;
  if (typeof pc === "object" && pc !== null) {
    const id = (pc as Record<string, unknown>).id;
    if (typeof id === "string" && id.trim().length > 0) {
      result.id = id;
    }
  }
  return result;
}

/**
 * Resolve planned changes owned by an archived roadmap milestone by reading
 * `.strict-spec-driven/roadmap/archive/planned-changes/` on demand.
 */
export async function resolveArchivedMilestoneOwned(
  port: ReadOnlyFsPort,
  milestoneId: string,
): Promise<{ readonly owned: readonly OwnedPlannedChangeEntry[]; readonly truncated: boolean }> {
  const listed = await port.listDir(ARCHIVED_PLANNED_CHANGES_DIR);
  if (!listed.ok) {
    return { owned: [], truncated: false };
  }
  const fileEntries = listed.listing.entries.filter((entry) => entry.type === "file");
  const reads = await mapBounded(fileEntries, DEFAULT_CONCURRENCY, async (entry) => {
    const entryPath = `${ARCHIVED_PLANNED_CHANGES_DIR}/${entry.name}`;
    const loaded = await loadDocument(port, entryPath);
    return { entryPath, loaded };
  });
  const owned: OwnedPlannedChangeEntry[] = [];
  for (const { entryPath, loaded } of reads) {
    if (!loaded.ok || loaded.artifactType !== "planned_change") {
      continue;
    }
    if (declaredMilestoneOfPlannedChange(loaded.data) !== milestoneId) {
      continue;
    }
    const identity = declaredIdentityOfPlannedChange(loaded.data);
    owned.push({
      path: entryPath,
      ...(identity.id !== undefined ? { id: identity.id } : {}),
      label: filenameLabel(entryPath),
      ...(identity.status !== undefined ? { status: identity.status } : {}),
    });
  }
  return { owned, truncated: listed.listing.truncated };
}

/**
 * Load one document, attaching archived-milestone owned planned changes when
 * reading an archived `roadmap_milestone`.
 */
export async function loadDocumentForViewer(port: ReadOnlyFsPort, relativePath: string): Promise<DocumentLoadResult> {
  const result = await loadDocument(port, relativePath);
  if (!result.ok) {
    return result;
  }
  if (
    result.artifactType === "roadmap_milestone"
    && relativePath.startsWith(`${WORKFLOW_ROOT}/roadmap/${ARCHIVE_DIR_NAME}/`)
  ) {
    const facts = deriveRoadmapFacts(result.data, result.artifactType);
    if (facts.milestoneId !== undefined) {
      const archived = await resolveArchivedMilestoneOwned(port, facts.milestoneId);
      return {
        ...result,
        archivedOwned: archived.owned,
        archivedOwnedTruncated: archived.truncated,
      };
    }
  }
  return result;
}
