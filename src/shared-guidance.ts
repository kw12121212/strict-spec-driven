// The guidance every strict skill shares — which human language to write in, and how to author
// repository-owned YAML — reported by check-workflow-state, the first command every skill runs,
// instead of being restated in each skill.
import { existsSync } from "node:fs";
import path from "node:path";
import { YAML_AUTHORING_PROTOCOL_BOUNDARY } from "./yaml-authoring-protocol.js";
import { parseYamlFile } from "./yaml.js";

export const DEFAULT_PREFERRED_HUMAN_LANGUAGE = "English";

const CONFIG_PATH = ".strict-spec-driven/config.yaml";

type PreferredLanguage =
  | { source: "config"; language: string }
  | { source: "unset" | "no-config"; language: string };

/**
 * The preferred human language and where it came from: the config field, or the scaffold default
 * when the field is absent or blank, or when the project has no config.yaml at all.
 */
export function readPreferredHumanLanguage(workflowStatePath: string): PreferredLanguage {
  const configPath = path.join(workflowStatePath, "config.yaml");
  if (!existsSync(configPath)) return { source: "no-config", language: DEFAULT_PREFERRED_HUMAN_LANGUAGE };
  const config = parseYamlFile<{ preferred_human_language?: unknown }>(configPath);
  const value = config?.preferred_human_language;
  // A block scalar may span lines; the report is one line, so whitespace runs collapse.
  const language = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return language.length > 0
    ? { source: "config", language }
    : { source: "unset", language: DEFAULT_PREFERRED_HUMAN_LANGUAGE };
}

/** The lines check-workflow-state prints after its confirmation line. */
export function sharedGuidanceLines(workflowStatePath: string): string[] {
  const preferred = readPreferredHumanLanguage(workflowStatePath);
  const source = {
    config: `preferred_human_language in ${CONFIG_PATH}`,
    unset: `the default; preferred_human_language is not set in ${CONFIG_PATH}`,
    "no-config": `the default; the project has no ${CONFIG_PATH}`,
  }[preferred.source];
  return [
    `preferred human language: ${preferred.language} (${source}); write user-facing and generated operator-facing text in it unless the active user message asks otherwise`,
    "yaml authoring: before the first mutation of a repository-owned YAML artifact, run yaml-authoring-protocol <artifact-kind>, "
      + "through the same CLI invocation as this command, for each kind written and follow it; "
      + YAML_AUTHORING_PROTOCOL_BOUNDARY.statement,
  ];
}
