/**
 * Change lanes.
 *
 * A change records `change.lane` on its proposal. `light` marks a change that alters no main-spec
 * requirement or scene: it seeds no canonical requirement questions and needs only a proposal.
 * Every other change — including one whose proposal records no lane, which is every change written
 * before lanes existed — is `full` and keeps every gate, so only an explicit light decision sees
 * new behavior.
 */

import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";
import { parseYamlDocument } from "./yaml.js";

const STRICT_WORKFLOW_DIR = ".strict-spec-driven";

export const CHANGE_LANES = ["light", "full"] as const;
export type ChangeLane = (typeof CHANGE_LANES)[number];

export function isChangeLane(value: unknown): value is ChangeLane {
  return typeof value === "string" && (CHANGE_LANES as readonly string[]).includes(value);
}

/** The lane a parsed proposal records, or undefined when it records none. */
export function recordedLane(proposal: unknown): ChangeLane | undefined {
  if (typeof proposal !== "object" || proposal === null) return undefined;
  const change = (proposal as { change?: unknown }).change;
  if (typeof change !== "object" || change === null) return undefined;
  const lane = (change as { lane?: unknown }).lane;
  return isChangeLane(lane) ? lane : undefined;
}

/**
 * The effective lane of a change: light only when proposal.yaml parses and records lane light.
 * An absent, unreadable, or unparsable proposal is full, so a damaged proposal can never relax a
 * gate.
 */
export function readChangeLane(rootDir: string, changeName: string): ChangeLane {
  const proposalPath = path.join(rootDir, STRICT_WORKFLOW_DIR, "changes", changeName, "proposal.yaml");
  if (!existsSync(proposalPath)) return "full";
  try {
    return recordedLane(parseYamlDocument<unknown>(readFileSync(proposalPath, "utf8"), { source: proposalPath })) ?? "full";
  } catch {
    return "full";
  }
}

export function laneUpgradeCommand(changeName: string): string {
  return `strict-spec-cli generate ${changeName} proposal --lane full`;
}

function listYamlFilesBeneath(rootDir: string, directory: string): string[] {
  if (!existsSync(directory)) return [];
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) walk(fullPath);
      else if (entry.isFile() && /\.ya?ml$/.test(entry.name)) {
        found.push(path.relative(rootDir, fullPath).split(path.sep).join("/"));
      }
    }
  };
  walk(directory);
  return found;
}

export type RequirementImpactDelta = {
  kind: "delta-spec" | "delta-scene";
  /** Repository-relative path of the delta file. */
  artifactPath: string;
};

/**
 * The delta artifacts that carry requirement impact: delta specs under specs/ and delta scenes
 * under scenes/. Delta tech is deliberately absent, because a technical standard change alters
 * engineering rules rather than observable behavior, which is the work the light lane exists for.
 */
export function listRequirementImpactDeltas(rootDir: string, changeName: string): RequirementImpactDelta[] {
  const changeDir = path.join(rootDir, STRICT_WORKFLOW_DIR, "changes", changeName);
  return [
    ...listYamlFilesBeneath(rootDir, path.join(changeDir, "specs"))
      .map((artifactPath) => ({ kind: "delta-spec" as const, artifactPath })),
    ...listYamlFilesBeneath(rootDir, path.join(changeDir, "scenes"))
      .map((artifactPath) => ({ kind: "delta-scene" as const, artifactPath })),
  ];
}

export const CHANGE_LANE_DIAGNOSTIC_SOURCE = "change_lane";

export type ChangeLaneDiagnostic = {
  source: typeof CHANGE_LANE_DIAGNOSTIC_SOURCE;
  artifactPath: string;
  fieldPath: string;
  message: string;
  expected: string;
  actual: string;
};

/** The generate invocation that deletes one requirement-impact delta, by its identifying flag. */
function deleteCommand(changeName: string, delta: RequirementImpactDelta): string {
  return delta.kind === "delta-spec"
    ? `strict-spec-cli generate ${changeName} delta-spec --target-spec <spec-id> --delete`
    : `strict-spec-cli generate ${changeName} delta-scene --target-scene <scene-id> --delete`;
}

/** One blocking diagnostic per requirement-impact delta a light change holds; none for full. */
export function checkChangeLane(rootDir: string, changeName: string): ChangeLaneDiagnostic[] {
  if (readChangeLane(rootDir, changeName) !== "light") return [];
  return listRequirementImpactDeltas(rootDir, changeName).map((delta) => ({
    source: CHANGE_LANE_DIAGNOSTIC_SOURCE,
    artifactPath: delta.artifactPath,
    fieldPath: "$",
    message:
      `light-lane change '${changeName}' holds ${delta.kind === "delta-scene" ? "a delta scene" : "a delta spec"}, `
      + "which changes a main-spec requirement or scene; a light change may change neither. "
      + `Upgrade it with '${laneUpgradeCommand(changeName)}', which seeds the canonical requirement questions open `
      + `for the requester to answer, or, if the change does not need the delta, remove it with '${deleteCommand(changeName, delta)}'.`,
    expected: "no delta spec or delta scene in a light-lane change",
    actual: delta.artifactPath,
  }));
}
