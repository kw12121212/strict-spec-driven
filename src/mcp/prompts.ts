import { z } from "zod/v4";
import type { McpServer } from "@modelcontextprotocol/server";
import { MCP_PROMPT_INVENTORY, type McpCapabilityInventory } from "./inventory.js";

type PromptMessageResult = {
  messages: Array<{
    role: "user";
    content: {
      type: "text";
      text: string;
    };
  }>;
};

type PromptArgs = Record<string, unknown>;

type McpPromptDefinition = McpCapabilityInventory["prompts"][number] & {
  argsSchema: z.ZodType;
  render: (args: PromptArgs) => string;
};

const optionalChangeSchema = z.strictObject({
  change: z.string().min(1).optional(),
  summary: z.string().min(1).optional(),
  roadmapItem: z.string().min(1).optional(),
});
const changeSchema = z.strictObject({
  change: z.string().min(1),
});
const roadmapSchema = z.strictObject({
  roadmapItem: z.string().min(1).optional(),
});

function promptInventory(name: string): McpCapabilityInventory["prompts"][number] {
  const inventory = MCP_PROMPT_INVENTORY.find((candidate) => candidate.name === name);
  if (!inventory) throw new Error(`missing MCP prompt inventory entry '${name}'`);
  return inventory;
}

function prompt(
  name: string,
  argsSchema: z.ZodType,
  render: (args: PromptArgs) => string,
): McpPromptDefinition {
  return {
    ...promptInventory(name),
    argsSchema,
    render,
  };
}

export const MCP_PROMPT_DEFINITIONS: McpPromptDefinition[] = [
  prompt("strict_propose_change", optionalChangeSchema, (args) => {
    const roadmapItem = typeof args.roadmapItem === "string" ? args.roadmapItem : undefined;
    if (roadmapItem) {
      return [
        "Use strict-roadmap-recommend to create a strict YAML proposal from roadmap-backed work.",
        `Roadmap proposal hint: ${roadmapItem}. Pass it unchanged as roadmap-recommend --milestone, which resolves it to one milestone or refuses it with the candidates listed, and treat the scripted recommendation as authoritative.`,
        args.summary ? `Requested change summary: ${args.summary}.` : "Derive proposal scope from the selected roadmap planned change when no extra summary is supplied.",
        "Read only the selected milestone and standalone planned-change context, scaffold exactly one recommended planned change, and link milestone and planned_change metadata in proposal.yaml.",
        "Run check-workflow-state first, generate the proposal with named arguments (--lane light when no main-spec requirement or scene changes), then design, questions, and delta-spec artifacts as the lane requires, then run ready and verify.",
        "Keep the workflow in proposal stage and do not auto-invoke strict-spec-auto.",
      ].join("\n");
    }
    return [
      typeof args.change === "string"
        ? `Use strict-spec-propose to create a strict YAML proposal for ${args.change}.`
        : "Use strict-spec-propose to create a strict YAML proposal.",
      args.summary ? `Requested change summary: ${args.summary}.` : "Derive the change name and scope from the user request when none is supplied.",
      "Run check-workflow-state first, generate the proposal with named arguments (--lane light when no main-spec requirement or scene changes), then design, questions, and delta-spec artifacts as the lane requires, and keep open questions in questions.yaml.",
      "Run ready before implementation; do not treat proposal work as permission to change code.",
    ].join("\n");
  }),
  prompt("strict_apply_change", changeSchema, (args) => [
    `Use strict-spec-apply for change ${String(args.change)}.`,
    "Read proposal.yaml, design.yaml, questions.yaml, tasks.yaml when the change has one, delta specs, relevant main specs, and technical standards before editing.",
    "With a task list, implement only the next pending task, then run apply to mark that task complete after the work is actually done; without one, implement the scope proposal.yaml and design.yaml describe and never run apply, which exits 1 for a change that has no task list.",
    "Run each task command before marking testing tasks complete and preserve unchanged_behavior.",
  ].join("\n")),
  prompt("strict_review_change", changeSchema, (args) => [
    `Use strict-spec-review for change ${String(args.change)}.`,
    "Run verify first, then read every changed implementation, test, documentation, strict artifact, and relevant technical standard yourself.",
    "Prioritize correctness, spec alignment, test coverage, safety, and user-visible regressions.",
    "Do not recommend archive without direct code review evidence and the complete project regression command.",
  ].join("\n")),
  prompt("strict_archive_change", changeSchema, (args) => [
    `Use strict-spec-archive for change ${String(args.change)}.`,
    "Before final verification, run the mandatory current-change tech-sync checkpoint over the selected change artifacts, attributable files, and applicable standards without absorbing unrelated repository drift.",
    "Continue when existing standards or current delta tech cover the change; otherwise apply the recommendation the bounded evidence supports without pausing for operator confirmation, capturing a reusable convention as current-change delta tech or recording the classification that the pattern is not reusable, report the applied decision in the archive summary, and never defer a confirmed reusable convention until after archive.",
    "After any delta-tech edit, review the artifact and rerun strict verification; a write the configured regression command neither compiles nor reads — currently a change-local delta-tech artifact or a lesson — does not invalidate passing complete project regression evidence, so rerun that command only for a write outside the carve-out. Archive only after verify passes and review evidence confirms the complete regression command passed for the final state.",
    "Use the raw archive command only as the deterministic mechanism that merges delta specs and delta tech, regenerates indexes, reconciles roadmap state, and moves the change.",
    "Do not manually move change directories or bypass archive preconditions.",
  ].join("\n")),
  prompt("strict_roadmap_recommend", roadmapSchema, (args) => [
    "Use strict-roadmap-recommend to choose the next roadmap-backed strict change.",
    args.roadmapItem
      ? `User-provided roadmap hint: ${args.roadmapItem}. Pass it unchanged as roadmap-recommend --milestone, which resolves it to one milestone or refuses it with the candidates listed, and treat the scripted recommendation as authoritative.`
      : "Start with roadmap-recommend and treat the scripted recommendation as authoritative.",
    "Scaffold exactly one recommended planned change, link milestone and planned_change metadata, run ready, then continue through strict-spec-auto.",
    "Do not manually choose among roadmap candidates when the script returns a recommendation.",
  ].join("\n")),
];

export function createPromptInventory(): McpCapabilityInventory["prompts"] {
  return MCP_PROMPT_INVENTORY;
}

export function renderStrictPrompt(name: string, args: PromptArgs): PromptMessageResult {
  const definition = MCP_PROMPT_DEFINITIONS.find((candidate) => candidate.name === name);
  if (!definition) throw new Error(`unknown strict MCP prompt '${name}'`);
  const parsed = definition.argsSchema.parse(args);
  return {
    messages: [{
      role: "user",
      content: {
        type: "text",
        text: definition.render(parsed as PromptArgs),
      },
    }],
  };
}

export function registerStrictPrompts(server: McpServer): void {
  for (const definition of MCP_PROMPT_DEFINITIONS) {
    server.registerPrompt(
      definition.name,
      {
        title: definition.name,
        description: definition.description,
        argsSchema: definition.argsSchema,
      },
      async (args) => renderStrictPrompt(definition.name, args as PromptArgs),
    );
  }
}
