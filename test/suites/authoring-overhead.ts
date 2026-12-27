import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { cli, loadDistModule, ROOT, TestContext } from "../support/harness.js";

type Flag = { name: string };
type HelpPayload = {
  flags: Flag[];
  notes: string[];
  usage: string[];
  requiredFields?: string[];
  validInvocation?: string;
  artifactSurface?: Array<{ artifactKind: string }>;
};
type NoteScope = { startsWith: string; scope: readonly string[] | "all" };
type GenerationHelpModule = {
  GENERATE_ARTIFACTS: readonly string[];
  GENERATE_FLAG_ARTIFACTS: Record<string, readonly string[]>;
  GENERATE_NOTE_SCOPES: readonly NoteScope[];
  GENERATE_VALID_INVOCATIONS: Record<string, string>;
  ROADMAP_GENERATE_FLAG_SELECTORS: Record<string, readonly string[]>;
  ROADMAP_GENERATE_NOTE_SCOPES: readonly NoteScope[];
  ROADMAP_GENERATE_VALID_INVOCATIONS: Record<string, string>;
};
type ProtocolStep = { id: string; necessity: string; onDemandWhen?: string; commands: string[] };
type ProtocolModule = { YAML_AUTHORING_PROTOCOL_STEPS: readonly ProtocolStep[] };
type PreserveModule = { preserveDocumentText(currentText: string, nextValue: unknown): string | undefined };
type YamlModule = { parseYamlDocument<T>(text: string): T };
type BundledAssetModule = {
  mutateBundledAsset(options: {
    family: string;
    assetName?: string;
    rootDir?: string;
    edits?: Array<{ kind: string; fieldPath: string; value?: string }>;
  }): { valid: boolean; committed: boolean };
  resolveAssetPath(family: string, assetName: string | undefined, rootDir: string): { assetPath: string } | { error: string };
};

function json<T>(stdout: string): T {
  return JSON.parse(stdout) as T;
}

/** A synthetic checkout carrying only the markers the bundled-asset editing commands require. */
function syntheticCheckout(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-authoring-overhead-"));
  for (const dir of [
    ["templates", "strict-spec-driven", "schemas"],
    ["templates", "strict-spec-driven", "scaffold"],
    ["examples", "strict-spec-driven"],
    ["inventory"],
    ["test", "fixtures", "validation"],
    ["src"],
  ]) mkdirSync(path.join(root, ...dir), { recursive: true });
  writeFileSync(path.join(root, "templates", "strict-spec-driven", "schemas", "registry.yaml"), "entries: []\n");
  writeFileSync(path.join(root, "inventory", "yaml-mutation-surfaces.yaml"), "artifact_families: {}\n");
  writeFileSync(
    path.join(root, "src", "embedded-templates.ts"),
    "export const EMBEDDED_TEMPLATES: Record<string, string> = {\n"
      + '  "strict-spec-driven/schemas/registry.yaml": `entries: []\n`,\n};\n',
  );
  return root;
}

/** Placeholder values that turn a printed valid invocation into a runnable one. */
const PLACEHOLDERS: Record<string, string> = {
  "change-name": "invocation-check",
  "spec-id": "sample-spec",
  "requirement-id": "sample-requirement",
  "scenario-id": "sample-scenario",
  "standard-id": "sample-standard",
  "rule-id": "sample-rule",
  "scene-id": "sample-scene",
  "step-id": "sample-step",
  area: "cli",
  name: "operator",
  "milestone-id": "sample-milestone",
  "planned-change-id": "sample-planned-change",
};

