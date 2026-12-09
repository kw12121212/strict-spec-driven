import { formatYamlParseSummary, getYamlDiagnosticDetails, getYamlParseDetails, parseYamlDocument } from "../yaml.js";
import { COMMAND_REGISTRATION_ORDER } from "../cli/registry.js";
import { findHarnessMechanismHandoffs, findNamedAiProducts } from "./handoff.js";
import { findUnpackagedSkillReferences } from "./references.js";
import {
  findProseMutationFlags,
  headingOffsets,
  isMutationCapableSkill,
  loadPolicyRegistry,
  RETIRED_GUIDANCE_HEADINGS,
  scanTextForPolicyViolations,
  SHARED_GUIDANCE_HEADING,
} from "../cli-only-yaml-policy.js";
import { YAML_AUTHORING_PROTOCOL_STEPS } from "../yaml-authoring-protocol.js";
import {
  AUTHORING_PROTOCOL_POINTER_COMMAND,
  CHANGE_INTAKE_GATE_HEADING,
  COMMAND_PREFIX,
  CORE_STRICT_SKILL_EXPECTATIONS,
  CHECK_WORKFLOW_STATE_COMMAND,
  DELEGABLE_OBLIGATIONS,
  DELEGATED_PROCEDURES_HEADING,
  carriesAnchor,
  carriesAnchorHeading,
  delegatesObligation,
  parseDelegations,
  GENERIC_COMMAND_PLACEHOLDER,
  hasStrictSkillNamePrefix,
  PLANNING_STRICT_SKILL_EXPECTATIONS,
  ROADMAP_STRICT_SKILL_EXPECTATIONS,
  SHARED_GUIDANCE_IDENTIFIERS,
  REQUIREMENT_INTERROGATION_HEADING,
  REQUIREMENT_INTERROGATION_SKILLS,
  REVIEW_INDEPENDENCE_HEADING,
  REVIEW_INDEPENDENCE_SKILLS,
  SCENE_FIRST_ROUTING_HEADING,
  SCENE_FIRST_ROUTING_SKILLS,
  directsTaskListAuthoring,
  makeDiagnostic,
  type SkillContentExpectation,
  type SkillPackagingDiagnostic,
} from "./model.js";

const REGISTERED_COMMANDS: ReadonlySet<string> = new Set(COMMAND_REGISTRATION_ORDER);

/**
 * Resolves every declared delegation against the skill named as owner.
 *
 * Resolution is by anchor, not wording: the owner must carry the obligation's anchor as a level-two
 * heading or a bold numbered-step label, so the owner may rephrase the procedure freely while a
 * deleted or renamed section still breaks every delegation that relied on it. A delegating skill
 * that carries the anchor as its own level-two heading states the procedure a second time and is
 * reported; naming the same step label is not, because invoking a procedure is not restating it.
 *
 * Scope comes from the skills themselves — every delegation any package declares is resolved — so a
 * delegation added later is checked without updating a list.
 */
