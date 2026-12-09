// Artifact-scoped help and usage-error guidance for the two authoring commands an agent runs most:
// `generate` and `roadmap-generate`. The full listings stay the source of truth; this module selects
// the part of each that applies to one artifact or selector, so a caller authoring a delta spec does
// not read the flags of six other artifacts first.
import {
  GENERATABLE_ARTIFACT_TYPES,
  GENERATABLE_ARTIFACTS,
  isGeneratableArtifact,
  type GeneratableArtifact,
} from "../generatable-artifacts.js";
import { loadBundledSchemaByArtifactType } from "../validation.js";
import {
  buildCommandHelpPayload,
  getCommandMetadata,
  formatHelpFromMetadata,
  type CliCommandMetadata,
} from "./command-metadata.js";

export const GENERATE_ARTIFACTS = GENERATABLE_ARTIFACTS;
export type GenerateArtifact = GeneratableArtifact;

const ARTIFACT_TYPE = GENERATABLE_ARTIFACT_TYPES;

const DELTAS: GenerateArtifact[] = ["delta-spec", "delta-tech", "delta-scene"];

/**
 * The artifacts each generate flag applies to. Every flag the generate metadata documents must
 * appear here (the regression suite fails otherwise), so a new flag can never silently vanish from
 * the scoped help of the artifact it belongs to.
 */
export const GENERATE_FLAG_ARTIFACTS: Record<string, readonly GenerateArtifact[]> = {
  "--delete": ["design", "tasks", ...DELTAS],
  "--what": ["proposal"],
  "--why": ["proposal"],
  "--in": ["proposal"],
  "--out": ["proposal"],
  "--unchanged": ["proposal"],
  "--lane": ["proposal"],
  "--milestone": ["proposal"],
  "--planned-change": ["proposal"],
  "--roadmap-milestone": ["proposal"],
  "--roadmap-planned-change": ["proposal"],
  "--remove-what": ["proposal"],
  "--remove-why": ["proposal"],
  "--remove-in": ["proposal"],
  "--remove-out": ["proposal"],
  "--remove-unchanged": ["proposal"],
  "--approach": ["design"],
  "--decision": ["design"],
  "--decision-text": ["design"],
  "--rationale": ["design", "delta-tech"],
  "--alternative": ["design"],
  "--reason": ["design", ...DELTAS],
  "--risk": ["design"],
  "--remove-approach": ["design"],
  "--remove-decision": ["design"],
  "--remove-alternative": ["design"],
  "--remove-risk": ["design"],
  "--open": ["questions"],
  "--resolved": ["questions"],
  "--resolve": ["questions"],
  "--question": ["questions"],
  "--context": ["questions"],
  "--answer": ["questions"],
  "--kind": ["questions"],
  "--answered-by": ["questions"],
  "--remove-question": ["questions"],
  "--implementation": ["tasks"],
  "--testing": ["tasks"],
  "--verification": ["tasks"],
  "--task": ["tasks"],
  "--text": ["tasks"],
  "--status": ["tasks"],
  "--command": ["tasks"],
  "--before": ["tasks"],
  "--after": ["tasks"],
  "--remove": ["tasks"],
  "--validation-task": ["tasks"],
  "--unit-test-task": ["tasks"],
  "--title": DELTAS,
  "--operation": DELTAS,
  "--strength": ["delta-spec", "delta-tech"],
  "--statement": ["delta-spec", "delta-tech"],
  "--target-spec": ["delta-spec"],
  "--spec-path": ["delta-spec"],
  "--new-spec-path": ["delta-spec"],
  "--requirement": ["delta-spec"],
  "--scenario": ["delta-spec"],
  "--given": ["delta-spec"],
  "--when": ["delta-spec"],
  "--then": ["delta-spec"],
  "--remove-requirement": ["delta-spec"],
  "--remove-scenario": ["delta-spec"],
  "--target-standard": ["delta-tech"],
  "--tech-path": ["delta-tech"],
  "--category": ["delta-tech"],
  "--rule": ["delta-tech"],
  "--method": ["delta-tech"],
  "--detail": ["delta-tech"],
  "--example-good": ["delta-tech"],
  "--example-bad": ["delta-tech"],
  "--exception": ["delta-tech"],
  "--remove-rule": ["delta-tech"],
  "--target-scene": ["delta-scene"],
  "--area": ["delta-scene"],
  "--actor": ["delta-scene"],
  "--role": ["delta-scene"],
  "--precondition": ["delta-scene"],
  "--exception-flow": ["delta-scene"],
  "--trigger": ["delta-scene"],
  "--step": ["delta-scene"],
  "--exception-step": ["delta-scene"],
  "--action": ["delta-scene"],
  "--covered-by": ["delta-scene"],
  "--no-coverage-reason": ["delta-scene"],
  "--remove-step": ["delta-scene"],
};

