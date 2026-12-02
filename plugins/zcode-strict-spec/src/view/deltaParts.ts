/**
 * Dedicated view-model mappers for change-scoped delta artifacts:
 * delta_spec, delta_scene, and delta_tech, plus shared requirement/step/rule mappers.
 */
import { partitionDocument, soleValue, stringField } from "./recordFields.ts";
import type { DedicatedView } from "./recordFields.ts";

const OPERATION_ORDER = ["ADDED", "MODIFIED", "REMOVED"] as const;

export interface ScenarioStep {
  readonly kind: string;
  readonly text: string;
}

export interface ScenarioEntry {
  readonly id: string;
  readonly steps: readonly ScenarioStep[];
}

export interface RequirementBody {
  readonly id: string;
  readonly strength?: string;
  readonly statement?: string;
  readonly scenarios: readonly ScenarioEntry[];
  readonly reason?: string;
}

export interface CoverageRef {
  readonly specId: string;
  readonly requirementId: string;
}

export interface SceneStep {
  readonly id: string;
  readonly action?: string;
  readonly coveredBy: readonly CoverageRef[];
  readonly noCoverageReason?: string;
  readonly reason?: string;
}

export interface ExceptionFlow {
  readonly id: string;
  readonly trigger?: string;
  readonly steps: readonly SceneStep[];
}

export interface TechRule {
  readonly id: string;
  readonly strength?: string;
  readonly statement?: string;
  readonly rationale?: string;
  readonly enforcement?: { readonly method?: string; readonly detail?: string };
  readonly examples?: { readonly good: readonly string[]; readonly bad: readonly string[] };
  readonly exceptions: readonly string[];
  readonly reason?: string;
}

export interface DeltaOperation<TItems> {
  readonly operation: string;
  readonly items: readonly TItems[];
}

export interface DeltaSpecBody {
  readonly targetSpec?: string;
  readonly newSpec?: { readonly title?: string; readonly path?: string };
  readonly operations: readonly DeltaOperation<RequirementBody>[];
}

export interface DeltaSceneBody {
  readonly targetScene?: string;
  readonly newScene?: {
    readonly title?: string;
    readonly area?: string;
    readonly actors: readonly { readonly name: string; readonly role?: string }[];
    readonly preconditions: readonly string[];
  };
  readonly operations: readonly {
    readonly operation: string;
    readonly mainFlow: readonly SceneStep[];
    readonly exceptionFlows: readonly ExceptionFlow[];
  }[];
}

export interface DeltaTechBody {
  readonly targetStandard?: string;
  readonly newStandard?: { readonly title?: string; readonly category?: string };
  readonly operations: readonly DeltaOperation<TechRule>[];
}

export function requirementBody(id: string, entry: unknown): RequirementBody {
  const scenariosSource = soleValue(entry, "scenarios");
  const scenarios: ScenarioEntry[] = [];
  if (typeof scenariosSource === "object" && scenariosSource !== null && !Array.isArray(scenariosSource)) {
    for (const [scenarioId, stepsSource] of Object.entries(scenariosSource as Record<string, unknown>)) {
      const steps: ScenarioStep[] = [];
      if (Array.isArray(stepsSource)) {
        for (const step of stepsSource) {
          if (typeof step !== "object" || step === null) {
            continue;
          }
          const entries = Object.entries(step as Record<string, unknown>);
          if (entries.length !== 1) {
            continue;
          }
          const [kind, text] = entries[0] as [string, unknown];
          if (typeof text === "string") {
            steps.push({ kind, text });
          }
        }
      }
      scenarios.push({ id: scenarioId, steps });
    }
  }
  return {
    id,
    strength: stringField(entry, "strength"),
    statement: stringField(entry, "statement"),
    scenarios,
    reason: stringField(entry, "reason"),
  };
}

export function sceneStep(id: string, entry: unknown): SceneStep {
  const coverageSource = soleValue(entry, "covered_by");
  const coveredBy: CoverageRef[] = [];
  if (Array.isArray(coverageSource)) {
    for (const ref of coverageSource) {
      const specId = stringField(ref, "spec_id");
      const requirementId = stringField(ref, "requirement_id");
      if (specId !== undefined && requirementId !== undefined) {
        coveredBy.push({ specId, requirementId });
      }
    }
  }
  return {
    id,
    action: stringField(entry, "action"),
    coveredBy,
    noCoverageReason: stringField(entry, "no_coverage_reason"),
    reason: stringField(entry, "reason"),
  };
}

export function keyedSteps(flow: unknown): SceneStep[] {
  if (typeof flow !== "object" || flow === null) {
    return [];
  }
  return Object.entries(flow as Record<string, unknown>).map(([id, entry]) => sceneStep(id, entry));
}