export function validateDelegations(
  skillName: string,
  content: string,
  skillContents: ReadonlyMap<string, string>,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  const delegations = parseDelegations(content);
  if (delegations.length === 0) {
    if (content.includes(DELEGATED_PROCEDURES_HEADING)) {
      diagnostics.push(
        makeDiagnostic(
          "skill.delegation.section.empty",
          skillPath,
          `'${skillName}' carries a delegated-procedures section that declares no delegation; remove the section or add a line reading '<obligation-id>: owned by \`<skill-name>\`'`,
          `${DELEGATED_PROCEDURES_HEADING} with at least one declaration`,
        ),
      );
    }
    return;
  }

  for (const { obligation, owner } of delegations) {
    const declared = DELEGABLE_OBLIGATIONS[obligation];
    if (!declared) {
      diagnostics.push(
        makeDiagnostic(
          "skill.delegation.obligation.unknown",
          skillPath,
          `'${skillName}' delegates '${obligation}', which is not a delegable obligation; declare it in DELEGABLE_OBLIGATIONS in src/skills/model.ts or use one of the recognized ids`,
          Object.keys(DELEGABLE_OBLIGATIONS).join(", "),
          obligation,
        ),
      );
      continue;
    }

    if (carriesAnchorHeading(content, declared.anchor)) {
      diagnostics.push(
        makeDiagnostic(
          "skill.delegation.restated",
          skillPath,
          `'${skillName}' delegates '${obligation}' (${declared.element}) to '${owner}' and still carries its own '## ${declared.anchor}' section; delete that section from skills/${skillName}/SKILL.md, because the delegation makes '${owner}' the single statement of that procedure`,
          `no '## ${declared.anchor}' section`,
          `## ${declared.anchor}`,
        ),
      );
    }

    const ownerContent = skillContents.get(owner);
    if (ownerContent === undefined) {
      diagnostics.push(
        makeDiagnostic(
          "skill.delegation.owner.missing",
          skillPath,
          `'${skillName}' delegates '${obligation}' (${declared.element}) to '${owner}', which has no package under skills/; name a packaged skill that states it, or state the guidance inline in skills/${skillName}/SKILL.md`,
          "a skill name with a package under skills/",
          owner,
        ),
      );
      continue;
    }

    if (!carriesAnchor(ownerContent, declared.anchor)) {
      diagnostics.push(
        makeDiagnostic(
          "skill.delegation.owner.anchor.missing",
          skillPath,
          `'${skillName}' delegates '${obligation}' (${declared.element}) to '${owner}', which carries no '${declared.anchor}' section heading or step label; add it to skills/${owner}/SKILL.md, or state the guidance inline in skills/${skillName}/SKILL.md`,
          declared.anchor,
          owner,
        ),
      );
    }
  }
}

/**
 * Requires a governed skill to carry a section or delegate the obligation that owns it.
 *
 * The escape fires only on a parsed delegation declaration, so a skill cannot reach it by wording
 * alone, and the delegation itself is resolved separately against the owner's anchor.
 */
