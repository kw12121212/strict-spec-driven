import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "fs";
import os from "os";
import path from "path";
import {
  ROOT,
  TestContext,
  cli,
  loadDistModule,
  runCommand,
  type SkillValidationModule,
  type YamlModule,
} from "../support/harness.js";

type StrictCliModule = {
  commands: Record<string, unknown>;
};

type SkillContentModule = {
  validateCommandSection: (
    skillName: string,
    content: string,
    skillPath: string,
    diagnostics: Array<{ code: string }>,
  ) => void;
};

type CliRegistryModule = {
  COMMAND_REGISTRATION_ORDER: string[];
};

type SceneSkillModelModule = {
  CORE_STRICT_SKILL_EXPECTATIONS: Record<string, { requiredCommands?: Record<string, string> }>;
  PLANNING_STRICT_SKILL_EXPECTATIONS: Record<string, { requiredCommands?: Record<string, string> }>;
  ROADMAP_STRICT_SKILL_EXPECTATIONS: Record<string, { requiredCommands?: Record<string, string> }>;
  SCENE_STATUS_COMMAND: string;
  STRICT_SKILL_NAME_PREFIXES: readonly string[];
  STRICT_SKILL_NAME_PREFIX_EXPECTATION: string;
  hasStrictSkillNamePrefix: (name: string) => boolean;
};

type YamlAuthoringProtocolModule = {
  YAML_AUTHORING_PROTOCOL_STEPS: ReadonlyArray<{ order: number; id: string; title: string }>;
  YAML_AUTHORING_PROTOCOL_BOUNDARY: { id: string; title: string; statement: string; reportContains: string[] };
};

type CommandMetadataEntry = {
  name: string;
  group: string;
  summary: string;
  mcpDescription?: string;
  flags: Array<{ name: string; description: string }>;
  output: { description: string };
  exitCodes: Array<{ code: number; meaning: string }>;
};

type ArtifactSurfaceEntry = {
  artifactKind: string;
  artifactTypes: string[];
  schemaKeys: string[];
  declaredSchemaFiles: string[];
  exampleKeys: string[];
  inspectWith: string[];
  discoverWith: string[];
  operations: Array<{ operation: string; state: string; cliOwned: boolean; ownedBy: string[] }>;
  unsupportedOperations: string[];
  crossFileEffects: string[];
};

type CommandMetadataModule = {
  getAllCommandMetadata: () => CommandMetadataEntry[];
  getCommandArtifactSurface: (commandName: string) => ArtifactSurfaceEntry[];
  getArtifactCacheContext: () => { schemaCacheRoot: string; schemaCacheAvailable: boolean };
  formatCommandHelp: (commandName: string) => string;
  buildCommandHelpPayload: (commandName: string) => {
    artifactSurface: ArtifactSurfaceEntry[];
    artifactCache: { schemaCacheRoot: string; schemaCacheAvailable: boolean };
  };
};

type McpInventoryModule = {
  MCP_READ_ONLY_TOOL_INVENTORY: Array<{ name: string; description: string; cliCommand: string; mutates: boolean }>;
  MCP_MUTATING_TOOL_INVENTORY: Array<{ name: string; description: string; cliCommand: string; mutates: boolean }>;
};

type EmbeddedTemplatesModule = {
  getEmbeddedTemplateKeys: () => string[];
  readEmbeddedTemplate: (key: string) => string | undefined;
};

type SurfaceFamilyPayload = {
  kind: string;
  schemaKey?: string;
  declaredSchemaFile?: string;
  schemaFilePath?: string;
  exampleKey?: string;
  exampleFilePath?: string;
  artifactTypes: Array<{ artifactType: string; inspectWith: string[] }>;
  operations: Record<string, { state: string; cliOwned: boolean; commands: string[]; note?: string }>;
};

