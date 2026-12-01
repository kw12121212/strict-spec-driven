import type { YamlDiagnosticDetails } from "../yaml.js";
import { toPosix } from "../diagnostics.js";

export type SkillPackagingDiagnostic = {
  code: string;
  path: string;
  message: string;
  expected?: string;
  actual?: string;
} & YamlDiagnosticDetails;

export type SkillPackagingValidationResult = {
  valid: boolean;
  diagnostics: SkillPackagingDiagnostic[];
  summary: {
    skillCount: number;
    marketplaceCount: number;
    retiredCount: number;
    diagnosticsCount: number;
  };
};

export type SkillFrontmatter = {
  name?: unknown;
  description?: unknown;
  metadata?: {
    skill_id?: unknown;
    author?: unknown;
    type?: unknown;
    version?: unknown;
  };
};

export const REQUIRED_METADATA_FIELDS = ["skill_id", "author", "type", "version"] as const;
export const EXPECTED_SCRIPT_SYMLINK = "../../dist/scripts";
export const COMMAND_PREFIX = "strict-spec-cli";
export const GENERIC_COMMAND_PLACEHOLDER = `${COMMAND_PREFIX} <command>`;
export const GENERATE_NAMED_ARGS_COMMAND =
  `${COMMAND_PREFIX} generate <change-name> <proposal|design|questions|tasks|delta-spec|delta-tech> --<named-args>`;
export const READY_COMMAND = `${COMMAND_PREFIX} ready <change-name>`;
export const NEXT_COMMAND = `${COMMAND_PREFIX} next <change-name>`;
export const CHECK_WORKFLOW_STATE_COMMAND = `${COMMAND_PREFIX} check-workflow-state`;
/**
 * The name prefixes a bundled strict skill family may use.
 *
 * Four checks decide whether a strict skill name is recognized — the skill directory scan, the
 * marketplace entry scan, the workflow-state guidance scope, and the delegated-procedure owner
 * pattern below — and each one used to carry its own copy of this list. A family added to three of
 * the four is accepted by three checks and reported as a legacy name by the fourth, which is a
 * packaging failure that reads as a typo. The list lives here so adding a family is one edit and
 * every check sees it at once.
 */
export const STRICT_SKILL_NAME_PREFIXES = [
  "strict-spec-",
  "strict-roadmap-",
  "strict-tech-",
  "strict-scene-",
] as const;

/** The registered family prefixes as an operator-facing expectation, e.g. `strict-spec-*, ...`. */
export const STRICT_SKILL_NAME_PREFIX_EXPECTATION = STRICT_SKILL_NAME_PREFIXES
  .map((prefix) => `${prefix}*`)
  .join(", ");

