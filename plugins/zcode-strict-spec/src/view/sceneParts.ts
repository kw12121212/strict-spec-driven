/**
 * Dedicated view-model mappers and coverage resolvers for scene artifacts:
 * scene and scenes_index.
 */
import type { DocumentRecord } from "../model/nodes.ts";
import { keyedSteps } from "./deltaParts.ts";
import type { ExceptionFlow, SceneStep } from "./deltaParts.ts";
import { partitionDocument, soleValue, stringEntries, stringField } from "./recordFields.ts";
import type { DedicatedView } from "./recordFields.ts";

export interface SceneActor {
  readonly name: string;
  readonly role?: string;
}

export interface SceneViewBody {
  readonly scene?: { readonly id?: string; readonly title?: string };
  readonly area?: string;
  readonly status?: string;
  readonly actors: readonly SceneActor[];
  readonly preconditions: readonly string[];
  readonly mainFlow: readonly SceneStep[];
  readonly exceptionFlows: readonly ExceptionFlow[];
}

const SCENE_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file",
  "scene", "area", "status", "actors", "preconditions",
  "main_flow", "exception_flows",
]);

function sceneActor(entry: unknown): SceneActor | undefined {
  const name = stringField(entry, "name");
  if (name === undefined) {
    return undefined;
  }
  return { name, role: stringField(entry, "role") };
}

export function sceneView(data: unknown): DedicatedView<SceneViewBody> {
  const scene = soleValue(data, "scene");
  const actorsSource = soleValue(data, "actors");
  const actors: SceneActor[] = [];
  if (Array.isArray(actorsSource)) {
    for (const entry of actorsSource) {
      const actor = sceneActor(entry);
      if (actor !== undefined) {
        actors.push(actor);
      }
    }
  }
  const exceptionSource = soleValue(data, "exception_flows");
  const exceptionFlows: ExceptionFlow[] = [];
  if (typeof exceptionSource === "object" && exceptionSource !== null && !Array.isArray(exceptionSource)) {
    for (const [flowId, flow] of Object.entries(exceptionSource as Record<string, unknown>)) {
      exceptionFlows.push({
        id: flowId,
        trigger: stringField(flow, "trigger"),
        steps: keyedSteps(soleValue(flow, "steps")),
      });
    }
  }
  return {
    ...partitionDocument(data, SCENE_KEYS),
    body: {
      scene: scene === undefined
        ? undefined
        : { id: stringField(scene, "id"), title: stringField(scene, "title") },
      area: stringField(data, "area"),
      status: stringField(data, "status"),
      actors,
      preconditions: stringEntries(soleValue(data, "preconditions")),
      mainFlow: keyedSteps(soleValue(data, "main_flow")),
      exceptionFlows,
    },
  };
}

export interface ScenesIndexEntry {
  readonly id: string;
  readonly title?: string;
  readonly status?: string;
  readonly path?: string;
}

export interface ScenesAreaGroup {
  readonly area: string;
  readonly scenes: readonly ScenesIndexEntry[];
}

export interface ScenesIndexBody {
  readonly groups: readonly ScenesAreaGroup[];
}

const SCENES_INDEX_KEYS: ReadonlySet<string> = new Set([
  "schema", "schema_version", "artifact_type", "schema_file", "areas",
]);

export function scenesIndexView(data: unknown): DedicatedView<ScenesIndexBody> {
  const areasSource = soleValue(data, "areas");
  const groups: ScenesAreaGroup[] = [];
  if (typeof areasSource === "object" && areasSource !== null && !Array.isArray(areasSource)) {
    for (const [area, areaSource] of Object.entries(areasSource as Record<string, unknown>)) {
      const scenes: ScenesIndexEntry[] = [];
      if (typeof areaSource === "object" && areaSource !== null && !Array.isArray(areaSource)) {
        for (const [id, entry] of Object.entries(areaSource as Record<string, unknown>)) {
          scenes.push({
            id,
            title: stringField(entry, "title"),
            status: stringField(entry, "status"),
            path: stringField(entry, "path"),
          });
        }
      }
      groups.push({ area, scenes });
    }
  }
  return { ...partitionDocument(data, SCENES_INDEX_KEYS), body: { groups } };
}

export function resolveSpecTarget(
  documents: Readonly<Record<string, DocumentRecord>>,
  specId: string,
  requirementId?: string,
): DocumentRecord | undefined {
  const target = Object.values(documents).find(
    (record) => !record.archived && record.family === "specs" && record.specId === specId,
  );
  if (target === undefined) {
    return undefined;
  }
  if (requirementId !== undefined && target.requirementIds !== undefined && !target.requirementIds.includes(requirementId)) {
    return undefined;
  }
  return target;
}