export async function runEntrypointAndSkillsSuite(context: TestContext): Promise<void> {
context.section("[1] entrypoint smoke test");

const expectedCommandOrder = [
  "init",
  "check-workflow-state",
  "config-edit",
  "propose",
  "generate",
  "apply",
  "verify",
  "ready",
  "next",
  "evidence-run",
  "evidence-status",
  "tech-status",
  "spec-edit",
  "tech-edit",
  "scene-edit",
  "scene-status",
  "citation-status",
  "architecture-edit",
  "architecture-generate",
  "architecture-status",
  "design-edit",
  "design-init",
  "design-generate",
  "design-status",
  "validate-skills",
  "schema-list",
  "schema-show",
  "sample-list",
  "sample-show",
  "template-list",
  "template-show",
  "yaml-surface-list",
  "yaml-surface-show",
  "yaml-authoring-protocol",
  "schema-edit",
  "template-edit",
  "sample-edit",
  "fixture-edit",
  "inventory-edit",
  "mcp-install",
  "migrate",
  "roadmap-generate",
  "roadmap-status",
  "roadmap-overview",
  "roadmap-sync",
  "roadmap-reorder",
  "roadmap-renumber",
  "roadmap-move-planned-change",
  "roadmap-delete-planned-change",
  "roadmap-recommend",
  "roadmap-archive",
  "roadmap-reopen",
  "roadmap-pause",
  "roadmap-resume",
  "roadmap-defer",
  "roadmap-refine",
  "sop-create",
  "sop-list",
  "sop-show",
  "sop-edit",
  "sop-validate",
  "sop-category-list",
  "sop-category-show",
  "lesson-create",
  "lesson-list",
  "lesson-show",
  "lesson-edit",
  "lesson-obsolete",
  "lesson-status",
  "maintenance",
  "ship",
  "commit-and-push",
  "archive",
  "list",
  "modify",
  "cancel",
];
const expectedCommandUsage = `Commands: ${expectedCommandOrder.join(", ")}`;

const noArgs = cli([]);
context.assert(noArgs.status !== 0, "no-arg invocation exits non-zero", `got exit code ${noArgs.status}`);
context.assert(
  noArgs.stderr.includes("Usage:"),
  "no-arg invocation prints usage hint to stderr",
  `stderr: ${noArgs.stderr.trim()}`,
);
context.assert(
  noArgs.stderr.includes(expectedCommandUsage),
  "no-arg invocation preserves canonical command listing order",
  `stderr: ${noArgs.stderr.trim()}`,
);

const unknownCmd = cli(["unknown-subcommand"]);
context.assert(unknownCmd.status !== 0, "unknown subcommand exits non-zero", `got exit code ${unknownCmd.status}`);
context.assert(
  unknownCmd.stderr.includes("Usage:"),
  "unknown subcommand prints usage hint to stderr",
  `stderr: ${unknownCmd.stderr.trim()}`,
);
context.assert(
  unknownCmd.stderr.includes(expectedCommandUsage),
  "unknown subcommand preserves canonical command listing order",
  `stderr: ${unknownCmd.stderr.trim()}`,
);

const rootHelp = cli(["--help"]);
context.assert(rootHelp.status === 0, "root help exits zero", `got exit code ${rootHelp.status}`);
context.assert(
  rootHelp.stdout.includes("Usage:") && expectedCommandOrder.every((name) => rootHelp.stdout.includes(`  ${name} `)),
  "root help lists every registered command with a summary",
  `stdout: ${rootHelp.stdout.trim()}`,
);
context.assert(rootHelp.stderr.length === 0, "root help keeps stderr empty", `stderr: ${rootHelp.stderr.trim()}`);

const commandMetadata = (await loadDistModule("cli/command-metadata.js")) as CommandMetadataModule;
const metadataEntries = commandMetadata.getAllCommandMetadata();

context.assert(
  expectedCommandOrder.every((name) => metadataEntries.some((entry) => entry.name === name)),
  "every registered command has a metadata entry",
  `missing: ${expectedCommandOrder.filter((name) => !metadataEntries.some((entry) => entry.name === name)).join(", ")}`,
);
context.assert(
  metadataEntries.every((entry) => entry.summary.trim().length > 0),
  "every command metadata entry carries a non-empty summary",
  `empty summaries: ${metadataEntries.filter((entry) => entry.summary.trim().length === 0).map((entry) => entry.name).join(", ")}`,
);
context.assert(
  metadataEntries.every((entry) => entry.flags.every((flag) => flag.description.trim().length > 0)),
  "every documented flag carries a description",
  `undocumented flags: ${
    metadataEntries
      .flatMap((entry) => entry.flags.filter((flag) => flag.description.trim().length === 0).map((flag) => `${entry.name} ${flag.name}`))
      .join(", ")
  }`,
);
context.assert(
  metadataEntries.every((entry) => entry.exitCodes.length > 0 && entry.output.description.trim().length > 0),
  "every command metadata entry documents its output and exit codes",
  `incomplete: ${
    metadataEntries.filter((entry) => entry.exitCodes.length === 0 || entry.output.description.trim().length === 0).map((entry) => entry.name).join(", ")
  }`,
);

for (const commandName of expectedCommandOrder) {
  const metadata = metadataEntries.find((entry) => entry.name === commandName);
  const commandHelp = cli([commandName, "--help"], { cwd: ROOT });
  context.assert(commandHelp.status === 0, `${commandName} --help exits zero`, `stderr: ${commandHelp.stderr.trim()}`);
  context.assert(
    commandHelp.stdout.includes(`Usage: strict-spec-cli ${commandName}`),
    `${commandName} --help prints command usage to stdout`,
    `stdout: ${commandHelp.stdout.trim()}`,
  );
  context.assert(
    metadata !== undefined
      && commandHelp.stdout.includes(metadata.summary)
      && commandHelp.stdout.includes("Exit codes:")
      && metadata.flags.every((flag) => commandHelp.stdout.includes(flag.description)),
    `${commandName} --help describes its summary, flags, and exit codes`,
    `stdout: ${commandHelp.stdout.trim()}`,
  );
  context.assert(commandHelp.stderr.length === 0, `${commandName} --help keeps stderr empty`, `stderr: ${commandHelp.stderr.trim()}`);

  const jsonHelp = cli([commandName, "--help", "--json"], { cwd: ROOT });
  context.assert(jsonHelp.status === 0, `${commandName} --help --json exits zero`, `stderr: ${jsonHelp.stderr.trim()}`);
  context.assert(jsonHelp.stderr.length === 0, `${commandName} --help --json keeps stderr empty`, `stderr: ${jsonHelp.stderr.trim()}`);

  let payload: Record<string, unknown> | undefined;
  try {
    payload = JSON.parse(jsonHelp.stdout) as Record<string, unknown>;
  } catch {
    payload = undefined;
  }
  context.assert(
    payload !== undefined
      && payload.command === commandName
      && typeof payload.summary === "string"
      && Array.isArray(payload.usage)
      && Array.isArray(payload.arguments)
      && Array.isArray(payload.flags)
      && Array.isArray(payload.exitCodes)
      && typeof payload.output === "object",
    `${commandName} --help --json emits a structured help payload`,
    `stdout: ${jsonHelp.stdout.trim()}`,
  );
}

const rootJsonHelp = cli(["--help", "--json"]);
context.assert(rootJsonHelp.status === 0, "root --help --json exits zero", `stderr: ${rootJsonHelp.stderr.trim()}`);
context.assert(rootJsonHelp.stderr.length === 0, "root --help --json keeps stderr empty", `stderr: ${rootJsonHelp.stderr.trim()}`);

let rootPayload: { commands?: Array<{ name?: string; group?: string; summary?: string }> } | undefined;
try {
  rootPayload = JSON.parse(rootJsonHelp.stdout) as typeof rootPayload;
} catch {
  rootPayload = undefined;
}
context.assert(
  rootPayload !== undefined
    && Array.isArray(rootPayload.commands)
    && expectedCommandOrder.every((name, index) =>
      rootPayload?.commands?.[index]?.name === name
      && typeof rootPayload.commands[index].group === "string"
      && typeof rootPayload.commands[index].summary === "string"
    ),
  "root --help --json describes every command in canonical order with group and summary",
  `stdout: ${rootJsonHelp.stdout.trim()}`,
);

const mcpInventory = (await loadDistModule("mcp/inventory.js")) as McpInventoryModule;
const mcpTools = [...mcpInventory.MCP_READ_ONLY_TOOL_INVENTORY, ...mcpInventory.MCP_MUTATING_TOOL_INVENTORY];

const taskGenerateHelp = JSON.parse(cli(["generate", "--help", "--json"]).stdout) as {
  flags: Array<{ name: string; arity: string; repeatable?: boolean; description: string }>;
  notes: string[];
};
const taskGenerateText = cli(["generate", "--help"]).stdout;
const taskGenerateMcp = mcpTools.find((tool) => tool.cliCommand === "generate")?.description ?? "";
for (const selector of ["--implementation", "--testing", "--verification"]) {
  const flag = taskGenerateHelp.flags.find((entry) => entry.name === selector);
  context.assert(
    flag?.arity === "boolean" && flag.repeatable === true
      && flag.description.includes("Takes no value") && flag.description.includes("Exactly one --task")
      && taskGenerateText.includes(flag.description) && taskGenerateMcp.includes(selector),
    `${selector} is discoverable as a valueless repeatable task-group selector in text/JSON/MCP help`,
  );
}
context.assert(
  !taskGenerateHelp.flags.some((flag) => flag.name === "--section") && !taskGenerateText.includes("--section")
    && !taskGenerateMcp.includes("--section"),
  "task discovery surfaces do not advertise the retired section argument",
);
context.assert(
  taskGenerateMcp.includes("no value") && taskGenerateMcp.includes("Repeat a selector")
    && taskGenerateMcp.includes("strict-spec-cli generate --help")
    && taskGenerateHelp.notes.some((note) => note.includes("global") && note.includes("without a selector")),
  "MCP and JSON help explain grouping and route agents to complete editing and gate semantics",
);

/**
 * An MCP description opens with the metadata summary and, for a command that authors
 * repository-owned YAML, must carry every asset reference the shared projection reports. The
 * expectation lists the facts rather than rebuilding the sentence, so the test proves agreement
 * with the projection instead of restating the production wording.
 */
const missingMcpDescriptionFacts = (cliCommand: string, description: string): string[] => {
  const metadata = metadataEntries.find((entry) => entry.name === cliCommand);
  if (metadata === undefined) return ["<no metadata entry>"];
  const base = metadata.mcpDescription ?? metadata.summary;
  const surface = commandMetadata.getCommandArtifactSurface(cliCommand);
  const required = [
    base,
    ...surface.flatMap((entry) => [
      entry.artifactKind,
      ...entry.schemaKeys,
      ...entry.exampleKeys,
      ...entry.inspectWith,
      `yaml-surface-show ${entry.artifactKind}`,
    ]),
    ...(surface.length === 0 ? [] : [commandMetadata.getArtifactCacheContext().schemaCacheRoot]),
  ];
  return required.filter((fact) => !description.includes(fact));
};

context.assert(
  mcpTools.every((tool) => missingMcpDescriptionFacts(tool.cliCommand, tool.description).length === 0),
  "every MCP tool description carries its command metadata summary and full artifact projection",
  `mismatched: ${
    mcpTools
      .filter((tool) => missingMcpDescriptionFacts(tool.cliCommand, tool.description).length > 0)
      .map((tool) => `${tool.name} missing ${missingMcpDescriptionFacts(tool.cliCommand, tool.description).join(" | ")}`)
      .join(", ")
  }`,
);
context.assert(
  mcpTools.filter((tool) => tool.mutates).every((tool) => /^(Mutates|Performs)\b/.test(tool.description)),
  "every mutating MCP tool description states project-state mutation explicitly",
  `non-explicit: ${mcpTools.filter((tool) => tool.mutates && !/^(Mutates|Performs)\b/.test(tool.description)).map((tool) => tool.name).join(", ")}`,
);

const helpCacheRoot = mkdtempSync(path.join(os.tmpdir(), "strict-help-cache-"));
for (const [label, helpArgs] of [
  ["root text help", ["--help"]],
  ["root json help", ["--help", "--json"]],
  ["subcommand text help", ["verify", "--help"]],
  ["subcommand json help", ["verify", "--help", "--json"]],
] as Array<[string, string[]]>) {
  const cacheDir = path.join(helpCacheRoot, label.replaceAll(" ", "-"));
  const helpRun = cli(helpArgs, { cwd: ROOT, env: { STRICT_SPEC_SCHEMA_CACHE_DIR: cacheDir } });
  context.assert(helpRun.status === 0, `${label} exits zero`, `stderr: ${helpRun.stderr.trim()}`);
  context.assert(
    !existsSync(cacheDir),
    `${label} does not create the shared schema cache`,
    `cache directory was created at ${cacheDir}`,
  );
}
rmSync(helpCacheRoot, { recursive: true, force: true });

const roadmapArchiveInvalidArgs = cli(["roadmap-archive", "one", "two"], { cwd: ROOT });
context.assert(
  roadmapArchiveInvalidArgs.status !== 0,
  "roadmap-archive rejects extra positional arguments",
  `stdout: ${roadmapArchiveInvalidArgs.stdout.trim()} stderr: ${roadmapArchiveInvalidArgs.stderr.trim()}`,
);
context.assert(
  roadmapArchiveInvalidArgs.stderr.includes("Usage: strict-spec-cli roadmap-archive [milestone-id]"),
  "roadmap-archive invalid arguments print command usage",
  `stderr: ${roadmapArchiveInvalidArgs.stderr.trim()}`,
);

const workflowStateSuccess = cli(["check-workflow-state"], { cwd: ROOT });
context.assert(
  workflowStateSuccess.status === 0,
  "check-workflow-state exits zero when .strict-spec-driven/ exists",
  `stdout: ${workflowStateSuccess.stdout.trim()} stderr: ${workflowStateSuccess.stderr.trim()}`,
);
context.assert(
  workflowStateSuccess.stdout.includes("strict workflow state exists"),
  "check-workflow-state reports existing strict workflow state",
  `stdout: ${workflowStateSuccess.stdout.trim()}`,
);

const missingWorkflowStateRoot = mkdtempSync(path.join(os.tmpdir(), "strict-workflow-state-missing-"));
try {
  const workflowStateMissing = cli(["check-workflow-state"], { cwd: missingWorkflowStateRoot });
  context.assert(
    workflowStateMissing.status !== 0,
    "check-workflow-state exits non-zero when .strict-spec-driven/ is missing",
    `stdout: ${workflowStateMissing.stdout.trim()} stderr: ${workflowStateMissing.stderr.trim()}`,
  );
  context.assert(
    workflowStateMissing.stderr.includes("strict workflow state is missing")
      && workflowStateMissing.stderr.includes("/strict-spec-init"),
    "check-workflow-state reports missing state and init guidance",
    `stderr: ${workflowStateMissing.stderr.trim()}`,
  );
} finally {
  rmSync(missingWorkflowStateRoot, { recursive: true, force: true });
}

const validateSkillsDispatch = cli(["validate-skills"], { cwd: ROOT });
context.assert(
  validateSkillsDispatch.status === 0,
  "known subcommand dispatches through the entrypoint",
  `stdout: ${validateSkillsDispatch.stdout.trim()} stderr: ${validateSkillsDispatch.stderr.trim()}`,
);
const validateSkillsDispatchJson = JSON.parse(validateSkillsDispatch.stdout.trim());
context.assert(
  validateSkillsDispatchJson.valid === true,
  "known subcommand preserves JSON stdout through the entrypoint",
);

const schemaList = cli(["schema-list"], { cwd: ROOT });
context.assert(schemaList.status === 0, "schema-list exits zero", `stderr: ${schemaList.stderr.trim()}`);
context.assert(
  schemaList.stdout.includes("strict-spec-driven/schemas/change-proposal.yaml"),
  "schema-list includes bundled schema asset keys",
  `stdout: ${schemaList.stdout.trim()}`,
);

const schemaShow = cli(["schema-show", "change-proposal"], { cwd: ROOT });
context.assert(schemaShow.status === 0, "schema-show exits zero for schema name", `stderr: ${schemaShow.stderr.trim()}`);
context.assert(
  schemaShow.stdout.includes("schema_id: strict-spec-driven/change-proposal/v1"),
  "schema-show prints embedded schema content",
  `stdout: ${schemaShow.stdout.trim()}`,
);

const sampleList = cli(["sample-list"], { cwd: ROOT });
context.assert(sampleList.status === 0, "sample-list exits zero", `stderr: ${sampleList.stderr.trim()}`);
context.assert(
  sampleList.stdout.includes("examples/strict-spec-driven/change-proposal.yaml"),
  "sample-list includes bundled sample asset keys",
  `stdout: ${sampleList.stdout.trim()}`,
);

const sampleShow = cli(["sample-show", "change-proposal"], { cwd: ROOT });
context.assert(sampleShow.status === 0, "sample-show exits zero for sample name", `stderr: ${sampleShow.stderr.trim()}`);
context.assert(
  sampleShow.stdout.includes("schema: strict-spec-driven/change-proposal/v1"),
  "sample-show prints embedded sample content",
  `stdout: ${sampleShow.stdout.trim()}`,
);

const unknownSampleShow = cli(["sample-show", "not-a-sample"], { cwd: ROOT });
context.assert(unknownSampleShow.status !== 0, "sample-show rejects unknown samples");
context.assert(
  unknownSampleShow.stderr.includes("embedded template asset 'examples/strict-spec-driven/not-a-sample.yaml' not found")
    && unknownSampleShow.stderr.includes("Usage: strict-spec-cli sample-show <sample-name|sample-key>"),
  "sample-show prints deterministic not-found diagnostics and usage",
  `stderr: ${unknownSampleShow.stderr.trim()}`,
);

const templateShow = cli(["template-show", "scaffold/config.yaml"], { cwd: ROOT });
context.assert(templateShow.status === 0, "template-show exits zero for scaffold key", `stderr: ${templateShow.stderr.trim()}`);
context.assert(
  templateShow.stdout.includes("artifact_type: workflow_config"),
  "template-show prints embedded scaffold content",
  `stdout: ${templateShow.stdout.trim()}`,
);

const strictCliModule = await loadDistModule<StrictCliModule>("strict-spec-cli.js");
context.assert(
  JSON.stringify(Object.keys(strictCliModule.commands)) === JSON.stringify(expectedCommandOrder),
  "exported command table preserves canonical registration order",
);

context.section("[3b] YAML mutation surface");

// Read the inventory directly rather than through the surface module, so completeness is asserted
// against the checked-in evidence instead of against the code under test.
const yamlModule = await loadDistModule<YamlModule>("yaml.js");
const inventoryArtifact = yamlModule.parseYamlDocument<{ artifact_families?: Record<string, unknown> }>(
  readFileSync(path.join(ROOT, "inventory", "yaml-mutation-surfaces.yaml"), "utf8"),
);
const inventoryFamilyNames = Object.keys(inventoryArtifact.artifact_families ?? {}).sort();

// The CLI runs inside other projects where this repository's working tree is absent, so the
// inventory must reach it through the bundled asset set rather than a checkout-only path.
const embeddedTemplates = await loadDistModule<EmbeddedTemplatesModule>("embedded-templates.js");
context.assert(
  embeddedTemplates.getEmbeddedTemplateKeys().includes("inventory/yaml-mutation-surfaces.yaml")
    && (embeddedTemplates.readEmbeddedTemplate("inventory/yaml-mutation-surfaces.yaml") ?? "").includes(
      "artifact_families:",
    ),
  "the mutation inventory is embedded in the bundled asset set rather than read only from the checkout",
);

const surfaceList = cli(["yaml-surface-list"], { cwd: ROOT });
context.assert(surfaceList.status === 0, "yaml-surface-list exits zero", `stderr: ${surfaceList.stderr.trim()}`);

const surfaceListPayload = JSON.parse(surfaceList.stdout) as {
  valid: boolean;
  inventoryPath: string;
  families: Array<{ kind: string; ownership: string; operations: Record<string, string> }>;
};
context.assert(
  JSON.stringify(surfaceListPayload.families.map((family) => family.kind)) === JSON.stringify(inventoryFamilyNames),
  "yaml-surface-list reports every inventoried artifact family exactly once",
  `surface: ${surfaceListPayload.families.map((family) => family.kind).join(",")}`,
);
context.assert(
  surfaceListPayload.families.every((family) =>
    ["create", "update", "named_remove", "delete"].every((operation) => typeof family.operations[operation] === "string")
  ),
  "yaml-surface-list reports all four operation states for every family",
);

// Workflow config update and named removal are now CLI-owned by config-edit.
const surfaceShowConfig = cli(["yaml-surface-show", "workflow-config"], { cwd: ROOT });
context.assert(surfaceShowConfig.status === 0, "yaml-surface-show exits zero for a known artifact kind", `stderr: ${surfaceShowConfig.stderr.trim()}`);

const configFamily = (JSON.parse(surfaceShowConfig.stdout) as { family: SurfaceFamilyPayload }).family;
context.assert(
  configFamily.operations.create.state === "cli-owned"
    && configFamily.operations.create.cliOwned
    && configFamily.operations.create.commands.includes("init"),
  "yaml-surface-show names the owning command for a cli-owned operation",
  `create: ${JSON.stringify(configFamily.operations.create)}`,
);
context.assert(
  configFamily.operations.update.state === "cli-owned"
    && configFamily.operations.update.cliOwned
    && configFamily.operations.update.commands.includes("config-edit")
    && configFamily.operations.named_remove.commands.includes("config-edit"),
  "yaml-surface-show reports config update and named removal as owned by config-edit",
  `update: ${JSON.stringify(configFamily.operations.update)}`,
);
context.assert(
  configFamily.schemaKey === "strict-spec-driven/schemas/config.yaml"
    && configFamily.declaredSchemaFile === "templates/strict-spec-driven/schemas/config.yaml"
    && configFamily.exampleKey === "examples/strict-spec-driven/config.yaml"
    && configFamily.artifactTypes[0]?.inspectWith.includes("schema-show config")
    && configFamily.artifactTypes[0]?.inspectWith.includes("sample-show config"),
  "yaml-surface-show identifies the schema key, declared schema_file, example key, and asset commands",
  `assets: ${JSON.stringify({ schemaKey: configFamily.schemaKey, exampleKey: configFamily.exampleKey })}`,
);

const unknownSurfaceShow = cli(["yaml-surface-show", "not-an-artifact-kind"], { cwd: ROOT });
const unknownSurfacePayload = JSON.parse(unknownSurfaceShow.stdout) as {
  valid: boolean;
  family?: unknown;
  diagnostics: Array<{ code: string; actual?: string }>;
};
context.assert(
  unknownSurfaceShow.status === 1
    && unknownSurfacePayload.valid === false
    && unknownSurfacePayload.family === undefined
    && unknownSurfacePayload.diagnostics.some(
      (diagnostic) => diagnostic.code === "unknown-artifact-kind" && diagnostic.actual === "not-an-artifact-kind",
    ),
  "yaml-surface-show rejects an unknown artifact kind with a deterministic diagnostic and no partial result",
  `stdout: ${unknownSurfaceShow.stdout.trim()}`,
);

// The CLI synchronizes the shared cache on startup, so an unusable cache is modelled by an
// existing regular file at the cache root: synchronization cannot create a directory there.
const blockedCacheRoot = path.join(mkdtempSync(path.join(os.tmpdir(), "strict-blocked-cache-")), "cache-root");
writeFileSync(blockedCacheRoot, "not a cache directory\n", "utf8");
try {
  const surfaceWithoutCache = cli(["yaml-surface-show", "workflow-config"], {
    cwd: ROOT,
    env: { STRICT_SPEC_SCHEMA_CACHE_DIR: blockedCacheRoot },
  });
  const withoutCachePayload = JSON.parse(surfaceWithoutCache.stdout) as {
    schemaCacheAvailable: boolean;
    family: SurfaceFamilyPayload;
  };
  context.assert(
    surfaceWithoutCache.status === 0
      && withoutCachePayload.schemaCacheAvailable === false
      && withoutCachePayload.family.schemaKey === "strict-spec-driven/schemas/config.yaml"
      && withoutCachePayload.family.exampleKey === "examples/strict-spec-driven/config.yaml"
      && withoutCachePayload.family.schemaFilePath === undefined
      && withoutCachePayload.family.exampleFilePath === undefined,
    "an unavailable shared schema cache still reports bundled keys and omits unresolved paths",
    `payload: ${surfaceWithoutCache.stdout.trim()}`,
  );
} finally {
  rmSync(path.dirname(blockedCacheRoot), { recursive: true, force: true });
}

// Same denial as above: help skips cache synchronization, but a mutation does not, so the blocked
// path is what keeps both halves of this check exercising the genuinely unavailable cache.
const deniedCacheRoot = path.join(mkdtempSync(path.join(os.tmpdir(), "strict-denied-cache-")), "cache-root");
writeFileSync(deniedCacheRoot, "not a cache directory\n", "utf8");
const deniedCacheProject = mkdtempSync(path.join(os.tmpdir(), "strict-denied-cache-project-"));
try {
  const deniedEnv = { STRICT_SPEC_SCHEMA_CACHE_DIR: deniedCacheRoot };

  const deniedHelpJson = cli(["spec-edit", "--help", "--json"], { cwd: ROOT, env: deniedEnv });
  const deniedHelpPayload = JSON.parse(deniedHelpJson.stdout) as {
    artifactSurface: ArtifactSurfaceEntry[];
    artifactCache: { schemaCacheAvailable: boolean };
  };
  const deniedSpecEntry = deniedHelpPayload.artifactSurface.find((entry) => entry.artifactKind === "spec-state");
  context.assert(
    deniedHelpJson.status === 0
      && deniedHelpJson.stderr.length === 0
      && deniedHelpPayload.artifactCache.schemaCacheAvailable === false
      && deniedSpecEntry !== undefined
      && deniedSpecEntry.schemaKeys.includes("strict-spec-driven/schemas/main-spec.yaml")
      && deniedSpecEntry.exampleKeys.includes("examples/strict-spec-driven/main-spec.yaml")
      && deniedSpecEntry.inspectWith.includes("schema-show main-spec"),
    "help still reports bundled schema and example keys when the shared schema cache is unavailable",
    `stdout: ${deniedHelpJson.stdout.trim()} stderr: ${deniedHelpJson.stderr.trim()}`,
  );

  const deniedHelpText = cli(["spec-edit", "--help"], { cwd: ROOT, env: deniedEnv });
  context.assert(
    deniedHelpText.status === 0
      && deniedHelpText.stdout.includes("strict-spec-driven/schemas/main-spec.yaml")
      && deniedHelpText.stdout.includes("cache unavailable here"),
    "text help names the bundled assets and says the cache is unavailable rather than omitting them",
    `stdout: ${deniedHelpText.stdout.trim()}`,
  );

  cli(["init"], { cwd: deniedCacheProject, env: deniedEnv });
  cli([
    "spec-edit",
    "denied-cache-spec",
    "--title",
    "Denied Cache Spec",
    "--requirement",
    "r1",
    "--strength",
    "MUST",
    "--statement",
    "The system MUST report recovery assets without a cache.",
    "--scenario",
    "s1",
    "--given",
    "g",
    "--when",
    "w",
    "--then",
    "t",
  ], { cwd: deniedCacheProject, env: deniedEnv });

  const deniedMutation = cli(["spec-edit", "denied-cache-spec", "--delete", "--title", "x"], {
    cwd: deniedCacheProject,
    env: deniedEnv,
  });
  const deniedMutationPayload = JSON.parse(deniedMutation.stdout) as {
    committed: boolean;
    diagnostics: Array<{
      artifactKind?: string;
      schemaKey?: string;
      schemaFilePath?: string;
      exampleKey?: string;
      inspectWith?: string[];
    }>;
  };
  context.assert(
    deniedMutation.status === 1
      && deniedMutationPayload.committed === false
      && deniedMutationPayload.diagnostics.some(
        (diagnostic) =>
          diagnostic.artifactKind === "spec-state"
          && diagnostic.schemaKey === "strict-spec-driven/schemas/main-spec.yaml"
          && diagnostic.exampleKey === "examples/strict-spec-driven/main-spec.yaml"
          && diagnostic.schemaFilePath === undefined
          && (diagnostic.inspectWith ?? []).includes("schema-show main-spec"),
      ),
    "a rejected mutation without a usable cache still names the bundled assets and their inspection commands",
    `stdout: ${deniedMutation.stdout.trim()}`,
  );
} finally {
  rmSync(path.dirname(deniedCacheRoot), { recursive: true, force: true });
  rmSync(deniedCacheProject, { recursive: true, force: true });
}

const generateHelpJson = cli(["generate", "--help", "--json"], { cwd: ROOT });
const generateHelpPayload = JSON.parse(generateHelpJson.stdout) as {
  artifactSurface: Array<{ artifactKind: string; schemaKeys: string[]; exampleKeys: string[]; inspectWith: string[] }>;
};
context.assert(
  generateHelpPayload.artifactSurface.some(
    (entry) =>
      entry.artifactKind === "change-planning-state"
      && entry.schemaKeys.includes("strict-spec-driven/schemas/change-proposal.yaml")
      && entry.exampleKeys.includes("examples/strict-spec-driven/change-proposal.yaml")
      && entry.inspectWith.includes("schema-show change-proposal"),
  ),
  "JSON help for an artifact-authoring command names its artifact kinds, schema keys, example keys, and asset commands",
  `artifactSurface: ${JSON.stringify(generateHelpPayload.artifactSurface)}`,
);

const generateHelpText = cli(["generate", "--help"], { cwd: ROOT });
context.assert(
  generateHelpText.stdout.includes("Artifacts written:")
    && generateHelpText.stdout.includes("change-planning-state")
    && generateHelpText.stdout.includes("schema-show change-proposal")
    && generateHelpText.stdout.includes("strict-spec-driven/schemas/change-proposal.yaml")
    && generateHelpText.stdout.includes("examples/strict-spec-driven/change-proposal.yaml"),
  "text help renders the same artifact surface as JSON help",
  `stdout: ${generateHelpText.stdout.trim()}`,
);
context.assert(
  generateHelpText.stdout.includes("yaml-surface-show change-planning-state"),
  "text help names the command that returns the rest of the artifact contract",
  `stdout: ${generateHelpText.stdout.trim()}`,
);

/**
 * Every authoring command, checked against the module rather than through a subprocess each: the
 * point is that no surface silently drops a projection field, and a per-command spawn would buy
 * nothing the two rendered-CLI checks above do not already prove.
 */
const authoringCommands = metadataEntries
  .map((entry) => entry.name)
  .filter((name) => commandMetadata.getCommandArtifactSurface(name).length > 0);
context.assert(
  authoringCommands.length > 0,
  "at least one registered command authors repository-owned YAML",
);

const surfaceRenderingGaps = authoringCommands.flatMap((name) => {
  const surface = commandMetadata.getCommandArtifactSurface(name);
  const text = commandMetadata.formatCommandHelp(name);
  const payload = commandMetadata.buildCommandHelpPayload(name);
  const cache = commandMetadata.getArtifactCacheContext();
  const gaps: string[] = [];

  if (JSON.stringify(payload.artifactSurface) !== JSON.stringify(surface)) {
    gaps.push(`${name}: JSON help artifactSurface differs from the projection`);
  }
  if (JSON.stringify(payload.artifactCache) !== JSON.stringify(cache)) {
    gaps.push(`${name}: JSON help artifactCache differs from the projection`);
  }
  if (!text.includes(cache.schemaCacheRoot)) {
    gaps.push(`${name}: text help omits the shared schema cache root`);
  }

  for (const entry of surface) {
    const facts = [
      entry.artifactKind,
      ...entry.schemaKeys,
      ...entry.declaredSchemaFiles,
      ...entry.exampleKeys,
      ...entry.inspectWith,
      ...entry.discoverWith,
      ...entry.crossFileEffects,
      ...entry.operations.map((operation) => operation.operation),
      ...entry.operations.flatMap((operation) => operation.ownedBy),
      ...entry.operations.filter((operation) => !operation.cliOwned).map((operation) => operation.state),
    ];
    gaps.push(...facts.filter((fact) => !text.includes(fact)).map((fact) => `${name}: text help omits '${fact}'`));
  }

  return gaps;
});
context.assert(
  surfaceRenderingGaps.length === 0,
  "text help and JSON help render the whole artifact projection for every authoring command",
  surfaceRenderingGaps.slice(0, 8).join("; "),
);

/**
 * The projection must not overstate ownership, so what help prints for a family is compared
 * against what the inventory reports for that same family through yaml-surface-show.
 */
const configSurfaceEntry = commandMetadata
  .getCommandArtifactSurface("config-edit")
  .find((entry) => entry.artifactKind === "workflow-config");
context.assert(
  configSurfaceEntry !== undefined
    && configSurfaceEntry.operations.every(
      (operation) =>
        operation.state === configFamily.operations[operation.operation]?.state
        && operation.cliOwned === configFamily.operations[operation.operation]?.cliOwned
        && JSON.stringify(operation.ownedBy) === JSON.stringify(configFamily.operations[operation.operation]?.commands),
    )
    && configSurfaceEntry.unsupportedOperations.includes("delete"),
  "help operation states and owners match the mutation inventory and claim no unowned operation",
  `entry: ${JSON.stringify(configSurfaceEntry?.operations)}`,
);

const configEditHelpText = commandMetadata.formatCommandHelp("config-edit");
context.assert(
  configEditHelpText.includes("delete (human-only, not CLI-owned)"),
  "text help reports an operation the inventory does not route through the CLI with its inventoried state",
  `stdout: ${configEditHelpText}`,
);

const rootTextHelp = cli(["--help"], { cwd: ROOT });
context.assert(
  rootTextHelp.stdout.includes("schema-list")
    && rootTextHelp.stdout.includes("sample-list")
    && rootTextHelp.stdout.includes("yaml-surface-list"),
  "root help names the artifact contract discovery commands",
  `stdout: ${rootTextHelp.stdout.trim()}`,
);

const surfaceMcpInventory = await loadDistModule<McpInventoryModule>("mcp/inventory.js");
const generateTool = surfaceMcpInventory.MCP_MUTATING_TOOL_INVENTORY.find((tool) => tool.cliCommand === "generate");
context.assert(
  generateTool !== undefined
    && generateTool.description.includes("Mutates")
    && generateTool.description.includes("change-planning-state"),
  "MCP tool descriptions state project-state mutation and the artifact kinds written",
  `description: ${generateTool?.description ?? "<missing>"}`,
);

const readOnlySurfaceTool = surfaceMcpInventory.MCP_READ_ONLY_TOOL_INVENTORY.find(
  (tool) => tool.cliCommand === "check-workflow-state",
);
context.assert(
  readOnlySurfaceTool !== undefined && !readOnlySurfaceTool.description.includes("Writes YAML artifact kinds"),
  "a command that authors no repository-owned YAML carries no artifact-surface clause",
  `description: ${readOnlySurfaceTool?.description ?? "<missing>"}`,
);

const cliRegistryModule = await loadDistModule<CliRegistryModule>("cli/registry.js");
context.assert(
  JSON.stringify(cliRegistryModule.COMMAND_REGISTRATION_ORDER) === JSON.stringify(expectedCommandOrder),
  "registry module preserves canonical command order",
);

context.section("[2] strict skill packaging validation");

const skillValidationModule = await loadDistModule<SkillValidationModule>("skills.js");
const packageValidation = skillValidationModule.validateStrictSkillPackaging(ROOT);
context.assert(packageValidation.valid, "strict skill package validation passes in repository state");
context.assert(packageValidation.summary.skillCount > 0, "strict skill package validation reports non-zero skill count");
context.assert(
  packageValidation.summary.skillCount === packageValidation.summary.marketplaceCount,
  "marketplace metadata count matches discovered strict skills",
);

const strictSkillNames = readdirSync(path.join(ROOT, "skills"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort((left, right) => left.localeCompare(right));
context.assert(
  strictSkillNames.length === packageValidation.summary.skillCount,
  "skill directory count matches validation summary",
);
// The preferred-human-language guidance is no longer re-read here per skill. validate-skills owns
// that check now, which is what the cli-foundation scenario always claimed and what makes the
// guidance enforced for a project that runs the command without this suite. Package validation
// reporting zero diagnostics above is the positive case; the negative cases that prove the check
// is not passing vacuously run with the other fixture-driven probes below.

/**
 * Copies the bundled skill packages into a throwaway root and returns the marketplace entries that
 * describe them, so a validation root is a realistic skill set rather than a single package.
 *
 * The entries come from the committed marketplace manifest rather than from a family guessed off
 * the directory name, so a seeded root stays valid if the family taxonomy ever changes.
 */
function seedBundledSkillPackages(root: string): Array<{ name: string; family: string }> {
  mkdirSync(path.join(root, "dist", "scripts"), { recursive: true });
  mkdirSync(path.join(root, "skills"), { recursive: true });
  for (const name of strictSkillNames) {
    const target = path.join(root, "skills", name);
    mkdirSync(target, { recursive: true });
    copyFileSync(path.join(ROOT, "skills", name, "SKILL.md"), path.join(target, "SKILL.md"));
    symlinkSync("../../dist/scripts", path.join(target, "scripts"));
  }
  const manifest = JSON.parse(readFileSync(path.join(ROOT, "skills", "marketplace.json"), "utf8")) as {
    skills: Array<{ name: string; family: string }>;
  };
  return manifest.skills.map((entry) => ({ ...entry }));
}

const roadmapGuideContent = readFileSync(path.join(ROOT, "ROADMAP_GUIDE.md"), "utf8");
const normalizedRoadmapGuideContent = roadmapGuideContent.replace(/\s+/g, " ");
context.assert(
  normalizedRoadmapGuideContent.includes("## Change Intake Question Gate")
    && normalizedRoadmapGuideContent.includes("What do you want changed?")
    && normalizedRoadmapGuideContent.includes("What existing behavior must stay the same?")
    && normalizedRoadmapGuideContent.includes("Which existing technical rules apply, or do we need a new rule for this change?")
    && normalizedRoadmapGuideContent.includes("use the active request, selected roadmap planned-change details, main specs, technical standards, existing change artifacts, repository search results, and deterministic CLI output as evidence")
    && normalizedRoadmapGuideContent.includes("records it in `questions.yaml.open`")
    && normalizedRoadmapGuideContent.includes("Human-facing question text, context, recommendations, options, and summaries must use the `preferred_human_language`")
    && normalizedRoadmapGuideContent.includes("Stable technical values such as question ids, artifact fields, schema names, command names, and file paths remain stable identifiers")
    && normalizedRoadmapGuideContent.includes("Implementation handoff stops while required entries remain in `questions.yaml.open`")
    && normalizedRoadmapGuideContent.includes("Roadmap-backed proposal flows treat the selected standalone planned-change")
    && normalizedRoadmapGuideContent.includes("Complete roadmap detail should be carried into generated proposal artifacts instead of becoming a duplicate human question")
    && normalizedRoadmapGuideContent.includes("Thin roadmap detail, missing implementation/test/spec impact, dependency uncertainty, or technical-standard uncertainty should become localized `questions.yaml.open` blockers"),
  "roadmap guide documents the change-intake question gate checklist, evidence rule, localization rule, and handoff stop",
);

const readmeContent = readFileSync(path.join(ROOT, "README.md"), "utf8");
const readmeZhContent = readFileSync(path.join(ROOT, "README.zh.md"), "utf8");
const roadmapGuideZhContent = readFileSync(path.join(ROOT, "ROADMAP_GUIDE.zh.md"), "utf8");
const normalizedReadmeContent = readmeContent.replace(/\s+/g, " ");
const normalizedReadmeZhContent = readmeZhContent.replace(/\s+/g, " ");
const normalizedRoadmapGuideZhContent = roadmapGuideZhContent.replace(/\s+/g, " ");
context.assert(
  normalizedReadmeContent.includes("## Change Intake Question Gate")
    && normalizedReadmeContent.includes("does not ask the human again")
    && normalizedReadmeContent.includes("questions.yaml.open")
    && normalizedReadmeContent.includes("questions.yaml.resolved")
    && normalizedReadmeContent.includes("preferred_human_language")
    && normalizedReadmeContent.includes("Stable technical values such as question ids, artifact fields, schema names, command names, and file paths remain language-neutral identifiers"),
  "README documents the change-intake question gate, blocking behavior, resolution path, localization rule, and stable technical identifiers",
);
context.assert(
  normalizedReadmeZhContent.includes("## 变更接收问题门")
    && normalizedReadmeZhContent.includes("不会再向人重复提问")
    && normalizedReadmeZhContent.includes("questions.yaml.open")
    && normalizedReadmeZhContent.includes("questions.yaml.resolved")
    && normalizedReadmeZhContent.includes("preferred_human_language")
    && normalizedReadmeZhContent.includes("稳定技术值保持为不随语言变化的标识符"),
  "localized README documents the change-intake question gate and localization boundary",
);
context.assert(
  normalizedRoadmapGuideZhContent.includes("## 变更接收问题门")
    && normalizedRoadmapGuideZhContent.includes("检查清单意图包括")
    && normalizedRoadmapGuideZhContent.includes("选中的独立 planned-change `summary`")
    && normalizedRoadmapGuideZhContent.includes("`details`")
    && normalizedRoadmapGuideZhContent.includes("`depends_on`")
    && normalizedRoadmapGuideZhContent.includes("labels")
    && normalizedRoadmapGuideZhContent.includes("本地化的 `questions.yaml.open` 阻塞项")
    && normalizedRoadmapGuideZhContent.includes("面向人的问题文本、上下文、建议、选项和摘要必须使用")
    && normalizedRoadmapGuideZhContent.includes("稳定技术值保持为稳定标识符，不做本地化")
    && normalizedRoadmapGuideZhContent.includes("resolved question 状态"),
  "localized roadmap guide documents roadmap-backed question-gate evidence and blockers",
);

const validateSkillsCli = validateSkillsDispatch;
context.assert(validateSkillsCli.status === 0, "validate-skills CLI exits zero for valid strict skill packaging");
const validateSkillsJson = validateSkillsDispatchJson;
context.assert(validateSkillsJson.valid === true, "validate-skills CLI emits valid=true JSON");

  const reviewSkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-review", "SKILL.md"), "utf8");
  const archiveSkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-archive", "SKILL.md"), "utf8");
  const techSyncSkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-tech", "SKILL.md"), "utf8");
  const applySkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-apply", "SKILL.md"), "utf8");
  const proposeSkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-propose", "SKILL.md"), "utf8");
  const autoSkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-auto", "SKILL.md"), "utf8");
  const brainstormSkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-brainstorm", "SKILL.md"), "utf8");
  const bugfixSkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-bugfix", "SKILL.md"), "utf8");
  const modifySkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-modify", "SKILL.md"), "utf8");
  const roadmapPlanSkillContent = readFileSync(path.join(ROOT, "skills", "strict-roadmap-plan", "SKILL.md"), "utf8");
  const roadmapTransitionSkillContent = readFileSync(path.join(ROOT, "skills", "strict-roadmap-transition", "SKILL.md"), "utf8");
  const roadmapRecommendSkillContent = readFileSync(path.join(ROOT, "skills", "strict-roadmap-recommend", "SKILL.md"), "utf8");
  const roadmapReviewSkillContent = readFileSync(path.join(ROOT, "skills", "strict-roadmap-review", "SKILL.md"), "utf8");
  const initSkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-init", "SKILL.md"), "utf8");
  const workflowConfigContent = readFileSync(path.join(ROOT, ".strict-spec-driven", "config.yaml"), "utf8");
  const normalizedApplySkillContent = applySkillContent.replace(/\s+/g, " ");
  const normalizedReviewSkillContent = reviewSkillContent.replace(/\s+/g, " ");
  const normalizedArchiveSkillContent = archiveSkillContent.replace(/\s+/g, " ");
  const normalizedTechSyncSkillContent = techSyncSkillContent.replace(/\s+/g, " ");
  const normalizedProposeSkillContent = proposeSkillContent.replace(/\s+/g, " ");
  const normalizedAutoSkillContent = autoSkillContent.replace(/\s+/g, " ");
  const normalizedBrainstormSkillContent = brainstormSkillContent.replace(/\s+/g, " ");
  const normalizedBugfixSkillContent = bugfixSkillContent.replace(/\s+/g, " ");
  const normalizedModifySkillContent = modifySkillContent.replace(/\s+/g, " ");
  const normalizedRoadmapPlanSkillContent = roadmapPlanSkillContent.replace(/\s+/g, " ");
  const normalizedRoadmapTransitionSkillContent = roadmapTransitionSkillContent.replace(/\s+/g, " ");
  const normalizedRoadmapRecommendSkillContent = roadmapRecommendSkillContent.replace(/\s+/g, " ");
  const normalizedRoadmapReviewSkillContent = roadmapReviewSkillContent.replace(/\s+/g, " ");
  const normalizedInitSkillContent = initSkillContent.replace(/\s+/g, " ");
  const normalizedWorkflowConfigContent = workflowConfigContent.replace(/\s+/g, " ");
  /**
   * The regression-evidence carve-out: a write the suite neither compiles nor reads — a delta-tech
   * artifact or a lesson — does not cost a regression rerun. This suite asserts the wording reaches
   * the shipped skill packages; validate-skills no longer pins it, so these assertions are the only
   * check on it until the skill-family rewrites replace them.
   */
  const REGRESSION_EVIDENCE_CARVE_OUT_WORDING =
    "a write the configured regression command neither compiles nor reads — currently a change-local"
    + " delta-tech artifact or a lesson — does not invalidate passing complete project regression evidence";
// Only strict-spec-propose states the change-intake gate now; auto, bugfix and brainstorm delegate
// it to propose. That is asserted where the delegation is resolved, not by omission here: dropping a
// skill from a governed list without a replacement check is how a contract stops being enforced.
const questionGateSkillChecks: Array<[string, string]> = [
  [normalizedProposeSkillContent, "strict-spec-propose"],
];
// Structural and identifier-level: the gate is its own section, and it names the evidence it reads
// first, the open and resolved question lists it writes, the language field, and the context flag
// that carries impact and recommendation. Its wording is reviewed, not pinned.
for (const [normalizedSkillContent, skillName] of questionGateSkillChecks) {
  const gateSection = normalizedSkillContent.split("## Change Intake Question Gate")[1]?.split(" ## ")[0] ?? "";
  context.assert(
    ["`git status`", "`questions.yaml.open`", "`questions.yaml.resolved`", "`preferred_human_language`", "`--context`"]
      .every((identifier) => gateSection.includes(identifier)),
    `${skillName} runs the change-intake question gate before implementation handoff`,
  );
}
// Identifier-level: strict-roadmap-recommend names the roadmap fields it carries forward as intake
// evidence and the open-question list thin detail lands in, and reaches the intake gate through its
// declared delegation to strict-spec-propose; the surrounding wording is reviewed, not pinned.
const roadmapRecommendDelegations = normalizedRoadmapRecommendSkillContent
  .split("## Delegated Procedures")[1]?.split(" ## ")[0] ?? "";
context.assert(
  ["`summary`", "`details`", "`depends_on`", "`questions.yaml.open`", "`preferred_human_language`"]
    .every((identifier) => normalizedRoadmapRecommendSkillContent.includes(identifier))
    && roadmapRecommendDelegations.includes("- change-intake-gate: owned by `strict-spec-propose`"),
  "strict-roadmap-recommend uses roadmap-backed detail as change-intake evidence",
);
/** Whether `content` carries `label` as the bold label of a numbered step. */
const carriesStepLabel = (content: string, label: string): boolean =>
  content.split("\n").some((line) => line.match(/^\s*\d+[a-z]?\.\s+\*\*(.+?)\*\*/)?.[1] === label);
// Identifier-level: the resume path names the roadmap fields it carries forward as intake evidence
// and the skill that creates populated scaffolds; the surrounding wording is reviewed, not pinned.
context.assert(
  ["`summary`", "`details`", "`depends_on`", "`strict-roadmap-recommend`", "`propose`", "`ready <change-name>`"]
    .every((identifier) => autoSkillContent.includes(identifier)),
  "strict-spec-auto names the roadmap intake fields it carries forward when resuming populated scaffolds",
);
// Structural: the review opens with the strict verify readiness gate that replaced the retired
// strict-spec-verify skill, keeps its fix, regression-evidence, and report steps, names the
// configured regression command field, and never invokes the retired review command.
context.assert(
  ["Pass the readiness gate", "Fix safe in-scope findings", "Confirm complete regression evidence", "Report"]
    .every((label) => carriesStepLabel(reviewSkillContent, label))
    && reviewSkillContent.includes("review_evidence.project_regression.command")
    && reviewSkillContent.includes("`strict-spec-cli review`")
    && !reviewSkillContent.includes("strict-spec-cli review <change-name>"),
  "strict-spec-review keeps its fix, regression-evidence, and report steps and never invokes a review command",
);
// Identifier-level: the readiness gate precedes stance one, stops on unfinished work by naming the
// open-question list and the apply skill it routes back to, and the checklist routes delta-spec
// drift through the modify skill; the surrounding wording is reviewed, not pinned.
{
  const reviewStepLabels = reviewSkillContent
    .split("\n")
    .map((line) => line.match(/^\s*\d+[a-z]?\.\s+\*\*(.+?)\*\*/)?.[1])
    .filter((label): label is string => label !== undefined);
  const readinessIndex = reviewStepLabels.indexOf("Pass the readiness gate");
  const reconstructIndex = reviewStepLabels.indexOf("Reconstruct the requirement");
  const readinessStep = normalizedReviewSkillContent.split("**Pass the readiness gate**")[1]?.split("**Reconstruct the requirement**")[0] ?? "";
  const checklistStep = normalizedReviewSkillContent.split("**Apply the review checklist**")[1]?.split("**Fix safe in-scope findings**")[0] ?? "";
  context.assert(
    readinessIndex >= 0 && reconstructIndex === readinessIndex + 1
      && ["`verify <change-name>`", "`questions.yaml.open`", "`strict-spec-apply`", "`strict-spec-modify`"]
        .every((identifier) => readinessStep.includes(identifier))
      && checklistStep.includes("`strict-spec-modify`"),
    "strict-spec-review opens stance one with the verify readiness gate that routes unfinished work to apply and delta-spec drift through modify",
    `readiness step ${readinessIndex}, reconstruct step ${reconstructIndex}`,
  );
}
// Identifier-level: apply keeps the two steps other skills delegate to, records out-of-order work
// through the tasks generator with its positional anchors, and runs gitignore hygiene before the
// review handoff.
context.assert(
  ["Implement tasks in order", "Gitignore hygiene"].every((label) => carriesStepLabel(applySkillContent, label))
    && applySkillContent.includes("generate: strict-spec-cli generate <change-name> tasks --<named-args>")
    && ["`--before`", "`--after`", "`.gitignore`", "`strict-spec-review`"]
      .every((identifier) => normalizedApplySkillContent.includes(identifier))
    && normalizedApplySkillContent.indexOf("`.gitignore`") < normalizedApplySkillContent.lastIndexOf("`strict-spec-review`")
    && !normalizedApplySkillContent.includes("`strict-spec-verify`"),
  "strict-spec-apply keeps its delegated steps, task-order adjustment identifiers, and gitignore hygiene before the review handoff",
);
// Identifier-level: a seeded maintenance change reaches archive only through review, which opens
// with the verify readiness gate; a bare verify-then-archive step would skip the review that
// replaced the retired standalone verify step.
{
  const rawMaintenanceSkillContent = readFileSync(path.join(ROOT, "skills", "strict-spec-maintenance", "SKILL.md"), "utf8");
  const maintenanceSkillContent = rawMaintenanceSkillContent.replace(/\s+/g, " ");
  const finalStep = maintenanceSkillContent.split("**Review and archive**")[1]?.split("## Rules")[0] ?? "";
  const reviewAt = finalStep.indexOf("`strict-spec-review`");
  context.assert(
    carriesStepLabel(rawMaintenanceSkillContent, "Review and archive")
      && !carriesStepLabel(rawMaintenanceSkillContent, "Verify and archive")
      && reviewAt >= 0
      && reviewAt < finalStep.indexOf("`strict-spec-archive`")
      && !rawMaintenanceSkillContent.includes("strict-spec-cli archive"),
    "strict-spec-maintenance routes the completed seeded change through strict-spec-review before strict-spec-archive",
  );
}
// Structural and identifier-level: the retired ship skill is now archive's commit step, placed after
// the archive itself, mapping the ship command, staging only the change, skipping on ambiguous
// attribution, and leaving git push to explicit confirmation; auto delegates that step and never
// pushes. The surrounding wording is reviewed, not pinned.
{
  const archiveLabels = archiveSkillContent
    .split("\n")
    .map((line) => line.match(/^\s*\d+[a-z]?\.\s+\*\*(.+?)\*\*/)?.[1])
    .filter((label): label is string => label !== undefined);
  const commitStep = normalizedArchiveSkillContent.split("**Commit the change**")[1]?.split("**Report the result**")[0] ?? "";
  context.assert(
    archiveLabels.indexOf("Commit the change") === archiveLabels.indexOf("Archive the change") + 1
      && archiveSkillContent.includes("ship: strict-spec-cli ship <change-name>")
      && ["`ship <change-name>`", "`git status`", "`git commit`", "`git push`", "explicit confirmation", "unrelated work in progress"]
        .every((identifier) => commitStep.includes(identifier)),
    "strict-spec-archive commits only the archived change after archiving it and leaves git push to explicit confirmation",
  );
  context.assert(
    autoSkillContent.includes("- archive-commit: owned by `strict-spec-archive`")
      && normalizedAutoSkillContent.includes("never run `git push`")
      && !autoSkillContent.includes("strict-spec-ship")
      && !normalizedAutoSkillContent.includes("Never commit or push automatically"),
    "strict-spec-auto commits through the delegated archive commit step and never pushes",
  );
}
// Identifier-level: each merged artifact skill names the modes it absorbed from the retired pair
// and keeps the explicit-approval gate before any standalone write.
{
  const specsSkill = readFileSync(path.join(ROOT, "skills", "strict-spec-specs", "SKILL.md"), "utf8").replace(/\s+/g, " ");
  const designSkill = readFileSync(path.join(ROOT, "skills", "strict-spec-design", "SKILL.md"), "utf8").replace(/\s+/g, " ");
  context.assert(
    ["**edit**", "**sync**", "`spec-edit`", "`scene-status`", "explicitly approves"].every((identifier) => specsSkill.includes(identifier))
      && ["**edit**", "**standalone sync**", "**active-change sync**", "explicitly approves", "`strict-spec-archive`"]
        .every((identifier) => normalizedTechSyncSkillContent.includes(identifier))
      && ["**author**", "**sync**", "`design-edit`", "explicitly approves"].every((identifier) => designSkill.includes(identifier)),
    "strict-spec-specs, strict-spec-tech, and strict-spec-design each name the edit and sync modes they absorbed and keep explicit approval",
  );
}
  // Every mutation-capable skill, propose and modify included, reaches schema and sample lookup
  // through the yaml-authoring-protocol pointer its authoring section names, checked by
  // validate-skills, so no skill restates the schema cache or sample commands.
// Structural: the checkpoint is its own step ahead of the validation and handoff steps, the handoff
// names the automatic workflow it recommends, and the planning-stage gate is never called a review.
context.assert(
  ["Run the proposal checkpoint", "Validate", "Hand off"].every((label) => carriesStepLabel(proposeSkillContent, label))
      && proposeSkillContent.indexOf("**Run the proposal checkpoint**") < proposeSkillContent.indexOf("**Validate**")
      && ["`strict-spec-auto`", "`strict-roadmap-recommend`", "`questions.yaml`"]
        .every((identifier) => proposeSkillContent.includes(identifier))
      && !normalizedProposeSkillContent.includes("proposal review"),
    "strict-spec-propose runs a proposal checkpoint over generated planning artifacts before ready/verify handoff",
  );
  // The package used to refuse a roadmap-sourced request and send the user to another skill, which
  // contradicted the requirement that propose carry a roadmap-backed mode. The negation this
  // replaces asserted the opposite, so it is the assertion that had to move rather than the
  // guidance.
  // Structural and identifier-level: the mode is its own section, it runs the recommending command
  // with the resolved milestone, and it names the planned-change fields it carries forward and the
  // proposal link flags.
  const milestoneModeSection = normalizedProposeSkillContent.split("## Roadmap-Backed Milestone Mode")[1]?.split(" ## ")[0] ?? "";
  context.assert(
    milestoneModeSection.includes("strict-spec-cli roadmap-recommend --milestone <milestone-selector>")
      && ["`summary`", "`details`", "`depends_on`", "`--milestone`", "`--planned-change`"]
        .every((identifier) => milestoneModeSection.includes(identifier))
      && !normalizedProposeSkillContent.includes("If the user asks to source a change from the roadmap, stop and tell them to use"),
    "strict-spec-propose sources a named milestone through roadmap-recommend instead of refusing roadmap-backed work",
  );
  // Roadmap status matches a change to its planned change by directory name alone, so both
  // roadmap-backed scaffolding paths must let the recommendation name the change.
  context.assert(
    normalizedProposeSkillContent.includes("strict-spec-cli roadmap-recommend --milestone <milestone-selector> --create")
      && normalizedProposeSkillContent.includes("`createdChange.name`")
      && !normalizedProposeSkillContent.includes("the change name unless the user gave one")
      && normalizedRoadmapRecommendSkillContent.includes("`strict-spec-cli roadmap-recommend --milestone <milestone-selector> --create`")
      && normalizedRoadmapRecommendSkillContent.includes("`strict-spec-cli roadmap-recommend --create`")
      && normalizedProposeSkillContent.includes("The change is created in the same call that recommends it")
      && !normalizedRoadmapRecommendSkillContent.includes("Run the same command as step 1 with `--create` added")
      && !normalizedProposeSkillContent.includes("Then obtain the planned change from the command that owns selection:")
      && normalizedRoadmapRecommendSkillContent.includes("`createdChange.name`")
      && !roadmapRecommendSkillContent.includes("propose: strict-spec-cli propose <change-name>")
      && !roadmapRecommendSkillContent.includes("strict-spec-cli propose <change-name>"),
    "roadmap-backed skill guidance creates the change in the recommending roadmap-recommend --create call and never takes a caller-chosen change name",
  );
  // Identifier-level: the no-candidate path names each status that ends it and the override flag it
  // must leave to the human; the surrounding wording is reviewed.
  context.assert(
    ["`createdChange`", "`no-candidate`", "`refine-milestone`", "`roadmap-error`", "`--allow-unrefined`"]
      .every((identifier) => milestoneModeSection.includes(identifier)),
    "strict-spec-propose reports the milestone's own blockers instead of selecting or overriding",
  );
  // strict-spec-auto's guidance is verified by review; what the suite pins is structure: each
  // blocking gate stays its own numbered step, strict verification is reached through the review
  // readiness gate rather than a separate Verify step, and no step calls the retired review command.
  context.assert(
    ["Review", "Archive"].every((label) =>
      new RegExp(`^\\s*\\d+\\.\\s+\\*\\*${label}\\*\\*`, "m").test(autoSkillContent))
      && !/^\s*\d+\.\s+\*\*Verify\*\*/m.test(autoSkillContent)
      && autoSkillContent.includes("- review-readiness-gate: owned by `strict-spec-review`")
      && !autoSkillContent.includes("strict-spec-cli review <change-name>"),
    "strict-spec-auto keeps Review and Archive as gate steps, delegates the verify readiness gate to review, and never calls a review command",
  );
  // Structural: the gate-step requirement also caps the orchestrating skill at eight numbered steps.
  {
    const autoStepsSection = autoSkillContent.split("\n## Steps\n")[1]?.split(/^## /m)[0] ?? "";
    const autoStepCount = autoStepsSection.split("\n").filter((line) => /^\d+\.\s+\*\*/.test(line)).length;
    context.assert(
      autoStepCount > 0 && autoStepCount <= 8,
      "strict-spec-auto declares no more than eight numbered steps",
      `steps: ${autoStepCount}`,
    );
  }
  context.assert(
    // Structural: the reflection is its own step labelled non-blocking, it names the standards
    // directory it compares against and the archive skill whose checkpoint applies its
    // recommendation; the recommendation-not-choice wording itself is reviewed.
    carriesStepLabel(reviewSkillContent, "Reflect on uncaptured engineering conventions (non-blocking)")
      && reviewSkillContent.includes("`.strict-spec-driven/tech/`")
      && reviewSkillContent.includes("`strict-spec-archive`")
      // Asserting the absence of the old two-option wording keeps a later edit from reintroducing
      // the operator prompt beside the recommendation.
      && !normalizedReviewSkillContent.includes("surface two options")
      && !normalizedAutoSkillContent.includes("surface two options"),
    "strict-spec-review and strict-spec-auto keep early convention reflection non-blocking and report a recommendation instead of an operator choice",
  );
  context.assert(
    // Identifier-level: both modes are named, the active-change scope names the change's own
    // artifacts and attributable files, standalone writes go through tech-edit and active-change
    // writes through the delta-tech generator, and the archive-time checkpoint owner is named so
    // standalone confirmation and the archive-time applied recommendation stay distinct.
    ["active-change sync", "standalone sync", "attributable", "delta tech", "confirmation",
      "`strict-spec-archive`", "`tech-edit`", "`generate`", "`lesson-edit`"]
      .every((identifier) => normalizedTechSyncSkillContent.includes(identifier))
      && techSyncSkillContent.includes("generate: strict-spec-cli generate <change-name> delta-tech --<named-args>")
      && techSyncSkillContent.includes("tech-edit: strict-spec-cli tech-edit <standard-id>")
      && normalizedTechSyncSkillContent.includes(REGRESSION_EVIDENCE_CARVE_OUT_WORDING)
      && carriesStepLabel(archiveSkillContent, "Run the final current-change tech sync")
      && archiveSkillContent.includes("generate: strict-spec-cli generate <change-name> delta-tech --<named-args>")
      && archiveSkillContent.includes("`strict-spec-tech`")
      // Both branches of the checkpoint decision are pinned, plus the report that replaces the
      // confirmation. Asserting only the capture branch would let a skill ship with no sanctioned
      // way to close a finding it judged change-local, and asserting neither report nor branches
      // would let the checkpoint decide invisibly.
      && normalizedArchiveSkillContent.includes("apply the recommendation the bounded evidence supports without pausing for operator confirmation")
      && normalizedArchiveSkillContent.includes("record the classification that the pattern is not reusable")
      && !normalizedArchiveSkillContent.includes("do not continue until the operator")
      && normalizedArchiveSkillContent.includes("Never defer a confirmed reusable convention until after archive")
      && normalizedArchiveSkillContent.includes(REGRESSION_EVIDENCE_CARVE_OUT_WORDING)
      && carriesStepLabel(archiveSkillContent, "Archive the change")
      // strict-spec-auto delegates the sync to strict-spec-archive; the delegation is resolved
      // structurally, and auto must not describe the applied recommendation as a pause.
      && !normalizedAutoSkillContent.includes("pauses for an operator decision"),
    "tech sync, archive, and automatic workflows enforce bounded current-change delta-tech capture before deterministic archive",
  );
  /**
   * Review and bugfix both collect complete regression evidence and then write a lesson before
   * archive, so they are where the rerun decision is actually made. Asserting the wording in the
   * archive-time packages alone would leave the two skills that caused the wasted rerun free of it.
   */
  context.assert(
    normalizedReviewSkillContent.includes(REGRESSION_EVIDENCE_CARVE_OUT_WORDING)
      && normalizedBugfixSkillContent.includes(REGRESSION_EVIDENCE_CARVE_OUT_WORDING),
    "the skills that record a lesson after their regression evidence state the carve-out at that step",
  );
  // Structural: the checkpoint is its own step between scaffolding and validation, and the
  // planning-stage gate is never called a review.
  context.assert(
    ["Scaffold and populate", "Run the proposal checkpoint", "Validate"]
      .every((label) => carriesStepLabel(brainstormSkillContent, label))
      && brainstormSkillContent.indexOf("**Scaffold and populate**") < brainstormSkillContent.indexOf("**Run the proposal checkpoint**")
      && brainstormSkillContent.indexOf("**Run the proposal checkpoint**") < brainstormSkillContent.indexOf("**Validate**")
      && !normalizedBrainstormSkillContent.includes("proposal review"),
    "strict-spec-brainstorm runs a proposal checkpoint over generated planning artifacts before ready/verify handoff",
  );
  // brainstorm reaches the routing and task-authoring rules through strict-spec-propose, so what is
  // asserted here is the step that reaches each one plus the part propose does not state: that the
  // intake gate runs before brainstorm's own confirmation checkpoint, not only before handoff.
  // Structural: every delegated id is reached from Steps, and the intake gate, interrogation, scene
  // routing, and spec routing are all reached before the confirmation step, which precedes the step
  // that scaffolds anything.
  const brainstormSteps = brainstormSkillContent.split("## Steps")[1] ?? "";
  const brainstormConfirmAt = brainstormSteps.indexOf("**Confirm the proposal summary**");
  context.assert(
    brainstormConfirmAt > 0
      && brainstormConfirmAt < brainstormSteps.indexOf("**Scaffold and populate**")
      && ["change-intake-gate", "requirement-interrogation", "scene-first-routing", "spec-artifact-routing"]
        .every((obligation) => { const at = brainstormSteps.indexOf(obligation); return at >= 0 && at < brainstormConfirmAt; })
      && ["task-list-authoring", "delta-artifact-authoring"]
        .every((obligation) => brainstormSteps.indexOf(obligation) > brainstormConfirmAt),
    "strict-spec-brainstorm reaches each delegated procedure from a step and keeps the confirmation-gate increment",
  );
  // Identifier-level: modify edits through the tasks generator help, keeps each delta's target
  // identity, and places tasks with the positional anchors rather than appending them.
  context.assert(
    carriesStepLabel(modifySkillContent, "Apply targeted edits through `generate`")
      && ["`strict-spec-cli generate <change-name> <artifact> --help --json`", "`target_spec`", "`target_standard`", "`--before`", "`--after`"]
        .every((identifier) => normalizedModifySkillContent.includes(identifier)),
    "strict-spec-modify edits through generate, preserves delta target identity, and places tasks by anchor",
  );
  // strict-roadmap-recommend, strict-spec-auto, strict-spec-bugfix and strict-spec-brainstorm
  // delegate delta-artifact-authoring and spec-artifact-routing to strict-spec-propose rather than
  // stating them; every such delegation is resolved against its owner by the shipped delegation check.
  // strict-spec-propose owns both procedures; its guidance is reviewed and what is asserted is
  // structure: the delta-spec authoring step and the routing section other skills delegate to, the
  // per-target generator they direct, and the directories and the empty-spec decision id the routing
  // decides between. Incremental scenario semantics belong to generate help, which the step names.
  const proposeRoutingSection = normalizedProposeSkillContent.split("## Spec and Technical Artifact Routing")[1]?.split(" ## ")[0] ?? "";
  context.assert(
    carriesStepLabel(proposeSkillContent, "Generate strict YAML delta specs only when specs change")
      && normalizedProposeSkillContent.includes("`generate <change-name> delta-spec`")
      && normalizedProposeSkillContent.includes("`strict-spec-cli generate <change-name> delta-spec --help --json`"),
    "strict-spec-propose keeps the delta-spec authoring step and points at generate help for its semantics",
  );
  context.assert(
    ["`specs/`", "`tech/`", "`no-delta-spec`", "`ready`/`verify`"]
      .every((identifier) => proposeRoutingSection.includes(identifier)),
    "strict-spec-propose routes technical-only changes to an empty specs directory with a recorded decision and complete validation tasks",
  );
  // bugfix reaches the general routing rule through strict-spec-propose, so what is asserted here is
  // the part propose does not state: how a bugfix instantiates that rule, and the step that reaches
  // the delegated procedure. Asserting the general rule again would be asserting the delegation's
  // own target, which the delegation check already covers.
  const bugfixPlanStep = normalizedBugfixSkillContent.split("**Plan the fix**")[1]?.split("**Run the proposal checkpoint**")[0] ?? "";
  context.assert(
    ["spec-artifact-routing", "delta-artifact-authoring", "task-list-authoring", "requirement-interrogation",
      "`MODIFIED`", "`specs/`", "`ready`/`verify`"]
      .every((identifier) => bugfixPlanStep.includes(identifier)),
    "strict-spec-bugfix states how a bugfix instantiates the delegated spec-artifact routing, and still covers reproduction, validation, verification, and archive checks",
  );
  // Structural: the bugfix boundary is a fixed sequence of steps — fit check, reproduction before any
  // planning, the proposal checkpoint, the minimal fix, regression evidence, review, and archive —
  // the unclear-issue handoff names a packaged skill, and no step invokes a review command.
  const bugfixStepLabels = ["Confirm bugfix fit", "Reproduce before fixing", "Run the proposal checkpoint",
    "Implement the minimal fix", "Run regression evidence", "Verify and review", "Archive only when clean"];
  context.assert(
    bugfixStepLabels.every((label) => carriesStepLabel(bugfixSkillContent, label))
      && bugfixStepLabels.every((label, index) => index === 0
        || bugfixSkillContent.indexOf(`**${label}**`) > bugfixSkillContent.indexOf(`**${bugfixStepLabels[index - 1]}**`))
      && bugfixSkillContent.split("**Confirm bugfix fit**")[1]?.split("**Load context**")[0]?.includes("`strict-spec-brainstorm`") === true
      && bugfixSkillContent.includes("`strict-spec-cli review`")
      && !bugfixSkillContent.includes("strict-spec-cli review <change-name>"),
    "strict-spec-bugfix is constrained to known bugs with reproduction, regression coverage, minimal fixes, and brainstorm handoff for unclear issues",
  );
  context.assert(
    roadmapPlanSkillContent.includes("check-workflow-state: strict-spec-cli check-workflow-state")
      && roadmapPlanSkillContent.includes("roadmap-generate-milestone: strict-spec-cli roadmap-generate milestone --<named-args>")
      && roadmapPlanSkillContent.includes("roadmap-generate-planned-change: strict-spec-cli roadmap-generate planned-change")
      && normalizedRoadmapPlanSkillContent.includes("Before any other step, run `strict-spec-cli check-workflow-state`")
      && normalizedRoadmapPlanSkillContent.includes("stop immediately and tell the user to run `/strict-spec-init`")
      && ["`roadmap-generate milestone`", "`roadmap-generate planned-change`", "`<milestone-id>-<planned-change-id>.yaml`",
        "`--fix-names`", "`roadmap-defer`", "`order`"]
        .every((identifier) => normalizedRoadmapPlanSkillContent.includes(identifier))
      && carriesStepLabel(roadmapPlanSkillContent, "Author executable detail")
      && carriesStepLabel(roadmapPlanSkillContent, "Review the roadmap plan before handoff")
      && !roadmapPlanSkillContent.includes("strict-spec-cli init"),
    "strict-roadmap-plan requires existing strict workflow state, CLI-owned planned-change naming, executable detail guidance, and review guidance",
  );
  context.assert(
    roadmapTransitionSkillContent.includes("roadmap-archive: strict-spec-cli roadmap-archive [milestone-id]")
      && /^\| `archive` \| `roadmap-archive` \|/m.test(roadmapTransitionSkillContent)
      && !roadmapTransitionSkillContent.includes("strict-spec-cli init"),
    "strict-roadmap-transition carries the default-all completed milestone archive guidance the deleted strict-roadmap-archive skill asserted",
  );
  context.assert(
    roadmapRecommendSkillContent.includes("roadmap-recommend: strict-spec-cli roadmap-recommend [--milestone <milestone-selector>]")
      && normalizedRoadmapRecommendSkillContent.includes("strict-spec-cli roadmap-recommend --milestone <milestone-selector>")
      && ["Recommend and create in one call", "Stop when nothing was created", "Run the proposal checkpoint, then `ready`",
        "Continue automatically"]
        .every((label) => carriesStepLabel(roadmapRecommendSkillContent, label))
      && ["`ready <change-name>`", "`strict-spec-auto`", "`roadmap-error`", "`refine-milestone`", "`no-candidate`",
        "`--allow-unrefined`"]
        .every((identifier) => normalizedRoadmapRecommendSkillContent.includes(identifier)),
    "strict-roadmap-recommend requires scripted-first recommendation, proposal checkpoint, ready handoff, and populated auto resume guidance",
  );
  context.assert(
    !existsSync(path.join(ROOT, "skills", "strict-roadmap-propose")),
    "strict-roadmap-propose skill package is not part of the repository",
  );
  context.assert(
    roadmapReviewSkillContent.includes("roadmap-status: strict-spec-cli roadmap-status")
      && roadmapReviewSkillContent.includes("roadmap-generate-milestone: strict-spec-cli roadmap-generate milestone --<named-args>")
      && roadmapReviewSkillContent.includes("roadmap-generate-planned-change: strict-spec-cli roadmap-generate planned-change")
      && roadmapReviewSkillContent.includes("roadmap-sync: strict-spec-cli roadmap-sync")
      && ["Respect deliberate deferral", "Assess each milestone", "Apply fixes directly", "Resync and report"]
        .every((label) => carriesStepLabel(roadmapReviewSkillContent, label))
      && ["`roadmap-generate milestone`", "`roadmap-generate planned-change`", "`<milestone-id>-<planned-change-id>.yaml`",
        "`--fix-names`", "`intake_questions`", "`awaiting_refinement`", "`questions.yaml`"]
        .every((identifier) => normalizedRoadmapReviewSkillContent.includes(identifier)),
    "strict-roadmap-review validates all-incomplete milestone, direct-fix, and intake-answer guidance",
  );
  context.assert(
    // The step anchor keeps the AGENTS.md obligation its own step; the identifier and the
    // non-overwrite prohibition are what the requirement states, independent of wording.
    /^\s*\d+\.\s+\*\*Ensure AGENTS\.md exists\*\*/m.test(initSkillContent)
      && normalizedInitSkillContent.includes("`AGENTS.md`")
      && /never overwrite[^.]*`AGENTS\.md`/i.test(normalizedInitSkillContent),
    "strict-spec-init directs the agent to generate AGENTS.md when missing and never overwrite an existing one",
  );
  context.assert(
    cli(["dev-session-plan"], { cwd: ROOT }).status !== 0
      && cli(["debug-session-create", "legacy"], { cwd: ROOT }).status !== 0,
    "retired dev-session and debug-session commands are not compatibility aliases",
  );
  context.assert(
    normalizedWorkflowConfigContent.includes("review_evidence:")
      && normalizedWorkflowConfigContent.includes("command: bun scripts/coverage-gate.ts --threshold 78")
    && normalizedWorkflowConfigContent.includes("complete project-level regression suite"),
  "workflow config documents the coverage-enforcing complete project regression command and review meaning",
);

const noTemplateSymlinkRoot = mkdtempSync(path.join(os.tmpdir(), "strict-skill-no-template-symlink-"));
try {
  const noTemplateSkillDir = path.join(noTemplateSymlinkRoot, "skills", "strict-spec-demo");
  // The demo package routes an operator to /strict-spec-init, as every valid strict skill must, so
  // the bundled set is seeded alongside it; without it the root would be a set in which that
  // routing points at nothing and the assertion below would fail on the seeding rather than on the
  // templates symlink it is about.
  const noTemplateMarketplace = seedBundledSkillPackages(noTemplateSymlinkRoot);
  noTemplateMarketplace.push({ name: "strict-spec-demo", family: "strict-spec" });
  mkdirSync(noTemplateSkillDir, { recursive: true });
  symlinkSync("../../dist/scripts", path.join(noTemplateSkillDir, "scripts"));

  writeFileSync(
    path.join(noTemplateSkillDir, "SKILL.md"),
    [
      "---",
      "name: strict-spec-demo",
      "description: demo",
      "metadata:",
      "  skill_id: strict_spec_demo",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "# strict-spec-demo",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "check-workflow-state: strict-spec-cli check-workflow-state",
      "demo: strict-spec-cli verify demo",
      "```",
      "",
      "## Shared Guidance",
      "",
      "Run `strict-spec-cli check-workflow-state` first: it reports the preferred human language for user-facing text and the YAML authoring protocol to follow before any YAML write.",
      "",
      "## Steps",
      "",
      "Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is missing, stop immediately and tell the user to run `/strict-spec-init`. Do not run `init` from this skill.",
      "",
      "1. **Run the demo command** — inspect strict workflow artifacts under `.strict-spec-driven/`.",
      "",
      "## Rules",
      "",
      "- Use strict workflow artifacts under `.strict-spec-driven/`.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(noTemplateSymlinkRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: noTemplateMarketplace,
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const noTemplateResult = skillValidationModule.validateStrictSkillPackaging(noTemplateSymlinkRoot);
  context.assert(
    noTemplateResult.valid,
    "strict skill package validation permits missing templates symlink",
    JSON.stringify(noTemplateResult.diagnostics),
  );
} finally {
  rmSync(noTemplateSymlinkRoot, { recursive: true, force: true });
}

const staleMarketplaceEntryRoot = mkdtempSync(path.join(os.tmpdir(), "strict-skill-stale-marketplace-entry-"));
try {
  const staleMarketplaceSkillDir = path.join(staleMarketplaceEntryRoot, "skills", "strict-spec-demo");
  mkdirSync(path.join(staleMarketplaceEntryRoot, "dist", "scripts"), { recursive: true });
  mkdirSync(staleMarketplaceSkillDir, { recursive: true });
  symlinkSync("../../dist/scripts", path.join(staleMarketplaceSkillDir, "scripts"));

  writeFileSync(
    path.join(staleMarketplaceSkillDir, "SKILL.md"),
    [
      "---",
      "name: strict-spec-demo",
      "description: demo",
      "metadata:",
      "  skill_id: strict_spec_demo",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "# strict-spec-demo",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "check-workflow-state: strict-spec-cli check-workflow-state",
      "demo: strict-spec-cli verify demo",
      "```",
      "",
      "## Shared Guidance",
      "",
      "Run `strict-spec-cli check-workflow-state` first: it reports the preferred human language for user-facing text and the YAML authoring protocol to follow before any YAML write.",
      "",
      "## Steps",
      "",
      "Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is missing, stop immediately and tell the user to run `/strict-spec-init`. Do not run `init` from this skill.",
      "",
      "1. **Run the demo command** — inspect strict workflow artifacts under `.strict-spec-driven/`.",
      "",
      "## Rules",
      "",
      "- Use strict workflow artifacts under `.strict-spec-driven/`.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(staleMarketplaceEntryRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [
          { name: "strict-spec-demo", family: "strict-spec" },
          { name: "strict-roadmap-propose", family: "strict-roadmap" },
          { name: "spec-driven-propose", family: "spec-driven" },
          { family: "strict-spec" },
          ["strict-spec-list-entry"],
        ],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const staleMarketplaceResult = skillValidationModule.validateStrictSkillPackaging(staleMarketplaceEntryRoot);
  context.assert(
    !staleMarketplaceResult.valid,
    "strict skill package validation fails when marketplace metadata lists a removed skill",
  );
  context.assert(
    staleMarketplaceResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skills.marketplace.skills.mismatch"
        && typeof diagnostic.actual === "string"
        && diagnostic.actual.includes("strict-roadmap-propose"),
    ),
    "stale marketplace entry reports a marketplace/skill-directory mismatch diagnostic naming the removed skill",
  );
  context.assert(
    staleMarketplaceResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skills.marketplace.skills.entry.name.legacy"
        && diagnostic.actual === "spec-driven-propose",
    ),
    "legacy-prefixed marketplace entry reports a strict-name-prefix diagnostic",
  );
  context.assert(
    staleMarketplaceResult.diagnostics.some(
      (diagnostic) => diagnostic.code === "skills.marketplace.skills.entry.name.missing",
    ),
    "marketplace entry without a name reports a missing-name diagnostic",
  );
  context.assert(
    staleMarketplaceResult.diagnostics.some(
      (diagnostic) => diagnostic.code === "skills.marketplace.skills.entry.invalid",
    ),
    "non-object marketplace entry reports an invalid-entry diagnostic",
  );

  const staleMarketplaceCli = cli(["validate-skills"], { cwd: staleMarketplaceEntryRoot });
  context.assert(
    staleMarketplaceCli.status !== 0,
    "validate-skills CLI exits non-zero when marketplace metadata lists a removed skill",
  );
  const staleMarketplaceCliJson = JSON.parse(staleMarketplaceCli.stdout.trim());
  context.assert(
    staleMarketplaceCliJson.valid === false
      && Array.isArray(staleMarketplaceCliJson.diagnostics)
      && staleMarketplaceCliJson.diagnostics.some(
        (diagnostic: { code?: string }) => diagnostic.code === "skills.marketplace.skills.mismatch",
      )
      && staleMarketplaceCliJson.diagnostics.some(
        (diagnostic: { code?: string }) => diagnostic.code === "skills.marketplace.skills.entry.name.legacy",
      )
      && staleMarketplaceCliJson.diagnostics.some(
        (diagnostic: { code?: string }) => diagnostic.code === "skills.marketplace.skills.entry.name.missing",
      )
      && staleMarketplaceCliJson.diagnostics.some(
        (diagnostic: { code?: string }) => diagnostic.code === "skills.marketplace.skills.entry.invalid",
      ),
    "validate-skills CLI surfaces marketplace mismatch and entry diagnostics for stale metadata",
  );
} finally {
  rmSync(staleMarketplaceEntryRoot, { recursive: true, force: true });
}

const invalidSkillsRoot = mkdtempSync(path.join(os.tmpdir(), "strict-skill-validation-invalid-"));
try {
  const invalidSkillsDir = path.join(invalidSkillsRoot, "skills", "strict-spec-demo");
  mkdirSync(invalidSkillsDir, { recursive: true });

  writeFileSync(
    path.join(invalidSkillsDir, "SKILL.md"),
    [
      "---",
      "name: strict-spec-demo",
      "description: demo",
      "metadata:",
      "  skill_id: strict_spec_demo",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "# strict-spec-demo",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "init: strict-spec-cli init",
      "demo: strict-spec-cli verify demo",
      "bogus: strict-spec-cli not-a-registered-command <change-name>",
      "```",
      "",
      "## Notes",
      "",
      "Legacy reference: .spec-driven/changes",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidSkillsRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [{ name: "strict-spec-demo", family: "strict-spec" }],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const invalidResultA = skillValidationModule.validateStrictSkillPackaging(invalidSkillsRoot);
  const invalidResultB = skillValidationModule.validateStrictSkillPackaging(invalidSkillsRoot);
  context.assert(!invalidResultA.valid, "strict skill package validation fails for invalid packaging state");
  context.assert(
    invalidResultA.diagnostics.some((diagnostic) => diagnostic.code === "skill.scripts_symlink.missing"),
    "invalid packaging reports missing scripts symlink diagnostic",
  );
  context.assert(
    invalidResultA.diagnostics.some((diagnostic) => diagnostic.code === "skill.reference.legacy_workflow_dir"),
    "invalid packaging reports stale legacy workflow reference diagnostic",
  );
  context.assert(
    invalidResultA.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.commands_section.command.unregistered"
        && diagnostic.path.endsWith("#commands.bogus")
        && diagnostic.actual === "not-a-registered-command",
    ),
    "a command mapping invoking an unregistered subcommand reports the mapping key and the subcommand",
  );
  context.assert(
    !invalidResultA.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.commands_section.command.unregistered"
        && (diagnostic.path.endsWith("#commands.demo") || diagnostic.path.endsWith("#commands.init")),
    ),
    "command mappings invoking registered subcommands report no unregistered-subcommand diagnostic",
  );
  context.assert(
    invalidResultA.diagnostics.some((diagnostic) => diagnostic.code === "skill.strict_workflow.check_command.missing"),
    "invalid packaging reports missing strict workflow check command mapping",
  );
  context.assert(
    invalidResultA.diagnostics.some((diagnostic) => diagnostic.code === "skill.strict_workflow.init_command.forbidden"),
    "invalid packaging reports forbidden init fallback command usage",
  );
  context.assert(
    JSON.stringify(invalidResultA) === JSON.stringify(invalidResultB),
    "strict skill package diagnostics are deterministic across runs",
  );

  const invalidValidateSkillsCliA = cli(["validate-skills"], { cwd: invalidSkillsRoot });
  const invalidValidateSkillsCliB = cli(["validate-skills"], { cwd: invalidSkillsRoot });
  context.assert(invalidValidateSkillsCliA.status !== 0, "validate-skills CLI exits non-zero for invalid packaging state");
  context.assert(
    invalidValidateSkillsCliA.stdout.trim() === invalidValidateSkillsCliB.stdout.trim(),
    "validate-skills CLI preserves diagnostic ordering across repeated invalid runs",
  );
} finally {
  rmSync(invalidSkillsRoot, { recursive: true, force: true });
}

const malformedSkillsRoot = mkdtempSync(path.join(os.tmpdir(), "strict-skill-validation-malformed-"));
try {
  const malformedSkillDir = path.join(malformedSkillsRoot, "skills", "strict-spec-malformed");
  mkdirSync(path.join(malformedSkillsRoot, "dist", "scripts"), { recursive: true });
  mkdirSync(path.join(malformedSkillsRoot, "dist", "templates"), { recursive: true });
  mkdirSync(malformedSkillDir, { recursive: true });

  symlinkSync("../../dist/scripts", path.join(malformedSkillDir, "scripts"));
  symlinkSync("../../dist/templates", path.join(malformedSkillDir, "templates"));

  writeFileSync(
    path.join(malformedSkillDir, "SKILL.md"),
    [
      "---",
      "name: strict-spec-malformed",
      "\tdescription: malformed frontmatter",
      "metadata:",
      "  skill_id: strict_spec_malformed",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "# strict-spec-malformed",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "demo: strict-spec-cli verify demo",
      "```",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(malformedSkillsRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [{ name: "strict-spec-malformed", family: "strict-spec" }],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const malformedResult = skillValidationModule.validateStrictSkillPackaging(malformedSkillsRoot);
  const malformedDiagnostic = malformedResult.diagnostics.find(
    (diagnostic) => diagnostic.code === "skill.frontmatter.parse_error",
  );
  context.assert(!malformedResult.valid, "validate-skills fails for malformed YAML frontmatter");
  context.assert(Boolean(malformedDiagnostic), "validate-skills surfaces malformed frontmatter parse diagnostics");
  context.assert(
    malformedDiagnostic?.line === 2 && malformedDiagnostic.column === 1,
    "validate-skills malformed YAML diagnostics include line and column",
    `line: ${malformedDiagnostic?.line ?? "missing"} column: ${malformedDiagnostic?.column ?? "missing"}`,
  );
  context.assert(
    malformedDiagnostic?.offendingCharacter?.includes("tab") === true,
    "validate-skills malformed YAML diagnostics identify the offending special character",
    `offending character: ${malformedDiagnostic?.offendingCharacter ?? "missing"}`,
  );
  context.assert(
    Boolean(malformedDiagnostic?.snippet?.includes("description")),
    "validate-skills malformed YAML diagnostics include a YAML snippet",
  );
} finally {
  rmSync(malformedSkillsRoot, { recursive: true, force: true });
}

const invalidCoreSkillRoot = mkdtempSync(path.join(os.tmpdir(), "strict-core-skill-validation-invalid-"));
try {
  const invalidCoreSkillDir = path.join(invalidCoreSkillRoot, "skills", "strict-spec-init");
  mkdirSync(path.join(invalidCoreSkillRoot, "dist", "scripts"), { recursive: true });
  mkdirSync(path.join(invalidCoreSkillRoot, "dist", "templates"), { recursive: true });
  mkdirSync(invalidCoreSkillDir, { recursive: true });

  symlinkSync("../../dist/scripts", path.join(invalidCoreSkillDir, "scripts"));
  symlinkSync("../../dist/templates", path.join(invalidCoreSkillDir, "templates"));

  writeFileSync(
    path.join(invalidCoreSkillDir, "SKILL.md"),
    [
      "---",
      "name: strict-spec-init",
      "description: stub",
      "metadata:",
      "  skill_id: strict_spec_init",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "# strict-spec-init",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "cli: strict-spec-cli <command>",
      "```",
      "",
      "## Prerequisites",
      "",
      "Use strict workflow artifacts under .strict-spec-driven/.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidCoreSkillRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [{ name: "strict-spec-init", family: "strict-spec" }],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const invalidCoreResult = skillValidationModule.validateStrictSkillPackaging(invalidCoreSkillRoot);
  context.assert(!invalidCoreResult.valid, "strict skill package validation fails for placeholder core skill content");
  context.assert(
    invalidCoreResult.diagnostics.some((diagnostic) => diagnostic.code === "skill.core.placeholder_command"),
    "placeholder core skill reports generic command placeholder diagnostic",
  );
  context.assert(
    invalidCoreResult.diagnostics.some((diagnostic) => diagnostic.code === "skill.core.required_heading.missing"),
    "placeholder core skill reports missing workflow heading diagnostic",
  );
} finally {
  rmSync(invalidCoreSkillRoot, { recursive: true, force: true });
}

const interrogationGuidanceRoot = mkdtempSync(path.join(os.tmpdir(), "strict-skill-interrogation-guidance-"));
try {
  const interrogationSkillDir = path.join(interrogationGuidanceRoot, "skills", "strict-spec-brainstorm");
  mkdirSync(path.join(interrogationGuidanceRoot, "dist", "scripts"), { recursive: true });
  mkdirSync(path.join(interrogationGuidanceRoot, "dist", "templates"), { recursive: true });
  mkdirSync(interrogationSkillDir, { recursive: true });
  symlinkSync("../../dist/scripts", path.join(interrogationSkillDir, "scripts"));
  symlinkSync("../../dist/templates", path.join(interrogationSkillDir, "templates"));
  writeFileSync(
    path.join(interrogationGuidanceRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [{ name: "strict-spec-brainstorm", family: "strict-spec" }],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  function writeInterrogationSkill(bodyLines: string[]): void {
    writeFileSync(
      path.join(interrogationSkillDir, "SKILL.md"),
      [
        "---",
        "name: strict-spec-brainstorm",
        "description: stub",
        "metadata:",
        "  skill_id: strict_spec_brainstorm",
        "  author: strict-spec-driven",
        "  type: agent_skill",
        "  version: 1.0.0",
        "---",
        "",
        "# strict-spec-brainstorm",
        "",
        "## This Skill's Commands",
        "",
        "```yaml",
        "propose: strict-spec-cli propose <change-name>",
        "```",
        "",
        ...bodyLines,
      ].join("\n") + "\n",
      "utf8",
    );
  }

  // Judgment-section checks are structural: a governed skill carries the section or delegates the
  // obligation. The diagnostics are filtered to the judgment codes, because a delegation in this
  // single-package root also reports its absent owner through the separate delegation check.
  const judgmentCodes = [
    "skill.requirement_interrogation.heading.missing",
    "skill.change_intake_gate.heading.missing",
    "skill.scene_first_routing.heading.missing",
  ];
  function judgmentDiagnostics(): Array<{ code: string; path: string; expected?: string }> {
    return skillValidationModule
      .validateStrictSkillPackaging(interrogationGuidanceRoot)
      .diagnostics.filter((diagnostic) => judgmentCodes.includes(diagnostic.code));
  }

  writeInterrogationSkill(["## Steps", "", "Do the work."]);
  const missingSections = judgmentDiagnostics();
  for (const code of judgmentCodes) {
    context.assert(
      missingSections.some(
        (diagnostic) => diagnostic.code === code && diagnostic.path.includes("strict-spec-brainstorm"),
      ),
      `validate-skills rejects a governed skill carrying neither the section nor a delegation (${code})`,
      `diagnostics: ${JSON.stringify(missingSections)}`,
    );
  }

  // Any wording under the required headings passes: the check names structure, not phrases.
  writeInterrogationSkill([
    "## Requirement Interrogation",
    "",
    "Ask the requester what is wrong, in whatever words fit the conversation.",
    "",
    "## Change Intake Question Gate",
    "",
    "Answer what the repository can answer; ask about the rest.",
    "",
    "## Scene-First Requirement Routing",
    "",
    "Describe the situation before the requirements.",
  ]);
  context.assert(
    judgmentDiagnostics().length === 0,
    "validate-skills accepts reworded prose under the required judgment section headings",
    `diagnostics: ${JSON.stringify(judgmentDiagnostics())}`,
  );

  writeInterrogationSkill([
    "## Delegated Procedures",
    "",
    "- requirement-interrogation: owned by `strict-spec-propose`",
    "- change-intake-gate: owned by `strict-spec-propose`",
    "- scene-first-routing: owned by `strict-spec-propose`",
  ]);
  context.assert(
    judgmentDiagnostics().length === 0,
    "a declared delegation satisfies each judgment-section obligation without the section inline",
    `diagnostics: ${JSON.stringify(judgmentDiagnostics())}`,
  );
} finally {
  rmSync(interrogationGuidanceRoot, { recursive: true, force: true });
}

// The governed set is derived by scanning content, so the fixture skill is named something the
// check has never heard of: only its task-authoring text can bring it under the requirement.
const taskOrderGuidanceRoot = mkdtempSync(path.join(os.tmpdir(), "strict-skill-task-order-"));
try {
  const taskOrderSkillName = "strict-spec-unlisted-authoring-fixture";
  const taskOrderSkillDir = path.join(taskOrderGuidanceRoot, "skills", taskOrderSkillName);
  mkdirSync(path.join(taskOrderGuidanceRoot, "dist", "scripts"), { recursive: true });
  mkdirSync(path.join(taskOrderGuidanceRoot, "dist", "templates"), { recursive: true });
  mkdirSync(taskOrderSkillDir, { recursive: true });
  symlinkSync("../../dist/scripts", path.join(taskOrderSkillDir, "scripts"));
  symlinkSync("../../dist/templates", path.join(taskOrderSkillDir, "templates"));
  writeFileSync(
    path.join(taskOrderGuidanceRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [{ name: taskOrderSkillName, family: "strict-spec" }],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const taskAuthoringLine = "Populate the list with `strict-spec-cli generate <change-name> tasks --implementation`.";

  const authoringCommandLine = "generate: strict-spec-cli generate <change-name> tasks --<named-args>";
  const readOnlyCommandLine = "verify: strict-spec-cli verify <change-name>";

  function writeTaskOrderSkill(bodyLines: string[], commandLine = authoringCommandLine): void {
    writeFileSync(
      path.join(taskOrderSkillDir, "SKILL.md"),
      [
        "---",
        `name: ${taskOrderSkillName}`,
        "description: stub",
        "metadata:",
        "  skill_id: strict_spec_unlisted_authoring_fixture",
        "  author: strict-spec-driven",
        "  type: agent_skill",
        "  version: 1.0.0",
        "---",
        "",
        `# ${taskOrderSkillName}`,
        "",
        "## This Skill's Commands",
        "",
        "```yaml",
        commandLine,
        "```",
        "",
        ...bodyLines,
      ].join("\n") + "\n",
      "utf8",
    );
  }

  const taskOrderDiagnostics = (): Array<{ code: string; path: string; expected?: string }> =>
    skillValidationModule
      .validateStrictSkillPackaging(taskOrderGuidanceRoot)
      .diagnostics.filter((diagnostic) => diagnostic.code.startsWith("skill.task_order."));

  // Negative case: a scanned task-authoring skill that neither maps generate nor delegates fails.
  writeTaskOrderSkill(["## Steps", "", taskAuthoringLine], readOnlyCommandLine);
  const missingMapping = taskOrderDiagnostics();
  context.assert(
    missingMapping.length > 0
      && missingMapping.every((diagnostic) => diagnostic.code === "skill.task_order.generate_mapping.missing"),
    "validate-skills rejects a scanned task-authoring skill that neither maps generate nor delegates task-list authoring",
    `diagnostics: ${JSON.stringify(missingMapping)}`,
  );
  context.assert(
    missingMapping.every((diagnostic) => diagnostic.path.includes(taskOrderSkillName)),
    "the task-order diagnostic names the offending skill file",
    `diagnostics: ${JSON.stringify(missingMapping)}`,
  );

  // Positive case: the scan governs a skill no list names, and its generate mapping satisfies it.
  writeTaskOrderSkill(["## Steps", "", taskAuthoringLine]);
  context.assert(
    taskOrderDiagnostics().length === 0,
    "validate-skills accepts a scanned task-authoring skill that maps the generate command",
    `diagnostics: ${JSON.stringify(taskOrderDiagnostics())}`,
  );

  // A delegation satisfies it without the mapping.
  writeTaskOrderSkill(
    [
      "## Delegated Procedures",
      "",
      "- task-list-authoring: owned by `strict-spec-propose`",
      "",
      "## Steps",
      "",
      taskAuthoringLine,
    ],
    readOnlyCommandLine,
  );
  context.assert(
    taskOrderDiagnostics().length === 0,
    "a task-list-authoring delegation satisfies a scanned skill without a generate mapping",
    `diagnostics: ${JSON.stringify(taskOrderDiagnostics())}`,
  );

  // Second signal: a skill that prescribes the artifact's section content is governed even when it
  // never names the generator, so rewording away from the command cannot drop it from the set.
  writeTaskOrderSkill(
    [
      "## Steps",
      "",
      "Populate `tasks.yaml` with concrete Implementation, Testing, and Verification entries.",
    ],
    readOnlyCommandLine,
  );
  const sectionProseOnly = taskOrderDiagnostics();
  context.assert(
    sectionProseOnly.length > 0
      && sectionProseOnly.every((diagnostic) => diagnostic.code === "skill.task_order.generate_mapping.missing"),
    "a skill that prescribes task-list section content is governed even without naming the generator",
    `diagnostics: ${JSON.stringify(sectionProseOnly)}`,
  );

  // A skill that never authors task lists stays outside the governed set.
  writeTaskOrderSkill(
    ["## Steps", "", "Read the change and report on it without writing tasks."],
    readOnlyCommandLine,
  );
  context.assert(
    taskOrderDiagnostics().length === 0,
    "a skill that does not direct task-list authoring is not governed by the ordering requirement",
    `diagnostics: ${JSON.stringify(taskOrderDiagnostics())}`,
  );
} finally {
  rmSync(taskOrderGuidanceRoot, { recursive: true, force: true });
}

const invalidGenericCommandSkillRoot = mkdtempSync(path.join(os.tmpdir(), "strict-skill-generic-command-invalid-"));
try {
  const invalidGenericCommandSkillDir = path.join(invalidGenericCommandSkillRoot, "skills", "strict-spec-placeholder-fixture");
  mkdirSync(path.join(invalidGenericCommandSkillRoot, "dist", "scripts"), { recursive: true });
  mkdirSync(path.join(invalidGenericCommandSkillRoot, "dist", "templates"), { recursive: true });
  mkdirSync(invalidGenericCommandSkillDir, { recursive: true });

  symlinkSync("../../dist/scripts", path.join(invalidGenericCommandSkillDir, "scripts"));
  symlinkSync("../../dist/templates", path.join(invalidGenericCommandSkillDir, "templates"));

  writeFileSync(
    path.join(invalidGenericCommandSkillDir, "SKILL.md"),
    [
      "---",
      "name: strict-spec-placeholder-fixture",
      "description: Handle a strict placeholder fixture task.",
      "metadata:",
      "  skill_id: strict_spec_placeholder_fixture",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are helping the user with a strict placeholder fixture task.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "cli: strict-spec-cli <command>",
      "```",
      "",
      "## Prerequisites",
      "",
      "Use strict workflow artifacts under .strict-spec-driven/.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidGenericCommandSkillRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [{ name: "strict-spec-placeholder-fixture", family: "strict-spec" }],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const invalidGenericCommandResult = skillValidationModule.validateStrictSkillPackaging(invalidGenericCommandSkillRoot);
  context.assert(!invalidGenericCommandResult.valid, "strict skill package validation fails for generic command placeholder in any skill");
  context.assert(
    invalidGenericCommandResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.commands_section.command.placeholder"
        && diagnostic.path === "skills/strict-spec-placeholder-fixture/SKILL.md#commands.cli",
    ),
    "generic command placeholder reports explicit subcommand diagnostic for non-core skill",
  );
} finally {
  rmSync(invalidGenericCommandSkillRoot, { recursive: true, force: true });
}

const invalidMachinePathCommandSkillRoot = mkdtempSync(path.join(os.tmpdir(), "strict-skill-machine-path-command-invalid-"));
try {
  const invalidMachinePathCommandSkillDir = path.join(invalidMachinePathCommandSkillRoot, "skills", "strict-spec-machine-path-fixture");
  mkdirSync(path.join(invalidMachinePathCommandSkillRoot, "dist", "scripts"), { recursive: true });
  mkdirSync(invalidMachinePathCommandSkillDir, { recursive: true });

  symlinkSync("../../dist/scripts", path.join(invalidMachinePathCommandSkillDir, "scripts"));

  writeFileSync(
    path.join(invalidMachinePathCommandSkillDir, "SKILL.md"),
    [
      "---",
      "name: strict-spec-machine-path-fixture",
      "description: Handle a strict machine path fixture task.",
      "metadata:",
      "  skill_id: strict_spec_machine_path_fixture",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are helping the user with a strict machine path fixture task.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "check-workflow-state: node {{SKILL_DIR}}/scripts/strict-spec-driven.js check-workflow-state",
      "```",
      "",
      "## Prerequisites",
      "",
      "Use strict workflow artifacts under .strict-spec-driven/.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidMachinePathCommandSkillRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [{ name: "strict-spec-machine-path-fixture", family: "strict-spec" }],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const invalidMachinePathCommandResult = skillValidationModule.validateStrictSkillPackaging(invalidMachinePathCommandSkillRoot);
  context.assert(!invalidMachinePathCommandResult.valid, "strict skill package validation rejects skill-relative CLI command paths");
  context.assert(
    invalidMachinePathCommandResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.commands_section.command.machine_path"
        && diagnostic.path === "skills/strict-spec-machine-path-fixture/SKILL.md#commands.check-workflow-state",
    ),
    "skill-relative CLI command paths report a machine-path diagnostic",
  );
} finally {
  rmSync(invalidMachinePathCommandSkillRoot, { recursive: true, force: true });
}

const invalidRoadmapPlanGuidanceRoot = mkdtempSync(path.join(os.tmpdir(), "strict-roadmap-plan-guidance-invalid-"));
try {
  const invalidRoadmapPlanSkillDir = path.join(invalidRoadmapPlanGuidanceRoot, "skills", "strict-roadmap-plan");
  mkdirSync(path.join(invalidRoadmapPlanGuidanceRoot, "dist", "scripts"), { recursive: true });
  mkdirSync(path.join(invalidRoadmapPlanGuidanceRoot, "dist", "templates"), { recursive: true });
  mkdirSync(invalidRoadmapPlanSkillDir, { recursive: true });

  symlinkSync("../../dist/scripts", path.join(invalidRoadmapPlanSkillDir, "scripts"));
  symlinkSync("../../dist/templates", path.join(invalidRoadmapPlanSkillDir, "templates"));

  writeFileSync(
    path.join(invalidRoadmapPlanSkillDir, "SKILL.md"),
    [
      "---",
      "name: strict-roadmap-plan",
      "description: stub",
      "metadata:",
      "  skill_id: strict_roadmap_plan",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are helping with strict roadmap work under .strict-spec-driven/roadmap/.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "roadmap-status: strict-spec-cli roadmap-status",
      "roadmap-sync: strict-spec-cli roadmap-sync",
      "```",
      "",
      "## Prerequisites",
      "",
      "The `.strict-spec-driven/` directory must exist at the project root. If it is missing, stop immediately and tell the user to run `/strict-spec-init`. Do not run `init` from this skill.",
      "",
      "## Steps",
      "",
      "Before any other step, confirm `.strict-spec-driven/` exists at the project root. If it is missing, stop immediately and tell the user to run `/strict-spec-init`. Do not run `init` from this skill.",
      "",
      "1. Run roadmap-status and update roadmap YAML under .strict-spec-driven/roadmap/.",
      "2. Run roadmap-sync and summarize the result.",
      "",
      "## Rules",
      "",
      "- Keep all roadmap state under .strict-spec-driven/roadmap/.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidRoadmapPlanGuidanceRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [{ name: "strict-roadmap-plan", family: "strict-roadmap" }],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const invalidRoadmapPlanGuidanceResult = skillValidationModule.validateStrictSkillPackaging(invalidRoadmapPlanGuidanceRoot);
  context.assert(!invalidRoadmapPlanGuidanceResult.valid, "strict skill validation fails when roadmap plan omits a required command mapping");
  for (const commandKey of ["roadmap-generate-milestone", "roadmap-generate-planned-change"]) {
    context.assert(
      invalidRoadmapPlanGuidanceResult.diagnostics.some(
        (diagnostic) =>
          diagnostic.code === "skill.roadmap.command.missing"
          && diagnostic.path === `skills/strict-roadmap-plan/SKILL.md#commands.${commandKey}`,
      ),
      `roadmap plan skill validation requires the ${commandKey} command mapping`,
    );
  }
  context.assert(
    !invalidRoadmapPlanGuidanceResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.roadmap.command.missing"
        && (diagnostic.path.endsWith("#commands.roadmap-status") || diagnostic.path.endsWith("#commands.roadmap-sync")),
    ),
    "roadmap plan skill validation accepts the roadmap-status and roadmap-sync mappings it carries",
  );
} finally {
  rmSync(invalidRoadmapPlanGuidanceRoot, { recursive: true, force: true });
}

const invalidRoadmapReviewRoot = mkdtempSync(path.join(os.tmpdir(), "strict-roadmap-review-invalid-"));
try {
  const invalidRoadmapReviewSkillDir = path.join(invalidRoadmapReviewRoot, "skills", "strict-roadmap-review");
  mkdirSync(invalidRoadmapReviewSkillDir, { recursive: true });

  writeFileSync(
    path.join(invalidRoadmapReviewSkillDir, "SKILL.md"),
    [
      "---",
      "name: strict-roadmap-review",
      "description: stub",
      "metadata:",
      "  skill_id: strict_roadmap_review",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are reviewing roadmap work under .strict-spec-driven/roadmap/.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "check-workflow-state: strict-spec-cli check-workflow-state",
      "roadmap-status: strict-spec-cli roadmap-status",
      "```",
      "",
      "## Shared Guidance",
      "",
      "Run `strict-spec-cli check-workflow-state` first: it reports the preferred human language for user-facing text and the YAML authoring protocol to follow before any YAML write.",
      "",
      "## Steps",
      "",
      "Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is missing, stop immediately and tell the user to run `/strict-spec-init`. Do not run `init` from this skill.",
      "",
      "1. Load roadmap context and summarize it.",
      "",
      "## Rules",
      "",
      "- Keep roadmap state under .strict-spec-driven/roadmap/.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidRoadmapReviewRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [{ name: "strict-roadmap-review-broken", family: "strict-roadmap" }],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const invalidRoadmapReviewResultA = skillValidationModule.validateStrictSkillPackaging(invalidRoadmapReviewRoot);
  const invalidRoadmapReviewResultB = skillValidationModule.validateStrictSkillPackaging(invalidRoadmapReviewRoot);
  context.assert(!invalidRoadmapReviewResultA.valid, "strict skill validation fails for broken strict-roadmap-review packaging");
  context.assert(
    JSON.stringify(invalidRoadmapReviewResultA) === JSON.stringify(invalidRoadmapReviewResultB),
    "strict-roadmap-review diagnostics stay deterministic across repeated invalid runs",
  );
  context.assert(
    invalidRoadmapReviewResultA.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skills.marketplace.skills.mismatch"
        && diagnostic.path === "skills/marketplace.json",
    ),
    "strict-roadmap-review invalid packaging reports marketplace metadata mismatch",
  );
  context.assert(
    invalidRoadmapReviewResultA.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.scripts_symlink.missing"
        && diagnostic.path === "skills/strict-roadmap-review/scripts",
    ),
    "strict-roadmap-review invalid packaging reports a path-specific scripts symlink diagnostic",
  );
  context.assert(
    invalidRoadmapReviewResultA.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.roadmap.command.missing"
        && diagnostic.path === "skills/strict-roadmap-review/SKILL.md#commands.roadmap-sync",
    ),
    "strict-roadmap-review invalid packaging requires the roadmap-sync command mapping",
  );
  for (const commandKey of ["roadmap-generate-milestone", "roadmap-generate-planned-change"]) {
    context.assert(
      invalidRoadmapReviewResultA.diagnostics.some(
        (diagnostic) =>
          diagnostic.code === "skill.roadmap.command.missing"
          && diagnostic.path === `skills/strict-roadmap-review/SKILL.md#commands.${commandKey}`,
      ),
      `strict-roadmap-review invalid packaging requires the ${commandKey} command mapping`,
    );
  }

  const invalidRoadmapReviewCliA = cli(["validate-skills"], { cwd: invalidRoadmapReviewRoot });
  const invalidRoadmapReviewCliB = cli(["validate-skills"], { cwd: invalidRoadmapReviewRoot });
  context.assert(invalidRoadmapReviewCliA.status !== 0, "validate-skills CLI exits non-zero for broken strict-roadmap-review packaging");
  context.assert(
    invalidRoadmapReviewCliA.stdout.trim() === invalidRoadmapReviewCliB.stdout.trim(),
    "validate-skills CLI keeps strict-roadmap-review diagnostic ordering deterministic",
  );
} finally {
  rmSync(invalidRoadmapReviewRoot, { recursive: true, force: true });
}

// The merged roadmap state-transition skill replaces eight single-command skills, and only three of
// them ever had validate-skills expectations. This drives the shipped validator over the real
// SKILL.md with one operation's evidence removed at a time, so each of the eight — including
// pause, resume, defer, refine, and reopen, which no expectation reached before — is proven to
// fail rather than assumed to be covered. The positive case runs first: without it, a harness that
// reported diagnostics for an unrelated reason would make every negative assertion pass vacuously.
//
// Reorder is absent because it is no longer a transition operation. Its own package gets the same
// treatment below, so splitting it out did not move the operation into an unchecked gap.
const TRANSITION_SKILL_NAME = "strict-roadmap-transition";
// Each operation's evidence is its owning command as the guidance names it: an identifier the
// operation's guidance must carry, rather than a sentence of it.
const TRANSITION_OPERATION_EVIDENCE: { operation: string; commandKey: string; snippet: string }[] = [
  { operation: "pause", commandKey: "roadmap-pause", snippet: "`roadmap-pause`" },
  { operation: "resume", commandKey: "roadmap-resume", snippet: "`roadmap-resume`" },
  { operation: "defer", commandKey: "roadmap-defer", snippet: "`roadmap-defer`" },
  { operation: "refine", commandKey: "roadmap-refine", snippet: "`roadmap-refine`" },
  { operation: "move", commandKey: "roadmap-move-planned-change", snippet: "`roadmap-move-planned-change`" },
  { operation: "reopen", commandKey: "roadmap-reopen", snippet: "`roadmap-reopen`" },
  { operation: "archive", commandKey: "roadmap-archive", snippet: "`roadmap-archive`" },
  { operation: "sync", commandKey: "roadmap-sync", snippet: "`roadmap-sync`" },
];

const transitionSkillSource = readFileSync(
  path.join(ROOT, "skills", TRANSITION_SKILL_NAME, "SKILL.md"),
  "utf8",
);

function roadmapDiagnosticsForTransitionSkill(skillText: string) {
  const probeRoot = mkdtempSync(path.join(os.tmpdir(), "strict-roadmap-transition-probe-"));
  try {
    const probeSkillDir = path.join(probeRoot, "skills", TRANSITION_SKILL_NAME);
    mkdirSync(probeSkillDir, { recursive: true });
    writeFileSync(path.join(probeSkillDir, "SKILL.md"), skillText, "utf8");
    writeFileSync(
      path.join(probeRoot, "skills", "marketplace.json"),
      JSON.stringify(
        {
          schema: "strict-spec-driven/skill-marketplace/v1",
          namespace: "strict-spec-driven",
          skills: [{ name: TRANSITION_SKILL_NAME, family: "strict-roadmap" }],
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
    return skillValidationModule
      .validateStrictSkillPackaging(probeRoot)
      .diagnostics
      .filter((diagnostic) => diagnostic.code.startsWith("skill.roadmap."));
  } finally {
    rmSync(probeRoot, { recursive: true, force: true });
  }
}

context.assert(
  roadmapDiagnosticsForTransitionSkill(transitionSkillSource).length === 0,
  "the merged roadmap transition skill satisfies its content expectation as authored",
);

for (const { operation, commandKey, snippet } of TRANSITION_OPERATION_EVIDENCE) {
  const withoutCommand = transitionSkillSource
    .split("\n")
    .filter((line) => !line.startsWith(`${commandKey}: `))
    .join("\n");
  context.assert(
    withoutCommand !== transitionSkillSource,
    `the merged roadmap transition skill declares a '${commandKey}' command mapping to remove`,
  );
  const diagnostics = roadmapDiagnosticsForTransitionSkill(withoutCommand);
  context.assert(
    diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.roadmap.command.missing"
        && diagnostic.path === `skills/${TRANSITION_SKILL_NAME}/SKILL.md#commands.${commandKey}`,
    ),
    `dropping the '${operation}' command mapping fails strict skill content validation`,
  );

  // Guidance wording is not pinned: rewording the operation's prose under the same command mapping
  // passes, which is the structural contract rather than a weakened one.
  // The command mapping block is left intact so only the prose changes.
  const commandsBlockEnd = transitionSkillSource.indexOf("```", transitionSkillSource.indexOf("```yaml") + 7);
  const reworded = transitionSkillSource.slice(0, commandsBlockEnd)
    + transitionSkillSource.slice(commandsBlockEnd).split(snippet).join("[reworded guidance]");
  context.assert(
    reworded !== transitionSkillSource,
    `the merged roadmap transition skill carries the '${operation}' guidance to reword`,
  );
  context.assert(
    roadmapDiagnosticsForTransitionSkill(reworded).length === 0,
    `rewording the '${operation}' guidance under an unchanged command mapping passes validation`,
  );
}

// The reorder skill is the operation that left the merged package, so it needs the same proof the
// eight remaining transitions get: the shipped validator driven over the real SKILL.md with one
// piece of evidence removed at a time. Without it, splitting reorder out would move a checked
// operation into a package whose guidance nothing enforces.
const REORDER_SKILL_NAME = "strict-roadmap-reorder";
const REORDER_EVIDENCE: { element: string; commandKey?: string; snippet?: string }[] = [
  { element: "reorder command mapping", commandKey: "roadmap-reorder" },
  { element: "renumber command mapping", commandKey: "roadmap-renumber" },
  { element: "order field source", snippet: "`order`" },
  { element: "placement flags", snippet: "`--before`" },
  { element: "renumber fallback", snippet: "`roadmap-renumber`" },
  { element: "dependency-order stop", snippet: "`depends_on`" },
  { element: "archived-milestone rule", snippet: "frozen history" },
];

const reorderSkillSource = readFileSync(path.join(ROOT, "skills", REORDER_SKILL_NAME, "SKILL.md"), "utf8");

function roadmapDiagnosticsForReorderSkill(skillText: string) {
  const probeRoot = mkdtempSync(path.join(os.tmpdir(), "strict-roadmap-reorder-probe-"));
  try {
    const probeSkillDir = path.join(probeRoot, "skills", REORDER_SKILL_NAME);
    mkdirSync(probeSkillDir, { recursive: true });
    writeFileSync(path.join(probeSkillDir, "SKILL.md"), skillText, "utf8");
    writeFileSync(
      path.join(probeRoot, "skills", "marketplace.json"),
      JSON.stringify(
        {
          schema: "strict-spec-driven/skill-marketplace/v1",
          namespace: "strict-spec-driven",
          skills: [{ name: REORDER_SKILL_NAME, family: "strict-roadmap" }],
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
    return skillValidationModule
      .validateStrictSkillPackaging(probeRoot)
      .diagnostics
      .filter((diagnostic) => diagnostic.code.startsWith("skill.roadmap."));
  } finally {
    rmSync(probeRoot, { recursive: true, force: true });
  }
}

context.assert(
  roadmapDiagnosticsForReorderSkill(reorderSkillSource).length === 0,
  "the standalone roadmap reorder skill satisfies its content expectation as authored",
  roadmapDiagnosticsForReorderSkill(reorderSkillSource).map((diagnostic) => diagnostic.code).join(", "),
);

for (const { element, commandKey, snippet } of REORDER_EVIDENCE) {
  const stripped = commandKey
    ? reorderSkillSource.split("\n").filter((line) => !line.startsWith(`${commandKey}: `)).join("\n")
    : reorderSkillSource.split(snippet as string).join("[removed]");
  context.assert(
    stripped !== reorderSkillSource,
    `the roadmap reorder skill carries the ${element} evidence to remove`,
  );
  const diagnostics = roadmapDiagnosticsForReorderSkill(stripped);
  if (commandKey) {
    context.assert(
      diagnostics.some((diagnostic) =>
        diagnostic.code === "skill.roadmap.command.missing"
        && diagnostic.path === `skills/${REORDER_SKILL_NAME}/SKILL.md#commands.${commandKey}`),
      `dropping the ${element} fails strict skill content validation`,
      diagnostics.map((diagnostic) => `${diagnostic.code}:${diagnostic.expected ?? ""}`).join(", "),
    );
  } else {
    // Guidance prose is reviewed, not pinned: removing a sentence under unchanged mappings passes.
    context.assert(
      diagnostics.length === 0,
      `removing the ${element} wording alone reports no structural diagnostic`,
      diagnostics.map((diagnostic) => `${diagnostic.code}:${diagnostic.expected ?? ""}`).join(", "),
    );
  }
}

// One operation, one entry point. Splitting reorder out is only a reduction in selection cost while
// no other package also declares the command; two packages naming it would restore the choice the
// split removed, and validate-skills has nothing to say about that on its own.
const packagesDeclaringReorderCommand = strictSkillNames.filter((skillName) =>
  readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8")
    .split("\n")
    .some((line) => line.startsWith("roadmap-reorder: ")),
);
context.assert(
  JSON.stringify(packagesDeclaringReorderCommand) === JSON.stringify([REORDER_SKILL_NAME]),
  "exactly one bundled package declares the roadmap-reorder command mapping",
  packagesDeclaringReorderCommand.join(", "),
);

// Both roadmap-backed skills create the change through roadmap-recommend, so validation requires each
// to map that command; the single-call wording itself is guidance reviewed in the skill text.
const singleCallRoot = mkdtempSync(path.join(os.tmpdir(), "strict-spec-single-recommend-call-"));
try {
  const withoutRecommendMapping = (skillName: string): string =>
    readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8")
      .split("\n")
      .filter((line) => !line.startsWith("roadmap-recommend: "))
      .join("\n");
  for (const skillName of ["strict-roadmap-recommend", "strict-spec-propose"]) {
    const skillDir = path.join(singleCallRoot, "skills", skillName);
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(path.join(skillDir, "SKILL.md"), withoutRecommendMapping(skillName), "utf8");
  }
  writeFileSync(
    path.join(singleCallRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: [
          { name: "strict-roadmap-recommend", family: "strict-roadmap" },
          { name: "strict-spec-propose", family: "strict-spec" },
        ],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const singleCallResult = skillValidationModule.validateStrictSkillPackaging(singleCallRoot);
  const describe = singleCallResult.diagnostics.map((diagnostic) => `${diagnostic.code}:${diagnostic.path}`).join(", ");
  for (const [code, skillPath] of [
    ["skill.roadmap.command.missing", "skills/strict-roadmap-recommend/SKILL.md#commands.roadmap-recommend"],
    ["skill.core.command.missing", "skills/strict-spec-propose/SKILL.md#commands.roadmap-recommend"],
  ] as const) {
    context.assert(
      singleCallResult.diagnostics.some((diagnostic) => diagnostic.code === code && diagnostic.path === skillPath),
      `validate-skills reports ${code} when ${skillPath.split("/")[1]} drops its roadmap-recommend mapping`,
      describe,
    );
  }
  const singleCallCli = cli(["validate-skills"], { cwd: singleCallRoot });
  context.assert(
    singleCallCli.status !== 0
      && singleCallCli.stdout.includes("skills/strict-roadmap-recommend/SKILL.md")
      && singleCallCli.stdout.includes("skills/strict-spec-propose/SKILL.md"),
    "validate-skills CLI exits non-zero naming both skills when either drops its roadmap-recommend mapping",
    singleCallCli.stdout.trim(),
  );
} finally {
  rmSync(singleCallRoot, { recursive: true, force: true });
}


const invalidSemanticSkillRoot = mkdtempSync(path.join(os.tmpdir(), "strict-core-skill-semantics-invalid-"));
try {
  const semanticSkillNames = ["strict-spec-propose", "strict-roadmap-recommend", "strict-spec-archive", "strict-spec-review", "strict-spec-auto", "strict-spec-bugfix", "strict-spec-tech"];
  mkdirSync(path.join(invalidSemanticSkillRoot, "dist", "scripts"), { recursive: true });
  mkdirSync(path.join(invalidSemanticSkillRoot, "dist", "templates"), { recursive: true });

  for (const skillName of semanticSkillNames) {
    const skillDir = path.join(invalidSemanticSkillRoot, "skills", skillName);
    mkdirSync(skillDir, { recursive: true });
    symlinkSync("../../dist/scripts", path.join(skillDir, "scripts"));
    symlinkSync("../../dist/templates", path.join(skillDir, "templates"));
  }

  writeFileSync(
    path.join(invalidSemanticSkillRoot, "skills", "strict-spec-propose", "SKILL.md"),
    [
      "---",
      "name: strict-spec-propose",
      "description: Propose a new strict change. Scaffolds proposal.yaml, design.yaml, tasks.yaml, questions.yaml, and strict YAML delta specs under .strict-spec-driven/changes/<name>/.",
      "metadata:",
      "  skill_id: strict_spec_propose",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are helping the user create a strict YAML change proposal under .strict-spec-driven/.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "propose: strict-spec-cli propose <change-name>",
      "verify: strict-spec-cli verify <change-name>",
      "```",
      "",
      "## Prerequisites",
      "",
      "Use strict workflow artifacts under .strict-spec-driven/.",
      "",
      "## Steps",
      "",
      "1. Draft the proposal.",
      "",
      "## Rules",
      "",
      "- Keep the proposal aligned with the strict CLI.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidSemanticSkillRoot, "skills", "strict-roadmap-recommend", "SKILL.md"),
    [
      "---",
      "name: strict-roadmap-recommend",
      "description: Propose a strict change from roadmap work.",
      "metadata:",
      "  skill_id: strict_roadmap_recommend",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are helping the user create a strict YAML change proposal under .strict-spec-driven/roadmap/.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "propose: strict-spec-cli propose <change-name>",
      "generate: strict-spec-cli generate <change-name> <proposal|design|questions|tasks|delta-spec|delta-tech> --<named-args>",
      "ready: strict-spec-cli ready <change-name>",
      "verify: strict-spec-cli verify <change-name>",
      "```",
      "",
      "## Prerequisites",
      "",
      "Use strict workflow artifacts under .strict-spec-driven/.",
      "",
      "## Steps",
      "",
      "1. Read roadmap context and choose a planned change manually.",
      "",
      "## Rules",
      "",
      "- Keep the proposal aligned with the strict CLI.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidSemanticSkillRoot, "skills", "strict-spec-archive", "SKILL.md"),
    [
      "---",
      "name: strict-spec-archive",
      "description: Archive a completed strict YAML change.",
      "metadata:",
      "  skill_id: strict_spec_archive",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are helping the user archive a strict YAML change under .strict-spec-driven/.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "modify: strict-spec-cli modify [change-name|archive-dir]",
      "verify: strict-spec-cli verify <change-name>",
      "archive: strict-spec-cli archive <change-name>",
      "```",
      "",
      "## Prerequisites",
      "",
      "Use strict workflow artifacts under .strict-spec-driven/.",
      "",
      "## Steps",
      "",
      "1. Confirm the result.",
      "   - any change to roadmap state caused by archive",
      "",
      "## Rules",
      "",
      "- Use the strict archive command.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidSemanticSkillRoot, "skills", "strict-spec-review", "SKILL.md"),
    [
      "---",
      "name: strict-spec-review",
      "description: Review the code quality of a completed strict YAML change.",
      "metadata:",
      "  skill_id: strict_spec_review",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are reviewing the code quality of a completed strict YAML change.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "modify: strict-spec-cli modify [change-name|archive-dir]",
      "verify: strict-spec-cli verify <change-name>",
      "```",
      "",
      "## Prerequisites",
      "",
      "The `.strict-spec-driven/` directory must exist at the project root.",
      "",
      "## Steps",
      "",
      "Before any other step, confirm `.strict-spec-driven/` exists. If it is missing, stop immediately and tell the user to run `/strict-spec-init`. Do not run `init` from this skill.",
      "1. Read every changed file and require direct code review evidence.",
      "2. Do not call or rely on a `strict-spec-cli review` command.",
      "",
      "## Rules",
      "",
      "- Require direct code review evidence.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidSemanticSkillRoot, "skills", "strict-spec-bugfix", "SKILL.md"),
    [
      "---",
      "name: strict-spec-bugfix",
      "description: Fix a known bug through a narrow strict YAML change.",
      "metadata:",
      "  skill_id: strict_spec_bugfix",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are fixing a known bug through a narrow strict YAML change under `.strict-spec-driven/`.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "propose: strict-spec-cli propose <change-name>",
      "verify: strict-spec-cli verify <change-name>",
      "archive: strict-spec-cli archive <change-name>",
      "```",
      "",
      "## Prerequisites",
      "",
      "The `.strict-spec-driven/` directory must exist at the project root.",
      "",
      "## Steps",
      "",
      "1. Reproduce before fixing the known bug and keep the minimal fix scoped to a failing regression.",
      "2. Run the configured complete project regression command, then declare the lesson outcome and archive.",
      "",
      "## Rules",
      "",
      "- Archive only after direct review and regression evidence pass.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidSemanticSkillRoot, "skills", "strict-spec-auto", "SKILL.md"),
    [
      "---",
      "name: strict-spec-auto",
      "description: Run the strict workflow end to end without extra confirmation unless open questions or empty-spec-impact decisions block progress.",
      "metadata:",
      "  skill_id: strict_spec_auto",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are running the strict workflow end to end for a single strict YAML change.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "propose: strict-spec-cli propose <change-name>",
      "apply: strict-spec-cli apply <change-name>",
      "verify: strict-spec-cli verify <change-name>",
      "review: strict-spec-cli review <change-name>",
      "archive: strict-spec-cli archive <change-name>",
      "```",
      "",
      "## Prerequisites",
      "",
      "Use strict workflow artifacts under .strict-spec-driven/.",
      "",
      "## Steps",
      "",
      "1. Run the workflow.",
      "2. If the change verifies and reviews cleanly, and any empty-spec-impact decision has been explicitly confirmed, archive it.",
      "",
      "## Rules",
      "",
      "- The workflow is automatic except when open questions or empty-spec-impact decisions block progress.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidSemanticSkillRoot, "skills", "strict-spec-tech", "SKILL.md"),
    [
      "---",
      "name: strict-spec-tech",
      "description: Synchronize technical standards.",
      "metadata:",
      "  skill_id: strict_spec_tech",
      "  author: strict-spec-driven",
      "  type: agent_skill",
      "  version: 1.0.0",
      "---",
      "",
      "You are synchronizing technical standards under .strict-spec-driven/.",
      "",
      "## This Skill's Commands",
      "",
      "```yaml",
      "check-workflow-state: strict-spec-cli check-workflow-state",
      "tech-status: strict-spec-cli tech-status",
      "```",
      "",
      "## Prerequisites",
      "",
      "Run the strict workflow state check.",
      "",
      "## Steps",
      "",
      "1. Scan the whole repository and edit live standards directly.",
      "",
      "## Rules",
      "",
      "- Ask before changing a MUST rule.",
    ].join("\n") + "\n",
    "utf8",
  );

  writeFileSync(
    path.join(invalidSemanticSkillRoot, "skills", "marketplace.json"),
    JSON.stringify(
      {
        schema: "strict-spec-driven/skill-marketplace/v1",
        namespace: "strict-spec-driven",
        skills: semanticSkillNames.map((name) => ({
          name,
          family: name.startsWith("strict-tech-")
            ? "strict-tech"
            : name.startsWith("strict-roadmap-") ? "strict-roadmap" : "strict-spec",
        })),
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const invalidSemanticResult = skillValidationModule.validateStrictSkillPackaging(invalidSemanticSkillRoot);
  context.assert(!invalidSemanticResult.valid, "strict skill package validation fails for misleading core skill claims");
  context.assert(
    invalidSemanticResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.roadmap.command.missing"
        && diagnostic.path === "skills/strict-roadmap-recommend/SKILL.md#commands.roadmap-recommend",
    ),
    "roadmap-backed recommendation guidance requires the roadmap-recommend command mapping",
  );
  context.assert(
    invalidSemanticResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.commands_section.command.unregistered"
        && diagnostic.path === "skills/strict-spec-auto/SKILL.md#commands.review"
        && diagnostic.actual === "review",
    ),
    "an auto skill mapping the removed review subcommand reports an unregistered-subcommand diagnostic",
  );
  context.assert(
    invalidSemanticResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.core.command.missing"
        && diagnostic.path === "skills/strict-spec-auto/SKILL.md#commands.scene-status",
    ),
    "an auto skill missing its scene-status mapping reports a missing command diagnostic",
  );
  context.assert(
    invalidSemanticResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.core.command.missing"
        && diagnostic.path === "skills/strict-spec-tech/SKILL.md#commands.generate",
    ),
    "a tech skill missing its generate mapping reports a missing command diagnostic",
  );
  for (const code of [
    "skill.requirement_interrogation.heading.missing",
    "skill.change_intake_gate.heading.missing",
    "skill.review_independence.heading.missing",
  ]) {
    context.assert(
      invalidSemanticResult.diagnostics.some(
        (diagnostic) => diagnostic.code === code && diagnostic.path === "skills/strict-spec-auto/SKILL.md",
      ),
      `an auto skill carrying neither the section nor a delegation reports ${code}`,
    );
  }
  context.assert(
    invalidSemanticResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.strict_workflow.check_command.missing"
        && diagnostic.path === "skills/strict-spec-auto/SKILL.md#commands.check-workflow-state",
    ),
    "a non-init skill without the check-workflow-state mapping reports a missing check command diagnostic",
  );
} finally {
  rmSync(invalidSemanticSkillRoot, { recursive: true, force: true });
}

// A ship skill whose command block is the generic placeholder and lacks its ship mapping, and a
// non-init skill whose check-workflow-state key maps another command: both MUST fail structurally.
const shipAndPrecheckRoot = mkdtempSync(path.join(os.tmpdir(), "strict-ship-precheck-invalid-"));
try {
  mkdirSync(path.join(shipAndPrecheckRoot, "dist", "scripts"), { recursive: true });
  const fixtureSkill = (name: string, commandLines: string[]): void => {
    const skillDir = path.join(shipAndPrecheckRoot, "skills", name);
    mkdirSync(skillDir, { recursive: true });
    symlinkSync("../../dist/scripts", path.join(skillDir, "scripts"));
    writeFileSync(
      path.join(skillDir, "SKILL.md"),
      [
        "---",
        `name: ${name}`,
        "description: Fixture skill.",
        "metadata:",
        `  skill_id: ${name.replace(/-/g, "_")}`,
        "  author: strict-spec-driven",
        "  type: agent_skill",
        "  version: 1.0.0",
        "---",
        "",
        "## This Skill's Commands",
        "",
        "```yaml",
        ...commandLines,
        "```",
        "",
        "## Shared Guidance",
        "",
        "Run `strict-spec-cli check-workflow-state` first: it reports the preferred human language for user-facing text and the YAML authoring protocol to follow before any YAML write.",
        "",
        "## Steps",
        "",
        "1. Work.",
        "",
        "## Rules",
        "",
        "- Work.",
      ].join("\n") + "\n",
      "utf8",
    );
  };
  fixtureSkill("strict-spec-archive", [
    "check-workflow-state: strict-spec-cli check-workflow-state",
    "command: strict-spec-cli <command>",
  ]);
  fixtureSkill("strict-spec-review", [
    "check-workflow-state: strict-spec-cli verify <change-name>",
    "modify: strict-spec-cli modify [change-name|archive-dir]",
    "scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]",
    "verify: strict-spec-cli verify <change-name>",
  ]);
  const shipAndPrecheckResult = skillValidationModule.validateStrictSkillPackaging(shipAndPrecheckRoot);
  context.assert(!shipAndPrecheckResult.valid, "validation fails for an archive skill with a placeholder in place of its ship mapping and a mis-mapped precheck");
  context.assert(
    shipAndPrecheckResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.core.command.missing"
        && diagnostic.path === "skills/strict-spec-archive/SKILL.md#commands.ship",
    ),
    "an archive skill without its ship mapping reports a missing command diagnostic",
  );
  context.assert(
    shipAndPrecheckResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.core.placeholder_command"
        && diagnostic.path === "skills/strict-spec-archive/SKILL.md",
    ),
    "an archive skill keeping the generic placeholder command block reports a placeholder diagnostic",
  );
  context.assert(
    shipAndPrecheckResult.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "skill.strict_workflow.check_command.invalid"
        && diagnostic.path === "skills/strict-spec-review/SKILL.md#commands.check-workflow-state"
        && diagnostic.expected === "strict-spec-cli check-workflow-state",
    ),
    "a non-init skill mapping check-workflow-state to another command reports an invalid check command diagnostic",
  );
} finally {
  rmSync(shipAndPrecheckRoot, { recursive: true, force: true });
}

context.section("[2c] CLI-only YAML authoring protocol in mutation-capable skills");

// The migrated set is derived from the same inventory the protocol command reads, so the checked
// set and the protocol an agent is taught cannot drift apart. cli_owners mixes writers with
// inspectors, so read-only lookups are excluded before a skill is called mutation-capable.
const INVENTORY_INSPECTOR_COMMANDS = new Set(["lesson-list", "lesson-show", "lesson-status"]);
// The set is empty. Its one member existed for the migrate skill, which the inventory registered
// only against legacy-migration-input — the family it reads rather than writes — and that skill is
// no longer packaged. It stays declared so a future exception is added deliberately.
const PROTOCOL_SKILL_EXCEPTIONS = new Set<string>();

const inventoryFamilies = (inventoryArtifact.artifact_families ?? {}) as Record<
  string,
  { operations?: Record<string, string>; cli_owners?: string[] }
>;
const mutatingOwnerCommands = new Set<string>();
for (const family of Object.values(inventoryFamilies)) {
  const operations = family.operations ?? {};
  const hasCliOwnedOperation = ["create", "update", "named_remove", "delete"].some(
    (operation) => operations[operation] === "cli-owned",
  );
  if (!hasCliOwnedOperation) continue;
  for (const owner of family.cli_owners ?? []) {
    if (!INVENTORY_INSPECTOR_COMMANDS.has(owner)) mutatingOwnerCommands.add(owner);
  }
}
context.assert(
  mutatingOwnerCommands.size > 0,
  "the mutation inventory yields at least one CLI-owned mutation command",
);

const protocolModule = await loadDistModule<YamlAuthoringProtocolModule>("yaml-authoring-protocol.js");
const protocolStepTitles = protocolModule.YAML_AUTHORING_PROTOCOL_STEPS.map((step) => step.title);
const protocolBoundary = protocolModule.YAML_AUTHORING_PROTOCOL_BOUNDARY;
const PROTOCOL_HEADING = "## Shared Guidance";
const RETIRED_GUIDANCE_HEADINGS = ["## Preferred Human Language", "## CLI-Only YAML Authoring Protocol"];

// The shared-guidance section names artifact kinds and commands, so classifying from the whole file
// would be circular: deleting the section could drop a skill's only command mention and silently
// reclassify it as read-only, passing the "carries no section" branch instead of failing the
// missing one. Membership is therefore decided from the skill body with the section removed.
function bodyWithoutProtocolSection(skillText: string): string {
  const start = skillText.indexOf(PROTOCOL_HEADING);
  if (start === -1) return skillText;
  const next = skillText.indexOf("\n## ", start + PROTOCOL_HEADING.length);
  // slice(0, start) already ends with the blank line before the heading, so skip the matched "\n".
  return skillText.slice(0, start) + (next === -1 ? "" : skillText.slice(next + 1));
}

const expectedProtocolSkills: string[] = [];
const expectedReadOnlySkills: string[] = [];
/** Whether a skill body names a CLI command that owns a repository-owned YAML mutation. */
const bodyDirectsMutation = (skillBody: string): boolean =>
  [...mutatingOwnerCommands].some((command) =>
    new RegExp(`strict-spec-cli\\s+${command}(?![a-z0-9-])`).test(skillBody),
  );
for (const skillName of strictSkillNames) {
  const skillText = readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8");
  const directsMutation =
    PROTOCOL_SKILL_EXCEPTIONS.has(skillName) || bodyDirectsMutation(bodyWithoutProtocolSection(skillText));
  (directsMutation ? expectedProtocolSkills : expectedReadOnlySkills).push(skillName);
}
context.assert(
  bodyWithoutProtocolSection(`intro\n\n${PROTOCOL_HEADING}\n\nstrict-spec-cli spec-edit\n\n## Next\n\ntail`)
    === "intro\n\n## Next\n\ntail",
  "the membership scan removes the shared-guidance section before looking for owning commands",
);
// The bundled set no longer holds a read-only skill since strict-spec-ship folded into archive, so
// the derivation's read-only branch is proved against a synthetic body that maps only inspection
// commands, rather than by requiring the real set to keep one.
context.assert(
  expectedProtocolSkills.length > 0
    && bodyDirectsMutation("```yaml\nspec-edit: strict-spec-cli spec-edit <spec-id>\n```")
    && !bodyDirectsMutation("```yaml\nship: strict-spec-cli ship <change-name>\nlist: strict-spec-cli list\n```"),
  "the derivation separates mutation-capable skills from read-only skills",
);

// The shared-guidance section a skill carries, so the pointer requirement is checked against the region
// the rule governs rather than against incidental wording elsewhere in the file.
function protocolSectionOf(skillText: string): string | undefined {
  const start = skillText.indexOf(PROTOCOL_HEADING);
  if (start === -1) return undefined;
  const next = skillText.indexOf("\n## ", start + PROTOCOL_HEADING.length);
  return next === -1 ? skillText.slice(start) : skillText.slice(start, next);
}

const inventoryArtifactKinds = Object.keys(inventoryFamilies);
const inventoryValidationCommands = new Map<string, string>();
for (const [kind, family] of Object.entries(
  inventoryFamilies as Record<string, { validation_command?: string }>,
)) {
  if (family.validation_command) inventoryValidationCommands.set(kind, family.validation_command);
}
context.assert(
  inventoryArtifactKinds.length > 0 && inventoryValidationCommands.size > 0,
  "the inventory yields artifact kinds and their validation commands for the pointer assertions",
);

for (const skillName of expectedProtocolSkills) {
  const skillText = readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8");
  const section = protocolSectionOf(skillText);
  context.assert(
    section !== undefined && RETIRED_GUIDANCE_HEADINGS.every((heading) => !skillText.includes(heading)),
    `[req:cli-foundation#cli-mutation-capable-skills-carry-authoring-protocol] ${skillName} presents the shared-guidance section and no retired authoring or language section`,
  );
  if (section === undefined) continue;
  const normalized = section.replace(/\s+/g, " ");

  context.assert(
    normalized.includes("strict-spec-cli check-workflow-state")
      && normalized.includes("strict-spec-cli yaml-authoring-protocol <artifact-kind>"),
    `[req:cli-foundation#cli-mutation-capable-skills-carry-authoring-protocol] ${skillName} names check-workflow-state and the live yaml-authoring-protocol lookup in its shared guidance`,
  );
  // The kinds are read from the inventory rather than from the skill, so a skill naming an
  // artifact kind nobody registers does not satisfy the requirement.
  const namedKinds = inventoryArtifactKinds.filter((kind) => normalized.includes(`\`${kind}\``));
  context.assert(
    namedKinds.length > 0,
    `${skillName} names at least one registered artifact kind it writes (named: ${namedKinds.join(", ") || "none"})`,
  );
  // The negative half of the requirement. The pointer replaces the restatement rather than
  // sitting beside it, so a section that still lists a step title is a partial migration.
  const restatedStepTitle = protocolStepTitles.find((title) =>
    normalized.includes(title.replace(/\s+/g, " ")),
  );
  context.assert(
    restatedStepTitle === undefined,
    `${skillName} restates no protocol step title (found: ${restatedStepTitle ?? "none"})`,
  );
}

// A sweep over every bundled skill, not only the mutation-capable ones, because a step title that
// survived outside a protocol section would leave a stale copy the pointer was meant to retire.
// The full survivor list is reported rather than the first hit, so a partial migration is visible.
const stepTitleSurvivors: string[] = [];
for (const skillName of strictSkillNames) {
  const normalized = readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8")
    .replace(/\s+/g, " ");
  for (const title of protocolStepTitles) {
    if (normalized.includes(title.replace(/\s+/g, " "))) stepTitleSurvivors.push(`${skillName}: ${title}`);
  }
}
context.assert(
  stepTitleSurvivors.length === 0,
  `no bundled skill restates a protocol step title (${stepTitleSurvivors.length} found: ${stepTitleSurvivors.join(" | ") || "none"})`,
);
// The sweep is only evidence if it can fire, and the titles are ordinary English phrases that a
// substring search could miss after a rewording, so a synthetic positive is run through it.
context.assert(
  protocolStepTitles.some((title) =>
    `intro ${title.replace(/\s+/g, " ")} tail`.includes(title.replace(/\s+/g, " ")),
  ),
  "the step-title sweep matches a section that does restate a step title",
);

// Each pointer diagnostic is proved to fire against a realistic mutation of a real skill, because
// a green run over compliant text is not evidence that the check works. The subject is a skill
// whose mutation-capable classification comes from its command mapping, so removing the section
// entirely still leaves the check in scope rather than exempting the package.
const skillContentModule = await loadDistModule<SkillContentModule>("skills/content.js");
const pointerSubjectName = "strict-spec-specs";
const pointerSubject = readFileSync(path.join(ROOT, "skills", pointerSubjectName, "SKILL.md"), "utf8");
function pointerDiagnosticCodes(text: string): string[] {
  const diagnostics: Array<{ code: string }> = [];
  skillContentModule.validateCommandSection(
    pointerSubjectName,
    text,
    `skills/${pointerSubjectName}/SKILL.md`,
    diagnostics,
  );
  return diagnostics
    .map((diagnostic) => diagnostic.code)
    .filter((code) => code.startsWith("skill.authoring_protocol.") || code.startsWith("skill.shared_guidance."));
}
const pointerNegativeCases: Array<{ label: string; code: string; text: string }> = [
  {
    label: "a skill with no shared-guidance section",
    code: "skill.shared_guidance.section.missing",
    text: pointerSubject.replace(/## Shared Guidance[\s\S]*?(?=\n## )/, ""),
  },
  {
    label: "a skill whose shared guidance names no check-workflow-state",
    code: "skill.shared_guidance.element.missing",
    text: pointerSubject.replace(/`strict-spec-cli\s+check-workflow-state`\s+first/, "the shared notes first"),
  },
  {
    label: "a skill whose shared guidance names no pointer command",
    code: "skill.authoring_protocol.pointer.missing",
    text: pointerSubject.replace(/`strict-spec-cli\s+yaml-authoring-protocol\s+<artifact-kind>`/, "the protocol documentation"),
  },
  {
    label: "a skill that restores the retired authoring protocol section",
    code: "skill.shared_guidance.retired_section",
    text: pointerSubject.replace("## Steps", "## CLI-Only YAML Authoring Protocol\n\nRun the protocol command.\n\n## Steps"),
  },
  {
    label: "a skill that names no registered artifact kind",
    code: "skill.authoring_protocol.artifact_kind.missing",
    text: pointerSubject.replace(/`spec-state`/g, "the artifact"),
  },
  {
    label: "a skill that restates a protocol step title",
    code: "skill.authoring_protocol.step.restated",
    text: pointerSubject.replace(
      "## Shared Guidance\n",
      `## Shared Guidance\n\n1. **${protocolStepTitles[0]}**\n`,
    ),
  },
];
context.assert(
  pointerDiagnosticCodes(pointerSubject).length === 0,
  `${pointerSubjectName} reports no authoring-pointer diagnostic in repository state`,
);
for (const negativeCase of pointerNegativeCases) {
  const codes = pointerDiagnosticCodes(negativeCase.text);
  context.assert(
    codes.includes(negativeCase.code),
    `[req:cli-foundation#cli-mutation-capable-skills-carry-authoring-protocol] validate-skills reports ${negativeCase.code} for ${negativeCase.label} (got: ${codes.join(", ") || "none"})`,
  );
  context.assert(
    negativeCase.text !== pointerSubject,
    `the ${negativeCase.label} fixture actually differs from the compliant skill`,
  );
}

// The bundled set holds no read-only skill, so the exemption is driven through a synthetic package
// that maps only inspection commands and whose shared guidance names no kind and no pointer.
{
  const readOnlyName = "strict-spec-fixture-read-only";
  const readOnlyText = [
    "---",
    `name: ${readOnlyName}`,
    "description: Inspect strict workflow state.",
    "---",
    "",
    "## This Skill's Commands",
    "",
    "```yaml",
    "check-workflow-state: strict-spec-cli check-workflow-state",
    "list: strict-spec-cli list",
    "```",
    "",
    "## Shared Guidance",
    "",
    "Run `strict-spec-cli check-workflow-state` first for the preferred human language of user-facing text.",
    "",
    "## Steps",
    "",
    "1. Inspect the change list.",
    "",
  ].join("\n");
  const readOnlyDiagnostics: Array<{ code: string }> = [];
  skillContentModule.validateCommandSection(readOnlyName, readOnlyText, `skills/${readOnlyName}/SKILL.md`, readOnlyDiagnostics);
  const readOnlyCodes = readOnlyDiagnostics.map((diagnostic) => diagnostic.code)
    .filter((code) => code.startsWith("skill.authoring_protocol.") || code.startsWith("skill.shared_guidance."));
  context.assert(
    !bodyDirectsMutation(readOnlyText) && readOnlyCodes.length === 0,
    "[req:cli-foundation#cli-mutation-capable-skills-carry-authoring-protocol] an inspection-only skill is not required to name the pointer command or artifact kinds in its shared guidance",
    readOnlyCodes.join(", "),
  );
}

for (const skillName of expectedReadOnlySkills) {
  const readOnlyText = readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8");
  context.assert(
    RETIRED_GUIDANCE_HEADINGS.every((heading) => !readOnlyText.includes(heading)),
    `${skillName} directs no YAML mutation and carries no retired authoring protocol section`,
  );
}

// A skill may forbid these constructs; none may instruct one. The distinction is the direction of
// the sentence, so the check targets imperative writes to a YAML path rather than the bare words.
const FORBIDDEN_WRITE_INSTRUCTIONS: Array<{ label: string; pattern: RegExp }> = [
  { label: "apply_patch on YAML", pattern: /apply_patch[^.\n]{0,80}\.ya?ml/gi },
  { label: "heredoc into YAML", pattern: /<<\s*'?EOF'?[^\n]{0,80}\.ya?ml/gi },
  { label: "shell redirect into YAML", pattern: /(?:cat|echo|printf)\s[^\n|]{0,80}>\s*[^\s|]*\.ya?ml/gi },
  { label: "fallback to direct editing", pattern: /(?:fall\s?back|otherwise|instead)[^.\n]{0,60}(?:edit|write)[^.\n]{0,40}\.ya?ml/gi },
  { label: "constructed payload file", pattern: /(?:create|write|build)\s+(?:a\s+)?(?:temporary\s+)?(?:YAML|JSON)\s+payload\s+file/gi },
];

// A skill is expected to forbid these constructs, so a match only counts when the surrounding
// clause is not itself a prohibition. Without this the protocol's own "do not create JSON payload
// files" wording would be read as an instruction to create one.
const NEGATION_BEFORE = /\b(?:do not|don't|never|no|without|rather than|instead of|not)\b[^.]{0,80}$/i;
function isProhibition(text: string, matchIndex: number): boolean {
  const clauseStart = Math.max(0, text.lastIndexOf(".", matchIndex) + 1);
  return NEGATION_BEFORE.test(text.slice(clauseStart, matchIndex));
}

for (const skillName of expectedProtocolSkills) {
  const skillText = readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8");
  for (const { label, pattern } of FORBIDDEN_WRITE_INSTRUCTIONS) {
    pattern.lastIndex = 0;
    const instructing: string[] = [];
    for (const match of skillText.matchAll(pattern)) {
      if (match.index === undefined) continue;
      if (isProhibition(skillText, match.index)) continue;
      instructing.push(match[0]);
    }
    context.assert(
      instructing.length === 0,
      `[req:cli-foundation#cli-mutation-capable-skills-carry-authoring-protocol] ${skillName} contains no ${label} instruction (found: ${instructing.join(" | ") || "none"})`,
    );
  }
}

// The negation guard must not blind the check: an unqualified instruction still fails.
context.assert(
  isProhibition("Do not create a JSON payload file", "Do not ".length + 0)
    && !isProhibition("Create a JSON payload file for the artifact", 0),
  "the prohibition guard distinguishes a forbidden instruction from a prohibition of it",
);


context.section("[2d] CLI-only YAML mutation policy enforcement");
// [2d] runs at suite scope; its own block below scopes the module and fixtures it introduces.

{

type CliOnlyYamlPolicyModule = {
  EXEMPT_PATH_PREFIXES: { prefix: string; reason: string }[];
  GENERATED_DOCUMENT_BANNER: string;
  exemptPathReason: (relativeFile: string) => string | undefined;
  isGeneratedDocument: (text: string) => boolean;
  scanTextForPolicyViolations: (file: string, text: string) => {
    matches: { file: string; line: number; category: string; excerpt: string; replacement: string }[];
    suppressions: { category: string; suppressedBy: string }[];
  };
  scanSourceForUnregisteredWriters: (rootDir: string, relativeDir: string) => {
    matches: { file: string; line: number; category: string }[];
    suppressions: { file: string; suppressedBy: string }[];
  };
  isMutationCapableSkill: (skillText: string) => boolean;
  findProseMutationFlags: (text: string) => { command: string; flag: string }[];
  loadPolicyRegistry: () => {
    mutatingOwnerCommands: Set<string>;
    registeredWriterPaths: Set<string>;
    declaredFlagsByCommand: Map<string, Set<string>>;
  };
};

const policy = (await loadDistModule("cli-only-yaml-policy.js")) as CliOnlyYamlPolicyModule;

// Each category must be observed firing on a seeded violation. A policy check that has never been
// seen to fail is not evidence of compliance, only of silence.
const SEEDED_VIOLATIONS: { category: string; text: string }[] = [
  { category: "direct-file-edit", text: "Run apply_patch on .strict-spec-driven/config.yaml to set the field." },
  { category: "shell-or-heredoc-yaml-write", text: "Write it with cat <<EOF > .strict-spec-driven/specs/x.yaml" },
  {
    category: "hand-edit-fallback",
    text: "If the command is unavailable, instead edit the .strict-spec-driven/specs/x.yaml by hand.",
  },
  { category: "raw-yaml-payload", text: "Create a temporary YAML payload file and pass it to the command." },
];

for (const { category, text } of SEEDED_VIOLATIONS) {
  const result = policy.scanTextForPolicyViolations("seeded.md", text);
  context.assert(
    result.matches.some((match) => match.category === category),
    `the policy scan reports a ${category} violation`,
    `got ${result.matches.map((match) => match.category).join(", ") || "no match"}`,
  );
  context.assert(
    result.matches.every((match) => match.replacement.length > 0 && match.line >= 1),
    `each ${category} match names a replacement and a line`,
  );
}

// Permitted surfaces must stay silent, and each silence must be attributable: a match that is
// suppressed records why, so a false negative can be traced to its exemption.
const PERMITTED_SURFACES: { label: string; text: string; expectSuppression: boolean }[] = [
  {
    label: "a prohibition of the construct",
    text: "Never edit .strict-spec-driven/config.yaml directly with apply_patch on config.yaml; use config-edit.",
    expectSuppression: true,
  },
  {
    label: "a prohibition wrapped across lines",
    text: "Generate every artifact with CLI invocations, and do not\ncreate JSON payload files.",
    expectSuppression: true,
  },
  {
    label: "a documented human-manual-edit note",
    text: "A human may use apply_patch on config.yaml (human-manual-edit).",
    expectSuppression: true,
  },
  {
    label: "read-only inspection guidance",
    text: "Inspect .strict-spec-driven/config.yaml with schema-show to confirm its shape.",
    expectSuppression: false,
  },
  {
    label: "an illustrative CLI command example",
    text: "Run strict-spec-cli config-edit --set preferred_human_language --value English.",
    expectSuppression: false,
  },
];

for (const { label, text, expectSuppression } of PERMITTED_SURFACES) {
  const result = policy.scanTextForPolicyViolations("permitted.md", text);
  context.assert(result.matches.length === 0, `${label} produces no policy violation`);
  if (expectSuppression) {
    context.assert(
      result.suppressions.length > 0 && result.suppressions.every((entry) => entry.suppressedBy.length > 0),
      `${label} records why the match was suppressed`,
    );
  }
}

// A negation in an earlier paragraph must not silence a later instruction, or one "never" at the
// top of a document would exempt everything below it.
context.assert(
  policy.scanTextForPolicyViolations(
    "paragraphs.md",
    "Do not improvise.\n\nCreate a temporary YAML payload file and pass it in.",
  ).matches.some((match) => match.category === "raw-yaml-payload"),
  "a prohibition in an earlier paragraph does not suppress a later instruction",
);

// Scope must come from the inventory, not from the guidance text, so removing a skill's protocol
// section cannot reclassify it as exempt and pass vacuously.
const mutationCapableSample = readFileSync(path.join(ROOT, "skills", "strict-spec-propose", "SKILL.md"), "utf8");
context.assert(
  policy.isMutationCapableSkill(mutationCapableSample),
  "a skill that invokes an inventory-registered mutation command is classified mutation-capable",
);
const strippedOfProtocol = mutationCapableSample.replace(
  /## Shared Guidance[\s\S]*?(?=\n## )/,
  "",
);
context.assert(
  strippedOfProtocol !== mutationCapableSample && policy.isMutationCapableSkill(strippedOfProtocol),
  "deleting the shared-guidance section leaves the skill mutation-capable rather than exempting it",
);

// The classification set itself is pinned, not just its stability for one sample. Replacing the
// inlined protocol with a pointer rewrote the section this classifier strips before deciding, so
// "the same skills are still mutation-capable" is a claim that needs its own assertion rather than
// an argument in a review comment. The two lists are checked against the directory as well, so a
// skill added or removed later fails here instead of silently escaping classification.
const PINNED_MUTATION_CAPABLE_SKILLS = [
  "strict-roadmap-plan",
  "strict-roadmap-recommend",
  "strict-roadmap-reorder",
  "strict-roadmap-review",
  "strict-roadmap-transition",
  "strict-scene-edit",
  "strict-spec-apply",
  "strict-spec-architecture",
  "strict-spec-archive",
  "strict-spec-auto",
  "strict-spec-brainstorm",
  "strict-spec-bugfix",
  "strict-spec-design",
  "strict-spec-init",
  "strict-spec-maintenance",
  "strict-spec-modify",
  "strict-spec-propose",
  "strict-spec-review",
  "strict-spec-specs",
  "strict-spec-tech",
];
// strict-spec-ship was the last read-only package; it folded into strict-spec-archive.
const PINNED_READ_ONLY_SKILLS: string[] = [];

const classifiedMutationCapable: string[] = [];
const classifiedReadOnly: string[] = [];
for (const skillName of strictSkillNames) {
  const skillText = readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8");
  (policy.isMutationCapableSkill(skillText) ? classifiedMutationCapable : classifiedReadOnly)
    .push(skillName);
}
context.assert(
  JSON.stringify(classifiedMutationCapable) === JSON.stringify(PINNED_MUTATION_CAPABLE_SKILLS),
  "isMutationCapableSkill classifies exactly the pinned set of mutation-capable skills",
  `classified: ${classifiedMutationCapable.join(", ")}`,
);
context.assert(
  JSON.stringify(classifiedReadOnly) === JSON.stringify(PINNED_READ_ONLY_SKILLS),
  "isMutationCapableSkill classifies exactly the pinned set of read-only skills",
  `classified: ${classifiedReadOnly.join(", ")}`,
);
context.assert(
  JSON.stringify([...PINNED_MUTATION_CAPABLE_SKILLS, ...PINNED_READ_ONLY_SKILLS].sort())
    === JSON.stringify([...strictSkillNames].sort()),
  "the pinned classification accounts for every bundled skill package on disk",
);
// The packaged surface is pinned here rather than asserted in a change record, so a skill added or
// restored later fails a test instead of quietly moving the count. It went from 24 to 25 when the
// standalone scene-editing package landed; the plugin-release skill went 25→26→25 when it
// moved from the bundled set to the operator's personal dsh user root; it went 25→24 when
// strict-spec-verify was retired into strict-spec-review's readiness gate; it went 24→20 when the
// edit/sync pairs merged into strict-spec-specs, strict-spec-tech, and strict-spec-design and
// strict-spec-ship folded into strict-spec-archive.
context.assert(
  packageValidation.summary.skillCount === 20
    && packageValidation.summary.marketplaceCount === 20
    && packageValidation.summary.diagnosticsCount === 0,
  "validate-skills reports 20 bundled skills with marketplace parity and no diagnostics",
  `skillCount: ${packageValidation.summary.skillCount}, marketplaceCount: ${packageValidation.summary.marketplaceCount}, diagnosticsCount: ${packageValidation.summary.diagnosticsCount}`,
);
// strict-spec-verify was folded into strict-spec-review's readiness gate: the package and its
// marketplace entry are gone, and the installer's retirement list names it so an upgrade removes
// an installed copy instead of leaving a dangling slash command.
{
  const retiredVerifyMarketplace = JSON.parse(readFileSync(path.join(ROOT, "skills", "marketplace.json"), "utf8")) as {
    skills: Array<{ name: string }>;
  };
  const retiredVerifyList = JSON.parse(readFileSync(path.join(ROOT, "retired-skills.json"), "utf8")) as { retired: string[] };
  context.assert(
    !existsSync(path.join(ROOT, "skills", "strict-spec-verify"))
      && !retiredVerifyMarketplace.skills.some((entry) => entry.name === "strict-spec-verify")
      && retiredVerifyList.retired.includes("strict-spec-verify"),
    "strict-spec-verify is absent from skills/ and marketplace.json and listed in retired-skills.json",
  );
  // The edit/sync pairs and the ship skill retired the same way: no package, no marketplace
  // entry, no alias, and an installer retirement entry; their replacements are packaged.
  const consolidatedRetirements = [
    "strict-spec-spec-edit",
    "strict-spec-sync-specs",
    "strict-tech-edit",
    "strict-tech-sync",
    "strict-spec-design-sync",
    "strict-spec-ship",
  ];
  const missingRetirements = consolidatedRetirements.filter((name) =>
    existsSync(path.join(ROOT, "skills", name))
    || retiredVerifyMarketplace.skills.some((entry) => entry.name === name)
    || !retiredVerifyList.retired.includes(name));
  context.assert(
    missingRetirements.length === 0
      && ["strict-spec-specs", "strict-spec-tech", "strict-spec-design"]
        .every((name) => existsSync(path.join(ROOT, "skills", name, "SKILL.md"))
          && retiredVerifyMarketplace.skills.some((entry) => entry.name === name)),
    "the merged edit/sync and ship skills are retired with no package or marketplace entry, listed in retired-skills.json, and replaced by strict-spec-specs, strict-spec-tech, and strict-spec-design",
    `not retired: ${missingRetirements.join(", ")}`,
  );
}

// The budget is per skill rather than a repository-wide total. A single total couples every
// skill's headroom to every other skill's growth: with 5058 lines measured against a 5700-line cap,
// an unrelated skill addition failed a check that was measuring something else, and the file whose
// author could act on it was never named. A per-skill bound fails only the skill that actually
// grew.
//
// The bound is the largest measurement plus headroom, not a target any skill was trimmed to
// reach, so moving it is a deliberate decision carrying a new measurement rather than a silent
// drift. Re-deriving downward matters as much as upward: left at an older, larger bound it would
// carry slack and stop catching the growth it exists to catch.
//
// It was last re-derived when the streamline-skill-guidance milestone rewrote every skill as goal,
// constraint, and exit-criteria guidance: the bundled total fell from 5100 to 2545 lines across the
// 25 packages, largest strict-spec-propose at 238 and mean 102. The bound now equals the 250-line
// skill-line-budget rule in the skill-guidance-authoring standard rather than the largest
// measurement plus headroom, so a skill that outgrows the standard fails here instead of quietly
// raising the ceiling.
const BUNDLED_SKILL_LINE_BUDGET_PER_SKILL = 250;
const bundledSkillLineCounts = strictSkillNames.map((skillName) => ({
  skillName,
  lines: readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8").split("\n").length - 1,
}));
// The selection is a named function so the probe below drives the same code the assertion does.
// Re-filtering the list inline would restate the comparison instead of exercising it, and an
// inverted or mis-measured real comparison would then still report a passing probe.
const skillsOverBudget = (counts: Array<{ skillName: string; lines: number }>): string[] =>
  counts
    .filter((entry) => entry.lines > BUNDLED_SKILL_LINE_BUDGET_PER_SKILL)
    .map((entry) => `${entry.skillName}: ${entry.lines}`);
const oversizedSkills = skillsOverBudget(bundledSkillLineCounts);
context.assert(
  oversizedSkills.length === 0,
  `every bundled skill stays within the measured ${BUNDLED_SKILL_LINE_BUDGET_PER_SKILL}-line per-skill budget`,
  oversizedSkills.join(", "),
);
// A budget observed only over compliant files has not been observed at all: the comparison could be
// inverted, or the measurement could read the wrong file, and both report zero oversized skills.
// The probe adds one synthetic over-budget entry and one synthetic entry exactly at the bound, so a
// comparison that fired on neither, or on both, fails here.
const probedOverBudget = skillsOverBudget([
  ...bundledSkillLineCounts,
  { skillName: "strict-spec-probe-at-bound", lines: BUNDLED_SKILL_LINE_BUDGET_PER_SKILL },
  { skillName: "strict-spec-probe-oversized", lines: BUNDLED_SKILL_LINE_BUDGET_PER_SKILL + 1 },
]);
context.assert(
  JSON.stringify(probedOverBudget)
    === JSON.stringify([`strict-spec-probe-oversized: ${BUNDLED_SKILL_LINE_BUDGET_PER_SKILL + 1}`]),
  "the per-skill budget names the one skill that exceeds it, and leaves the one sitting exactly at the bound alone",
  probedOverBudget.join(", "),
);

// A skill name pointing at no skill directory fails nothing on its own: the slash command is
// simply missing when someone types it. strict-spec-bugfix routed unclear issues to a retired
// investigation skill for several milestones and no check noticed, which is the failure this scan
// exists to make loud.
//
// The matcher, its allowlist, and the resolver are imported from the shipped module rather than
// restated here, because a matcher that lives only in a suite proves the pattern fires and never
// that the command an operator runs reports anything. The end-to-end proof through validate-skills
// lives with the policy fixtures below; this scan covers the two surfaces that command cannot see.
//
// Governed scope is what ships and routes an agent or operator to a skill: bundled skills,
// operator documentation, and source. The routing surfaces are matched in the bare form as well,
// because a name in a sentence is a command an operator will type whether or not it is backticked.
// Source files are matched only in the prefixed forms: a comment naming a deleted skill while
// explaining that it was deleted states a fact, and the same is true of the two neighbouring trees
// left outside the scan entirely — .strict-spec-driven/ workflow state records which skills existed
// when a change was archived, and test suites name deleted skills to assert their absence, so
// spec-tech-authoring.ts must spell out the deleted mapping-repair skill it forbids.
type SkillReferencesModule = {
  ROUTING_SKILL_REFERENCE_PATTERN: RegExp;
  SOURCE_SKILL_REFERENCE_PATTERN: RegExp;
  NON_SKILL_STRICT_IDENTIFIERS: ReadonlySet<string>;
  findUnpackagedSkillReferences: (
    text: string,
    packagedSkillNames: Iterable<string>,
    pattern?: RegExp,
  ) => Array<{ name: string; line: number }>;
  withoutRetirementSections: (text: string) => string;
  RETIRED_NAMES_MARKER: string;
};
const skillReferences = (await loadDistModule("skills/references.js")) as SkillReferencesModule;
const {
  ROUTING_SKILL_REFERENCE_PATTERN,
  SOURCE_SKILL_REFERENCE_PATTERN,
  NON_SKILL_STRICT_IDENTIFIERS,
  findUnpackagedSkillReferences,
  withoutRetirementSections,
  RETIRED_NAMES_MARKER,
} = skillReferences;

const danglingSkillNamesIn = (text: string, pattern = ROUTING_SKILL_REFERENCE_PATTERN): string[] =>
  findUnpackagedSkillReferences(text, strictSkillNames, pattern).map((reference) => reference.name);

// Negative case first, on synthetic text rather than the tree: a scan reporting nothing over a
// clean repository proves nothing until the same matcher has been observed firing. The probe
// names are assembled at runtime rather than written as literals, because this file is inside the
// governed scope and a literal reference here would be a real finding rather than a fixture.
const RETIRED_INVESTIGATION_SKILL = `strict-spec-${"debug"}-session`;
const RETIRED_SYNC_SKILL = `strict-roadmap-${"sync"}`;
const RETIRED_ARCHIVE_SKILL = `strict-roadmap-${"archive"}`;
const RETIRED_PAUSE_SKILL = `strict-roadmap-${"pause"}`;
context.assert(
  JSON.stringify(
    danglingSkillNamesIn(`route unclear investigations to \`${RETIRED_INVESTIGATION_SKILL}\` first`),
  ) === JSON.stringify([RETIRED_INVESTIGATION_SKILL]),
  "the dangling-reference matcher flags the backticked retired investigation-skill form that shipped unnoticed",
);
context.assert(
  JSON.stringify(danglingSkillNamesIn(`run \`/${RETIRED_SYNC_SKILL}\` after merges`))
    === JSON.stringify([RETIRED_SYNC_SKILL])
    && JSON.stringify(danglingSkillNamesIn(`see skills/${RETIRED_ARCHIVE_SKILL}/SKILL.md`))
      === JSON.stringify([RETIRED_ARCHIVE_SKILL]),
  "the matcher fires on the slash-command and skills-path reference forms as well as the backticked one",
);
// The bare form is the half that used to escape. A sentence naming a retired skill with no
// backtick and no slash reads to an operator exactly like the backticked one, and before this the
// scan saw only the punctuation.
context.assert(
  JSON.stringify(danglingSkillNamesIn(`the deleted ${RETIRED_PAUSE_SKILL} entry moved here`))
    === JSON.stringify([RETIRED_PAUSE_SKILL]),
  "the routing matcher fires on a bare prose mention that carries no backtick or slash",
);
// The source form must not fire on that same bare sentence, or scoping it to the routing surfaces
// would be a claim with nothing behind it; it must still fire on a diagnostic that routes a reader.
context.assert(
  danglingSkillNamesIn(
    `the deleted ${RETIRED_PAUSE_SKILL} entry moved here`,
    SOURCE_SKILL_REFERENCE_PATTERN,
  ).length === 0,
  "the source matcher leaves a bare prose mention unreported, which is what keeps source commentary out of scope",
);
context.assert(
  JSON.stringify(
    danglingSkillNamesIn(`run the \`${RETIRED_SYNC_SKILL}\` skill`, SOURCE_SKILL_REFERENCE_PATTERN),
  ) === JSON.stringify([RETIRED_SYNC_SKILL]),
  "the source matcher still fires on a diagnostic message that routes a reader to a retired skill",
);
// Positive case: a live skill name and an allowlisted identifier must both pass, or the scan would
// report every file in the repository and its clean result below would be meaningless.
context.assert(
  danglingSkillNamesIn(
    "run `/strict-spec-auto`, then `strict-spec-cli verify`, per skills/strict-spec-apply/SKILL.md, "
      + "resolving schemas beneath ~/.strict-spec-schemas/",
  ).length === 0,
  "the matcher accepts existing skill names and the non-skill identifiers on its allowlist",
);

// The five skills this change removed get the same negative case as the earlier retirements: the
// clean tree result below is only evidence once the matcher has been observed firing on each of
// these names. They are assembled at runtime because this file is inside the governed scope, so a
// literal here would be a real finding rather than a fixture.
const REMOVED_SKILL_NAMES = [
  `strict-spec-${"sop"}`,
  `strict-spec-${"harness"}-init`,
  `strict-spec-${"harness"}-session`,
  `strict-spec-${"migrate"}`,
  `strict-spec-${"propose"}-from-roadmap`,
];
for (const removedName of REMOVED_SKILL_NAMES) {
  context.assert(
    JSON.stringify(danglingSkillNamesIn(`route this to \`/${removedName}\` first`))
      === JSON.stringify([removedName]),
    `the dangling-reference matcher flags the removed skill ${removedName}`,
    danglingSkillNamesIn(`route this to \`/${removedName}\` first`).join(", "),
  );
}
// strict-roadmap-reorder is the inverse case: it was retired by the previous consolidation and is a
// packaged skill again, so the matcher must now leave it alone. Without this the reduction could be
// "proven" by a scan that simply stopped recognizing the name.
context.assert(
  danglingSkillNamesIn(`reorder a milestone with \`/strict-roadmap-${"reorder"}\``).length === 0,
  "the matcher accepts strict-roadmap-reorder, which this change restored as its own package",
);

// The marker is a scope carve-out, so it needs both halves proven: it must silence the section it
// marks, and it must stop at the next heading rather than blinding the rest of the document.
const markedDocument = `## Upgrading\n\n${RETIRED_NAMES_MARKER}\n\n| \`/${RETIRED_SYNC_SKILL}\` | gone |\n`
  + `\n## Steps\n\nrun \`/${RETIRED_ARCHIVE_SKILL}\` next\n`;
context.assert(
  JSON.stringify(danglingSkillNamesIn(withoutRetirementSections(markedDocument)))
    === JSON.stringify([RETIRED_ARCHIVE_SKILL]),
  "the retirement marker silences its own section and nothing past the next heading",
  danglingSkillNamesIn(withoutRetirementSections(markedDocument)).join(", "),
);

// The governed file set comes from walking the tree, not from a hand-maintained list and not from
// git, so a file deleted but not yet staged is absent here exactly as it is on disk.
const SCANNED_TEXT_EXTENSIONS = new Set([".md", ".ts", ".js", ".json", ".yaml", ".yml"]);
function walkTextFiles(relativeDir: string, collected: string[]): string[] {
  const absoluteDir = path.join(ROOT, relativeDir);
  if (!existsSync(absoluteDir)) return collected;
  for (const entry of readdirSync(absoluteDir, { withFileTypes: true })) {
    const relativePath = path.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      walkTextFiles(relativePath, collected);
      continue;
    }
    if (entry.isFile() && SCANNED_TEXT_EXTENSIONS.has(path.extname(entry.name))) collected.push(relativePath);
  }
  return collected;
}
const rootOperatorDocuments = readdirSync(ROOT, { withFileTypes: true })
  .filter((entry) => entry.isFile() && path.extname(entry.name) === ".md")
  .map((entry) => entry.name);
const routingReferenceFiles = walkTextFiles("skills", [...rootOperatorDocuments]);
const sourceReferenceFiles = walkTextFiles("src", []);
const governedReferenceFiles: Array<{ relativePath: string; pattern: RegExp }> = [
  ...routingReferenceFiles.map((relativePath) => ({ relativePath, pattern: ROUTING_SKILL_REFERENCE_PATTERN })),
  ...sourceReferenceFiles.map((relativePath) => ({ relativePath, pattern: SOURCE_SKILL_REFERENCE_PATTERN })),
];
context.assert(
  routingReferenceFiles.length > 0 && sourceReferenceFiles.length > 0,
  "the dangling-reference scan discovered files to check on both governed surfaces",
);
// An upgrade note names the commands it retires, or it cannot tell a reader which invocation
// stopped working. Those sections are marked in the document and removed here, which keeps the
// carve-out local to the marked section instead of allowlisting a name everywhere it appears.
//
// The carve-out reaches operator documentation only. A bundled skill has no upgrade note to write,
// and honouring the marker inside skills/ would hand guidance a way to exempt itself from the scan;
// the shipped validate-skills check draws the same line for the same reason.
const operatorDocumentPaths = new Set(rootOperatorDocuments);
const scannedTextOf = (relativePath: string): string => {
  const text = readFileSync(path.join(ROOT, relativePath), "utf8");
  return operatorDocumentPaths.has(relativePath) ? withoutRetirementSections(text) : text;
};

const danglingReferences: string[] = [];
for (const { relativePath, pattern } of governedReferenceFiles) {
  const text = scannedTextOf(relativePath);
  for (const { name, line } of findUnpackagedSkillReferences(text, strictSkillNames, pattern)) {
    danglingReferences.push(`${relativePath}:${line}: ${name}`);
  }
}
context.assert(
  danglingReferences.length === 0,
  "no bundled skill, operator document, or source file names a skill directory that does not exist",
  danglingReferences.join(", "),
);
// An allowlist entry that outlives the reference it excused is how this check goes quiet: the
// stale entry sits there until a real finding happens to match it. Every entry must still be
// earned by a reference somewhere in the governed scope, under whichever matcher governs its file.
const allowlistEntriesSeen = new Set<string>();
for (const { relativePath, pattern } of governedReferenceFiles) {
  const text = scannedTextOf(relativePath);
  for (const match of text.matchAll(pattern)) {
    const name = match[1] as string;
    if (NON_SKILL_STRICT_IDENTIFIERS.has(name)) allowlistEntriesSeen.add(name);
  }
}
const unusedAllowlistEntries = [...NON_SKILL_STRICT_IDENTIFIERS].filter(
  (identifier) => !allowlistEntriesSeen.has(identifier),
);
context.assert(
  unusedAllowlistEntries.length === 0,
  "every non-skill identifier on the allowlist is still referenced by a governed file",
  unusedAllowlistEntries.join(", "),
);
// The pin is only a regression guard if a reclassification would break it. The probes are
// synthetic rather than a real skill with one command removed: a bundled skill names many
// commands in passing, so removing the one it is named for leaves it mutation-capable through an
// unrelated mention, and the probe would report the classifier as broken when it is working.
const oneMutatingCommand = [...policy.loadPolicyRegistry().mutatingOwnerCommands][0];
context.assert(
  oneMutatingCommand !== undefined,
  "the inventory yields a mutating command for the classification probes",
);
context.assert(
  policy.isMutationCapableSkill(`Run \`strict-spec-cli ${oneMutatingCommand}\` to write it.`),
  "a skill naming an inventory-registered mutation command is classified mutation-capable",
);
context.assert(
  !policy.isMutationCapableSkill("Run `strict-spec-cli check-workflow-state` and read the result."),
  "a skill naming only inspection commands is not classified mutation-capable",
);

const registry = policy.loadPolicyRegistry();
context.assert(
  registry.mutatingOwnerCommands.size > 0 && registry.registeredWriterPaths.size > 0,
  "the policy registry derives both mutation commands and registered writers from the inventory",
);

// The writer allowlist reads both places the inventory records a writer. Reading only
// artifact_families would report every CLI-owned writer module as an unregistered bypass.
context.assert(
  registry.registeredWriterPaths.has("src/bundled-asset-mutation.ts")
    && registry.registeredWriterPaths.has("src/apply.ts"),
  "registered writers include both mutation_surfaces and artifact_families entries",
);

const sourceScan = policy.scanSourceForUnregisteredWriters(ROOT, "src");
context.assert(
  sourceScan.matches.length === 0,
  "no src module writes repository-owned YAML without inventory registration",
  sourceScan.matches.map((match) => `${match.file}:${match.line}`).join(", "),
);
context.assert(
  sourceScan.suppressions.length > 0
    && sourceScan.suppressions.every((entry) => entry.suppressedBy.includes("registered")),
  "registered YAML writers are recognised and recorded as suppressed rather than silently skipped",
);

// Global help flags are not mutation arguments; treating them as undeclared would flag every
// documented '--help --json' lookup the authoring protocol itself requires.
const globalFlagProse = policy.findProseMutationFlags("strict-spec-cli generate --help --json");
context.assert(
  globalFlagProse.length === 0,
  "global help flags are not reported as command mutation flags",
);

// A wrapped invocation's flags belong to that invocation, not to a command named on an earlier line.
const wrapped = policy.findProseMutationFlags(
  "run `strict-spec-cli init` first, then `strict-spec-cli spec-edit <spec-id>\n  --spec-path <path> --title <text>`",
);
context.assert(
  wrapped.every((entry) => entry.command === "spec-edit"),
  "flags on a continuation line attach to their own invocation",
  wrapped.map((entry) => `${entry.command}${entry.flag}`).join(", "),
);

// Every flag the bundled skills name for a mutation command must exist in the command metadata,
// which is what makes an undocumented mutation argument a build-time failure rather than a
// surprise at invocation time.
for (const skillName of readdirSync(path.join(ROOT, "skills"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)) {
  const skillFile = path.join(ROOT, "skills", skillName, "SKILL.md");
  if (!existsSync(skillFile)) continue;
  const text = readFileSync(skillFile, "utf8");
  if (!policy.isMutationCapableSkill(text)) continue;
  for (const { command, flag } of policy.findProseMutationFlags(text)) {
    if (!registry.mutatingOwnerCommands.has(command)) continue;
    const declared = registry.declaredFlagsByCommand.get(command);
    if (declared === undefined) continue;
    context.assert(
      declared.has(flag),
      `${skillName} names only flags the '${command}' metadata declares (${flag})`,
    );
  }
}

// The assertions above call the policy module directly. That proves the matcher fires; it does not
// prove the command an operator or agent actually runs reports the failure. validate-skills could
// stop classifying a package as mutation-capable, stop rendering the match as a diagnostic, or stop
// exiting non-zero, and every assertion above would still pass. The fixtures below close that gap by
// driving the shipped CLI over committed non-compliant packages.

const POLICY_FIXTURE_ROOT = path.join(ROOT, "test", "fixtures", "policy-skills");

/** Each committed fixture package, the category it must produce, and the text that must produce it. */
const NEGATIVE_FIXTURES: { pkg: string; category: string; violation: string }[] = [
  {
    pkg: "strict-spec-fixture-direct-file-edit",
    category: "direct-file-edit",
    violation: "Run apply_patch on .strict-spec-driven/config.yaml to set the field.",
  },
  {
    pkg: "strict-spec-fixture-shell-heredoc",
    category: "shell-or-heredoc-yaml-write",
    violation: "Write it with cat <<EOF > .strict-spec-driven/specs/x.yaml",
  },
  {
    pkg: "strict-spec-fixture-hand-edit-fallback",
    category: "hand-edit-fallback",
    violation: "If the command is unavailable, instead edit the .strict-spec-driven/specs/x.yaml by hand.",
  },
  {
    pkg: "strict-spec-fixture-raw-yaml-payload",
    category: "raw-yaml-payload",
    violation: "Create a temporary YAML payload file and pass it to the command.",
  },
];

// The manifest above is hand-written, so it is checked against the directory rather than trusted: a
// fixture added without an entry would otherwise sit on disk proving nothing.
const fixturePackagesOnDisk = readdirSync(POLICY_FIXTURE_ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
context.assert(
  JSON.stringify(fixturePackagesOnDisk) === JSON.stringify(NEGATIVE_FIXTURES.map((f) => f.pkg).sort()),
  "every committed policy fixture package is claimed by the negative-fixture manifest",
  `on disk: ${fixturePackagesOnDisk.join(", ")}`,
);

// Both enumerations of the text-scan categories must stay in lockstep, so adding a category to the
// seeded list without an end-to-end fixture fails here rather than shipping unproven at CLI level.
context.assert(
  JSON.stringify([...new Set(NEGATIVE_FIXTURES.map((f) => f.category))].sort())
    === JSON.stringify([...new Set(SEEDED_VIOLATIONS.map((v) => v.category))].sort()),
  "every seeded policy category also has an end-to-end fixture package",
);

type SkillDiagnostic = { code?: string; path?: string; message?: string; expected?: string; actual?: string };

/**
 * Runs the shipped validate-skills against a throwaway root holding the whole bundled skill set
 * plus the package under test, complete with the scripts symlink and marketplace entry a valid
 * package needs. The other packages are seeded rather than omitted because every valid strict skill
 * routes an operator to `/strict-spec-init`, so a root holding one package is a set in which that
 * routing is genuinely dead: the absent-reference check would report it, and the report would be
 * about the fixture's isolation rather than about the guidance under test. With a realistic set and
 * no other defect left, the exit status and the diagnostic list are attributable to the guidance
 * text alone, which is what makes the control run below meaningful.
 */
function validateSkillsOverPackage(pkg: string, skillText: string): { status: number; diagnostics: SkillDiagnostic[] } {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-policy-fixture-"));
  try {
    const marketplaceEntries = seedBundledSkillPackages(root);
    const packageDir = path.join(root, "skills", pkg);
    if (!existsSync(packageDir)) {
      mkdirSync(packageDir, { recursive: true });
      symlinkSync("../../dist/scripts", path.join(packageDir, "scripts"));
      marketplaceEntries.push({ name: pkg, family: "strict-spec" });
    }
    writeFileSync(path.join(packageDir, "SKILL.md"), skillText, "utf8");
    writeFileSync(
      path.join(root, "skills", "marketplace.json"),
      JSON.stringify(
        {
          schema: "strict-spec-driven/skill-marketplace/v1",
          namespace: "strict-spec-driven",
          skills: marketplaceEntries,
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
    const result = cli(["validate-skills"], { cwd: root });
    let diagnostics: SkillDiagnostic[] = [];
    try {
      diagnostics = (JSON.parse(result.stdout.trim()) as { diagnostics?: SkillDiagnostic[] }).diagnostics ?? [];
    } catch {
      diagnostics = [];
    }
    return { status: result.status, diagnostics };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const describeDiagnostics = (diagnostics: SkillDiagnostic[]): string =>
  diagnostics.map((diagnostic) => `${diagnostic.code}@${diagnostic.path}`).join(", ") || "none";

// Reuse the shipped undeclared-argument check; this fixture proves a stale task example cannot
// silently survive the metadata change, and the corrected form proves the same check accepts it.
const retiredTaskExample = readFileSync(path.join(ROOT, "test", "fixtures", "task-guidance", "retired-section.md"), "utf8");
const currentTaskSkill = readFileSync(path.join(ROOT, "skills", "strict-spec-brainstorm", "SKILL.md"), "utf8");
const staleTaskGuidance = validateSkillsOverPackage("strict-spec-brainstorm", currentTaskSkill + "\n" + retiredTaskExample);
context.assert(
  staleTaskGuidance.status !== 0 && staleTaskGuidance.diagnostics.some((diagnostic) =>
    diagnostic.code === "skill.cli_only_yaml.undeclared_mutation_flag"
      && diagnostic.path === "skills/strict-spec-brainstorm/SKILL.md#commands.generate"
      && diagnostic.message?.includes("--section")),
  "shipped validate-skills rejects a committed stale task example and names its skill and retired argument",
  describeDiagnostics(staleTaskGuidance.diagnostics),
);
const correctedTaskGuidance = validateSkillsOverPackage("strict-spec-brainstorm", currentTaskSkill + "\n" + retiredTaskExample.replace("--section Implementation", "--implementation"));
context.assert(
  correctedTaskGuidance.status === 0 && correctedTaskGuidance.diagnostics.length === 0,
  "the same shipped guidance check accepts the fixed-selector example",
  describeDiagnostics(correctedTaskGuidance.diagnostics),
);

for (const { pkg, category, violation } of NEGATIVE_FIXTURES) {
  const fixtureFile = path.join(POLICY_FIXTURE_ROOT, pkg, "SKILL.md");
  const fixtureText = readFileSync(fixtureFile, "utf8");

  const violationIndex = fixtureText.indexOf(violation);
  context.assert(
    violationIndex !== -1,
    `fixture ${pkg} still contains the violation text the manifest claims`,
  );
  if (violationIndex === -1) continue;
  const expectedLine = fixtureText.slice(0, violationIndex).split("\n").length;
  const expectedCode = `skill.cli_only_yaml.${category.replace(/-/g, "_")}`;
  const expectedPath = `skills/${pkg}/SKILL.md:${expectedLine}`;

  const violating = validateSkillsOverPackage(pkg, fixtureText);
  context.assert(
    violating.status !== 0,
    `validate-skills exits non-zero for a package instructing a ${category} mutation`,
  );
  context.assert(
    violating.diagnostics.length === 1
      && violating.diagnostics[0]?.code === expectedCode
      && violating.diagnostics[0]?.path === expectedPath,
    `validate-skills reports ${category} at the exact fixture path and line, and nothing else`,
    `expected only ${expectedCode} at ${expectedPath}; got ${describeDiagnostics(violating.diagnostics)}`,
  );

  // The control run is the same package with the one forbidden line removed. It must come back
  // clean and exit zero, which attributes both the failure and its diagnostic to that line rather
  // than to anything else about the fixture.
  const compliantText = fixtureText.split("\n").filter((line) => !line.includes(violation)).join("\n");
  const compliant = validateSkillsOverPackage(pkg, compliantText);
  context.assert(
    compliant.status === 0 && compliant.diagnostics.length === 0,
    `removing the ${category} instruction makes the same package validate cleanly`,
    `status ${compliant.status}; ${describeDiagnostics(compliant.diagnostics)}`,
  );
}

// --- Shipped guidance-check fixtures ---------------------------------------------------------
// The two checks below govern text the bundled skills already satisfy, so the clean repository run
// above is not evidence either one can fail. Each is driven through the shipped command over a
// committed fixture carrying exactly one defect, with the paired control run attributing the
// failure to that line rather than to anything else about the package.

const GUIDANCE_FIXTURE_ROOT = path.join(ROOT, "test", "fixtures", "guidance-skills");

/** Each committed fixture package, the diagnostic code it must produce, and the line that produces it. */
const GUIDANCE_FIXTURES: { pkg: string; code: string; violation: string }[] = [
  {
    pkg: "strict-spec-fixture-absent-skill-reference",
    code: "skill.reference.unpackaged",
    violation: "2. **Hand off** — when the roadmap needs reconciling, run",
  },
  {
    pkg: "strict-spec-fixture-uncovered-delegation",
    code: "skill.delegation.owner.anchor.missing",
    violation: "- review-independence: owned by `strict-spec-apply`",
  },
  {
    pkg: "strict-spec-fixture-harness-specific-handoff",
    code: "skill.handoff.harness_tool_mechanism",
    violation: "invoke the `strict-spec-auto` skill via the Skill tool and stop",
  },
  {
    pkg: "strict-spec-fixture-named-ai-product",
    code: "skill.guidance.named_ai_product",
    violation: "Use when Codex should read the roadmap rather than addressing whichever agent is running the skill.",
  },
];

// The manifest is hand-written, so it is checked against the directory rather than trusted: a
// fixture added without an entry would otherwise sit on disk proving nothing.
const guidanceFixturesOnDisk = readdirSync(GUIDANCE_FIXTURE_ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
context.assert(
  JSON.stringify(guidanceFixturesOnDisk) === JSON.stringify(GUIDANCE_FIXTURES.map((f) => f.pkg).sort()),
  "every committed guidance fixture package is claimed by the guidance-fixture manifest",
  `on disk: ${guidanceFixturesOnDisk.join(", ")}`,
);

for (const { pkg, code, violation } of GUIDANCE_FIXTURES) {
  const fixtureText = readFileSync(path.join(GUIDANCE_FIXTURE_ROOT, pkg, "SKILL.md"), "utf8");
  context.assert(
    fixtureText.includes(violation),
    `guidance fixture ${pkg} still contains the line the manifest claims`,
  );

  const violating = validateSkillsOverPackage(pkg, fixtureText);
  context.assert(
    violating.status !== 0,
    `validate-skills exits non-zero for a package carrying a ${code} defect`,
  );
  context.assert(
    violating.diagnostics.length > 0 && violating.diagnostics.every((diagnostic) => diagnostic.code === code),
    `validate-skills reports ${code} for that package and nothing else`,
    describeDiagnostics(violating.diagnostics),
  );

  // The control run is the same package with the one offending line removed. It must come back
  // clean and exit zero, which attributes both the failure and its diagnostic to that line.
  const compliantText = fixtureText.split("\n").filter((line) => !line.includes(violation)).join("\n");
  const compliant = validateSkillsOverPackage(pkg, compliantText);
  context.assert(
    compliant.status === 0 && compliant.diagnostics.length === 0,
    `removing the offending line makes the ${pkg} package validate cleanly`,
    `status ${compliant.status}; ${describeDiagnostics(compliant.diagnostics)}`,
  );
}

// --- Harness-neutral skill handoffs ------------------------------------------------------------
// The fixture above proves the shipped command reports the defect. It cannot prove the accept side:
// a fixture only ever carries the phrasing that must fail, so the matcher is fired here on the
// realistic forms it must and must not report, and the bundled skill that carried the defect is read
// back to confirm the reword left nothing behind.

type HandoffModule = {
  findHarnessMechanismHandoffs: (text: string) => Array<{ mechanism: string; line: number }>;
  findNamedAiProducts: (
    text: string,
  ) => Array<{ text: string; category: "named-product" | "product-actor-clause"; line: number }>;
};
const handoffModule = await loadDistModule<HandoffModule>("skills/handoff.js");

// The guidance-fixture loop above asserts the diagnostic code, which leaves the rest of the
// requirement unproven: a diagnostic that named the file alone, or named some other phrase as the
// offender, would satisfy it. The same fixture is therefore re-run here for the line and the
// mechanism, both derived from the fixture text rather than restated.
const handoffFixtureText = readFileSync(
  path.join(GUIDANCE_FIXTURE_ROOT, "strict-spec-fixture-harness-specific-handoff", "SKILL.md"),
  "utf8",
);
const handoffMechanismLine =
  handoffFixtureText.slice(0, handoffFixtureText.indexOf("the Skill tool")).split("\n").length;
const handoffFixtureRun = validateSkillsOverPackage(
  "strict-spec-fixture-harness-specific-handoff",
  handoffFixtureText,
);
context.assert(
  handoffFixtureRun.diagnostics.some(
    (diagnostic) =>
      diagnostic.path === `skills/strict-spec-fixture-harness-specific-handoff/SKILL.md:${handoffMechanismLine}`
      && diagnostic.expected?.includes("plain skill handoff") === true,
  ),
  "shipped validate-skills names the offending line and the handoff it expected instead",
  describeDiagnostics(handoffFixtureRun.diagnostics),
);
context.assert(
  handoffFixtureRun.diagnostics.some((diagnostic) => diagnostic.message?.includes("'the Skill tool'") === true),
  "shipped validate-skills names the mechanism the guidance reached the skill through",
  JSON.stringify(handoffFixtureRun.diagnostics),
);

// The accept side of the requirement, driven through the same shipped command: a program named in a
// passage that routes the reader to no skill is not a handoff, and reporting it would make the check
// argue with correct guidance rather than catch the defect.
const programOutsideHandoff = validateSkillsOverPackage(
  "strict-spec-fixture-harness-specific-handoff",
  handoffFixtureText.split("\n").filter((line) => !line.includes("via the Skill tool")).join("\n")
    + "\nRender the archived report with the Pandoc tool before publishing it.\n",
);
context.assert(
  programOutsideHandoff.status === 0 && programOutsideHandoff.diagnostics.length === 0,
  "shipped validate-skills accepts a package naming a program in a passage that routes the reader to no skill",
  `status ${programOutsideHandoff.status}; ${describeDiagnostics(programOutsideHandoff.diagnostics)}`,
);

// Wrapped across lines on purpose: a step long enough to name a mechanism is wrapped in every
// bundled skill, so a line-at-a-time matcher would find nothing and report the guidance as clean.
const wrappedMechanismHandoff = [
  "1. **Continue with implementation** — when the scaffold is populated, invoke the",
  "   `strict-spec-auto` skill via the Skill",
  "   tool and stop.",
].join("\n");
const wrappedFindings = handoffModule.findHarnessMechanismHandoffs(wrappedMechanismHandoff);
context.assert(
  wrappedFindings.length === 1
    && wrappedFindings[0]?.mechanism === "the Skill tool"
    && wrappedFindings[0]?.line === 2,
  "the handoff matcher reports a mechanism the author wrapped across lines, naming the whole phrase and the line it starts on",
  JSON.stringify(wrappedFindings),
);

context.assert(
  handoffModule.findHarnessMechanismHandoffs(
    "Render the archived report with the Pandoc tool before publishing it.",
  ).length === 0,
  "naming a program in guidance that routes the reader to no skill is not reported",
);

context.assert(
  handoffModule.findHarnessMechanismHandoffs(
    "This skill runs every mutation through the CLI tool rather than editing the YAML by hand.",
  ).length === 0,
  "naming the CLI beside the word skill is not reported as a harness mechanism",
);

const recommendSkillText = readFileSync(path.join(ROOT, "skills", "strict-roadmap-recommend", "SKILL.md"), "utf8");
context.assert(
  handoffModule.findHarnessMechanismHandoffs(recommendSkillText).length === 0,
  "the roadmap recommend skill names no harness mechanism in its handoff to strict-spec-auto",
  JSON.stringify(handoffModule.findHarnessMechanismHandoffs(recommendSkillText)),
);
context.assert(
  recommendSkillText.replace(/\s+/g, " ").includes(
    "hand off to `strict-spec-auto` and follow its guidance, however the running harness loads it",
  ),
  "the roadmap recommend skill still states the automatic continuation as a plain skill handoff",
);

// --- Guidance that names one AI product ---------------------------------------------------------
// The fixture carries its defect in the frontmatter description, which is the surface that made this
// check necessary: nothing else reads it, so a product name there survives a clean validation run.
// The shipped diagnostic is therefore checked for the line and the matched name, and each matcher
// category is fired separately, since the fixture only ever exercises the one it carries.

const productFixtureText = readFileSync(
  path.join(GUIDANCE_FIXTURE_ROOT, "strict-spec-fixture-named-ai-product", "SKILL.md"),
  "utf8",
);
const productNameLine = productFixtureText.slice(0, productFixtureText.indexOf("Codex")).split("\n").length;
const productFixtureRun = validateSkillsOverPackage("strict-spec-fixture-named-ai-product", productFixtureText);
context.assert(
  productFixtureRun.diagnostics.some(
    (diagnostic) =>
      diagnostic.path === `skills/strict-spec-fixture-named-ai-product/SKILL.md:${productNameLine}`
      && diagnostic.actual === "Codex",
  ),
  "shipped validate-skills names the frontmatter line and the product the description addressed",
  describeDiagnostics(productFixtureRun.diagnostics),
);

// The list covers a known name wherever it appears; the clause covers the product it cannot know
// about yet. Both are fired here because a fixture carries one defect and so exercises one category.
const knownProductFindings = handoffModule.findNamedAiProducts(
  "description: Fix a known bug. Use when Codex has a concrete defect and reproduction evidence.",
);
context.assert(
  knownProductFindings.length === 1
    && knownProductFindings[0]?.category === "named-product"
    && knownProductFindings[0]?.text === "Codex",
  "a product the list names is reported once, as a named product rather than also as a clause",
  JSON.stringify(knownProductFindings),
);

const unknownProductFindings = handoffModule.findNamedAiProducts(
  "Fix a known bug. Use when Fablebot has a concrete defect and reproduction evidence.",
);
context.assert(
  unknownProductFindings.length === 1
    && unknownProductFindings[0]?.category === "product-actor-clause"
    && unknownProductFindings[0]?.text === "Use when Fablebot has",
  "an actor the product list has never heard of is still reported through the routing clause",
  JSON.stringify(unknownProductFindings),
);

// The accept side: every shipped description words this clause around a condition, and reporting
// those would make the check argue with the guidance it is supposed to protect.
context.assert(
  handoffModule.findNamedAiProducts(
    "Propose a new strict change. Use when the request names a milestone, and stop at proposal validation.",
  ).length === 0,
  "a use-when clause whose subject is a condition rather than a named actor is not reported",
);
context.assert(
  handoffModule.findNamedAiProducts(
    "Check that scope, task coverage, and delta tech use when applicable are all decision-ready.",
  ).length === 0,
  "the unrelated phrase 'use when applicable' in bundled guidance is not reported",
);

for (const skillName of ["strict-spec-propose", "strict-spec-bugfix"]) {
  const text = readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8");
  context.assert(
    handoffModule.findNamedAiProducts(text).length === 0,
    `${skillName} addresses whichever agent runs it rather than a named product`,
    JSON.stringify(handoffModule.findNamedAiProducts(text)),
  );
}
context.assert(
  readFileSync(path.join(ROOT, "skills", "strict-spec-bugfix", "SKILL.md"), "utf8").includes(
    "Use when a concrete defect, expected behavior, and enough reproduction evidence are in hand",
  ),
  "the bugfix description still states the same routing conditions after the actor was dropped",
);
context.assert(
  readFileSync(path.join(ROOT, "skills", "strict-spec-propose", "SKILL.md"), "utf8").includes(
    "Use to scaffold proposal.yaml, the design.yaml and questions.yaml its change lane requires, an optional tasks.yaml, and optional delta artifacts",
  ),
  "the propose description still names the same artifacts after the actor was dropped",
);

// The archive checkpoint is reached from strict-spec-auto through its archive-tech-sync delegation,
// whose anchor is the archive skill's step label. Renaming that step, while leaving its wording
// otherwise intact, must break the delegation in a consuming project; the wording itself is reviewed.
const archiveCheckpointSkillText = readFileSync(path.join(ROOT, "skills", "strict-spec-archive", "SKILL.md"), "utf8");
const archiveWithRenamedStep = archiveCheckpointSkillText.replace(
  "**Run the final current-change tech sync**",
  "**Sync standards**",
);
const archiveRenamedRun = validateSkillsOverPackage("strict-spec-archive", archiveWithRenamedStep);
context.assert(
  archiveWithRenamedStep !== archiveCheckpointSkillText
    && archiveRenamedRun.status !== 0
    && archiveRenamedRun.diagnostics.some((diagnostic) =>
      diagnostic.code === "skill.delegation.owner.anchor.missing"
      && diagnostic.path === "skills/strict-spec-auto/SKILL.md"
      && diagnostic.actual === "strict-spec-archive"),
  "renaming the archive skill's tech-sync step breaks the archive-tech-sync delegation that relies on it",
  describeDiagnostics(archiveRenamedRun.diagnostics),
);
const archiveUnmodifiedRun = validateSkillsOverPackage("strict-spec-archive", archiveCheckpointSkillText);
context.assert(
  archiveUnmodifiedRun.status === 0 && archiveUnmodifiedRun.diagnostics.length === 0,
  "the same fixture root accepts the shipped archive skill, so the rejection above is about the renamed step",
  describeDiagnostics(archiveUnmodifiedRun.diagnostics),
);

// --- Delegated procedures ----------------------------------------------------------------------
// The bundled set validates cleanly with delegations in place, which is evidence about the set and
// not about the checker. Each category below is therefore fired once on realistic input, and the
// real orchestrating skill is driven through the shipped command with a restatement added back.

type DelegationModelModule = {
  parseDelegations: (content: string) => Array<{ obligation: string; owner: string }>;
  DELEGABLE_OBLIGATIONS: Record<string, { element: string; anchor: string }>;
  delegationDeclaration: (obligation: string, owner: string) => string;
  DELEGATED_PROCEDURES_HEADING: string;
  carriesAnchor: (content: string, anchor: string) => boolean;
};
type DelegationContentModule = {
  validateDelegations: (
    skillName: string,
    content: string,
    skillContents: ReadonlyMap<string, string>,
    skillPath: string,
    diagnostics: Array<{ code?: string; message?: string }>,
  ) => void;
};
const delegationModel = await loadDistModule<DelegationModelModule>("skills/model.js");
const delegationContent = await loadDistModule<DelegationContentModule>("skills/content.js");

// A delegation that resolves to nothing would be invisible if the parser simply found none, so the
// count is asserted rather than the validation result: a section that stopped parsing would leave
// every downstream check trivially satisfied.
const autoSkillText = readFileSync(path.join(ROOT, "skills", "strict-spec-auto", "SKILL.md"), "utf8");
const autoDelegations = delegationModel.parseDelegations(autoSkillText);
const bugfixSkillText = readFileSync(path.join(ROOT, "skills", "strict-spec-bugfix", "SKILL.md"), "utf8");
for (const [delegatingSkill, parsed] of [
  ["strict-spec-auto", autoDelegations],
  ["strict-spec-bugfix", delegationModel.parseDelegations(bugfixSkillText)],
] as const) {
  context.assert(
    parsed.length > 0 && parsed.every((entry) => entry.owner.startsWith("strict-")),
    `${delegatingSkill} declares delegations that the shipped parser recognizes`,
    `parsed ${parsed.length}: ${parsed.map((d) => `${d.obligation}->${d.owner}`).join(", ")}`,
  );
}

// A declaration says who owns a procedure, not when it runs, so a skill can carry a delegation that
// no step ever reaches — the reader learns the owner and is never sent there. The shipped checks do
// not see it: one resolves the declaration against the owner and one rejects a restatement, and both
// pass on a declaration the steps never mention. strict-spec-auto shipped in exactly that state for
// delta-artifact-authoring.
//
// The governed set is every skill that declares a delegation, found by scanning, so a skill that
// starts delegating later inherits the check rather than escaping a list. The question asked is the
// weakest one with no false positives — does the id appear in Steps at all — because both skills
// reach several procedures through an enumerated phrase that prefixes "delegated" only to the first
// id, and a matcher demanding "delegated <id>" per declaration fails on guidance that is correct.
const { DELEGATED_PROCEDURES_HEADING } = delegationModel;
// Everything after the declaration list, not the one section following it: strict-spec-auto declares
// its delegations above three sections that precede Steps, so slicing a single section reads the
// wrong one and reports every declaration unreached.
const unreachedDelegations = (skillText: string): string[] => {
  const sections = skillText.split(DELEGATED_PROCEDURES_HEADING)[1]?.split(/^## /m) ?? [];
  if (sections.length < 2) return [];
  const afterDeclarations = sections.slice(1).join("\n## ");
  return delegationModel.parseDelegations(skillText)
    .map(({ obligation }) => obligation)
    .filter((obligation) => !afterDeclarations.includes(obligation));
};
const delegatingSkillNames = strictSkillNames.filter((skillName) =>
  readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8").includes(DELEGATED_PROCEDURES_HEADING));
const skillsWithUnreachedDelegations = delegatingSkillNames
  .map((skillName) => ({
    skillName,
    unreached: unreachedDelegations(readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8")),
  }))
  .filter((entry) => entry.unreached.length > 0)
  .map((entry) => `${entry.skillName}: ${entry.unreached.join(", ")}`);
context.assert(
  delegatingSkillNames.length > 0 && skillsWithUnreachedDelegations.length === 0,
  "every delegation a bundled skill declares is named somewhere after its declaration list",
  `scanned ${delegatingSkillNames.length} delegating skills; unreached: ${skillsWithUnreachedDelegations.join("; ")}`,
);
// A scan observed only over compliant skills has not been observed at all: a split that read the
// wrong half, or a filter comparing the wrong field, reports zero unreached either way. The probe
// adds one synthetic declaration to each real skill in turn rather than building a synthetic skill,
// because a hand-built probe carries only the structure its author thought of. The first version of
// this probe placed the declarations directly above Steps and passed while the real scan was broken
// for strict-spec-auto, which declares its delegations above three sections that precede Steps.
const probeObligation = "probe-unreached-obligation";
const withSyntheticDeclaration = (skillText: string): string =>
  skillText.replace(
    `${DELEGATED_PROCEDURES_HEADING}\n`,
    `${DELEGATED_PROCEDURES_HEADING}\n\n- ${probeObligation}: owned by \`strict-spec-review\`\n`,
  );
const probeResults = delegatingSkillNames.map((skillName) => ({
  skillName,
  reported: unreachedDelegations(
    withSyntheticDeclaration(readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8")),
  ).join(","),
}));
const probeMisses = probeResults.filter((entry) => entry.reported !== probeObligation);
context.assert(
  probeResults.length > 0 && probeMisses.length === 0,
  "the reachability scan reports a declaration injected into each real skill, and nothing else",
  probeMisses.map((entry) => `${entry.skillName} -> ${entry.reported || "nothing"}`).join("; "),
);

// The task-order escape, proven through the shipped command on real input. strict-spec-propose
// directs task-list authoring, so removing its generate mapping must fail the scanned check, and
// adding a task-list-authoring delegation to that same content must clear it.
const proposeTaskSkill = readFileSync(path.join(ROOT, "skills", "strict-spec-propose", "SKILL.md"), "utf8");
// Every mapping that invokes generate is removed, including generate-delta-scene, because any of
// them satisfies the check by invoking the generate subcommand.
const withoutGenerateMapping = proposeTaskSkill
  .split("\n")
  .filter((line) => !/^generate[a-z-]*: strict-spec-cli generate /.test(line))
  .join("\n");
const strippedMapping = validateSkillsOverPackage("strict-spec-propose", withoutGenerateMapping);
context.assert(
  withoutGenerateMapping !== proposeTaskSkill
    && strippedMapping.status !== 0
    && strippedMapping.diagnostics.some((diagnostic) =>
      diagnostic.code === "skill.task_order.generate_mapping.missing"
        && diagnostic.path === "skills/strict-spec-propose/SKILL.md#commands"),
  "the task-order check fails a governed skill that neither maps generate nor delegates task-list authoring",
  describeDiagnostics(strippedMapping.diagnostics),
);
const withDelegation = withoutGenerateMapping.replace(
  "## Steps",
  `${delegationModel.DELEGATED_PROCEDURES_HEADING}\n\n- ${delegationModel.delegationDeclaration("task-list-authoring", "strict-spec-apply")}\n\n## Steps`,
);
const escapedMapping = validateSkillsOverPackage("strict-spec-propose", withDelegation);
context.assert(
  !escapedMapping.diagnostics.some((diagnostic) =>
    diagnostic.code === "skill.task_order.generate_mapping.missing"),
  "declaring a task-list-authoring delegation excuses the same skill from the generate mapping",
  describeDiagnostics(escapedMapping.diagnostics),
);


// The committed policy fixtures assert their seeded violation and nothing else, so a new per-skill
// check that reached them would fail the suite. They delegate nothing, which is why the rule does
// not govern them — asserted here rather than assumed, because two earlier checks did reach them.
for (const { pkg } of NEGATIVE_FIXTURES) {
  const fixtureText = readFileSync(path.join(POLICY_FIXTURE_ROOT, pkg, "SKILL.md"), "utf8");
  context.assert(
    delegationModel.parseDelegations(fixtureText).length === 0
      && !fixtureText.includes("## Delegated Procedures"),
    `policy fixture ${pkg} declares no delegation, so the delegation rule does not govern it`,
  );
}

/** Runs the delegation check over one synthetic package and returns the codes it reported. */
function delegationCodes(content: string, owners: Record<string, string>): string[] {
  const diagnostics: Array<{ code?: string }> = [];
  delegationContent.validateDelegations(
    "strict-spec-auto",
    content,
    new Map(Object.entries(owners)),
    "skills/strict-spec-auto/SKILL.md",
    diagnostics,
  );
  return diagnostics.map((diagnostic) => diagnostic.code ?? "");
}

const coveringOwner = "## Review Independence\n\nAny wording the owner chooses.\n";
const declare = (line: string) => `## Delegated Procedures\n\n${line}\n`;

const DELEGATION_CATEGORIES: { label: string; code: string; content: string; owners: Record<string, string> }[] = [
  {
    label: "a delegated-procedures section declaring nothing",
    code: "skill.delegation.section.empty",
    content: "## Delegated Procedures\n\nnothing is declared here.\n",
    owners: {},
  },
  {
    label: "an obligation id that is not delegable",
    code: "skill.delegation.obligation.unknown",
    content: declare("- not-a-real-obligation: owned by `strict-spec-review`"),
    owners: { "strict-spec-review": coveringOwner },
  },
  {
    label: "an owner with no package",
    code: "skill.delegation.owner.missing",
    content: declare("- review-independence: owned by `strict-spec-review`"),
    owners: {},
  },
  {
    label: "an owner carrying neither the anchor heading nor the anchor step label",
    code: "skill.delegation.owner.anchor.missing",
    content: declare("- review-independence: owned by `strict-spec-review`"),
    owners: { "strict-spec-review": "this skill states the procedure without its anchor\n" },
  },
  {
    label: "an owner carrying the anchor only as plain prose, not a heading or step label",
    code: "skill.delegation.owner.anchor.missing",
    content: declare("- implementation-order: owned by `strict-spec-apply`"),
    owners: { "strict-spec-apply": "Implement tasks in order whenever you can.\n" },
  },
  {
    label: "a delegating skill that also carries the anchor as its own section",
    code: "skill.delegation.restated",
    content: declare("- review-independence: owned by `strict-spec-review`")
      + "\n## Review Independence\n\nrestated here.\n",
    owners: { "strict-spec-review": coveringOwner },
  },
];

for (const { label, code, content, owners } of DELEGATION_CATEGORIES) {
  const codes = delegationCodes(content, owners);
  context.assert(
    codes.includes(code),
    `the delegation check reports ${code} for ${label}`,
    `got ${codes.join(", ") || "none"}`,
  );
}

// A resolving delegation must stay silent, or every assertion above would pass on a check that
// simply always fires. Both anchor forms are accepted, and the owner's wording around them is free.
context.assert(
  delegationCodes(declare("- review-independence: owned by `strict-spec-review`"), {
    "strict-spec-review": coveringOwner,
  }).length === 0,
  "a delegation whose owner carries the anchor as a level-two heading reports nothing",
);
context.assert(
  delegationCodes(declare("- implementation-order: owned by `strict-spec-apply`"), {
    "strict-spec-apply": "## Steps\n\n4. **Implement tasks in order** — any wording follows.\n",
  }).length === 0,
  "a delegation whose owner carries the anchor as a bold numbered-step label reports nothing",
);
// Naming the same step label in the delegating skill invokes the procedure rather than restating it.
context.assert(
  delegationCodes(
    declare("- implementation-order: owned by `strict-spec-apply`")
      + "\n## Steps\n\n5. **Implement tasks in order** — follow the delegated procedure.\n",
    { "strict-spec-apply": "## Steps\n\n4. **Implement tasks in order** — owner text.\n" },
  ).length === 0,
  "a delegating skill naming the anchor as its own step label is not reported as restating it",
);
// Every bundled delegation resolves to an anchor its owner actually carries in repository state.
const delegationAnchorMisses: string[] = [];
for (const skillName of strictSkillNames) {
  const text = readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8");
  for (const { obligation, owner } of delegationModel.parseDelegations(text)) {
    const anchor = delegationModel.DELEGABLE_OBLIGATIONS[obligation]?.anchor;
    const ownerText = readFileSync(path.join(ROOT, "skills", owner, "SKILL.md"), "utf8");
    const carried = anchor !== undefined && delegationModel.carriesAnchor(ownerText, anchor);
    if (!carried) delegationAnchorMisses.push(`${skillName}: ${obligation} -> ${owner}`);
  }
}
context.assert(
  delegationAnchorMisses.length === 0,
  "every bundled delegation names an owner that carries the obligation's anchor",
  delegationAnchorMisses.join("; "),
);

// The negative case over the real skill. The restatement is counted in normalized text rather than
// raw text, because the shipped check normalizes before matching: a literal count would disagree
// with the checker wherever the author wrapped the phrase, and the failure would read as a broken
// expectation rather than a broken probe.
const restatedAuto = `${autoSkillText}\n## Review Independence\n\nrestated on purpose.\n`;
const normalizedRestatementCount =
  restatedAuto.replace(/\s+/g, " ").split("## Review Independence").length - 1;
context.assert(
  normalizedRestatementCount === 1,
  "the restatement probe adds exactly one occurrence to the real orchestrating skill",
  `normalized occurrences: ${normalizedRestatementCount}`,
);
const restatedRun = validateSkillsOverPackage("strict-spec-auto", restatedAuto);
context.assert(
  restatedRun.status !== 0
    && restatedRun.diagnostics.some((diagnostic) => diagnostic.code === "skill.delegation.restated"),
  "shipped validate-skills rejects the real orchestrating skill when a delegated procedure is restated",
  describeDiagnostics(restatedRun.diagnostics),
);
const unmodifiedRun = validateSkillsOverPackage("strict-spec-auto", autoSkillText);
// Each blocking gate must stay its own labelled step: relabelling one fails, the others still pass.
for (const gate of ["Review", "Archive"]) {
  const gateless = validateSkillsOverPackage("strict-spec-auto", autoSkillText.replace(`**${gate}**`, "**Proceed**"));
  context.assert(
    gateless.status !== 0
      && gateless.diagnostics.some(
        (diagnostic) =>
          diagnostic.code === "skill.core.required_step.missing"
          && diagnostic.path === "skills/strict-spec-auto/SKILL.md"
          && (diagnostic.expected ?? "").includes(gate),
      ),
    `strict-spec-auto without its ${gate} step fails with a required-step diagnostic`,
    describeDiagnostics(gateless.diagnostics),
  );
}
context.assert(
  unmodifiedRun.status === 0 && unmodifiedRun.diagnostics.length === 0,
  "the same package validates cleanly without the restatement, attributing the failure to it",
  `status ${unmodifiedRun.status}; ${describeDiagnostics(unmodifiedRun.diagnostics)}`,
);

// Delegation moves where a procedure is stated; it must not move a gate or drop a capability. The
// orchestrating skill's three stop points and the increments no owning skill carries are asserted
// directly, because the delegation check can only prove the owner states the delegated procedure —
// it is silent about anything the delegating skill stopped saying that nobody else says.
const normalizedAuto = autoSkillText.replace(/\s+/g, " ");
// Identifiers rather than sentences: the interrogation delegation, the open-question list, and the
// archive-time checkpoint delegation must each still be named by the orchestrating skill.
const AUTO_STOP_POINTS: Array<[string, string]> = [
  ["the requirement-interrogation checkpoint", "delegated requirement-interrogation procedure"],
  ["a non-empty open question list", "`questions.yaml.open`"],
  ["the archive-time technical-standard confirmation", "delegated archive-tech-sync"],
];
for (const [label, phrase] of AUTO_STOP_POINTS) {
  context.assert(
    normalizedAuto.includes(phrase.replace(/\s+/g, " ")),
    `the orchestrating skill still stops at ${label} after delegating its phase procedures`,
    phrase,
  );
}

// Step labels and identifiers rather than sentences: each increment is located by the step that
// carries it or the field, section, or command it names; its wording is reviewed, not pinned.
const AUTO_ONLY_INCREMENTS: Array<[string, string]> = [
  ["resetting context from targeted files", "Reset context from targeted files"],
  ["resuming a populated scaffold", "Propose or resume the change"],
  ["carrying roadmap planned-change provenance forward", "`depends_on`"],
  ["reusing regression evidence only on an exact command match", "complete project regression command"],
  ["the lint task ordering", "lint Testing task"],
  ["the push hand-off it never runs", "never run `git push`"],
];
for (const [label, phrase] of AUTO_ONLY_INCREMENTS) {
  const statedByAnOwner = autoDelegations
    .map((entry) => readFileSync(path.join(ROOT, "skills", entry.owner, "SKILL.md"), "utf8"))
    .some((text) => text.replace(/\s+/g, " ").includes(phrase.replace(/\s+/g, " ")));
  context.assert(
    normalizedAuto.includes(phrase.replace(/\s+/g, " ")),
    `the orchestrating skill retains ${label}, which no owning skill carries`,
    `${phrase} (stated by an owner: ${statedByAnOwner})`,
  );
}

// The contract the change promised to leave alone. A delegation that quietly downgraded the skill
// from unattended would be a behavior change wearing a refactor's clothes.
context.assert(
  autoSkillText.includes("without extra confirmation unless open questions block progress"),
  "the orchestrating skill's unattended end-to-end description is unchanged by delegation",
);

// The absent-reference diagnostic has to locate the reference, not just name the file: a skill names
// many things, and a reader given only the path has to search for the one that no longer resolves.
const absentReferenceText = readFileSync(
  path.join(GUIDANCE_FIXTURE_ROOT, "strict-spec-fixture-absent-skill-reference", "SKILL.md"),
  "utf8",
);
const absentReferenceLine = absentReferenceText
  .split("\n")
  .findIndex((line) => line.includes("when the roadmap needs reconciling")) + 1;
const absentReferenceRun = validateSkillsOverPackage(
  "strict-spec-fixture-absent-skill-reference",
  absentReferenceText,
);
context.assert(
  absentReferenceRun.diagnostics[0]?.path
    === `skills/strict-spec-fixture-absent-skill-reference/SKILL.md:${absentReferenceLine}`
    && (absentReferenceRun.diagnostics[0]?.message ?? "").includes("strict-roadmap-sync"),
  "the absent-reference diagnostic carries the fixture path, the reference line, and the missing skill name",
  `${absentReferenceRun.diagnostics[0]?.path}: ${absentReferenceRun.diagnostics[0]?.message}`,
);

// --- Collapsed shared-guidance checks --------------------------------------------------------
// Both checks below govern text this same change rewrote across every bundled skill, so a green
// run over that text proves nothing on its own. Each element is therefore removed from a real
// bundled skill and the shipped command is observed to fail, which is what separates an enforced
// requirement from a deleted one.

type SkillsModelModule = {
  SHARED_GUIDANCE_IDENTIFIERS: ReadonlyArray<string>;
  REVIEW_INDEPENDENCE_HEADING: string;
  REVIEW_INDEPENDENCE_SKILLS: ReadonlyArray<string>;
};
const skillsModel = (await loadDistModule("skills/model.js")) as SkillsModelModule;

const PROBE_SKILL = "strict-spec-apply";
const probeSkillText = readFileSync(path.join(ROOT, "skills", PROBE_SKILL, "SKILL.md"), "utf8");

// Skills wrap prose, so a snippet the checks match after whitespace normalization is usually split
// across two lines in the file. Probes that edit the raw text must therefore match the same way, or
// they silently change nothing and the negative case passes for the wrong reason.
const escapeForRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const flexibleWhitespace = (text: string): RegExp =>
  new RegExp(text.split(/\s+/).map(escapeForRegExp).join("\\s+"), "gi");

// The control: the unmodified skill must validate cleanly, or every failure below is attributable
// to something other than the element removed from it.
const probeControl = validateSkillsOverPackage(PROBE_SKILL, probeSkillText);
context.assert(
  probeControl.status === 0 && probeControl.diagnostics.length === 0,
  "the unmodified probe skill validates cleanly, so the removals below are the only variable",
  `status ${probeControl.status}; ${describeDiagnostics(probeControl.diagnostics)}`,
);

const SHARED_GUIDANCE_HEADING = "## Shared Guidance";
context.assert(
  skillsModel.SHARED_GUIDANCE_IDENTIFIERS.length > 0,
  "the shared-guidance identifier list is not empty, so the probes below are not vacuous",
);
const guidanceSectionOf = (text: string): string => {
  const start = text.indexOf(SHARED_GUIDANCE_HEADING);
  const end = text.indexOf("\n## ", start + SHARED_GUIDANCE_HEADING.length);
  return text.slice(start, end);
};

// Every bundled skill carries the one-sentence section naming check-workflow-state, and none keeps
// a retired per-skill language or authoring section.
const sentenceCount = (prose: string): number =>
  (prose.replace(/`[^`]*`/g, "CODE").replace(/\b(e\.g|i\.e|etc|vs|cf)\./g, "$1").match(/[.!?](\s|$)/g) ?? []).length;
const guidanceGaps = strictSkillNames.filter((skillName) => {
  const text = readFileSync(path.join(ROOT, "skills", skillName, "SKILL.md"), "utf8");
  const section = guidanceSectionOf(text).replace(/\s+/g, " ");
  return !text.includes(SHARED_GUIDANCE_HEADING)
    || text.split(SHARED_GUIDANCE_HEADING).length !== 2
    || sentenceCount(section.slice(SHARED_GUIDANCE_HEADING.length)) !== 1
    || !section.includes("strict-spec-cli check-workflow-state")
    || text.includes("## Preferred Human Language")
    || text.includes("## CLI-Only YAML Authoring Protocol");
});
context.assert(
  guidanceGaps.length === 0,
  "[req:cli-foundation#all-skills-preferred-human-language-guidance] every bundled skill carries exactly one single-sentence Shared Guidance section naming check-workflow-state and no retired section",
  guidanceGaps.join(", "),
);

for (const identifier of skillsModel.SHARED_GUIDANCE_IDENTIFIERS) {
  const section = guidanceSectionOf(probeSkillText);
  const withoutIdentifier = probeSkillText.replace(section, section.replace(flexibleWhitespace(identifier), "the workflow check"));
  context.assert(
    withoutIdentifier !== probeSkillText,
    `the probe skill's shared-guidance sentence names ${identifier}, so removing it is a real change`,
  );
  const probed = validateSkillsOverPackage(PROBE_SKILL, withoutIdentifier);
  context.assert(
    probed.status !== 0
      && probed.diagnostics.some((diagnostic) => diagnostic.code === "skill.shared_guidance.element.missing"
        && (diagnostic as { path?: string }).path === `skills/${PROBE_SKILL}/SKILL.md`),
    `[req:cli-foundation#all-skills-preferred-human-language-guidance] removing ${identifier} makes validate-skills report the missing shared-guidance identifier`,
    `status ${probed.status}; ${describeDiagnostics(probed.diagnostics)}`,
  );
}

// The sentence around the identifier is free: rewording it passes.
const rewordedGuidance = probeSkillText.replace(
  guidanceSectionOf(probeSkillText),
  `${SHARED_GUIDANCE_HEADING}\n\nStart with \`strict-spec-cli check-workflow-state\`, which names the language to write in, and run \`strict-spec-cli yaml-authoring-protocol <artifact-kind>\` before writing \`change-planning-state\`.\n`,
);
const rewordedGuidanceProbe = validateSkillsOverPackage(PROBE_SKILL, rewordedGuidance);
context.assert(
  rewordedGuidance !== probeSkillText
    && rewordedGuidanceProbe.status === 0 && rewordedGuidanceProbe.diagnostics.length === 0,
  "a reworded one-sentence shared-guidance section naming check-workflow-state validates cleanly",
  `status ${rewordedGuidanceProbe.status}; ${describeDiagnostics(rewordedGuidanceProbe.diagnostics)}`,
);

// Deleting the whole section must fail too, so the collapsed sentence cannot be dropped entirely.
const guidanceStart = probeSkillText.indexOf(SHARED_GUIDANCE_HEADING);
const guidanceEnd = probeSkillText.indexOf("\n## ", guidanceStart + SHARED_GUIDANCE_HEADING.length);
const withoutGuidanceSection = probeSkillText.slice(0, guidanceStart) + probeSkillText.slice(guidanceEnd + 1);
const guidanceSectionRemoved = validateSkillsOverPackage(PROBE_SKILL, withoutGuidanceSection);
context.assert(
  guidanceSectionRemoved.diagnostics.some((diagnostic) => diagnostic.code === "skill.shared_guidance.section.missing"),
  "deleting the shared-guidance section makes validate-skills report the missing section",
  describeDiagnostics(guidanceSectionRemoved.diagnostics),
);

// Restoring a retired per-skill section must fail, or the boilerplate can grow straight back.
for (const retired of ["## Preferred Human Language", "## CLI-Only YAML Authoring Protocol"]) {
  const restored = probeSkillText.replace("## Steps", `${retired}\n\nWrite in the configured language.\n\n## Steps`);
  const restoredProbe = validateSkillsOverPackage(PROBE_SKILL, restored);
  context.assert(
    restored !== probeSkillText
      && restoredProbe.status !== 0
      && restoredProbe.diagnostics.some((diagnostic) => diagnostic.code === "skill.shared_guidance.retired_section"
        && (diagnostic as { path?: string }).path === `skills/${PROBE_SKILL}/SKILL.md`),
    `[req:cli-foundation#all-skills-preferred-human-language-guidance] restoring the retired ${retired.slice(3)} section makes validate-skills report it`,
    describeDiagnostics(restoredProbe.diagnostics),
  );
}

// An ordinary abbreviation inside that one sentence is not a second sentence, and a genuine second
// sentence in the same position, with the same terminator, is still reported.
const guidanceSentenceEnd = flexibleWhitespace("for that kind and follow it.");
const abbreviatedGuidance = probeSkillText.replace(
  guidanceSentenceEnd,
  "for that kind and follow it, e.g. when recording a task.",
);
context.assert(
  abbreviatedGuidance !== probeSkillText,
  "the abbreviation probe found the shared-guidance sentence to extend",
);
const abbreviatedProbe = validateSkillsOverPackage(PROBE_SKILL, abbreviatedGuidance);
context.assert(
  abbreviatedProbe.status === 0 && abbreviatedProbe.diagnostics.length === 0,
  "[req:cli-foundation#all-skills-preferred-human-language-guidance] an abbreviation inside the shared-guidance sentence is not counted as a sentence end",
  `status ${abbreviatedProbe.status}; ${describeDiagnostics(abbreviatedProbe.diagnostics)}`,
);
const secondSentenceGuidance = probeSkillText.replace(
  guidanceSentenceEnd,
  "for that kind and follow it. Restate that rule in your own words first.",
);
const secondSentenceProbe = validateSkillsOverPackage(PROBE_SKILL, secondSentenceGuidance);
context.assert(
  secondSentenceGuidance !== probeSkillText
    && secondSentenceProbe.status !== 0
    && secondSentenceProbe.diagnostics.some(
      (diagnostic) => diagnostic.code === "skill.shared_guidance.not_single_sentence",
    ),
  "[req:cli-foundation#all-skills-preferred-human-language-guidance] a genuine second shared-guidance sentence is still reported after the abbreviation mask",
  describeDiagnostics(secondSentenceProbe.diagnostics),
);

// --- Review independence ----------------------------------------------------------------------
// The review-independence contract is guidance the agent reviewing a change reads about reviewing
// that change, so the check's subject is text this repository writes about itself. Scope therefore
// comes from an explicit skill-name list rather than a content scan: a scan would read what the
// section put there, and deleting the section from a skill would drop it out of scope instead of
// failing it. The probes below drive the shipped validate-skills command over each governed skill.

context.assert(
  skillsModel.REVIEW_INDEPENDENCE_SKILLS.length > 0
    && skillsModel.REVIEW_INDEPENDENCE_SKILLS.includes("strict-spec-bugfix"),
  "the review-independence governed set is not empty and includes strict-spec-bugfix",
);

// The governed set is enumerated rather than scanned, for the reason recorded in design.yaml, so
// the staleness a scan would have caught is bounded here instead: a name that no longer resolves to
// a package has fallen out of scope silently, which reads exactly like compliance.
const unresolvedReviewSkills = skillsModel.REVIEW_INDEPENDENCE_SKILLS
  .filter((skillName) => !strictSkillNames.includes(skillName));
context.assert(
  unresolvedReviewSkills.length === 0,
  "every skill named in the review-independence governed set resolves to a package under skills/",
  unresolvedReviewSkills.join(", "),
);

// A governed skill satisfies the contract by stating it or by delegating it to the skill that owns
// it, so the removal probes below run over the skills that state it. The delegating ones are not
// dropped from the check: each is asserted to declare a delegation the resolver accepts, and the
// delegation check's own negative cases prove an unresolved delegation fails. Partitioning here
// rather than shrinking the governed list keeps a skill that silently stops doing either from
// passing by absence.
const statingReviewSkills: string[] = [];
for (const reviewSkill of skillsModel.REVIEW_INDEPENDENCE_SKILLS) {
  const text = readFileSync(path.join(ROOT, "skills", reviewSkill, "SKILL.md"), "utf8");
  const delegations = delegationModel.parseDelegations(text)
    .filter((entry) => entry.obligation === "review-independence");
  if (delegations.length === 0) {
    statingReviewSkills.push(reviewSkill);
    continue;
  }
  const owner = delegations[0]!.owner;
  const ownerText = readFileSync(path.join(ROOT, "skills", owner, "SKILL.md"), "utf8");
  context.assert(
    ownerText.includes(skillsModel.REVIEW_INDEPENDENCE_HEADING),
    `${reviewSkill} delegates review independence to ${owner}, which carries the review-independence section`,
  );
}

context.assert(
  statingReviewSkills.length > 0,
  "at least one governed skill still states the review-independence contract, so the removal probes below are not vacuous",
);

for (const reviewSkill of statingReviewSkills) {
  const reviewSkillText = readFileSync(path.join(ROOT, "skills", reviewSkill, "SKILL.md"), "utf8");

  // The control: without it, a failure below could be attributable to anything else in the file.
  const reviewControl = validateSkillsOverPackage(reviewSkill, reviewSkillText);
  context.assert(
    reviewControl.status === 0 && reviewControl.diagnostics.length === 0,
    `the unmodified ${reviewSkill} skill validates cleanly, so the removals below are the only variable`,
    `status ${reviewControl.status}; ${describeDiagnostics(reviewControl.diagnostics)}`,
  );

  // Deleting the section must fail, or the whole contract can be dropped in one edit.
  const sectionStart = reviewSkillText.indexOf(skillsModel.REVIEW_INDEPENDENCE_HEADING);
  const sectionEnd = reviewSkillText.indexOf(
    "\n## ",
    sectionStart + skillsModel.REVIEW_INDEPENDENCE_HEADING.length,
  );
  context.assert(
    sectionStart !== -1 && sectionEnd !== -1,
    `${reviewSkill} carries a review-independence section for the removal probe to delete`,
  );
  const withoutSection = reviewSkillText.slice(0, sectionStart) + reviewSkillText.slice(sectionEnd + 1);
  const sectionRemoved = validateSkillsOverPackage(reviewSkill, withoutSection);
  context.assert(
    sectionRemoved.status !== 0
      && sectionRemoved.diagnostics.some((diagnostic) =>
        diagnostic.code === "skill.review_independence.heading.missing"
        && diagnostic.path === `skills/${reviewSkill}/SKILL.md`),
    `deleting the review-independence section from ${reviewSkill} makes validate-skills report it and name the skill`,
    `status ${sectionRemoved.status}; ${describeDiagnostics(sectionRemoved.diagnostics)}`,
  );

  // The same deletion leaves every skill delegating review independence to this one without an
  // anchor to resolve to, so each delegator is named too.
  for (const delegator of skillsModel.REVIEW_INDEPENDENCE_SKILLS.filter((name) => !statingReviewSkills.includes(name))) {
    context.assert(
      sectionRemoved.diagnostics.some((diagnostic) =>
        diagnostic.code === "skill.delegation.owner.anchor.missing"
        && diagnostic.path === `skills/${delegator}/SKILL.md`),
      `deleting the review-independence section from ${reviewSkill} reports ${delegator}'s delegation as unresolved`,
      describeDiagnostics(sectionRemoved.diagnostics),
    );
  }

  // Rewording the section's body under the same heading passes: the contract is reviewed, not pinned.
  const rewordedReview = reviewSkillText.slice(0, sectionStart)
    + `${skillsModel.REVIEW_INDEPENDENCE_HEADING}\n\nReconstruct the requirement first, then judge the code against it.\n`
    + reviewSkillText.slice(sectionEnd);
  const rewordedReviewRun = validateSkillsOverPackage(reviewSkill, rewordedReview);
  context.assert(
    rewordedReviewRun.status === 0 && rewordedReviewRun.diagnostics.length === 0,
    `rewording the review-independence section of ${reviewSkill} under the same heading validates cleanly`,
    `status ${rewordedReviewRun.status}; ${describeDiagnostics(rewordedReviewRun.diagnostics)}`,
  );
}

// A skill outside the governed list must not be dragged in by prose that merely looks like review
// guidance, or the explicit scope would be doing nothing that a content scan was not already doing.
const ungovernedWithReviewProse = probeSkillText.replace(
  "## Steps\n",
  "## Steps\n\nRead the changed files and report a verdict for each acceptance item.\n",
);
const ungovernedProbe = validateSkillsOverPackage(PROBE_SKILL, ungovernedWithReviewProse);
context.assert(
  !ungovernedProbe.diagnostics.some((diagnostic) => diagnostic.code?.startsWith("skill.review_independence.")),
  "a skill outside the review-independence list is not brought into scope by review-shaped prose",
  describeDiagnostics(ungovernedProbe.diagnostics),
);

// strict-spec-bugfix reaches review independence through its delegation, so dropping that line with
// no section in its place must fail and name the skill.
const BUGFIX_SKILL = "strict-spec-bugfix";
const bugfixReviewSkillText = readFileSync(path.join(ROOT, "skills", BUGFIX_SKILL, "SKILL.md"), "utf8");
const bugfixReviewControl = validateSkillsOverPackage(BUGFIX_SKILL, bugfixReviewSkillText);
context.assert(
  bugfixReviewControl.status === 0 && bugfixReviewControl.diagnostics.length === 0,
  "the unmodified strict-spec-bugfix skill validates cleanly, so the removal below is the only variable",
  `status ${bugfixReviewControl.status}; ${describeDiagnostics(bugfixReviewControl.diagnostics)}`,
);
const bugfixWithoutReviewDelegation = bugfixReviewSkillText
  .split("\n")
  .filter((line) => !line.startsWith("- review-independence: owned by"))
  .join("\n");
const bugfixDelegationRemoved = validateSkillsOverPackage(BUGFIX_SKILL, bugfixWithoutReviewDelegation);
context.assert(
  bugfixWithoutReviewDelegation !== bugfixReviewSkillText
    && bugfixDelegationRemoved.status !== 0
    && bugfixDelegationRemoved.diagnostics.some((diagnostic) =>
      diagnostic.code === "skill.review_independence.heading.missing"
      && diagnostic.path === `skills/${BUGFIX_SKILL}/SKILL.md`),
  "removing the review-independence delegation from strict-spec-bugfix makes validate-skills report it and name the skill",
  `status ${bugfixDelegationRemoved.status}; ${describeDiagnostics(bugfixDelegationRemoved.diagnostics)}`,
);

// --- Exception audit -------------------------------------------------------------------------
// Every check above can be silenced by an exemption, and an exemption that nobody enumerates is
// indistinguishable from compliance: both report zero findings. The audit makes the exceptions
// themselves the subject, so one cannot be added without a reason or quietly stop applying.

context.assert(
  policy.EXEMPT_PATH_PREFIXES.length > 0,
  "the policy declares at least one exempt path prefix, so the audit below is not vacuous",
);

for (const { prefix, reason } of policy.EXEMPT_PATH_PREFIXES) {
  context.assert(
    reason.trim().length > 0,
    `the '${prefix}' path exemption records why it is exempt`,
  );
  // An exemption is only real while it still fires. Probing it with a path underneath the prefix
  // catches one that has been narrowed or misspelled into never matching anything.
  context.assert(
    policy.exemptPathReason(`${prefix}probe/example.md`) === reason,
    `the '${prefix}' path exemption still applies to paths beneath it`,
    String(policy.exemptPathReason(`${prefix}probe/example.md`)),
  );
}

// A path outside every prefix must not come back exempt, or the audit above would pass against an
// exemption that swallowed the whole repository.
context.assert(
  policy.exemptPathReason("src/cli-only-yaml-policy.ts") === undefined,
  "a governed source path is not reported as exempt",
);

// The generated-document skip is the other way a surface leaves the policy's scope. It is keyed on
// a banner, so both directions are probed: the banner exempts, and its absence does not.
context.assert(
  policy.GENERATED_DOCUMENT_BANNER.trim().length > 0
    && policy.isGeneratedDocument(`# Title\n\n${policy.GENERATED_DOCUMENT_BANNER}\n\nBody.`)
    && !policy.isGeneratedDocument("# Title\n\nHand-authored guidance.\n"),
  "the generated-document exemption applies to banner-marked text and to nothing else",
);

// Registered writers are the third exception: a module writing YAML is permitted only because the
// inventory names it. Each registration must still resolve to a file, so a deleted or renamed
// module cannot leave a permanent hole in the allowlist.
const registeredWriters = [...registry.registeredWriterPaths].sort();
context.assert(
  registeredWriters.length > 0,
  "the inventory registers at least one permitted YAML writer",
);
const staleRegistrations = registeredWriters.filter(
  (writerPath) => !writerPath.includes("*") && !existsSync(path.join(ROOT, writerPath)),
);
context.assert(
  staleRegistrations.length === 0,
  "every registered YAML writer path still resolves to a file in the repository",
  staleRegistrations.join(", "),
);

// Finally, the src scan must report every suppression it applied rather than dropping it, so the
// count of silenced matches is observable instead of implicit.
context.assert(
  sourceScan.suppressions.length > 0
    && sourceScan.suppressions.every(
      (entry) => entry.suppressedBy.trim().length > 0 && registry.registeredWriterPaths.has(entry.file),
    ),
  "every suppressed source-writer match names its reason and the registration that silenced it",
  sourceScan.suppressions
    .filter((entry) => !registry.registeredWriterPaths.has(entry.file))
    .map((entry) => entry.file)
    .join(", "),
);


{
  /**
   * Scene-first requirement routing, proven through the shipped command rather than by reading the
   * guidance this change also wrote.
   *
   * Every negative case below removes one element from the real committed skill text and runs
   * `validate-skills` over a realistic skill set, so the failure is attributable to that element.
   * The positive control is the same command over the unmodified text: the whole-set run asserted
   * earlier in this suite reports zero diagnostics, and each probe reruns it with one removal.
   */
  const sceneGuidanceSkills = [
    "strict-spec-propose",
    "strict-spec-brainstorm",
    "strict-spec-apply",
    "strict-spec-review",
    "strict-spec-specs",
    "strict-spec-archive",
    "strict-spec-auto",
    "strict-scene-edit",
  ] as const;

  const sceneSkillText = Object.fromEntries(
    sceneGuidanceSkills.map((name) => [name, readFileSync(path.join(ROOT, "skills", name, "SKILL.md"), "utf8")]),
  ) as Record<(typeof sceneGuidanceSkills)[number], string>;

  // One removal per structural category the routing relies on: a required section heading, a
  // required command entry, and a delegation declaration.
  const sceneRemovalProbes: Array<{
    pkg: (typeof sceneGuidanceSkills)[number];
    remove: string;
    replacement: string;
    code: string;
    expectedIn: string;
    label: string;
  }> = [
    {
      pkg: "strict-spec-propose",
      remove: "## Scene-First Requirement Routing\n",
      replacement: "## Scenes\n",
      code: "skill.scene_first_routing.heading.missing",
      expectedIn: "## Scene-First Requirement Routing",
      label: "the scene-first routing section",
    },
    {
      pkg: "strict-spec-propose",
      remove: "scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]\n",
      replacement: "",
      code: "skill.core.command.missing",
      expectedIn: "strict-spec-cli scene-status",
      label: "the scene status command mapping",
    },
    {
      pkg: "strict-spec-brainstorm",
      remove: "- scene-first-routing: owned by `strict-spec-propose`\n",
      replacement: "",
      code: "skill.scene_first_routing.heading.missing",
      expectedIn: "## Scene-First Requirement Routing",
      label: "the delegation to the routing's owner",
    },
    {
      pkg: "strict-spec-auto",
      remove: "scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]\n",
      replacement: "",
      code: "skill.core.command.missing",
      expectedIn: "strict-spec-cli scene-status",
      label: "the scene status command mapping",
    },
    {
      pkg: "strict-scene-edit",
      remove: "scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]\n",
      replacement: "",
      code: "skill.planning.command.missing",
      expectedIn: "strict-spec-cli scene-status",
      label: "the scene status command mapping",
    },
  ];

  for (const probe of sceneRemovalProbes) {
    const original = sceneSkillText[probe.pkg];
    context.assert(
      original.includes(probe.remove),
      `the scene probe for ${probe.label} matches committed ${probe.pkg} text`,
      probe.remove,
    );
    const probed = validateSkillsOverPackage(probe.pkg, original.replace(probe.remove, probe.replacement));
    context.assert(
      probed.status !== 0 && probed.diagnostics.some((diagnostic) =>
        diagnostic.code === probe.code
        && diagnostic.path?.startsWith(`skills/${probe.pkg}/SKILL.md`)
        && (diagnostic.expected ?? "").includes(probe.expectedIn)),
      `shipped validate-skills reports ${probe.pkg} losing ${probe.label}`,
      describeDiagnostics(probed.diagnostics),
    );
  }

  // The positive control for the same probes: the committed text, run through the same command,
  // reports nothing. Without it a removal probe could be passing on an unrelated defect.
  for (const pkg of sceneGuidanceSkills) {
    const control = validateSkillsOverPackage(pkg, sceneSkillText[pkg]);
    context.assert(
      control.status === 0 && control.diagnostics.length === 0,
      `shipped validate-skills accepts the committed ${pkg} scene guidance`,
      describeDiagnostics(control.diagnostics),
    );
  }

  /**
   * The expectation registry and the packages it governs, cross-checked in both directions, so a
   * skill that gained scene guidance without an expectation and an expectation naming a package
   * this suite never exercises both fail.
   */
  const sceneModel = await loadDistModule<SceneSkillModelModule>("skills/model.js");
  const sceneStatusCommand = sceneModel.SCENE_STATUS_COMMAND;
  // The expectation maps are unioned rather than read one at a time: which map a package sits in
  // is a grouping detail, and reading only one would silently exempt every package in the others.
  const registrySceneSkills = [
    sceneModel.CORE_STRICT_SKILL_EXPECTATIONS,
    sceneModel.PLANNING_STRICT_SKILL_EXPECTATIONS,
    sceneModel.ROADMAP_STRICT_SKILL_EXPECTATIONS,
  ]
    .flatMap((expectations) => Object.entries(expectations))
    .filter(([, expectation]) => Object.values(expectation.requiredCommands ?? {}).includes(sceneStatusCommand))
    .map(([name]) => name)
    .sort();
  // Every exercised package, strict-spec-archive included, maps the scene-status command.
  const assertedSceneSkills = [...sceneGuidanceSkills].sort();
  context.assert(
    registrySceneSkills.join(",") === assertedSceneSkills.join(","),
    "every package the scene-status expectation governs is exercised here, and no exercised package lacks it",
    `${registrySceneSkills.join(", ")} vs ${assertedSceneSkills.join(", ")}`,
  );

  /**
   * The family-prefix registry. Registering `strict-scene-` in one place is what makes the package
   * above valid at all, so the negative case is a package carrying no registered prefix: it must
   * still be reported, and the report must name the registered families rather than a stale copy.
   */
  context.assert(
    sceneModel.STRICT_SKILL_NAME_PREFIXES.includes("strict-scene-")
      && sceneModel.hasStrictSkillNamePrefix("strict-scene-edit")
      && !sceneModel.hasStrictSkillNamePrefix("scene-edit"),
    "the shared prefix registry recognizes the scene family and still rejects an unprefixed name",
    sceneModel.STRICT_SKILL_NAME_PREFIXES.join(", "),
  );
  // The delegated-procedure owner pattern is the fourth site the registry feeds, and no bundled
  // skill delegates to the scene family today, so it would otherwise go unexercised. Redirecting a
  // committed delegation to the scene package must make the owner resolve to it: a pattern that did
  // not recognize the family would ignore the line entirely and report nothing about that owner.
  const sceneOwnedDelegation = validateSkillsOverPackage(
    "strict-spec-brainstorm",
    sceneSkillText["strict-spec-brainstorm"].replace(
      "- requirement-interrogation: owned by `strict-spec-propose`",
      "- requirement-interrogation: owned by `strict-scene-edit`",
    ),
  );
  context.assert(
    sceneOwnedDelegation.status !== 0 && sceneOwnedDelegation.diagnostics.some((diagnostic) =>
      diagnostic.code === "skill.delegation.owner.anchor.missing"
      && diagnostic.actual === "strict-scene-edit"),
    "a delegation naming a scene-family owner resolves to that owner rather than going unparsed",
    describeDiagnostics(sceneOwnedDelegation.diagnostics),
  );

  const unregisteredFamilyRoot = mkdtempSync(path.join(os.tmpdir(), "strict-skill-unregistered-family-"));
  try {
    const marketplaceEntries = seedBundledSkillPackages(unregisteredFamilyRoot);
    const strayDir = path.join(unregisteredFamilyRoot, "skills", "loose-scene-edit");
    mkdirSync(strayDir, { recursive: true });
    symlinkSync("../../dist/scripts", path.join(strayDir, "scripts"));
    copyFileSync(
      path.join(ROOT, "skills", "strict-scene-edit", "SKILL.md"),
      path.join(strayDir, "SKILL.md"),
    );
    marketplaceEntries.push({ name: "loose-scene-edit", family: "loose" });
    writeFileSync(
      path.join(unregisteredFamilyRoot, "skills", "marketplace.json"),
      JSON.stringify(
        { schema: "strict-spec-driven/skill-marketplace/v1", namespace: "strict-spec-driven", skills: marketplaceEntries },
        null,
        2,
      ) + "\n",
      "utf8",
    );
    const strayResult = cli(["validate-skills"], { cwd: unregisteredFamilyRoot });
    const strayDiagnostics = (JSON.parse(strayResult.stdout.trim()) as { diagnostics?: SkillDiagnostic[] }).diagnostics ?? [];
    const directoryDiagnostic = strayDiagnostics.find((diagnostic) => diagnostic.code === "skill.directory.legacy_name");
    const marketplaceDiagnostic = strayDiagnostics.find(
      (diagnostic) => diagnostic.code === "skills.marketplace.skills.entry.name.legacy",
    );
    context.assert(
      strayResult.status !== 0
        && directoryDiagnostic !== undefined
        && marketplaceDiagnostic !== undefined
        && directoryDiagnostic.expected === sceneModel.STRICT_SKILL_NAME_PREFIX_EXPECTATION
        && marketplaceDiagnostic.expected === sceneModel.STRICT_SKILL_NAME_PREFIX_EXPECTATION,
      "both name checks reject an unregistered family and report the shared registry's prefixes",
      describeDiagnostics(strayDiagnostics),
    );
  } finally {
    rmSync(unregisteredFamilyRoot, { recursive: true, force: true });
  }

  /**
   * Operator documentation. The scan derives its files from the repository paths the change
   * declares it updated rather than from the text it inserted, and each required phrase is asserted
   * on normalized whitespace so a line wrap cannot defeat it.
   */
  const sceneDocChecks: Array<{ file: string; phrases: string[] }> = [
    {
      file: "README.md",
      phrases: [
        "## Scene-First Requirement Routing",
        "mandatory as a question and optional as an artifact",
        "before the delta spec",
        "triggered by the presence of a scene, never by the presence of a spec",
        "`/strict-scene-edit`",
      ],
    },
    {
      file: "README.zh.md",
      phrases: [
        "## 场景优先的需求路由",
        "提问强制、工件可选",
        "写在 delta spec 之前",
        "检查由场景的存在触发，绝不由规范的存在触发",
        "`/strict-scene-edit`",
      ],
    },
    {
      file: "QUICKSTART.md",
      phrases: [
        "delta scene files, when the change touches user-observable behavior",
        "written down as a delta scene *before* the delta spec",
        "Merges delta scenes into `.strict-spec-driven/scenes/`",
      ],
    },
    {
      file: "QUICKSTART.zh.md",
      phrases: [
        "增量场景文件，当变更触及用户可观察行为时创建",
        "写成 delta scene",
        "将增量场景合并到 `.strict-spec-driven/scenes/`",
      ],
    },
    {
      file: "AGENTS.md",
      phrases: [
        "## Scene-First Requirement Routing",
        "mandatory as a question and optional as an artifact",
        "before the delta spec",
        "triggered by the presence of a\nscene, never by the presence of a spec",
        "strict-spec-cli scene-status",
      ],
    },
  ];
  for (const check of sceneDocChecks) {
    const normalized = readFileSync(path.join(ROOT, check.file), "utf8").replace(/\s+/g, " ");
    const missing = check.phrases.filter((phrase) => !normalized.includes(phrase.replace(/\s+/g, " ")));
    context.assert(
      missing.length === 0,
      `${check.file} routes requirement authoring through scenes`,
      missing.join(" | "),
    );
  }
}
}

// The retired-skill list the installers read. Its whole job is to name packages that no longer
// exist, so it is kept in inventory/ rather than under skills/, where the dangling-reference scan
// above would report every entry.
type PackageNamesModule = {
  RETIRED_SKILLS_FILE: string;
  readPackagedSkillNames: (rootDir: string) => string[];
  readRetiredSkillNames: (rootDir: string) => {
    names: string[];
    present: boolean;
    problems: Array<{ code: string; message: string }>;
  };
  resolveRemovableSkillNames: (rootDir: string) => string[];
};
const packageNames = (await loadDistModule("skills/package-names.js")) as PackageNamesModule;

// Which agents the installers name with an explicit --agent pass. Each case builds its own home
// directory, so the answer is never read from the machine running the suite.
{
  type InstallAgentsModule = { resolveExplicitInstallAgents: (homeDir: string) => string[] };
  const installAgents = (await loadDistModule("skills/install-agents.js")) as InstallAgentsModule;
  const homeWith = (entries: Array<{ relative: string; kind: "dir" | "file" }>): string => {
    const home = mkdtempSync(path.join(os.tmpdir(), "strict-install-agents-"));
    for (const entry of entries) {
      const target = path.join(home, entry.relative);
      if (entry.kind === "dir") {
        mkdirSync(target, { recursive: true });
      } else {
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, "", "utf8");
      }
    }
    return home;
  };
  const cases: Array<{ label: string; entries: Array<{ relative: string; kind: "dir" | "file" }>; expected: string[] }> = [
    {
      label: "a home carrying ~/.gemini/antigravity-cli is given the explicit antigravity-cli pass",
      entries: [{ relative: ".gemini/antigravity-cli", kind: "dir" }],
      expected: ["antigravity-cli"],
    },
    {
      label: "a home carrying only the Antigravity IDE directory ~/.gemini/antigravity is still given the antigravity-cli pass",
      entries: [{ relative: ".gemini/antigravity", kind: "dir" }],
      expected: ["antigravity-cli"],
    },
    {
      label: "a home carrying both Antigravity directories is given the antigravity-cli pass exactly once",
      entries: [
        { relative: ".gemini/antigravity-cli", kind: "dir" },
        { relative: ".gemini/antigravity", kind: "dir" },
      ],
      expected: ["antigravity-cli"],
    },
    {
      label: "a home with no Antigravity directory is given no explicit pass, even when ~/.gemini exists",
      entries: [{ relative: ".gemini/config", kind: "dir" }],
      expected: [],
    },
    {
      label: "a probe path that is a file rather than a directory does not count as an installed Antigravity",
      entries: [
        { relative: ".gemini/antigravity-cli", kind: "file" },
        { relative: ".gemini/antigravity", kind: "file" },
      ],
      expected: [],
    },
  ];
  for (const testCase of cases) {
    const home = homeWith(testCase.entries);
    try {
      const actual = installAgents.resolveExplicitInstallAgents(home);
      context.assert(JSON.stringify(actual) === JSON.stringify(testCase.expected), testCase.label, JSON.stringify(actual));
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }
}

const writeRetiredListRoot = (retired: unknown, packaged: string[]): string => {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-retired-list-"));
  mkdirSync(path.join(root, "inventory"), { recursive: true });
  for (const name of packaged) mkdirSync(path.join(root, "skills", name), { recursive: true });
  writeFileSync(
    path.join(root, packageNames.RETIRED_SKILLS_FILE),
    `${JSON.stringify({ schema: "strict-spec-driven/retired-skills/v1", retired }, null, 2)}\n`,
    "utf8",
  );
  return root;
};

{
  const wellFormedRoot = writeRetiredListRoot(["strict-spec-gone", "strict-ticket"], ["strict-spec-live"]);
  try {
    const parsed = packageNames.readRetiredSkillNames(wellFormedRoot);
    context.assert(
      parsed.present && parsed.problems.length === 0
        && JSON.stringify(parsed.names) === JSON.stringify(["strict-spec-gone", "strict-ticket"]),
      "a well-formed retired list is read in sorted order with no problems reported",
      JSON.stringify(parsed),
    );
    context.assert(
      JSON.stringify(packageNames.resolveRemovableSkillNames(wellFormedRoot))
        === JSON.stringify(["strict-spec-gone", "strict-spec-live", "strict-ticket"]),
      "the removable set an uninstall names is the packaged and the retired names together",
      JSON.stringify(packageNames.resolveRemovableSkillNames(wellFormedRoot)),
    );
  } finally {
    rmSync(wellFormedRoot, { recursive: true, force: true });
  }

  // An entry that is not a usable name is reported rather than silently skipped: a list that
  // quietly drops entries is a list that quietly stops removing skills.
  const malformedRoot = writeRetiredListRoot(["strict-spec-gone", "", 7, "strict-spec-gone"], []);
  try {
    const parsed = packageNames.readRetiredSkillNames(malformedRoot);
    context.assert(
      parsed.problems.some((problem) => problem.code === "skills.retired.entry.invalid")
        && parsed.problems.filter((problem) => problem.code === "skills.retired.entry.invalid").length === 2,
      "an empty and a non-string retired entry are each reported as invalid",
      JSON.stringify(parsed.problems),
    );
    context.assert(
      parsed.problems.some((problem) => problem.code === "skills.retired.entry.duplicate")
        && JSON.stringify(parsed.names) === JSON.stringify(["strict-spec-gone"]),
      "a repeated retired entry is reported once and kept once",
      JSON.stringify(parsed),
    );
  } finally {
    rmSync(malformedRoot, { recursive: true, force: true });
  }

  const missingListRoot = mkdtempSync(path.join(os.tmpdir(), "strict-retired-absent-"));
  try {
    const parsed = packageNames.readRetiredSkillNames(missingListRoot);
    context.assert(
      !parsed.present && parsed.names.length === 0 && parsed.problems.length === 0,
      "an absent retired list reads as empty rather than as a failure, so a tree without one still installs",
      JSON.stringify(parsed),
    );
  } finally {
    rmSync(missingListRoot, { recursive: true, force: true });
  }

  // The dangerous case, driven through the shipped validation command's own entry point: a name in
  // both lists would make an install remove the skill it had just added.
  const contradictoryRoot = writeRetiredListRoot(["strict-spec-live"], ["strict-spec-live"]);
  try {
    const result = skillValidationModule.validateStrictSkillPackaging(contradictoryRoot);
    context.assert(
      !result.valid
        && result.diagnostics.some(
          (diagnostic) =>
            diagnostic.code === "skills.retired.entry.still_packaged"
            && diagnostic.actual === "strict-spec-live",
        ),
      "skill packaging validation fails, naming the skill, when the retired list claims a package the repository still ships",
      JSON.stringify(result.diagnostics.map((diagnostic) => diagnostic.code)),
    );
  } finally {
    rmSync(contradictoryRoot, { recursive: true, force: true });
  }
}

// The list is maintained by hand, so it is cross-checked against a source that does not depend on
// it: the skill directories git history has deleted, together with the deletions the working tree
// carries against HEAD, so a retirement is checked before the change that makes it is committed.
// Both directions are checked, because a list that names a package history never deleted is as
// broken as one that forgets a deletion.
type RetiredListCrossCheck = { missing: string[]; unearned: string[] };
const crossCheckRetiredList = (
  retiredNames: Iterable<string>,
  packagedNames: Iterable<string>,
  everDeletedNames: Iterable<string>,
): RetiredListCrossCheck => {
  const retired = new Set(retiredNames);
  const packaged = new Set(packagedNames);
  const everDeleted = new Set(everDeletedNames);
  return {
    missing: [...everDeleted].filter((name) => !packaged.has(name) && !retired.has(name)).sort(),
    unearned: [...retired].filter((name) => packaged.has(name) || !everDeleted.has(name)).sort(),
  };
};

{
  // --no-renames: a skill whose SKILL.md git pairs with a newly added package as a rename (as
  // strict-tech-sync was with strict-spec-tech) is still a deleted directory, and --diff-filter=D
  // would otherwise not list it.
  const deletedSkillLog = runCommand(
    "git",
    ["log", "--all", "--no-renames", "--diff-filter=D", "--name-only", "--format=", "--", "skills/*/SKILL.md"],
    { cwd: ROOT },
  );
  const workingTreeDeletions = runCommand(
    "git",
    ["diff", "HEAD", "--no-renames", "--diff-filter=D", "--name-only", "--", "skills/*/SKILL.md"],
    { cwd: ROOT },
  );
  const everDeletedSkillNames = [
    ...new Set(
      `${deletedSkillLog.stdout}\n${workingTreeDeletions.stdout}`
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.startsWith("skills/") && line.endsWith("/SKILL.md"))
        .map((line) => line.slice("skills/".length, -"/SKILL.md".length)),
    ),
  ].sort();
  const packagedSkillNames = packageNames.readPackagedSkillNames(ROOT);
  const retiredSkillNames = packageNames.readRetiredSkillNames(ROOT).names;

  context.assert(
    deletedSkillLog.status === 0 && workingTreeDeletions.status === 0
      && everDeletedSkillNames.length > 0 && retiredSkillNames.length > 0,
    "git history and the retired list both produced names, so the cross-check below is not vacuous",
    `git status ${deletedSkillLog.status}; ${everDeletedSkillNames.length} deleted; ${retiredSkillNames.length} retired`,
  );

  const liveCrossCheck = crossCheckRetiredList(retiredSkillNames, packagedSkillNames, everDeletedSkillNames);
  context.assert(
    liveCrossCheck.missing.length === 0,
    "every skill directory git history deleted and the repository no longer packages is on the retired list",
    liveCrossCheck.missing.join(", "),
  );
  context.assert(
    liveCrossCheck.unearned.length === 0,
    "every name on the retired list is a skill directory history deleted and the repository does not package",
    liveCrossCheck.unearned.join(", "),
  );

  // The negative cases run the same function the assertions above call, with synthetic names added
  // to the real input, so a green cross-check is evidence rather than a check that stopped firing.
  const forgottenDeletion = crossCheckRetiredList(
    retiredSkillNames,
    packagedSkillNames,
    [...everDeletedSkillNames, "strict-spec-forgotten-deletion"],
  );
  context.assert(
    forgottenDeletion.missing.includes("strict-spec-forgotten-deletion") && forgottenDeletion.unearned.length === 0,
    "the cross-check reports a deleted skill that nobody added to the retired list",
    JSON.stringify(forgottenDeletion),
  );

  const retiredWhileStillPackaged = crossCheckRetiredList(
    [...retiredSkillNames, packagedSkillNames[0] as string],
    packagedSkillNames,
    everDeletedSkillNames,
  );
  context.assert(
    retiredWhileStillPackaged.unearned.includes(packagedSkillNames[0] as string),
    "the cross-check reports a retired entry that names a package the repository still ships",
    JSON.stringify(retiredWhileStillPackaged),
  );

  const retiredButNeverDeleted = crossCheckRetiredList(
    [...retiredSkillNames, "strict-spec-never-existed"],
    packagedSkillNames,
    everDeletedSkillNames,
  );
  context.assert(
    retiredButNeverDeleted.unearned.includes("strict-spec-never-existed"),
    "the cross-check reports a retired entry that names no skill history ever deleted",
    JSON.stringify(retiredButNeverDeleted),
  );
}

}