/** Whether a skill or marketplace entry name carries a registered strict family prefix. */
export function hasStrictSkillNamePrefix(name: string): boolean {
  return STRICT_SKILL_NAME_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/**
 * What a bundled skill must structurally carry: command mappings and section headings.
 *
 * Expectations deliberately hold no prose. Guidance obligations are stated by the spec requirements
 * and checked by review of the skill text; validation checks only what can be checked without
 * pinning wording — that a required command is mapped and a required section exists — so a skill
 * can be reworded freely while still failing loudly when a section or command disappears.
 */
export type SkillContentExpectation = {
  requiredCommands: Record<string, string>;
  requiredHeadings: string[];
  /** Numbered-step labels (or level-two headings) the skill must carry, for gates that must not vanish. */
  requiredStepAnchors?: string[];
};

/**
 * The blocking gates strict-spec-auto must keep as their own steps. Each is a point the automatic
 * run must not pass without evidence, so folding one away into another step's prose would let the
 * run reach archive without it; an anchor keeps the gate visible without pinning its wording.
 */
export const AUTO_GATE_STEP_ANCHORS: readonly string[] = ["Verify", "Review", "Archive"];

/**
 * Skills that start a change from a human request. Each must carry the requirement-interrogation
 * section or delegate it to the skill that owns it.
 */
export const REQUIREMENT_INTERROGATION_SKILLS = [
  "strict-spec-brainstorm",
  "strict-spec-propose",
  "strict-spec-bugfix",
  "strict-spec-auto",
] as const;

/**
 * The command a mutation-capable skill points at instead of restating the protocol. Its output
 * carries the ordered steps, the validation command, and the no-fallback boundary bound to the
 * artifact kind, so the pointer is the whole of what the skill needs to say.
 */
export const AUTHORING_PROTOCOL_POINTER_COMMAND = `${COMMAND_PREFIX} yaml-authoring-protocol`;

export const REQUIREMENT_INTERROGATION_HEADING = "## Requirement Interrogation";
export const CHANGE_INTAKE_GATE_HEADING = "## Change Intake Question Gate";
export const PREFERRED_HUMAN_LANGUAGE_HEADING = "## Preferred Human Language";

/**
 * The identifiers the preferred-human-language sentence must name: the config file and its field.
 * They are identifiers rather than phrases, so the sentence around them is free to change.
 */
export const PREFERRED_HUMAN_LANGUAGE_IDENTIFIERS: readonly string[] = [
  ".strict-spec-driven/config.yaml",
  "preferred_human_language",
];

const TASK_GENERATOR_PATTERNS: readonly RegExp[] = [
  /generate\s+<change(?:-name)?>\s+tasks/,
  /tasks\s+--(?:implementation|testing|verification)\b/,
];

const TASK_SECTION_NAMES_IN_PROSE: readonly string[] = ["Implementation", "Testing", "Verification"];

/**
 * Reports whether a skill directs change task-list authoring, and is therefore governed by the
 * task-ordering requirement.
 *
 * The governed set is derived from what a skill's content actually does rather than enumerated, so
 * a task-authoring skill added later inherits the requirement instead of escaping it by being
 * absent from a list. Two independent signals are recognized, because a skill may direct authoring
 * either by naming the tasks generator or by prescribing the artifact's section content: matching
 * only one of them would let a reworded skill drop out of the governed set silently.
 */
export function directsTaskListAuthoring(content: string): boolean {
  if (TASK_GENERATOR_PATTERNS.some((pattern) => pattern.test(content))) return true;
  return content.includes("tasks.yaml")
    && TASK_SECTION_NAMES_IN_PROSE.every((sectionName) => content.includes(sectionName));
}

/** Skills that review a change and must carry, or delegate, the review-independence section. */
export const REVIEW_INDEPENDENCE_SKILLS = [
  "strict-spec-review",
  "strict-spec-auto",
  "strict-spec-bugfix",
] as const;

export const REVIEW_INDEPENDENCE_HEADING = "## Review Independence";

export const SCENE_FIRST_ROUTING_HEADING = "## Scene-First Requirement Routing";

/** The read-only command every scene-aware skill reaches coverage state through. */
export const SCENE_STATUS_COMMAND = `${COMMAND_PREFIX} scene-status`;

/** The change-scoped scene authoring command, declared separately from the generate usage line. */
export const SCENE_DELTA_GENERATE_COMMAND =
  `${COMMAND_PREFIX} generate <change-name> delta-scene --<named-args>`;

/** Skills that start a change and must carry, or delegate, the scene-first routing section. */
export const SCENE_FIRST_ROUTING_SKILLS = ["strict-spec-propose", "strict-spec-brainstorm"] as const;

export const DELEGATED_PROCEDURES_HEADING = "## Delegated Procedures";

/**
 * One line of a Delegated Procedures section: an obligation id and the skill that owns it.
 *
 * The owning skill is backticked so the packaged-skill reference check already recognizes it and
 * fails when the named skill has no package, which means a delegation can never point at a skill
 * that was deleted. The obligation id is matched as a whole segment list rather than one character
 * class so a typo produces no match — and therefore an unrecognized-obligation diagnostic — instead
 * of silently resolving to a neighbouring id.
 */
export const DELEGATION_DECLARATION_PATTERN = new RegExp(
  String.raw`^[-*]\s*([a-z0-9]+(?:-[a-z0-9]+)*):\s*owned by\s+\`((?:`
  + STRICT_SKILL_NAME_PREFIXES.join("|")
  + String.raw`)[a-z0-9]+(?:-[a-z0-9]+)*)\``,
  "gm",
);

/** The literal line a skill writes to declare one delegation. */
export const delegationDeclaration = (obligation: string, owner: string): string =>
  `${obligation}: owned by \`${owner}\``;

/**
 * A procedure a skill may hand to the skill that owns it instead of restating it.
 *
 * `anchor` is the label the owning skill must carry, either as a level-two heading or as the bold
 * label of a numbered step. An anchor is structure rather than wording: the owner may rephrase the
 * procedure freely, but deleting or renaming the section or step it lives in breaks every
 * delegation to it, which is the failure a delegation exists to catch.
 */
export type DelegableObligation = {
  /** What the obligation is, named in diagnostics so a failure says which contract went unmet. */
  element: string;
  /** The heading text or step label, without markup, the owning skill must carry. */
  anchor: string;
};

export const DELEGABLE_OBLIGATIONS: Record<string, DelegableObligation> = {
  "requirement-interrogation": {
    element: "the requirement-interrogation guidance",
    anchor: "Requirement Interrogation",
  },
  "scene-first-routing": {
    element: "the scene-first requirement-routing guidance",
    anchor: "Scene-First Requirement Routing",
  },
  "change-intake-gate": {
    element: "the change-intake question gate",
    anchor: "Change Intake Question Gate",
  },
  "spec-artifact-routing": {
    element: "the routing that decides whether a change needs a delta spec or delta tech",
    anchor: "Spec and Technical Artifact Routing",
  },
  "task-list-authoring": {
    element: "the task-list authoring procedure",
    anchor: "Generate `tasks.yaml` with one CLI invocation per task",
  },
  "delta-artifact-authoring": {
    element: "the incremental delta-spec and delta-tech authoring procedure",
    anchor: "Generate strict YAML delta specs only when specs change",
  },
  "review-independence": {
    element: "the review-independence contract",
    anchor: "Review Independence",
  },
  "implementation-order": {
    element: "the task implementation and completion procedure",
    anchor: "Implement tasks in order",
  },
  "gitignore-hygiene": {
    element: "the gitignore hygiene pass over generated artifacts",
    anchor: "Gitignore hygiene",
  },
  "lesson-outcome": {
    element: "the required lesson-outcome declaration before archive",
    anchor: "Declare the lesson outcome (required)",
  },
  "archive-tech-sync": {
    element: "the final current-change tech sync performed before archive",
    anchor: "Run the final current-change tech sync",
  },
  "archive-execution": {
    element: "the archive execution procedure",
    anchor: "Archive the change",
  },
};

/** Every delegation `content` declares, as an obligation id with the skill named as its owner. */
export function parseDelegations(content: string): Array<{ obligation: string; owner: string }> {
  const section = content.split(DELEGATED_PROCEDURES_HEADING)[1];
  if (section === undefined) return [];
  const body = section.split(/^## /m)[0] ?? "";
  return [...body.matchAll(DELEGATION_DECLARATION_PATTERN)].map((match) => ({
    obligation: match[1] as string,
    owner: match[2] as string,
  }));
}

/** Whether `content` delegates `obligation` to another skill rather than stating it inline. */
export function delegatesObligation(content: string, obligation: string): boolean {
  return parseDelegations(content).some((entry) => entry.obligation === obligation);
}

/** Whether `content` carries `anchor` as a level-two heading. */
export function carriesAnchorHeading(content: string, anchor: string): boolean {
  return content.split("\n").some((line) => line.trim() === `## ${anchor}`);
}

/** Whether `content` carries `anchor` as a level-two heading or as the leading bold label of a numbered step. */
export function carriesAnchor(content: string, anchor: string): boolean {
  if (carriesAnchorHeading(content, anchor)) return true;
  return content.split("\n").some((line) => {
    const label = line.match(/^\s*\d+[a-z]?\.\s+\*\*(.+?)\*\*/);
    return label?.[1] === anchor;
  });
}

export const CORE_STRICT_SKILL_EXPECTATIONS: Record<string, SkillContentExpectation> = {
  "strict-spec-init": {
    requiredCommands: {
      init: `${COMMAND_PREFIX} init`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-spec-propose": {
    requiredCommands: {
      "roadmap-recommend": `${COMMAND_PREFIX} roadmap-recommend`,
      propose: `${COMMAND_PREFIX} propose <change-name>`,
      generate: GENERATE_NAMED_ARGS_COMMAND,
      "generate-delta-scene": SCENE_DELTA_GENERATE_COMMAND,
      "scene-status": SCENE_STATUS_COMMAND,
      ready: READY_COMMAND,
      verify: `${COMMAND_PREFIX} verify <change-name>`,
    },
    requiredHeadings: ["## Steps", "## Rules", SCENE_FIRST_ROUTING_HEADING],
  },
  "strict-spec-apply": {
    requiredCommands: {
      modify: `${COMMAND_PREFIX} modify [change-name|archive-dir]`,
      apply: `${COMMAND_PREFIX} apply <change-name>`,
      "scene-status": SCENE_STATUS_COMMAND,
      verify: `${COMMAND_PREFIX} verify <change-name>`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-spec-verify": {
    requiredCommands: {
      modify: `${COMMAND_PREFIX} modify [change-name|archive-dir]`,
      verify: `${COMMAND_PREFIX} verify <change-name>`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-spec-review": {
    requiredCommands: {
      modify: `${COMMAND_PREFIX} modify [change-name|archive-dir]`,
      "scene-status": SCENE_STATUS_COMMAND,
      verify: `${COMMAND_PREFIX} verify <change-name>`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-spec-archive": {
    requiredCommands: {
      modify: `${COMMAND_PREFIX} modify [change-name|archive-dir]`,
      verify: `${COMMAND_PREFIX} verify <change-name>`,
      archive: `${COMMAND_PREFIX} archive <change-name>`,
      "scene-status": SCENE_STATUS_COMMAND,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-spec-auto": {
    requiredCommands: {
      propose: `${COMMAND_PREFIX} propose <change-name>`,
      generate: GENERATE_NAMED_ARGS_COMMAND,
      "generate-delta-scene": SCENE_DELTA_GENERATE_COMMAND,
      "scene-status": SCENE_STATUS_COMMAND,
      apply: `${COMMAND_PREFIX} apply <change-name>`,
      verify: `${COMMAND_PREFIX} verify <change-name>`,
      ready: READY_COMMAND,
      next: NEXT_COMMAND,
      archive: `${COMMAND_PREFIX} archive <change-name>`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
    requiredStepAnchors: [...AUTO_GATE_STEP_ANCHORS],
  },
  "strict-spec-bugfix": {
    requiredCommands: {
      propose: `${COMMAND_PREFIX} propose <change-name>`,
      generate: GENERATE_NAMED_ARGS_COMMAND,
      ready: READY_COMMAND,
      next: NEXT_COMMAND,
      apply: `${COMMAND_PREFIX} apply <change-name>`,
      verify: `${COMMAND_PREFIX} verify <change-name>`,
      archive: `${COMMAND_PREFIX} archive <change-name>`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-tech-sync": {
    requiredCommands: {
      modify: `${COMMAND_PREFIX} modify [change-name|archive-dir]`,
      generate: `${COMMAND_PREFIX} generate <change-name> delta-tech --<named-args>`,
      "tech-edit": `${COMMAND_PREFIX} tech-edit <standard-id> [--tech-path <path>] --<named-args>`,
      verify: `${COMMAND_PREFIX} verify <change-name>`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-tech-edit": {
    requiredCommands: {
      "tech-edit": `${COMMAND_PREFIX} tech-edit <standard-id> [--tech-path <path>] --<named-args>`,
      "tech-status": `${COMMAND_PREFIX} tech-status`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-spec-modify": {
    requiredCommands: {
      modify: `${COMMAND_PREFIX} modify [change-name|archive-dir]`,
      verify: `${COMMAND_PREFIX} verify <change-name>`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-spec-ship": {
    requiredCommands: {
      ship: `${COMMAND_PREFIX} ship <change-name>`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
};

export const ROADMAP_STRICT_SKILL_EXPECTATIONS: Record<string, SkillContentExpectation> = {
  "strict-roadmap-plan": {
    requiredCommands: {
      "roadmap-generate-milestone": `${COMMAND_PREFIX} roadmap-generate milestone --<named-args>`,
      "roadmap-generate-planned-change": `${COMMAND_PREFIX} roadmap-generate planned-change`,
      "roadmap-delete-planned-change":
        `${COMMAND_PREFIX} roadmap-delete-planned-change <planned-change-id> [--allow-complete] [--detach-dependents]`,
      "roadmap-status": `${COMMAND_PREFIX} roadmap-status`,
      "roadmap-sync": `${COMMAND_PREFIX} roadmap-sync`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-roadmap-recommend": {
    requiredCommands: {
      "roadmap-status": `${COMMAND_PREFIX} roadmap-status`,
      "roadmap-recommend": `${COMMAND_PREFIX} roadmap-recommend`,
      generate: GENERATE_NAMED_ARGS_COMMAND,
      ready: READY_COMMAND,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-roadmap-review": {
    requiredCommands: {
      "roadmap-generate-milestone": `${COMMAND_PREFIX} roadmap-generate milestone --<named-args>`,
      "roadmap-generate-planned-change": `${COMMAND_PREFIX} roadmap-generate planned-change`,
      "roadmap-status": `${COMMAND_PREFIX} roadmap-status`,
      "roadmap-sync": `${COMMAND_PREFIX} roadmap-sync`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-roadmap-transition": {
    requiredCommands: {
      "roadmap-status": `${COMMAND_PREFIX} roadmap-status`,
      "roadmap-overview": `${COMMAND_PREFIX} roadmap-overview`,
      "roadmap-pause": `${COMMAND_PREFIX} roadmap-pause <milestone-id>`,
      "roadmap-resume": `${COMMAND_PREFIX} roadmap-resume <milestone-id>`,
      "roadmap-defer": `${COMMAND_PREFIX} roadmap-defer <milestone-id>`,
      "roadmap-refine": `${COMMAND_PREFIX} roadmap-refine <milestone-id>`,
      "roadmap-move-planned-change":
        `${COMMAND_PREFIX} roadmap-move-planned-change <planned-change-id> --milestone <milestone-id> [--allow-complete]`,
      "roadmap-reopen": `${COMMAND_PREFIX} roadmap-reopen <milestone-id>`,
      "roadmap-archive": `${COMMAND_PREFIX} roadmap-archive [milestone-id]`,
      "roadmap-sync": `${COMMAND_PREFIX} roadmap-sync`,
      "roadmap-sync-fix-names": `${COMMAND_PREFIX} roadmap-sync --fix-names`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-roadmap-reorder": {
    requiredCommands: {
      "roadmap-status": `${COMMAND_PREFIX} roadmap-status`,
      "roadmap-overview": `${COMMAND_PREFIX} roadmap-overview`,
      "roadmap-reorder": `${COMMAND_PREFIX} roadmap-reorder <milestone-id> (--before <milestone-id> | --after <milestone-id> | --order <integer>)`,
      "roadmap-renumber": `${COMMAND_PREFIX} roadmap-renumber`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
};

export const PLANNING_STRICT_SKILL_EXPECTATIONS: Record<string, SkillContentExpectation> = {
  "strict-spec-brainstorm": {
    requiredCommands: {
      propose: `${COMMAND_PREFIX} propose <change-name>`,
      generate: GENERATE_NAMED_ARGS_COMMAND,
      "generate-delta-scene": SCENE_DELTA_GENERATE_COMMAND,
      "scene-status": SCENE_STATUS_COMMAND,
      ready: READY_COMMAND,
      verify: `${COMMAND_PREFIX} verify <change-name>`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-spec-spec-edit": {
    requiredCommands: {
      "spec-edit": `${COMMAND_PREFIX} spec-edit <spec-id> [--spec-path <path>] --<named-args>`,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-spec-sync-specs": {
    requiredCommands: {
      "spec-edit": `${COMMAND_PREFIX} spec-edit <spec-id> [--spec-path <path>] --<named-args>`,
      "scene-status": SCENE_STATUS_COMMAND,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
  "strict-scene-edit": {
    requiredCommands: {
      "scene-edit": `${COMMAND_PREFIX} scene-edit <scene-id>`,
      "scene-status": SCENE_STATUS_COMMAND,
    },
    requiredHeadings: ["## Steps", "## Rules"],
  },
};

export function makeDiagnostic(
  code: string,
  diagPath: string,
  message: string,
  expected?: string,
  actual?: string,
): SkillPackagingDiagnostic {
  return { code, path: toPosix(diagPath), message, expected, actual };
}
