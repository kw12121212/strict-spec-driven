/**
 * Dedicated view-model mappers for change planning artifacts:
 * change_proposal, change_design, task_list, question_list, and change_evidence.
 */
import { taskCompletion } from "../model/taskCompletion.ts";
import type { TaskCompletion } from "../model/taskCompletion.ts";
import { partitionDocument, scalarField, soleValue, stringEntries, stringField } from "./recordFields.ts";
import type { DedicatedView } from "./recordFields.ts";

export interface ProposalBody {
  readonly change?: { readonly id?: string; readonly status?: string };
  readonly what: readonly string[];
  readonly why: readonly string[];
  readonly in: readonly string[];
  readonly out: readonly string[];
  readonly unchanged: readonly string[];
  readonly roadmap?: { readonly milestone?: string; readonly plannedChange?: string };
}

const PROPOSAL_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file",
  "change", "summary", "scope", "unchanged_behavior", "roadmap",
]);

export function proposalView(data: unknown): DedicatedView<ProposalBody> {
  const change = soleValue(data, "change");
  const summary = soleValue(data, "summary");
  const scope = soleValue(data, "scope");
  const roadmap = soleValue(data, "roadmap");
  const body: ProposalBody = {
    change: change === undefined
      ? undefined
      : { id: stringField(change, "id"), status: stringField(change, "status") },
    what: stringEntries(soleValue(summary, "what")),
    why: stringEntries(soleValue(summary, "why")),
    in: stringEntries(soleValue(scope, "in")),
    out: stringEntries(soleValue(scope, "out")),
    unchanged: stringEntries(soleValue(data, "unchanged_behavior")),
    roadmap: roadmap === undefined
      ? undefined
      : {
        milestone: stringField(roadmap, "milestone"),
        plannedChange: stringField(roadmap, "planned_change"),
      },
  };
  return { ...partitionDocument(data, PROPOSAL_KEYS), body };
}

export interface DesignDecision {
  readonly id: string;
  readonly text: string;
  readonly rationale: string;
}

export interface DesignAlternative {
  readonly option: string;
  readonly reason: string;
}

export interface DesignBody {
  readonly approach: readonly string[];
  readonly decisions: readonly DesignDecision[];
  readonly alternatives: readonly DesignAlternative[];
  readonly risks: readonly string[];
}

const DESIGN_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file",
  "change", "approach", "decisions", "alternatives", "risks",
]);

export function designView(data: unknown): DedicatedView<DesignBody> {
  const decisionsSource = soleValue(data, "decisions");
  const decisions: DesignDecision[] = [];
  if (typeof decisionsSource === "object" && decisionsSource !== null) {
    for (const [id, entry] of Object.entries(decisionsSource as Record<string, unknown>)) {
      const text = stringField(entry, "decision");
      const rationale = stringField(entry, "rationale");
      if (text !== undefined && rationale !== undefined) {
        decisions.push({ id, text, rationale });
      }
    }
  }
  const alternativesSource = soleValue(data, "alternatives");
  const alternatives: DesignAlternative[] = [];
  if (Array.isArray(alternativesSource)) {
    for (const entry of alternativesSource) {
      const option = stringField(entry, "option");
      const reason = stringField(entry, "reason");
      if (option !== undefined && reason !== undefined) {
        alternatives.push({ option, reason });
      }
    }
  }
  return {
    ...partitionDocument(data, DESIGN_KEYS),
    body: {
      approach: stringEntries(soleValue(data, "approach")),
      decisions,
      alternatives,
      risks: stringEntries(soleValue(data, "risks")),
    },
  };
}

export interface TaskEntry {
  readonly id: string;
  readonly text: string;
  readonly done: boolean;
  readonly command?: string;
}

export interface TaskSection {
  readonly id: string;
  readonly tasks: readonly TaskEntry[];
  readonly completion: TaskCompletion;
}

export interface TasksBody {
  readonly sections: readonly TaskSection[];
  readonly overall: TaskCompletion | undefined;
  readonly gates?: { readonly validationTask?: string; readonly unitTestTask?: string };
}

const TASKS_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file",
  "change", "sections", "testing_gates",
]);

