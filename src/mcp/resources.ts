import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { parseYamlDocument } from "../yaml.js";
import { MCP_RESOURCE_INVENTORY, type McpCapabilityInventory } from "./inventory.js";

type ResourceReadResult = {
  contents: Array<{ uri: string; mimeType: "text/plain"; text: string }>;
};

const STRICT_DIR = ".strict-spec-driven";
const SAFE_ID = /^[a-z0-9][a-z0-9-]*$/;
const CHANGE_ARTIFACTS = new Set(["proposal", "design", "tasks", "questions"]);

export function createResourceInventory(): McpCapabilityInventory["resources"] {
  return MCP_RESOURCE_INVENTORY;
}

export function registerStrictResources(server: McpServer, projectRoot: string): void {
  for (const resource of MCP_RESOURCE_INVENTORY) {
    const config = {
      title: resource.name,
      description: resource.description,
      mimeType: "text/plain",
    };
    if (resource.template) {
      server.registerResource(
        resource.name,
        new ResourceTemplate(resource.uri, {
          list: async () => listTemplateResources(projectRoot, resource),
        }),
        config,
        async (uri) => readStrictResource(projectRoot, uri.href),
      );
    } else {
      server.registerResource(
        resource.name,
        resource.uri,
        config,
        async (uri) => readStrictResource(projectRoot, uri.href),
      );
    }
  }
}

type ResourceTemplateInventory = McpCapabilityInventory["resources"][number];

type TemplateListResult = {
  resources: Array<{ uri: string; name: string }>;
};

export function listTemplateResources(
  projectRoot: string,
  resource: ResourceTemplateInventory,
): TemplateListResult {
  const placeholder = resource.uri.match(/\{[^}]+\}/)?.[0];
  if (!placeholder) return { resources: [] };
  return {
    resources: enumerateTemplateIds(projectRoot, resource.name).map((id) => ({
      uri: resource.uri.replace(placeholder, id),
      name: `${resource.name}:${id}`,
    })),
  };
}

function enumerateTemplateIds(projectRoot: string, resourceName: string): string[] {
  switch (resourceName) {
    case "change_proposal":
    case "change_design":
    case "change_questions":
      return listDirs(strictPath(projectRoot, "changes")).filter((entry) => entry !== "archive");
    case "change_tasks":
      // The task list is optional, so only changes that carry one are listed.
      return listDirs(strictPath(projectRoot, "changes"))
        .filter((entry) => entry !== "archive" && existsSync(strictPath(projectRoot, `changes/${entry}/tasks.yaml`)));
    case "spec":
      return listSpecIds(projectRoot);
    case "roadmap_milestone":
      return listYamlIds(strictPath(projectRoot, "roadmap/milestones"));
    case "roadmap_planned_change":
      return listYamlIds(strictPath(projectRoot, "roadmap/planned-changes"));
    case "tech_standard":
      return listYamlIds(strictPath(projectRoot, "tech"));
    default:
      return [];
  }
}

function listSpecIds(projectRoot: string): string[] {
  const indexPath = strictPath(projectRoot, "specs/INDEX.yaml");
  if (!existsSync(indexPath)) return [];
  const index = parseYamlDocument<{ specs?: Array<{ id?: string }> }>(readFileSync(indexPath, "utf8"));
  return (index.specs ?? [])
    .map((entry) => entry.id)
    .filter((id): id is string => typeof id === "string" && SAFE_ID.test(id))
    .sort();
}

function listYamlIds(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((entry) => entry.endsWith(".yaml") && entry !== "INDEX.yaml")
    .map((entry) => entry.slice(0, -".yaml".length))
    .filter((id) => SAFE_ID.test(id))
    .sort();
}

export async function readStrictResource(projectRoot: string, uri: string): Promise<ResourceReadResult> {
  return {
    contents: [{
      uri,
      mimeType: "text/plain",
      text: readStrictResourceText(projectRoot, uri),
    }],
  };
}