/** One concrete, valid invocation per artifact, shown in scoped help and appended to usage errors. */
export const GENERATE_VALID_INVOCATIONS: Record<GenerateArtifact, string> = {
  proposal: 'strict-spec-cli generate <change-name> proposal --what "What the change does." --why "Why it is needed."',
  design:
    'strict-spec-cli generate <change-name> design --approach "How it is built." --decision keep-scope --decision-text "Keep the scope." --rationale "It is sufficient."',
  questions:
    'strict-spec-cli generate <change-name> questions --open scope-boundary --question "Which modules are in scope?" --context "Decides which specs the change touches."',
  tasks: 'strict-spec-cli generate <change-name> tasks --implementation --task implement-work --text "Implement the scoped behavior."',
  "delta-spec":
    'strict-spec-cli generate <change-name> delta-spec --target-spec <spec-id> --operation ADDED --requirement <requirement-id> --strength MUST --statement "The system MUST ..." --scenario <scenario-id> --given "..." --when "..." --then "..."',
  "delta-tech":
    'strict-spec-cli generate <change-name> delta-tech --target-standard <standard-id> --operation ADDED --rule <rule-id> --strength MUST --statement "..." --rationale "..." --method test',
  "delta-scene":
    'strict-spec-cli generate <change-name> delta-scene --target-scene <scene-id> --title "Scene title" --area <area> --actor <name> --role "What the actor does." --precondition "What already holds." --operation ADDED --step <step-id> --action "..." --covered-by <spec-id>:<requirement-id>',
};

/** A note's scope, keyed by the note's opening words. */
export type NoteScope<T extends string> = { startsWith: string; scope: readonly T[] | "all" };

/**
 * The artifacts each generate note applies to. Every note the generate metadata documents must
 * match exactly one entry (the regression suite fails otherwise); a note matching none is shown for
 * every artifact rather than dropped.
 */
export const GENERATE_NOTE_SCOPES: ReadonlyArray<NoteScope<GenerateArtifact>> = [
  { startsWith: "For tasks, choose", scope: ["tasks"] },
  { startsWith: "The change need not exist yet", scope: "all" },
  { startsWith: "A target artifact that does not exist", scope: "all" },
  { startsWith: "valid reports write success", scope: "all" },
  { startsWith: "Restating an existing (section, task id)", scope: ["tasks"] },
  { startsWith: "Use the --flag=value form", scope: "all" },
  { startsWith: "A value beginning with @", scope: "all" },
  { startsWith: "Repeating --scenario", scope: ["delta-spec"] },
];

function noteApplies<T extends string>(note: string, scopes: ReadonlyArray<NoteScope<T>>, target: T): boolean {
  const entry = scopes.find((candidate) => note.trim().startsWith(candidate.startsWith));
  return entry === undefined || entry.scope === "all" || entry.scope.includes(target);
}

export function isGenerateArtifact(value: string): value is GenerateArtifact {
  return isGeneratableArtifact(value);
}

/** The generate metadata narrowed to one artifact: its flags, usage lines, examples, and notes. */
export function generateArtifactMetadata(artifact: GenerateArtifact): CliCommandMetadata {
  const metadata = getCommandMetadata("generate");
  const usageLines = metadata.usage.replace(/\n$/, "").split("\n");
  const ownLines = usageLines.filter((line) =>
    line.includes(`generate <change-name> ${artifact} `)
    || line.includes(`generate example-change ${artifact} `)
    || (artifact === "tasks" && line.startsWith("Task examples"))
  );
  const usage = [
    `Usage: strict-spec-cli generate <change-name> ${artifact} --<named-args>`,
    "",
    "Examples:",
    `  ${GENERATE_VALID_INVOCATIONS[artifact]}`,
    ...ownLines.map((line) => (line.startsWith("  ") || line.startsWith("Task examples") ? line : `  ${line}`)),
  ].join("\n");
  return {
    ...metadata,
    summary: `${metadata.summary} Scoped to the ${artifact} artifact; run generate --help for every artifact.`,
    usage: `${usage}\n`,
    arguments: metadata.arguments.filter((argument) => argument.name !== "artifact"),
    flags: metadata.flags.filter((flag) => GENERATE_FLAG_ARTIFACTS[flag.name]?.includes(artifact)),
    notes: (metadata.notes ?? []).filter((note) => noteApplies(note, GENERATE_NOTE_SCOPES, artifact)),
  };
}

