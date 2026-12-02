/**
 * Dedicated view-model mappers for spec artifacts: main_spec and spec_index.
 */
import { requirementBody } from "./deltaParts.ts";
import type { RequirementBody } from "./deltaParts.ts";
import { partitionDocument, soleValue, stringField } from "./recordFields.ts";
import type { DedicatedView } from "./recordFields.ts";

export function requirementAnchor(specId: string, requirementId: string): string {
  return `strict-spec-req-${specId}-${requirementId}`;
}

export interface SpecViewBody {
  readonly spec?: { readonly id?: string; readonly title?: string };
  readonly requirements: readonly RequirementBody[];
}

const SPEC_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file",
  "spec", "requirements",
]);

export function specView(data: unknown): DedicatedView<SpecViewBody> {
  const spec = soleValue(data, "spec");
  const requirementsSource = soleValue(data, "requirements");
  const requirements: RequirementBody[] = [];
  if (typeof requirementsSource === "object" && requirementsSource !== null && !Array.isArray(requirementsSource)) {
    for (const [id, entry] of Object.entries(requirementsSource as Record<string, unknown>)) {
      requirements.push(requirementBody(id, entry));
    }
  }
  return {
    ...partitionDocument(data, SPEC_KEYS),
    body: {
      spec: spec === undefined
        ? undefined
        : { id: stringField(spec, "id"), title: stringField(spec, "title") },
      requirements,
    },
  };
}

export interface SpecIndexEntry {
  readonly id: string;
  readonly title?: string;
  readonly path?: string;
}

export interface SpecAreaGroup {
  readonly area: string;
  readonly specs: readonly SpecIndexEntry[];
}

export interface SpecIndexBody {
  readonly groups: readonly SpecAreaGroup[];
}

const SPEC_INDEX_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file", "specs",
]);

export const UNSPECIFIED_AREA = "(unspecified)";

export function specAreaOfPath(declaredPath: string | undefined): string {
  if (declaredPath === undefined) {
    return UNSPECIFIED_AREA;
  }
  const segments = declaredPath.split("/");
  const specsAt = segments.lastIndexOf("specs");
  const rest = specsAt === -1 ? segments : segments.slice(specsAt + 1);
  return rest.length >= 2 && rest[0] !== undefined && rest[0].length > 0 ? rest[0] : UNSPECIFIED_AREA;
}

export function specIndexView(data: unknown): DedicatedView<SpecIndexBody> {
  const specsSource = soleValue(data, "specs");
  const entries: SpecIndexEntry[] = [];
  if (Array.isArray(specsSource)) {
    for (const entry of specsSource) {
      const id = stringField(entry, "id");
      if (id === undefined) {
        continue;
      }
      entries.push({ id, title: stringField(entry, "title"), path: stringField(entry, "path") });
    }
  }
  const groups: SpecAreaGroup[] = [];
  const groupByArea = new Map<string, { area: string; specs: SpecIndexEntry[] }>();
  for (const entry of entries) {
    const area = specAreaOfPath(entry.path);
    let group = groupByArea.get(area);
    if (group === undefined) {
      group = { area, specs: [] };
      groupByArea.set(area, group);
      groups.push(group);
    }
    group.specs.push(entry);
  }
  return { ...partitionDocument(data, SPEC_INDEX_KEYS), body: { groups } };
}