export function readStrictResourceText(projectRoot: string, uri: string): string {
  const parsed = new URL(uri);
  if (parsed.protocol !== "strict:") throw new Error(`unsupported strict MCP resource URI: ${uri}`);
  const parts = [parsed.hostname, ...parsed.pathname.split("/").filter(Boolean)];
  const [family, ...rest] = parts;

  if (family === "config" && rest.length === 0) return readYamlArtifact(projectRoot, "config.yaml");
  if (family === "workflow" && rest.join("/") === "state") return JSON.stringify(workflowState(projectRoot), null, 2);
  if (family === "changes" && rest.length === 0) return JSON.stringify(changeSummary(projectRoot), null, 2);
  if (family === "changes" && rest.length === 2) return readChangeArtifact(projectRoot, rest[0] ?? "", rest[1] ?? "");
  if (family === "specs" && rest[0] === "index" && rest.length === 1) return readYamlArtifact(projectRoot, "specs/INDEX.yaml");
  if (family === "specs" && rest.length === 1) return readSpec(projectRoot, rest[0] ?? "");
  if (family === "roadmap" && rest[0] === "index" && rest.length === 1) return readYamlArtifact(projectRoot, "roadmap/INDEX.yaml");
  if (family === "roadmap" && rest[0] === "milestones" && rest.length === 2) {
    return readStrictIdFile(projectRoot, "roadmap/milestones", rest[1] ?? "");
  }
  if (family === "roadmap" && rest[0] === "planned-changes" && rest.length === 2) {
    return readStrictIdFile(projectRoot, "roadmap/planned-changes", rest[1] ?? "");
  }
  if (family === "tech" && rest[0] === "index" && rest.length === 1) return readYamlArtifact(projectRoot, "tech/INDEX.yaml");
  if (family === "tech" && rest.length === 1) return readStrictIdFile(projectRoot, "tech", rest[0] ?? "");

  throw new Error(`unknown strict MCP resource URI: ${uri}`);
}

function workflowState(projectRoot: string): Record<string, unknown> {
  const strictRoot = strictPath(projectRoot, "");
  return {
    strictRoot: STRICT_DIR,
    exists: existsSync(strictRoot),
    changes: changeSummary(projectRoot),
  };
}

function changeSummary(projectRoot: string): Record<string, string[]> {
  return {
    active: listDirs(strictPath(projectRoot, "changes")),
    archived: listDirs(strictPath(projectRoot, "changes/archive")),
  };
}

function readChangeArtifact(projectRoot: string, change: string, artifact: string): string {
  assertSafeId(change);
  if (!CHANGE_ARTIFACTS.has(artifact)) throw new Error(`unknown strict change artifact: ${artifact}`);
  const activePath = strictPath(projectRoot, `changes/${change}/${artifact}.yaml`);
  if (existsSync(activePath)) return readAndValidateYaml(activePath);
  // An active change that lacks an optional artifact (such as tasks.yaml) never falls back to an
  // archived one, and the archive match is the exact date-prefixed name, so an unrelated archived
  // change whose name merely ends with this one is never returned.
  if (existsSync(strictPath(projectRoot, `changes/${change}`))) {
    throw new Error(`strict change artifact not found: ${change}/${artifact}`);
  }
  const archived = listDirs(strictPath(projectRoot, "changes/archive"))
    .filter((entry) => entry === change || new RegExp(`^\\d{4}-\\d{2}-\\d{2}-${change}$`).test(entry))
    .sort();
  if (archived.length > 0) {
    return readAndValidateYaml(strictPath(projectRoot, `changes/archive/${archived.at(-1)}/${artifact}.yaml`));
  }
  throw new Error(`strict change artifact not found: ${change}/${artifact}`);
}

function readSpec(projectRoot: string, specId: string): string {
  assertSafeId(specId);
  const index = parseYamlDocument<{
    specs?: Array<{ id?: string; path?: string }>;
  }>(readYamlArtifact(projectRoot, "specs/INDEX.yaml"));
  const spec = index.specs?.find((entry) => entry.id === specId);
  if (!spec?.path) throw new Error(`strict spec not found: ${specId}`);
  return readYamlArtifact(projectRoot, spec.path.replace(/^\.strict-spec-driven\//, ""));
}

function readStrictIdFile(projectRoot: string, directory: string, id: string): string {
  assertSafeId(id);
  return readYamlArtifact(projectRoot, `${directory}/${id}.yaml`);
}

function readYamlArtifact(projectRoot: string, relativePath: string): string {
  if (relativePath.includes("..") || path.isAbsolute(relativePath)) {
    throw new Error(`unsafe strict resource path: ${relativePath}`);
  }
  return readAndValidateYaml(strictPath(projectRoot, relativePath));
}

function readAndValidateYaml(filePath: string): string {
  if (!existsSync(filePath)) throw new Error(`strict resource artifact not found: ${filePath}`);
  const content = readFileSync(filePath, "utf8");
  try {
    parseYamlDocument(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`malformed strict YAML resource: ${message}`);
  }
  return content;
}

function strictPath(projectRoot: string, relativePath: string): string {
  return path.join(projectRoot, STRICT_DIR, relativePath);
}

function listDirs(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((entry) => statSync(path.join(directory, entry)).isDirectory())
    .sort();
}

function assertSafeId(value: string): void {
  if (!SAFE_ID.test(value)) throw new Error(`unsafe strict resource identifier: ${value}`);
}