export function tasksView(data: unknown): DedicatedView<TasksBody> {
  const sectionsSource = soleValue(data, "sections");
  const sections: TaskSection[] = [];
  if (typeof sectionsSource === "object" && sectionsSource !== null) {
    for (const [sectionId, tasksSource] of Object.entries(sectionsSource as Record<string, unknown>)) {
      const tasks: TaskEntry[] = [];
      if (typeof tasksSource === "object" && tasksSource !== null) {
        for (const [id, entry] of Object.entries(tasksSource as Record<string, unknown>)) {
          const text = stringField(entry, "text");
          if (text === undefined) {
            continue;
          }
          tasks.push({
            id,
            text,
            done: stringField(entry, "status") === "complete",
            command: stringField(entry, "command"),
          });
        }
      }
      if (tasks.length === 0) {
        continue;
      }
      const done = tasks.filter((task) => task.done).length;
      sections.push({ id: sectionId, tasks, completion: { done, total: tasks.length } });
    }
  }
  const gatesSource = soleValue(data, "testing_gates");
  const gates = gatesSource === undefined
    ? undefined
    : {
      validationTask: stringField(gatesSource, "validation_task"),
      unitTestTask: stringField(gatesSource, "unit_test_task"),
    };
  return { ...partitionDocument(data, TASKS_KEYS), body: { sections, overall: taskCompletion(data), gates } };
}

export interface QuestionEntry {
  readonly id: string;
  readonly question: string;
  readonly context?: string;
  readonly kind?: string;
  readonly answeredBy?: string;
}

export interface QuestionsBody {
  readonly open: readonly QuestionEntry[];
  readonly resolved: readonly (QuestionEntry & { readonly answer?: string })[];
}

const QUESTIONS_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file",
  "change", "open", "resolved",
]);

function questionEntry(id: string, entry: unknown): QuestionEntry | undefined {
  const question = stringField(entry, "question");
  if (question === undefined) {
    return undefined;
  }
  return {
    id,
    question,
    context: stringField(entry, "context"),
    kind: stringField(entry, "kind"),
    answeredBy: stringField(entry, "answered_by"),
  };
}

export function questionsView(data: unknown): DedicatedView<QuestionsBody> {
  const openSource = soleValue(data, "open");
  const open: QuestionEntry[] = [];
  if (Array.isArray(openSource)) {
    for (const entry of openSource) {
      const id = stringField(entry, "id");
      const mapped = id === undefined ? undefined : questionEntry(id, entry);
      if (mapped !== undefined) {
        open.push(mapped);
      }
    }
  }
  const resolvedSource = soleValue(data, "resolved");
  const resolved: (QuestionEntry & { readonly answer?: string })[] = [];
  if (Array.isArray(resolvedSource)) {
    for (const entry of resolvedSource) {
      const id = stringField(entry, "id");
      const mapped = id === undefined ? undefined : questionEntry(id, entry);
      if (mapped !== undefined) {
        resolved.push({ ...mapped, answer: stringField(entry, "answer") });
      }
    }
  }
  return { ...partitionDocument(data, QUESTIONS_KEYS), body: { open, resolved } };
}

export interface EvidenceBody {
  readonly change?: string;
  readonly command?: string;
  readonly exitStatus?: string;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly logPath?: string;
  readonly treeChangedDuringRun?: string;
  readonly fingerprint?: { readonly method?: string; readonly digest?: string; readonly excludes: readonly string[] };
}

const EVIDENCE_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file",
  "change", "project_regression",
]);

export function evidenceView(data: unknown): DedicatedView<EvidenceBody> {
  const regression = soleValue(data, "project_regression");
  const fingerprint = soleValue(regression, "fingerprint");
  return {
    ...partitionDocument(data, EVIDENCE_KEYS),
    body: {
      change: stringField(data, "change"),
      command: stringField(regression, "command"),
      exitStatus: scalarField(regression, "exit_status"),
      startedAt: scalarField(regression, "started_at"),
      finishedAt: scalarField(regression, "finished_at"),
      logPath: stringField(regression, "log_path"),
      treeChangedDuringRun: scalarField(regression, "tree_changed_during_run"),
      fingerprint: fingerprint === undefined
        ? undefined
        : {
          method: stringField(fingerprint, "method"),
          digest: stringField(fingerprint, "digest"),
          excludes: stringEntries(soleValue(fingerprint, "excludes")),
        },
    },
  };
}