function requireSectionOrDelegation(
  skillName: string,
  governed: readonly string[],
  content: string,
  heading: string,
  obligation: string,
  code: string,
  message: string,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  if (!governed.includes(skillName)) return;
  if (delegatesObligation(content, obligation)) return;
  if (carriesAnchorHeading(content, heading.replace(/^## /, ""))) return;
  diagnostics.push(makeDiagnostic(code, skillPath, message, heading));
}

function validateJudgmentSections(
  skillName: string,
  content: string,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  requireSectionOrDelegation(
    skillName, REQUIREMENT_INTERROGATION_SKILLS, content, REQUIREMENT_INTERROGATION_HEADING,
    "requirement-interrogation", "skill.requirement_interrogation.heading.missing",
    "proposal-oriented strict skills must carry a requirement-interrogation section or delegate requirement-interrogation to the skill that owns it",
    skillPath, diagnostics,
  );
  requireSectionOrDelegation(
    skillName, REQUIREMENT_INTERROGATION_SKILLS, content, CHANGE_INTAKE_GATE_HEADING,
    "change-intake-gate", "skill.change_intake_gate.heading.missing",
    "proposal-oriented strict skills must carry the change-intake question gate section or delegate change-intake-gate to the skill that owns it",
    skillPath, diagnostics,
  );
  requireSectionOrDelegation(
    skillName, REVIEW_INDEPENDENCE_SKILLS, content, REVIEW_INDEPENDENCE_HEADING,
    "review-independence", "skill.review_independence.heading.missing",
    "a strict skill that reviews a change must carry a review-independence section or delegate review-independence to the skill that owns it",
    skillPath, diagnostics,
  );
  requireSectionOrDelegation(
    skillName, SCENE_FIRST_ROUTING_SKILLS, content, SCENE_FIRST_ROUTING_HEADING,
    "scene-first-routing", "skill.scene_first_routing.heading.missing",
    "a strict skill that starts a change must carry the scene-first requirement-routing section or delegate scene-first-routing to the skill that owns it",
    skillPath, diagnostics,
  );
}

/**
 * Requires every skill that directs task-list authoring either to map the generate command it
 * authors tasks through or to delegate task-list authoring to the skill that owns it.
 *
 * The governed set is discovered by scanning content for task-authoring usage rather than read
 * from a list, so adding a task-authoring skill cannot silently skip the requirement.
 */
function validateTaskListAuthoring(
  content: string,
  commands: Record<string, string>,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  if (!directsTaskListAuthoring(content)) return;
  if (delegatesObligation(content, "task-list-authoring")) return;
  const mapsGenerate = Object.values(commands).some((value) => commandNameOf(value) === "generate");
  if (mapsGenerate) return;
  diagnostics.push(
    makeDiagnostic(
      "skill.task_order.generate_mapping.missing",
      `${skillPath}#commands`,
      "a skill that directs change task-list authoring must map the generate command or delegate task-list-authoring to the skill that owns it",
      `${COMMAND_PREFIX} generate <change-name> tasks --<named-args>`,
    ),
  );
}

function requiresExistingStrictWorkflowState(skillName: string): boolean {
  return hasStrictSkillNamePrefix(skillName) && skillName !== "strict-spec-init";
}

function validateStrictWorkflowStateGuidance(
  skillName: string,
  commands: Record<string, string>,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  if (!requiresExistingStrictWorkflowState(skillName)) return;

  const checkWorkflowStateCommand = commands["check-workflow-state"];
  if (!checkWorkflowStateCommand) {
    diagnostics.push(
      makeDiagnostic(
        "skill.strict_workflow.check_command.missing",
        `${skillPath}#commands.check-workflow-state`,
        "non-init strict skills must expose the scripted strict workflow state check command",
        CHECK_WORKFLOW_STATE_COMMAND,
      ),
    );
  } else if (!checkWorkflowStateCommand.includes(CHECK_WORKFLOW_STATE_COMMAND)) {
    diagnostics.push(
      makeDiagnostic(
        "skill.strict_workflow.check_command.invalid",
        `${skillPath}#commands.check-workflow-state`,
        "non-init strict skills must run the scripted strict workflow state check command before workflow work",
        CHECK_WORKFLOW_STATE_COMMAND,
        checkWorkflowStateCommand,
      ),
    );
  }

  if (commands.init) {
    diagnostics.push(
      makeDiagnostic(
        "skill.strict_workflow.init_command.forbidden",
        `${skillPath}#commands.init`,
        "non-init strict skills must not declare the bundled init command as a fallback",
        "no init command entry",
        commands.init,
      ),
    );
  }
}

function validateSkillContentAgainstExpectation(
  skillName: string,
  content: string,
  commands: Record<string, string>,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
  expectationMap: Record<string, SkillContentExpectation>,
  diagnosticPrefix: "skill.core" | "skill.roadmap" | "skill.planning",
  label: string,
): void {
  const expectation = expectationMap[skillName];
  if (!expectation) return;

  if (content.includes(GENERIC_COMMAND_PLACEHOLDER)) {
    diagnostics.push(
      makeDiagnostic(
        `${diagnosticPrefix}.placeholder_command`,
        skillPath,
        `${label} must replace the generic placeholder command mapping with explicit commands`,
        "explicit command mapping",
        GENERIC_COMMAND_PLACEHOLDER,
      ),
    );
  }

  for (const heading of expectation.requiredHeadings) {
    if (!carriesAnchorHeading(content, heading.replace(/^## /, ""))) {
      diagnostics.push(
        makeDiagnostic(
          `${diagnosticPrefix}.required_heading.missing`,
          skillPath,
          `${label} is missing required section heading '${heading}'`,
          heading,
        ),
      );
    }
  }

  for (const anchor of expectation.requiredStepAnchors ?? []) {
    if (carriesAnchor(content, anchor)) continue;
    diagnostics.push(
      makeDiagnostic(
        `${diagnosticPrefix}.required_step.missing`,
        skillPath,
        `${label} is missing required step '${anchor}'`,
        `a numbered step labelled **${anchor}**`,
      ),
    );
  }

  for (const [commandName, expectedValue] of Object.entries(expectation.requiredCommands)) {
    const actualValue = commands[commandName];
    if (!actualValue) {
      diagnostics.push(
        makeDiagnostic(
          `${diagnosticPrefix}.command.missing`,
          `${skillPath}#commands.${commandName}`,
          `${label} is missing required command entry '${commandName}'`,
          expectedValue,
        ),
      );
      continue;
    }

    if (!actualValue.includes(expectedValue)) {
      diagnostics.push(
        makeDiagnostic(
          `${diagnosticPrefix}.command.invalid`,
          `${skillPath}#commands.${commandName}`,
          `${label} command '${commandName}' must reference the expected strict CLI subcommand`,
          expectedValue,
          actualValue,
        ),
      );
    }
  }
}

function validateCoreSkillContent(
  skillName: string,
  content: string,
  commands: Record<string, string>,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  validateSkillContentAgainstExpectation(
    skillName,
    content,
    commands,
    skillPath,
    diagnostics,
    CORE_STRICT_SKILL_EXPECTATIONS,
    "skill.core",
    "core strict skill",
  );
}

function validateRoadmapSkillContent(
  skillName: string,
  content: string,
  commands: Record<string, string>,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  validateSkillContentAgainstExpectation(
    skillName,
    content,
    commands,
    skillPath,
    diagnostics,
    ROADMAP_STRICT_SKILL_EXPECTATIONS,
    "skill.roadmap",
    "strict roadmap skill",
  );
}

function validatePlanningSkillContent(
  skillName: string,
  content: string,
  commands: Record<string, string>,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  validateSkillContentAgainstExpectation(
    skillName,
    content,
    commands,
    skillPath,
    diagnostics,
    PLANNING_STRICT_SKILL_EXPECTATIONS,
    "skill.planning",
    "strict planning skill",
  );
}

const normalizeWhitespace = (text: string): string => text.replace(/\s+/g, " ");

/** The section a heading opens, heading included, or undefined when the skill carries none. */
function skillSection(content: string, heading: string): string | undefined {
  const start = content.indexOf(heading);
  if (start === -1) return undefined;
  const next = content.indexOf("\n## ", start + heading.length);
  return next === -1 ? content.slice(start) : content.slice(start, next);
}

/** A section opened by a line holding exactly `heading`, or undefined when the skill carries none. */
function anchoredSection(content: string, heading: string): string | undefined {
  const start = headingOffsets(content, heading)[0];
  if (start === undefined) return undefined;
  const next = content.indexOf("\n## ", start + heading.length);
  return next === -1 ? content.slice(start) : content.slice(start, next);
}

/** The shared-guidance section of a skill, or undefined when the skill carries none. */
function sharedGuidanceSection(content: string): string | undefined {
  return anchoredSection(content, SHARED_GUIDANCE_HEADING);
}

/**
 * Abbreviations whose trailing period does not end a sentence.
 *
 * The list is explicit rather than a general segmentation heuristic, so an abbreviation it does not
 * cover produces a diagnostic a reader can act on instead of a silent miscount. Adding to it is the
 * intended response when a skill legitimately needs another one.
 */
const PROSE_ABBREVIATIONS = ["e.g.", "i.e.", "etc.", "vs.", "cf."];

/**
 * Counts sentences in prose, ignoring the dots inside inline code spans and prose abbreviations.
 *
 * The shared guidance names `strict-spec-cli check-workflow-state` and dotted artifact kinds, so a
 * naive split on periods miscounts a one-sentence rule; an abbreviation such as `e.g.`
 * inside that same sentence reports two, which would fail the single-sentence rule with a message
 * pointing at the wrong cause. Masking both is sufficient here and is deliberately not offered as a
 * general-purpose sentence splitter.
 */
function countProseSentences(text: string): number {
  let masked = text.replace(/`[^`]*`/g, "CODE");
  for (const abbreviation of PROSE_ABBREVIATIONS) {
    masked = masked.split(abbreviation).join(abbreviation.replace(/\./g, ""));
  }
  return (masked.match(/[.!?](\s|$)/g) ?? []).length;
}

/**
 * Requires every bundled skill to carry its shared guidance as one sentence naming
 * check-workflow-state, whose output reports the preferred human language and the YAML authoring
 * protocol pointer. The command is an identifier, so the sentence around it is free to change, and
 * the sentence bound is what stops the guidance from growing back into a paragraph copied into every
 * skill; a retired per-skill section is reported for the same reason.
 */
function validateSharedGuidance(
  content: string,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  for (const heading of RETIRED_GUIDANCE_HEADINGS) {
    if (anchoredSection(content, heading) === undefined) continue;
    diagnostics.push(
      makeDiagnostic(
        "skill.shared_guidance.retired_section",
        skillPath,
        `the ${heading.replace(/^## /, "")} section is retired; state the guidance in the one Shared Guidance sentence, which points at check-workflow-state`,
        SHARED_GUIDANCE_HEADING,
        heading,
      ),
    );
  }

  const section = sharedGuidanceSection(content);
  if (section === undefined) {
    diagnostics.push(
      makeDiagnostic(
        "skill.shared_guidance.section.missing",
        skillPath,
        "every bundled strict skill must carry a shared guidance section",
        SHARED_GUIDANCE_HEADING,
      ),
    );
    return;
  }
  const occurrences = headingOffsets(content, SHARED_GUIDANCE_HEADING).length;
  if (occurrences > 1) {
    diagnostics.push(
      makeDiagnostic(
        "skill.shared_guidance.duplicate",
        skillPath,
        "a skill carries exactly one shared guidance section",
        "1 section",
        `${occurrences} sections`,
      ),
    );
  }

  const normalized = normalizeWhitespace(section);
  for (const identifier of SHARED_GUIDANCE_IDENTIFIERS) {
    if (normalized.includes(identifier)) continue;
    diagnostics.push(
      makeDiagnostic(
        "skill.shared_guidance.element.missing",
        skillPath,
        `shared guidance must name ${identifier}, which reports the preferred human language and the YAML authoring protocol`,
        identifier,
      ),
    );
  }

  const sentenceCount = countProseSentences(section.slice(SHARED_GUIDANCE_HEADING.length));
  if (sentenceCount > 1) {
    diagnostics.push(
      makeDiagnostic(
        "skill.shared_guidance.not_single_sentence",
        skillPath,
        "shared guidance must be stated as a single sentence, not a restated paragraph; fold any skill-specific rider into that sentence",
        "1 sentence",
        `${sentenceCount} sentences`,
      ),
    );
  }
}

/**
 * Requires a mutation-capable skill to name, in its shared guidance, the authoring-protocol command
 * and the artifact kinds it writes, so the protocol can be run for them before the first write;
 * restating a protocol step is reported because a copy goes stale while the command stays current.
 * Scope comes from the mutation inventory rather than from the guidance text, so this check cannot
 * be satisfied by deleting the very text it governs. A missing section is reported by
 * validateSharedGuidance.
 */
function validateAuthoringProtocolPointer(
  content: string,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  if (!isMutationCapableSkill(content)) return;

  const section = sharedGuidanceSection(content);
  if (section === undefined) return;
  const normalized = normalizeWhitespace(section);

  if (!normalized.includes(AUTHORING_PROTOCOL_POINTER_COMMAND)) {
    diagnostics.push(
      makeDiagnostic(
        "skill.authoring_protocol.pointer.missing",
        skillPath,
        "mutation-capable skill must name, in its shared guidance, the command that renders the live authoring protocol",
        `${AUTHORING_PROTOCOL_POINTER_COMMAND} <artifact-kind>`,
      ),
    );
  }

  const { artifactKinds } = loadPolicyRegistry();
  const namedKinds = [...artifactKinds].filter((kind) => normalized.includes(`\`${kind}\``));
  if (namedKinds.length === 0) {
    diagnostics.push(
      makeDiagnostic(
        "skill.authoring_protocol.artifact_kind.missing",
        skillPath,
        "mutation-capable skill must name, in its shared guidance, the artifact kinds it writes, so the authoring protocol can be run for them",
        "an artifact kind registered in inventory/yaml-mutation-surfaces.yaml",
      ),
    );
  }

  for (const step of YAML_AUTHORING_PROTOCOL_STEPS) {
    if (!normalized.includes(normalizeWhitespace(step.title))) continue;
    diagnostics.push(
      makeDiagnostic(
        "skill.authoring_protocol.step.restated",
        skillPath,
        `mutation-capable skill must not restate protocol step '${step.id}', which strict-spec-cli yaml-authoring-protocol renders bound to the artifact kind`,
        `${AUTHORING_PROTOCOL_POINTER_COMMAND} <artifact-kind>`,
        step.title,
      ),
    );
  }
}

/**
 * Rejects guidance that tells an agent to mutate repository-owned YAML outside the CLI. Only
 * mutation-capable packages are checked, and membership comes from the mutation inventory rather
 * than from the guidance text, so deleting a skill's shared-guidance section fails this check instead of
 * reclassifying the package as exempt.
 */
function validateCliOnlyYamlPolicy(
  skillName: string,
  content: string,
  commands: Record<string, string>,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  if (!isMutationCapableSkill(content)) return;

  for (const match of scanTextForPolicyViolations(skillPath, content).matches) {
    diagnostics.push(
      makeDiagnostic(
        `skill.cli_only_yaml.${match.category.replace(/-/g, "_")}`,
        `${skillPath}:${match.line}`,
        `mutation-capable skill must not instruct a direct YAML mutation (${match.category})`,
        match.replacement,
        match.excerpt,
      ),
    );
  }

  const { mutatingOwnerCommands, declaredFlagsByCommand } = loadPolicyRegistry();
  const declaredCommandNames = new Set(
    Object.values(commands).map(commandNameOf).filter((name): name is string => name !== undefined),
  );
  // A skill names the same command and flag many times over. Each gap is one defect to fix, so it
  // is reported once rather than once per mention.
  const reported = new Set<string>();

  for (const { command, flag } of findProseMutationFlags(content)) {
    if (!mutatingOwnerCommands.has(command)) continue;

    if (!declaredCommandNames.has(command)) {
      if (reported.has(command)) continue;
      reported.add(command);
      diagnostics.push(
        makeDiagnostic(
          "skill.cli_only_yaml.missing_command_mapping",
          `${skillPath}#commands`,
          `skill directs the '${command}' mutation but declares no command mapping for it`,
          `a commands entry invoking '${COMMAND_PREFIX} ${command}'`,
          `no mapping for '${command}'`,
        ),
      );
      continue;
    }

    const declaredFlags = declaredFlagsByCommand.get(command);
    if (declaredFlags === undefined || declaredFlags.has(flag)) continue;
    if (reported.has(`${command} ${flag}`)) continue;
    reported.add(`${command} ${flag}`);
    diagnostics.push(
      makeDiagnostic(
        "skill.cli_only_yaml.undeclared_mutation_flag",
        `${skillPath}#commands.${command}`,
        `skill names flag '${flag}' for '${command}', which the command metadata registry does not declare`,
        `a flag declared in the '${command}' command metadata entry`,
        flag,
      ),
    );
  }
}

/** The subcommand a declared command mapping invokes, or undefined when it names none. */
function commandNameOf(commandValue: string): string | undefined {
  const match = commandValue.trim().match(new RegExp(`^${COMMAND_PREFIX}\\s+([a-z][a-z0-9-]*)`));
  return match?.[1];
}

export function validateCommandSection(
  skillName: string,
  content: string,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  const sectionMatch = content.match(/## This Skill's Commands[\s\S]*?```yaml\s*([\s\S]*?)```/m);
  if (!sectionMatch) {
    diagnostics.push(
      makeDiagnostic(
        "skill.commands_section.missing",
        skillPath,
        "skills that use the CLI must include a '## This Skill's Commands' section with a yaml command mapping",
      ),
    );
    return;
  }

  const yamlBlock = sectionMatch[1].trim();
  if (!yamlBlock) {
    diagnostics.push(
      makeDiagnostic(
        "skill.commands_section.empty",
        skillPath,
        "command mapping block cannot be empty",
      ),
    );
    return;
  }

  let commands: unknown;
  try {
    commands = parseYamlDocument<unknown>(yamlBlock, { source: skillPath });
  } catch (error) {
    const yamlDetails = getYamlParseDetails(error);
    const yamlDiagnosticDetails = getYamlDiagnosticDetails(error);
    diagnostics.push(
      {
        ...makeDiagnostic(
          "skill.commands_section.parse_error",
          skillPath,
          "command mapping block is not valid YAML",
          "parseable YAML mapping",
          yamlDetails ? formatYamlParseSummary(yamlDetails) : error instanceof Error ? error.message : String(error),
        ),
        ...yamlDiagnosticDetails,
      },
    );
    return;
  }

  if (!commands || typeof commands !== "object" || Array.isArray(commands)) {
    diagnostics.push(
      makeDiagnostic(
        "skill.commands_section.invalid_shape",
        skillPath,
        "command mapping block must be a YAML mapping",
      ),
    );
    return;
  }

  const entries = Object.entries(commands as Record<string, unknown>);
  if (entries.length === 0) {
    diagnostics.push(
      makeDiagnostic(
        "skill.commands_section.no_commands",
        skillPath,
        "command mapping must declare at least one command entry",
      ),
    );
    return;
  }

  const normalizedCommands: Record<string, string> = {};
  for (const [name, value] of entries) {
    if (typeof value !== "string" || value.trim().length === 0) {
      diagnostics.push(
        makeDiagnostic(
          "skill.commands_section.command.invalid",
          `${skillPath}#commands.${name}`,
          "command mapping values must be non-empty strings",
        ),
      );
      continue;
    }
    normalizedCommands[name] = value;
    if (value.includes("{{SKILL_DIR}}") || value.includes("~/.local/bin/strict-spec-driven") || value.includes("~/.local/bin/strict-spec-cli")) {
      diagnostics.push(
        makeDiagnostic(
          "skill.commands_section.command.machine_path",
          `${skillPath}#commands.${name}`,
          "command entries must use the PATH-resolved strict CLI command, not skill-relative or hard-coded user bin paths",
          `${COMMAND_PREFIX} <explicit-subcommand>`,
          value,
        ),
      );
      continue;
    }
    const trimmedValue = value.trim();
    if (trimmedValue !== COMMAND_PREFIX && !trimmedValue.startsWith(`${COMMAND_PREFIX} `)) {
      diagnostics.push(
        makeDiagnostic(
          "skill.commands_section.command.reference",
          `${skillPath}#commands.${name}`,
          "command entries must reference the PATH-resolved strict CLI command",
          COMMAND_PREFIX,
          value,
        ),
      );
      continue;
    }

    const commandSuffix = trimmedValue.slice(COMMAND_PREFIX.length).trim();
    if (commandSuffix.length === 0 || commandSuffix === "<command>" || value.includes(GENERIC_COMMAND_PLACEHOLDER)) {
      diagnostics.push(
        makeDiagnostic(
          "skill.commands_section.command.placeholder",
          `${skillPath}#commands.${name}`,
          "command entries must replace the generic strict CLI placeholder with an explicit subcommand and parameters",
          `${COMMAND_PREFIX} <explicit-subcommand>`,
          value,
        ),
      );
      continue;
    }

    const subcommand = commandNameOf(trimmedValue);
    if (subcommand !== undefined && !REGISTERED_COMMANDS.has(subcommand)) {
      diagnostics.push(
        makeDiagnostic(
          "skill.commands_section.command.unregistered",
          `${skillPath}#commands.${name}`,
          `command mapping '${name}' invokes '${subcommand}', which is not a registered strict CLI subcommand`,
          "a subcommand listed by strict-spec-cli --help",
          subcommand,
        ),
      );
    }
  }

  validateCoreSkillContent(skillName, content, normalizedCommands, skillPath, diagnostics);
  validateRoadmapSkillContent(skillName, content, normalizedCommands, skillPath, diagnostics);
  validatePlanningSkillContent(skillName, content, normalizedCommands, skillPath, diagnostics);
  validateStrictWorkflowStateGuidance(skillName, normalizedCommands, skillPath, diagnostics);
  validateSharedGuidance(content, skillPath, diagnostics);
  validateJudgmentSections(skillName, content, skillPath, diagnostics);
  validateTaskListAuthoring(content, normalizedCommands, skillPath, diagnostics);
  validateCliOnlyYamlPolicy(skillName, content, normalizedCommands, skillPath, diagnostics);
  validateAuthoringProtocolPointer(content, skillPath, diagnostics);
}

/**
 * Rejects guidance that names a strict skill package absent from the validated skill set.
 *
 * The valid names are the package directories the packaging validator already discovered, so the
 * scope of this check comes from the filesystem rather than from the guidance it reads: deleting a
 * skill package makes every reference to it fail on the next run, with no list to keep in step. The
 * path carries the line because a skill file names many things, and a reader given only the file has
 * to search for the one that no longer resolves.
 *
 * The retirement-section carve-out that operator documentation uses is deliberately not applied
 * here. It exists so an upgrade note can name the commands it retires; a bundled skill has no such
 * text to write, and honouring the marker in a skill would turn it into a way for guidance to
 * exempt itself from the check.
 */
export function validateSkillReferences(
  content: string,
  packagedSkillNames: Iterable<string>,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  for (const { name, line } of findUnpackagedSkillReferences(content, packagedSkillNames)) {
    diagnostics.push(
      makeDiagnostic(
        "skill.reference.unpackaged",
        `${skillPath}:${line}`,
        `guidance names the skill '${name}', which has no package under skills/, so the slash command it routes to does not exist`,
        "a skill name with a package under skills/",
        name,
      ),
    );
  }
}

/**
 * Rejects guidance that reaches another skill through a named harness mechanism.
 *
 * Every discovered package is read, so the scope comes from the filesystem rather than from the
 * guidance: a skill that starts routing to another skill later inherits the check instead of
 * escaping a list. The path carries the line because a mechanism name is a few words inside a long
 * step, and a reader given only the file has to hunt for the sentence that stopped being portable.
 */
export function validateSkillHandoffMechanisms(
  content: string,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  for (const { mechanism, line } of findHarnessMechanismHandoffs(content)) {
    diagnostics.push(
      makeDiagnostic(
        "skill.handoff.harness_tool_mechanism",
        `${skillPath}:${line}`,
        `guidance reaches a skill through '${mechanism}', a mechanism an agent on another harness does not have`,
        "a plain skill handoff, leaving how the named skill is loaded to the running harness",
        mechanism,
      ),
    );
  }
}

/**
 * Rejects guidance that ties a bundled skill to one named AI product.
 *
 * The whole file is read, frontmatter included. That is the point rather than an implementation
 * convenience: the description is the routing text an agent and a human consult first when deciding
 * whether a skill applies to them, and it is outside every check that reads the body — a defect
 * living there survives a clean validation run and a green suite, which is exactly how the two
 * instances this check was written for went unnoticed.
 */
export function validateGuidanceProductNames(
  content: string,
  skillPath: string,
  diagnostics: SkillPackagingDiagnostic[],
): void {
  for (const { text, category, line } of findNamedAiProducts(content)) {
    diagnostics.push(
      makeDiagnostic(
        category === "named-product"
          ? "skill.guidance.named_ai_product"
          : "skill.guidance.named_agent_actor",
        `${skillPath}:${line}`,
        `guidance names '${text}', which addresses one AI product rather than whichever agent is running the skill`,
        "guidance that addresses the running agent without naming a product",
        text,
      ),
    );
  }
}