export function techRule(id: string, entry: unknown): TechRule {
  const enforcement = soleValue(entry, "enforcement");
  const examples = soleValue(entry, "examples");
  const goodSource = examples === undefined ? undefined : soleValue(examples, "good");
  const badSource = examples === undefined ? undefined : soleValue(examples, "bad");
  const exceptionSource = soleValue(entry, "exceptions");
  return {
    id,
    strength: stringField(entry, "strength"),
    statement: stringField(entry, "statement"),
    rationale: stringField(entry, "rationale"),
    enforcement: enforcement === undefined
      ? undefined
      : { method: stringField(enforcement, "method"), detail: stringField(enforcement, "detail") },
    examples: examples === undefined
      ? undefined
      : {
        good: Array.isArray(goodSource) ? goodSource.filter((item): item is string => typeof item === "string") : [],
        bad: Array.isArray(badSource) ? badSource.filter((item): item is string => typeof item === "string") : [],
      },
    exceptions: Array.isArray(exceptionSource)
      ? exceptionSource.filter((item): item is string => typeof item === "string")
      : [],
    reason: stringField(entry, "reason"),
  };
}

function operationItems<T>(operations: unknown, mapItem: (id: string, entry: unknown) => T): DeltaOperation<T>[] {
  if (typeof operations !== "object" || operations === null) {
    return [];
  }
  const groups: DeltaOperation<T>[] = [];
  for (const operation of OPERATION_ORDER) {
    const entries = (operations as Record<string, unknown>)[operation];
    if (typeof entries !== "object" || entries === null) {
      continue;
    }
    const items = Object.entries(entries as Record<string, unknown>).map(([id, entry]) => mapItem(id, entry));
    if (items.length === 0) {
      continue;
    }
    groups.push({ operation, items });
  }
  return groups;
}

const DELTA_SPEC_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file",
  "target_spec", "spec", "operations",
]);

export function deltaSpecView(data: unknown): DedicatedView<DeltaSpecBody> {
  const newSpec = soleValue(data, "spec");
  return {
    ...partitionDocument(data, DELTA_SPEC_KEYS),
    body: {
      targetSpec: stringField(data, "target_spec"),
      newSpec: newSpec === undefined
        ? undefined
        : { title: stringField(newSpec, "title"), path: stringField(newSpec, "path") },
      operations: operationItems(soleValue(data, "operations"), requirementBody),
    },
  };
}

const DELTA_SCENE_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file",
  "target_scene", "scene", "operations",
]);

export function deltaSceneView(data: unknown): DedicatedView<DeltaSceneBody> {
  const sceneBlock = soleValue(data, "scene");
  let newScene: DeltaSceneBody["newScene"];
  if (typeof sceneBlock === "object" && sceneBlock !== null) {
    const actorsRaw = soleValue(sceneBlock, "actors");
    const actors: { name: string; role?: string }[] = [];
    if (Array.isArray(actorsRaw)) {
      for (const item of actorsRaw) {
        const name = stringField(item, "name");
        if (name !== undefined) {
          actors.push({ name, role: stringField(item, "role") });
        }
      }
    }
    const preconditionsRaw = soleValue(sceneBlock, "preconditions");
    const preconditions = Array.isArray(preconditionsRaw)
      ? preconditionsRaw.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];
    newScene = {
      title: stringField(sceneBlock, "title"),
      area: stringField(sceneBlock, "area"),
      actors,
      preconditions,
    };
  }

  const operationsSource = soleValue(data, "operations");
  const operations: DeltaSceneBody["operations"][number][] = [];
  if (typeof operationsSource === "object" && operationsSource !== null) {
    for (const operation of OPERATION_ORDER) {
      const group = (operationsSource as Record<string, unknown>)[operation];
      if (typeof group !== "object" || group === null) {
        continue;
      }
      const exceptionSource = soleValue(group, "exception_flows");
      const exceptionFlows: ExceptionFlow[] = [];
      if (typeof exceptionSource === "object" && exceptionSource !== null) {
        for (const [flowId, flow] of Object.entries(exceptionSource as Record<string, unknown>)) {
          exceptionFlows.push({
            id: flowId,
            trigger: stringField(flow, "trigger"),
            steps: keyedSteps(soleValue(flow, "steps")),
          });
        }
      }
      const mainFlow = keyedSteps(soleValue(group, "main_flow"));
      if (mainFlow.length === 0 && exceptionFlows.length === 0) {
        continue;
      }
      operations.push({ operation, mainFlow, exceptionFlows });
    }
  }
  return {
    ...partitionDocument(data, DELTA_SCENE_KEYS),
    body: {
      targetScene: stringField(data, "target_scene"),
      ...(newScene !== undefined ? { newScene } : {}),
      operations,
    },
  };
}

const DELTA_TECH_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file",
  "target_standard", "standard", "operations",
]);

export function deltaTechView(data: unknown): DedicatedView<DeltaTechBody> {
  const newStandard = soleValue(data, "standard");
  return {
    ...partitionDocument(data, DELTA_TECH_KEYS),
    body: {
      targetStandard: stringField(data, "target_standard"),
      newStandard: newStandard === undefined
        ? undefined
        : { title: stringField(newStandard, "title"), category: stringField(newStandard, "category") },
      operations: operationItems(soleValue(data, "operations"), techRule),
    },
  };
}
