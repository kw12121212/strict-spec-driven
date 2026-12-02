/**
 * Declared-field label, status, roadmap identity, and spec requirement fact readers.
 *
 * Non-archived documents derive labels and cross-document navigation facts strictly
 * from declared fields as written in the file. Archived entries are never passed here
 * during tree listing so archived files stay unread.
 */

function stringField(record: unknown, key: string): string | undefined {
  if (typeof record === "object" && record !== null && key in record) {
    const value = (record as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }
  return undefined;
}

function soleValue(record: unknown, key: string): unknown {
  if (typeof record === "object" && record !== null && key in record) {
    return (record as Record<string, unknown>)[key];
  }
  return undefined;
}

function numberField(record: unknown, key: string): number | undefined {
  if (typeof record === "object" && record !== null && key in record) {
    const value = (record as Record<string, unknown>)[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }
  }
  return undefined;
}

export function filenameLabel(workspacePath: string): string {
  const parts = workspacePath.split("/");
  return parts[parts.length - 1] || workspacePath;
}

export function deriveDocumentLabel(workspacePath: string, data: unknown, artifactType?: string): string {
  switch (artifactType) {
    case "roadmap_milestone": {
      const milestone = soleValue(data, "milestone");
      if (typeof milestone === "object" && milestone !== null) {
        const keyed = milestone as Record<string, unknown>;
        const ids = Object.keys(keyed);
        if (ids.length === 1) {
          const title = stringField(keyed[ids[0]], "title");
          if (title !== undefined) {
            return title;
          }
        }
      }
      return filenameLabel(workspacePath);
    }
    case "planned_change":
      return stringField(soleValue(data, "planned_change"), "id") ?? filenameLabel(workspacePath);
    case "change_proposal":
      return stringField(soleValue(data, "change"), "id") ?? filenameLabel(workspacePath);
    case "main_spec":
      return stringField(soleValue(data, "spec"), "title") ?? filenameLabel(workspacePath);
    case "scene":
      return stringField(soleValue(data, "scene"), "title") ?? filenameLabel(workspacePath);
    case "lesson":
      return stringField(soleValue(data, "lesson"), "title") ?? filenameLabel(workspacePath);
    case "main_tech":
      return stringField(soleValue(data, "standard"), "title") ?? filenameLabel(workspacePath);
    case "architecture":
      return stringField(soleValue(data, "architecture"), "title") ?? filenameLabel(workspacePath);
    case "design_system":
      return stringField(soleValue(data, "design_system"), "title") ?? filenameLabel(workspacePath);
    case "sop":
      return stringField(soleValue(data, "sop"), "title") ?? filenameLabel(workspacePath);
    case "sop_category":
      return stringField(soleValue(data, "category"), "title") ?? filenameLabel(workspacePath);
    default:
      return filenameLabel(workspacePath);
  }
}

export function deriveDocumentStatus(data: unknown, artifactType?: string): string | undefined {
  switch (artifactType) {
    case "roadmap_milestone":
    case "planned_change":
      return stringField(data, "status");
    default:
      return undefined;
  }
}

export interface RoadmapFacts {
  readonly milestoneId?: string;
  readonly milestoneOrder?: number;
  readonly plannedChangeId?: string;
  readonly plannedChangeMilestone?: string;
}

export function deriveRoadmapFacts(data: unknown, artifactType?: string): RoadmapFacts {
  switch (artifactType) {
    case "roadmap_milestone": {
      const milestone = soleValue(data, "milestone");
      if (typeof milestone === "object" && milestone !== null) {
        const keyed = milestone as Record<string, unknown>;
        const ids = Object.keys(keyed);
        if (ids.length === 1) {
          return { milestoneId: ids[0], milestoneOrder: numberField(data, "order") };
        }
      }
      return {};
    }
    case "planned_change":
      return {
        plannedChangeId: stringField(soleValue(data, "planned_change"), "id"),
        plannedChangeMilestone: stringField(soleValue(data, "planned_change"), "milestone"),
      };
    default:
      return {};
  }
}

export interface SpecFacts {
  readonly specId?: string;
  readonly requirementIds?: readonly string[];
}

export function deriveSpecFacts(data: unknown, artifactType?: string): SpecFacts {
  if (artifactType !== "main_spec") {
    return {};
  }
  const specId = stringField(soleValue(data, "spec"), "id");
  const requirements = soleValue(data, "requirements");
  const requirementIds: string[] = [];
  if (typeof requirements === "object" && requirements !== null && !Array.isArray(requirements)) {
    requirementIds.push(...Object.keys(requirements as Record<string, unknown>));
  }
  return { specId, requirementIds };
}