function requiredFields(artifact: GenerateArtifact): string[] {
  try {
    const schema = loadBundledSchemaByArtifactType(ARTIFACT_TYPE[artifact]) as { required?: unknown };
    const required = schema.required;
    return Array.isArray(required) ? required.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

export function buildGenerateArtifactHelpPayload(artifact: GenerateArtifact): unknown {
  const full = buildCommandHelpPayload("generate") as Record<string, unknown> & {
    artifactSurface: Array<{ artifactTypes: string[] }>;
  };
  const metadata = generateArtifactMetadata(artifact);
  const artifactType = ARTIFACT_TYPE[artifact];
  return {
    command: "generate",
    artifact,
    artifactType,
    group: full.group,
    summary: metadata.summary,
    usage: metadata.usage.replace(/\n$/, "").split("\n"),
    validInvocation: GENERATE_VALID_INVOCATIONS[artifact],
    requiredFields: requiredFields(artifact),
    arguments: metadata.arguments,
    flags: metadata.flags,
    output: metadata.output,
    exitCodes: metadata.exitCodes,
    notes: metadata.notes ?? [],
    artifactSurface: full.artifactSurface.filter((entry) => entry.artifactTypes.includes(artifactType)),
    artifactCache: full.artifactCache,
  };
}

export function formatGenerateArtifactHelp(artifact: GenerateArtifact): string {
  const fields = requiredFields(artifact);
  return formatHelpFromMetadata(generateArtifactMetadata(artifact), {
    artifactTypes: [ARTIFACT_TYPE[artifact]],
    trailingLines: [
      `Valid invocation: ${GENERATE_VALID_INVOCATIONS[artifact]}`,
      ...(fields.length > 0 ? [`Required schema fields: ${fields.join(", ")}`] : []),
    ],
  });
}

/** Guidance appended to a generate usage error, so the error states what is right as well as what is wrong. */
export function generateErrorGuidance(artifact: string | undefined): string {
  if (artifact === undefined || !isGenerateArtifact(artifact)) {
    return [
      `Supported artifacts: ${GENERATE_ARTIFACTS.join(", ")}`,
      "Artifact help: strict-spec-cli generate <change-name> <artifact> --help",
      "",
    ].join("\n");
  }
  return [
    `Valid invocation: ${GENERATE_VALID_INVOCATIONS[artifact]}`,
    `Artifact help: strict-spec-cli generate <change-name> ${artifact} --help`,
    "",
  ].join("\n");
}

// ---------------------------------------------------------------------------------------------
// roadmap-generate

export const ROADMAP_GENERATE_SELECTORS = ["milestone", "planned-change"] as const;
export type RoadmapGenerateSelector = (typeof ROADMAP_GENERATE_SELECTORS)[number];

/** The selectors each roadmap-generate flag applies to; every documented flag must appear here. */
export const ROADMAP_GENERATE_FLAG_SELECTORS: Record<string, readonly RoadmapGenerateSelector[]> = {
  "--id": ["milestone", "planned-change"],
  "--details": ["milestone", "planned-change"],
  "--title": ["milestone"],
  "--goal": ["milestone"],
  "--intake-question": ["milestone"],
  "--scope-in": ["milestone"],
  "--scope-out": ["milestone"],
  "--done": ["milestone"],
  "--dependency": ["milestone"],
  "--risk": ["milestone"],
  "--note": ["milestone"],
  "--remove-scope-in": ["milestone"],
  "--remove-scope-out": ["milestone"],
  "--remove-done": ["milestone"],
  "--remove-dependency": ["milestone"],
  "--remove-risk": ["milestone"],
  "--remove-note": ["milestone"],
  "--remove-intake-question": ["milestone"],
  "--milestone": ["planned-change"],
  "--summary": ["planned-change"],
  "--depends-on": ["planned-change"],
  "--status": ["planned-change"],
  "--owner": ["planned-change"],
  "--clear-owner": ["planned-change"],
  "--reviewer": ["planned-change"],
  "--remove-reviewer": ["planned-change"],
  "--blocked": ["planned-change"],
  "--blocked-reason": ["planned-change"],
  "--clear-blocked": ["planned-change"],
  "--label": ["planned-change"],
  "--remove-label": ["planned-change"],
  "--external-ref": ["planned-change"],
  "--remove-external-ref": ["planned-change"],
  "--remove-depends-on": ["planned-change"],
};

export const ROADMAP_GENERATE_VALID_INVOCATIONS: Record<RoadmapGenerateSelector, string> = {
  milestone:
    'strict-spec-cli roadmap-generate milestone --id <milestone-id> --title "Milestone title" --goal "What the milestone achieves." --intake-question "scope|What does it cover?|Planning needs a boundary|Scope of the milestone|Cover the named work only"',
  "planned-change":
    'strict-spec-cli roadmap-generate planned-change --milestone <milestone-id> --id <planned-change-id> --summary "One-line summary." --details "Executable planning detail."',
};

/**
 * The selectors each roadmap-generate note applies to; the notes live in the usage text. Every
 * note must match exactly one entry (the regression suite fails otherwise).
 */
export const ROADMAP_GENERATE_NOTE_SCOPES: ReadonlyArray<NoteScope<RoadmapGenerateSelector>> = [
  { startsWith: "New milestones require", scope: ["milestone"] },
  { startsWith: "Repeat --intake-question", scope: ["milestone"] },
  { startsWith: "A supplied scalar field", scope: "all" },
  { startsWith: "List fields always", scope: "all" },
  { startsWith: "Intake questions merge by id", scope: ["milestone"] },
  { startsWith: "Removing a recorded entry", scope: "all" },
  { startsWith: "planned-change writes the artifact", scope: ["planned-change"] },
];

export function isRoadmapGenerateSelector(value: string | undefined): value is RoadmapGenerateSelector {
  return value !== undefined && (ROADMAP_GENERATE_SELECTORS as readonly string[]).includes(value);
}

export function roadmapGenerateSelectorMetadata(selector: RoadmapGenerateSelector): CliCommandMetadata {
  const metadata = getCommandMetadata("roadmap-generate");
  const lines = metadata.usage.replace(/\n$/, "").split("\n");
  const ownUsage = lines
    .filter((line) => line.includes(`roadmap-generate ${selector} `))
    .map((line) => `Usage: ${line.replace(/^\s*(Usage:\s*)?/, "")}`);
  const notesAt = lines.findIndex((line) => line.trim() === "Notes:");
  const noteLines = (notesAt === -1 ? [] : lines.slice(notesAt + 1))
    .filter((line) => line.trim().length > 0)
    .filter((line) => noteApplies(line, ROADMAP_GENERATE_NOTE_SCOPES, selector));
  const usage = [
    ...ownUsage,
    "",
    "Examples:",
    `  ${ROADMAP_GENERATE_VALID_INVOCATIONS[selector]}`,
    ...(noteLines.length > 0 ? ["", "Notes:", ...noteLines] : []),
  ].join("\n");
  return {
    ...metadata,
    summary: `${metadata.summary} Scoped to ${selector}; run roadmap-generate --help for both selectors.`,
    usage: `${usage}\n`,
    flags: metadata.flags.filter((flag) => ROADMAP_GENERATE_FLAG_SELECTORS[flag.name]?.includes(selector)),
    notes: (metadata.notes ?? []).filter((note) => noteApplies(note, ROADMAP_GENERATE_NOTE_SCOPES, selector)),
  };
}

export function buildRoadmapGenerateSelectorHelpPayload(selector: RoadmapGenerateSelector): unknown {
  const full = buildCommandHelpPayload("roadmap-generate") as Record<string, unknown>;
  const metadata = roadmapGenerateSelectorMetadata(selector);
  return {
    ...full,
    selector,
    summary: metadata.summary,
    usage: metadata.usage.replace(/\n$/, "").split("\n"),
    validInvocation: ROADMAP_GENERATE_VALID_INVOCATIONS[selector],
    flags: metadata.flags,
    notes: metadata.notes ?? [],
  };
}

export function formatRoadmapGenerateSelectorHelp(selector: RoadmapGenerateSelector): string {
  return formatHelpFromMetadata(roadmapGenerateSelectorMetadata(selector));
}

export function roadmapGenerateErrorGuidance(selector: string | undefined): string {
  if (!isRoadmapGenerateSelector(selector)) {
    // The usage printed ahead of this guidance already shows both selectors' invocations.
    return "Selector help: strict-spec-cli roadmap-generate <milestone|planned-change> --help\n";
  }
  return [
    `Valid invocation: ${ROADMAP_GENERATE_VALID_INVOCATIONS[selector]}`,
    `Selector help: strict-spec-cli roadmap-generate ${selector} --help`,
    "",
  ].join("\n");
}