function invocationArgs(invocation: string): string[] {
  return (invocation.match(/"[^"]*"|\S+/g) ?? [])
    .slice(1)
    .map((word) => (word.startsWith('"') ? word.slice(1, -1) : word))
    .map((word) => word.replace(/<([a-z-]+)>/g, (whole, key: string) => PLACEHOLDERS[key] ?? whole));
}

/** Notes that match no scope entry, or more than one, and scope entries no note matches. */
function noteScopeGaps(notes: readonly string[], scopes: readonly NoteScope[]): string[] {
  const gaps: string[] = [];
  for (const note of notes) {
    const matches = scopes.filter((scope) => note.trim().startsWith(scope.startsWith)).length;
    if (matches !== 1) gaps.push(`note matched ${matches} scopes: ${note.slice(0, 60)}`);
  }
  for (const scope of scopes) {
    if (!notes.some((note) => note.trim().startsWith(scope.startsWith))) gaps.push(`stale scope: ${scope.startsWith}`);
  }
  return gaps;
}

export async function runAuthoringOverheadSuite(context: TestContext): Promise<void> {
  context.section("CLI authoring overhead");
  const helpModule = await loadDistModule<GenerationHelpModule>("cli/generation-help.js");
  const protocol = await loadDistModule<ProtocolModule>("yaml-authoring-protocol.js");
  const preserve = await loadDistModule<PreserveModule>("yaml-document-preserve.js");
  const yaml = await loadDistModule<YamlModule>("yaml.js");
  const bundled = await loadDistModule<BundledAssetModule>("bundled-asset-mutation.js");

  const root = mkdtempSync(path.join(os.tmpdir(), "strict-authoring-help-"));
  try {
    cli(["init"], { cwd: root });
    const changesDir = path.join(root, ".strict-spec-driven", "changes");
    const listChanges = () => (existsSync(changesDir) ? readdirSync(changesDir).join(",") : "");
    const changesBefore = listChanges();

    // Every documented flag and note is scoped, so none can vanish from the help it belongs to.
    const full = json<HelpPayload>(cli(["generate", "--help", "--json"], { cwd: root }).stdout);
    const documented = full.flags.map((flag) => flag.name).sort();
    const mapped = Object.keys(helpModule.GENERATE_FLAG_ARTIFACTS).sort();
    const roadmapFull = json<HelpPayload>(cli(["roadmap-generate", "--help", "--json"], { cwd: root }).stdout);
    const roadmapDocumented = roadmapFull.flags.map((flag) => flag.name).sort();
    const roadmapMapped = Object.keys(helpModule.ROADMAP_GENERATE_FLAG_SELECTORS).sort();
    const roadmapNotes = roadmapFull.usage.slice(roadmapFull.usage.findIndex((line) => line.trim() === "Notes:") + 1)
      .filter((line) => line.trim().length > 0);
    const noteGaps = [
      ...noteScopeGaps(full.notes, helpModule.GENERATE_NOTE_SCOPES),
      ...noteScopeGaps(roadmapNotes, helpModule.ROADMAP_GENERATE_NOTE_SCOPES),
    ];
    context.assert(
      JSON.stringify(documented) === JSON.stringify(mapped)
        && JSON.stringify(roadmapDocumented) === JSON.stringify(roadmapMapped)
        && noteGaps.length === 0,
      "every documented generate and roadmap-generate flag and note is scoped exactly once, and no scope names an undocumented one",
      `generate unmapped=${documented.filter((name) => !mapped.includes(name)).join(",")} stale=${mapped.filter((name) => !documented.includes(name)).join(",")} `
        + `roadmap documented=${roadmapDocumented.join(",")} mapped=${roadmapMapped.join(",")} ${noteGaps.join("; ")}`,
    );

    const fullSize = cli(["generate", "--help", "--json"], { cwd: root }).stdout.length;
    const sizes: string[] = [];
    const mismatches: string[] = [];
    for (const artifact of helpModule.GENERATE_ARTIFACTS) {
      const result = cli(["generate", "example-change", artifact, "--help", "--json"], { cwd: root });
      const payload = json<HelpPayload>(result.stdout);
      const expected = Object.entries(helpModule.GENERATE_FLAG_ARTIFACTS)
        .filter(([, artifacts]) => artifacts.includes(artifact))
        .map(([name]) => name)
        .sort();
      const listed = payload.flags.map((flag) => flag.name).sort();
      sizes.push(`${artifact}=${result.stdout.length}`);
      if (result.status !== 0 || JSON.stringify(listed) !== JSON.stringify(expected)) mismatches.push(`${artifact} flags`);
      if (result.stdout.length >= fullSize / 2) mismatches.push(`${artifact} size`);
      if ((payload.requiredFields ?? []).length === 0) mismatches.push(`${artifact} required fields`);
      if ((payload.artifactSurface ?? []).length !== 1) mismatches.push(`${artifact} surface`);
    }
    const deltaSpecHelp = json<HelpPayload>(cli(["generate", "example-change", "delta-spec", "--help", "--json"], { cwd: root }).stdout);
    const deltaSpecFlags = deltaSpecHelp.flags.map((flag) => flag.name);
    context.assert(
      mismatches.length === 0
        && deltaSpecFlags.includes("--scenario")
        && !deltaSpecFlags.includes("--what")
        && !deltaSpecFlags.includes("--rule")
        && !deltaSpecFlags.includes("--step")
        && (deltaSpecHelp.requiredFields ?? []).includes("target_spec")
        && deltaSpecHelp.artifactSurface?.[0]?.artifactKind === "change-delta-state"
        && deltaSpecHelp.notes.some((note) => note.startsWith("Repeating --scenario"))
        && !deltaSpecHelp.notes.some((note) => note.startsWith("For tasks")),
      "[req:cli-generation#cli-generate-artifact-scoped-help] generate <change> <artifact> --help --json lists exactly that artifact's flags, notes, required schema fields, and surface entry in under half the full listing",
      `full=${fullSize} ${sizes.join(" ")} mismatches=${mismatches.join(",")}`,
    );

    const textHelp = cli(["generate", "example-change", "design", "--help"], { cwd: root });
    const fullText = cli(["generate", "--help"], { cwd: root });
    const unknown = cli(["generate", "example-change", "bogus", "--help"], { cwd: root });
    const footerAt = textHelp.stdout.indexOf("Add --json to this help request");
    const fieldsAt = textHelp.stdout.indexOf("Required schema fields: ");
    context.assert(
      textHelp.status === 0
        && /^\s+--approach /m.test(textHelp.stdout)
        && !/^\s+--target-spec /m.test(textHelp.stdout)
        && textHelp.stdout.includes("change-planning-state")
        && !textHelp.stdout.includes("change-delta-state")
        && fieldsAt > 0
        && fieldsAt < footerAt
        && fullText.status === 0
        && documented.every((name) => fullText.stdout.includes(name))
        && unknown.status !== 0
        && helpModule.GENERATE_ARTIFACTS.every((artifact) => unknown.stderr.includes(artifact)),
      "[req:cli-generation#cli-generate-artifact-scoped-help] text scoped help lists only its artifact's flags and surface, generate --help still lists every flag, and an unknown artifact is refused naming every supported artifact",
      textHelp.stderr + unknown.stderr,
    );

    const changeOnlyHelp = cli(["generate", "example-change", "--help"], { cwd: root });
    const changeOnlyJson = cli(["generate", "example-change", "--help", "--json"], { cwd: root });
    context.assert(
      changeOnlyHelp.status === 0
        && changeOnlyHelp.stdout.includes("Usage:")
        && changeOnlyJson.status === 0
        && json<HelpPayload>(changeOnlyJson.stdout).flags.length === documented.length
        && listChanges() === changesBefore
        && !existsSync(path.join(changesDir, "example-change")),
      "generate <change> --help answers with the full listing, and no help request creates a change",
      changeOnlyHelp.stderr,
    );

    const roadmapIndex = path.join(root, ".strict-spec-driven", "roadmap", "INDEX.yaml");
    const roadmapBefore = readFileSync(roadmapIndex, "utf8");
    const milestoneHelp = cli(["roadmap-generate", "milestone", "--help", "--json"], { cwd: root });
    const plannedHelp = cli(["roadmap-generate", "planned-change", "--help"], { cwd: root });
    const milestoneFlags = milestoneHelp.status === 0 ? json<HelpPayload>(milestoneHelp.stdout).flags.map((flag) => flag.name) : [];
    context.assert(
      milestoneHelp.status === 0
        && milestoneFlags.includes("--goal")
        && !milestoneFlags.includes("--depends-on")
        && plannedHelp.status === 0
        && plannedHelp.stdout.includes("--depends-on")
        && !plannedHelp.stdout.includes("--goal")
        && plannedHelp.stdout.includes("Removing a recorded entry")
        && readFileSync(roadmapIndex, "utf8") === roadmapBefore,
      "[req:cli-roadmap#cli-roadmap-generate-selector-help] roadmap-generate milestone and planned-change answer --help with their own flags and notes and write nothing",
      milestoneHelp.stderr + plannedHelp.stderr,
    );

    const generateError = cli(["generate", "example-change", "design", "--bogus", "x"], { cwd: root });
    const positionalError = cli(["generate", "example-change", "proposal", "stray"], { cwd: root });
    const roadmapError = cli(["roadmap-generate", "planned-change", "--bogus", "x"], { cwd: root });
    context.assert(
      generateError.status !== 0
        && generateError.stderr.includes("--bogus")
        && generateError.stderr.includes("Valid invocation: strict-spec-cli generate <change-name> design ")
        && generateError.stderr.includes("generate <change-name> design --help")
        && positionalError.stderr.includes("'stray'")
        && positionalError.stderr.includes("Valid invocation: strict-spec-cli generate <change-name> proposal ")
        && roadmapError.status !== 0
        && roadmapError.stderr.includes("--bogus")
        && roadmapError.stderr.includes("Valid invocation: strict-spec-cli roadmap-generate planned-change ")
        && roadmapError.stderr.includes("roadmap-generate planned-change --help"),
      "[req:cli-generation#cli-generation-usage-errors-carry-valid-invocation] generate and roadmap-generate errors name the offending argument and show one valid invocation and the scoped help",
      generateError.stderr + positionalError.stderr + roadmapError.stderr,
    );

    // The invocations errors recommend must themselves run.
    const failing: string[] = [];
    for (const [key, invocation] of [
      ...Object.entries(helpModule.ROADMAP_GENERATE_VALID_INVOCATIONS),
      ...Object.entries(helpModule.GENERATE_VALID_INVOCATIONS),
    ]) {
      const result = cli(invocationArgs(invocation), { cwd: root });
      if (result.status !== 0) failing.push(`${key}: ${result.stderr.trim()}`);
    }
    context.assert(
      failing.length === 0,
      "[req:cli-generation#cli-generation-usage-errors-carry-valid-invocation] every printed valid invocation, for each artifact and selector, executes successfully once its placeholders are filled",
      failing.join("\n"),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  {
    const steps = protocol.YAML_AUTHORING_PROTOCOL_STEPS;
    const onDemand = steps.filter((step) => step.necessity === "on-demand").map((step) => step.id);
    const required = steps.filter((step) => step.necessity === "required").map((step) => step.id);
    const reported = json<{ steps: ProtocolStep[] }>(cli(["yaml-authoring-protocol"]).stdout).steps;
    const planning = json<{ steps: ProtocolStep[] }>(cli(["yaml-authoring-protocol", "change-planning-state"]).stdout).steps;
    const roadmap = json<{ steps: ProtocolStep[] }>(cli(["yaml-authoring-protocol", "roadmap-state"]).stdout).steps;
    const helpStep = (bound: ProtocolStep[]) => bound.find((step) => step.id === "read-command-help")?.commands ?? [];
    context.assert(
      JSON.stringify(onDemand) === JSON.stringify(["resolve-schema", "inspect-example"])
        && required.length === 5
        && steps.filter((step) => step.necessity === "on-demand").every((step) => (step.onDemandWhen ?? "").length > 0)
        && JSON.stringify(reported.map((step) => step.necessity)) === JSON.stringify(steps.map((step) => step.necessity))
        && JSON.stringify(planning.map((step) => step.necessity)) === JSON.stringify(steps.map((step) => step.necessity)),
      "[req:cli-yaml-authoring#cli-publishes-ai-yaml-authoring-protocol] the protocol marks schema and example lookups on-demand and every other step required, identically on every surface",
      JSON.stringify({ onDemand, required }),
    );
    context.assert(
      helpStep(planning).includes("generate <change-name> <proposal|design|questions|tasks> --help --json")
        && helpStep(roadmap).includes("roadmap-generate <milestone|planned-change> --help --json"),
      "[req:cli-generation#cli-generate-artifact-scoped-help] the bound protocol's required help step names the artifact-scoped help of generate and roadmap-generate",
      JSON.stringify({ planning: helpStep(planning), roadmap: helpStep(roadmap) }),
    );
  }

  {
    const original = [
      "# Leading guidance comment.",
      "id: sample",
      "rules:",
      "  - first rule # about first",
      "  # A comment between items.",
      "  - second rule",
      "meaning: >-",
      "  A folded paragraph that spans",
      "  two physical lines.",
      "# Trailing top-level comment.",
      "",
    ].join("\n");
    const edit = (mutate: (value: Record<string, unknown>) => void, text = original): string | undefined => {
      const value = yaml.parseYamlDocument<Record<string, unknown>>(text);
      mutate(value);
      return preserve.preserveDocumentText(text, value);
    };
    const lines = original.split("\n");
    const outcomes = {
      appended: edit((value) => {
        (value.rules as string[]).push("third rule");
      }),
      removed: edit((value) => {
        (value.rules as string[]).shift();
      }),
      addedKey: edit((value) => {
        value.extra = { items: [1, "x: y"] };
      }),
      removedKey: edit((value) => {
        delete value.rules;
      }),
      scalar: edit((value) => {
        (value.rules as string[])[1] = "second rule, reworded: with a colon";
      }),
    };
    const expected = {
      appended: [...lines.slice(0, 6), "  - third rule", ...lines.slice(6)].join("\n"),
      removed: [...lines.slice(0, 3), ...lines.slice(4)].join("\n"),
      addedKey: [...lines.slice(0, 9), "extra:", "  items:", "    - 1", "    - 'x: y'", ...lines.slice(9)].join("\n"),
      removedKey: [...lines.slice(0, 2), ...lines.slice(6)].join("\n"),
      scalar: original.replace("  - second rule", '  - "second rule, reworded: with a colon"'),
    };
    const crlf = edit((value) => {
      (value.rules as string[]).push("third rule");
    }, original.replace(/\n/g, "\r\n"));
    // Shapes that must stay line-preserving: nested and outer insertions at one line, a key added to
    // a sequence item's mapping, an empty flow mapping gaining entries, and edits beside aliases,
    // merges, numeric keys, and block scalars inside sequences.
    const shapes: Array<[string, string, (value: Record<string, unknown>) => void, string]> = [
      ["nested-and-outer", "note: >\n  folded\n  text\nrules:\n  - one\n", (value) => {
        (value.rules as string[]).push("two");
        value.extra = 1;
      }, "note: >\n  folded\n  text\nrules:\n  - one\n  - two\nextra: 1\n"],
      ["item-mapping-key", "qs:\n  - name: a # c\n    text: t\n  - name: b\n", (value) => {
        (value.qs as Array<Record<string, unknown>>)[0].extra = "e";
      }, "qs:\n  - name: a # c\n    text: t\n    extra: e\n  - name: b\n"],
      ["empty-flow", "# head\ntokens: {}\nnote: >\n  folded\n  text\n", (value) => {
        value.tokens = { color: "blue" };
      }, "# head\ntokens:\n  color: blue\nnote: >\n  folded\n  text\n"],
      ["alias-and-merge", "base: &b\n  x: 1\nref: *b\nderived:\n  <<: *b\n  y: 2 # c\n", (value) => {
        (value.derived as Record<string, unknown>).y = 5;
      }, "base: &b\n  x: 1\nref: *b\nderived:\n  <<: *b\n  y: 5 # c\n"],
      ["date-like-string", "day: later # keep\n", (value) => {
        value.day = "2026-12-26";
      }, "day: \"2026-12-26\" # keep\n"],
      ["numeric-keys", "responses:\n  200: ok # keep\n  404: missing\n", (value) => {
        (value.responses as Record<string, unknown>)["404"] = "gone";
      }, "responses:\n  200: ok # keep\n  404: gone\n"],
      ["block-scalar-item", "k:\n  - >-\n    one\n  - b # c\n", (value) => {
        (value.k as string[])[0] = "x y z";
      }, "k:\n  - >-\n    x y z\n  - b # c\n"],
    ];
    const shapeMisses = shapes
      .map(([label, text, mutate, wanted]) => [label, edit(mutate, text), wanted] as const)
      .filter(([, actual, wanted]) => actual !== wanted)
      .map(([label, actual]) => `${label}: ${JSON.stringify(actual)}`);
    context.assert(
      JSON.stringify(outcomes) === JSON.stringify(expected)
        && crlf === expected.appended.replace(/\n/g, "\r\n")
        && shapeMisses.length === 0,
      "[req:cli-yaml-authoring#cli-bundled-asset-edits-preserve-comments] scalar changes and added or removed keys and items rewrite only their own lines, keeping every comment, folded scalar, and line ending",
      `${JSON.stringify(outcomes)} ${shapeMisses.join(" ")}`,
    );
  }

  {
    const checkout = syntheticCheckout();
    try {
      const fixture = path.join(checkout, "test", "fixtures", "validation", "commented.valid.yaml");
      writeFileSync(fixture, "# Fixture guidance.\nid: sample # inline\ntags:\n  - core\n", "utf8");
      const fixtureEdit = bundled.mutateBundledAsset({
        family: "validation-fixtures",
        assetName: "commented.valid.yaml",
        rootDir: checkout,
        edits: [{ kind: "append", fieldPath: "tags", value: "extra" }],
      });

      // The real scaffold config, edited through the CLI the way a maintainer adds a rule.
      const scaffold = path.join(checkout, "templates", "strict-spec-driven", "scaffold", "config.yaml");
      const scaffoldBefore = readFileSync(path.join(ROOT, "templates", "strict-spec-driven", "scaffold", "config.yaml"), "utf8");
      writeFileSync(scaffold, scaffoldBefore, "utf8");
      const ruleEdit = cli(["template-edit", "scaffold/config.yaml", "--append", "rules.change", "--item", "A new scaffold rule"], { cwd: checkout });
      const after = readFileSync(scaffold, "utf8").split("\n");
      const insertedAt = after.indexOf("    - A new scaffold rule");
      const withoutInserted = after.filter((_, index) => index !== insertedAt).join("\n");
      context.assert(
        fixtureEdit.committed
          && readFileSync(fixture, "utf8") === "# Fixture guidance.\nid: sample # inline\ntags:\n  - core\n  - extra\n"
          && ruleEdit.status === 0
          && insertedAt > 0
          && withoutInserted === scaffoldBefore,
        "[req:cli-yaml-authoring#cli-bundled-asset-edits-preserve-comments] template-edit adding a scaffold config rule changes exactly one line, and fixture-edit keeps the fixture's comments",
        ruleEdit.stderr,
      );

      const forms = ["config.yaml", "scaffold/config.yaml", "strict-spec-driven/scaffold/config.yaml", "templates/strict-spec-driven/scaffold/config.yaml"]
        .map((key) => bundled.resolveAssetPath("bundled-scaffold-assets", key, checkout))
        .map((resolved) => ("assetPath" in resolved ? resolved.assetPath : resolved.error));
      context.assert(
        forms.every((resolved) => resolved === "templates/strict-spec-driven/scaffold/config.yaml"),
        "[req:cli-yaml-authoring#cli-bundled-asset-keys-accept-listed-forms] every printed key form of the scaffold config resolves to the one listed asset",
        forms.join(" | "),
      );
    } finally {
      rmSync(checkout, { recursive: true, force: true });
    }
  }
}
