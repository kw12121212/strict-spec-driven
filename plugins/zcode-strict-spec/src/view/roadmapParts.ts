/**
 * Dedicated view-model mappers and cross-document resolvers for roadmap artifacts:
 * roadmap_index, roadmap_milestone, and planned_change.
 */
import type { DocumentRecord, OwnedPlannedChangeEntry } from "../model/nodes.ts";
import { isRecord, partitionDocument, soleValue, stringEntries, stringField } from "./recordFields.ts";
import type { DedicatedView } from "./recordFields.ts";

export interface RoadmapIndexEntry {
  readonly id: string;
  readonly title?: string;
  readonly path?: string;
  readonly status?: string;
  readonly order?: number;
}

export interface RoadmapIndexBody {
  readonly milestones: readonly RoadmapIndexEntry[];
}

const INDEX_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file", "milestones",
]);

export function roadmapIndexView(data: unknown): DedicatedView<RoadmapIndexBody> {
  const milestonesSource = soleValue(data, "milestones");
  const milestones: RoadmapIndexEntry[] = [];
  if (isRecord(milestonesSource)) {
    for (const [id, entry] of Object.entries(milestonesSource)) {
      milestones.push({
        id,
        title: stringField(entry, "title"),
        path: stringField(entry, "path"),
        status: stringField(entry, "status"),
      });
    }
  }
  return { ...partitionDocument(data, INDEX_KEYS), body: { milestones } };
}

export function orderedIndexMilestones(
  entries: readonly RoadmapIndexEntry[],
  documents: Readonly<Record<string, DocumentRecord>>,
): readonly RoadmapIndexEntry[] {
  const orderByMilestoneId = new Map<string, number>();
  for (const record of Object.values(documents)) {
    if (record.milestoneId !== undefined && record.milestoneOrder !== undefined) {
      orderByMilestoneId.set(record.milestoneId, record.milestoneOrder);
    }
  }
  return entries
    .map((entry, index) => ({ entry, index, order: orderByMilestoneId.get(entry.id) }))
    .sort((left, right) => {
      if (left.order !== undefined && right.order !== undefined && left.order !== right.order) {
        return left.order - right.order;
      }
      if (left.order !== undefined && right.order === undefined) {
        return -1;
      }
      if (left.order === undefined && right.order !== undefined) {
        return 1;
      }
      return left.index - right.index;
    })
    .map((ranked) => ({ ...ranked.entry, order: ranked.order }));
}

export interface MilestoneIntakeQuestion {
  readonly id: string;
  readonly question: string;
  readonly context?: string;
  readonly impact?: string;
  readonly recommendation?: string;
}

export interface MilestoneBody {
  readonly milestone?: { readonly id: string; readonly title?: string };
  readonly status?: string;
  readonly goal?: string;
  readonly in: readonly string[];
  readonly out: readonly string[];
  readonly doneCriteria: readonly string[];
  readonly dependencies: readonly string[];
  readonly risks: readonly string[];
  readonly notes: readonly string[];
  readonly details?: string;
  readonly intakeQuestions: readonly MilestoneIntakeQuestion[];
}

const MILESTONE_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file", "milestone",
  "order", "goal", "scope", "done_criteria", "intake_questions",
  "dependencies", "risks", "status", "notes", "details",
]);

export function milestoneView(data: unknown): DedicatedView<MilestoneBody> {
  const milestoneSource = soleValue(data, "milestone");
  let milestone: MilestoneBody["milestone"];
  if (isRecord(milestoneSource)) {
    const ids = Object.keys(milestoneSource);
    if (ids.length === 1) {
      milestone = { id: ids[0], title: stringField(milestoneSource[ids[0]], "title") };
    }
  }
  const scope = soleValue(data, "scope");
  const questionsSource = soleValue(data, "intake_questions");
  const intakeQuestions: MilestoneIntakeQuestion[] = [];
  if (Array.isArray(questionsSource)) {
    for (const entry of questionsSource) {
      const id = stringField(entry, "id");
      const question = stringField(entry, "question");
      if (id === undefined || question === undefined) {
        continue;
      }
      intakeQuestions.push({
        id,
        question,
        context: stringField(entry, "context"),
        impact: stringField(entry, "impact"),
        recommendation: stringField(entry, "recommendation"),
      });
    }
  }
  return {
    ...partitionDocument(data, MILESTONE_KEYS),
    body: {
      milestone,
      status: stringField(data, "status"),
      goal: stringField(data, "goal"),
      in: stringEntries(soleValue(scope, "in")),
      out: stringEntries(soleValue(scope, "out")),
      doneCriteria: stringEntries(soleValue(data, "done_criteria")),
      dependencies: stringEntries(soleValue(data, "dependencies")),
      risks: stringEntries(soleValue(data, "risks")),
      notes: stringEntries(soleValue(data, "notes")),
      details: stringField(data, "details"),
      intakeQuestions,
    },
  };
}

export function ownedPlannedChanges(
  documents: Readonly<Record<string, DocumentRecord>>,
  milestoneId: string,
): readonly OwnedPlannedChangeEntry[] {
  return Object.values(documents)
    .filter((record) =>
      !record.archived
      && record.family === "roadmap"
      && record.plannedChangeId !== undefined
      && record.plannedChangeMilestone === milestoneId)
    .map((record) => ({
      path: record.path,
      id: record.plannedChangeId,
      label: record.label,
      status: record.status,
    }))
    .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
}

export interface PlannedChangeBody {
  readonly id?: string;
  readonly milestone?: string;
  readonly status?: string;
  readonly summary?: string;
  readonly details?: string;
  readonly dependsOn: readonly string[];
}

const PLANNED_CHANGE_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file", "planned_change",
  "status", "summary", "details", "depends_on",
]);

export function plannedChangeView(data: unknown): DedicatedView<PlannedChangeBody> {
  const plannedChange = soleValue(data, "planned_change");
  return {
    ...partitionDocument(data, PLANNED_CHANGE_KEYS),
    body: {
      id: stringField(plannedChange, "id"),
      milestone: stringField(plannedChange, "milestone"),
      status: stringField(data, "status"),
      summary: stringField(data, "summary"),
      details: stringField(data, "details"),
      dependsOn: stringEntries(soleValue(data, "depends_on")),
    },
  };
}

export function resolvePlannedChangeTarget(
  documents: Readonly<Record<string, DocumentRecord>>,
  plannedChangeId: string,
): DocumentRecord | undefined {
  return Object.values(documents).find(
    (record) => !record.archived && record.plannedChangeId === plannedChangeId,
  );
}

export function resolveMilestoneTarget(
  documents: Readonly<Record<string, DocumentRecord>>,
  milestoneId: string,
  declaredPath?: string,
): DocumentRecord | undefined {
  const byId = Object.values(documents).find(
    (record) => !record.archived && record.milestoneId === milestoneId,
  );
  if (byId !== undefined) {
    return byId;
  }
  if (declaredPath !== undefined) {
    const normalized = declaredPath.startsWith(".strict-spec-driven/")
      ? declaredPath
      : `.strict-spec-driven/${declaredPath.replace(/^\.\//u, "")}`;
    return documents[normalized];
  }
  return undefined;
}
