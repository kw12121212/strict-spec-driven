import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { cli, loadDistModule, TestContext, type CommandResult, type YamlModule } from "../support/harness.js";

/**
 * Builds a citation token at run time. This repository scans its own test sources for citations,
 * so a literal fixture token naming a fake requirement would itself be reported as dangling.
 */
function cite(specId: string, requirementId: string): string {
  return "[req" + ":" + specId + "#" + requirementId + "]";
}

type Diagnostic = { source: string; artifactPath: string; fieldPath: string; message: string; line?: number };

function makeWorkspace(testGlobs: readonly string[] | undefined): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-citations-"));
  mkdirSync(path.join(root, ".strict-spec-driven"), { recursive: true });
  const lines = [
    "schema: strict-spec-driven/config/v1",
    "schema_version: 1",
    "artifact_type: workflow_config",
    "preferred_human_language: English",
    "context: citation suite workspace",
  ];
  if (testGlobs) lines.push("requirement_citations:", "  test_globs:", ...testGlobs.map((glob) => `    - '${glob}'`));
  writeFileSync(path.join(root, ".strict-spec-driven", "config.yaml"), `${lines.join("\n")}\n`, "utf8");
  return root;
}

function requirementBlock(requirementId: string, strength: string): string[] {
  return [
    `  ${requirementId}:`,
    `    strength: ${strength}`,
    `    statement: The system ${strength} satisfy ${requirementId}.`,
    "    scenarios:",
    "      only-scenario:",
    "        - GIVEN: a precondition",
    "        - WHEN: an action happens",
    "        - THEN: an outcome is observable",
  ];
}

function writeMainSpec(root: string, specId: string, requirementIds: readonly string[]): void {
  const specsDir = path.join(root, ".strict-spec-driven", "specs");
  mkdirSync(specsDir, { recursive: true });
  writeFileSync(
    path.join(specsDir, `${specId}.yaml`),
    [
      "schema: strict-spec-driven/main-spec/v1",
      "schema_version: 1",
      "artifact_type: main_spec",
      "schema_file: templates/strict-spec-driven/schemas/main-spec.yaml",
      "spec:",
      `  id: ${specId}`,
      `  title: ${specId}`,
      "requirements:",
      ...requirementIds.flatMap((requirementId) => requirementBlock(requirementId, "MUST")),
      "",
    ].join("\n"),
    "utf8",
  );
}

type DeltaOperations = {
  ADDED?: Record<string, string>;
  MODIFIED?: Record<string, string>;
  REMOVED?: string[];
};

function writeDeltaSpec(root: string, changeName: string, specId: string, operations: DeltaOperations): void {
  const specsDir = path.join(root, ".strict-spec-driven", "changes", changeName, "specs");
  mkdirSync(specsDir, { recursive: true });
  const group = (entries: Record<string, string> | undefined): string[] =>
    Object.entries(entries ?? {}).flatMap(([requirementId, strength]) =>
      requirementBlock(requirementId, strength).map((line) => `  ${line}`));
  const removed = (operations.REMOVED ?? []).flatMap((requirementId) => [`    ${requirementId}:`, "      reason: retired"]);
  writeFileSync(
    path.join(specsDir, `${specId}.yaml`),
    [
      "schema: strict-spec-driven/delta-spec/v1",
      "schema_version: 1",
      "artifact_type: delta_spec",
      "schema_file: templates/strict-spec-driven/schemas/delta-spec.yaml",
      `target_spec: ${specId}`,
      "operations:",
      ...(operations.ADDED ? ["  ADDED:", ...group(operations.ADDED)] : ["  ADDED: {}"]),
      ...(operations.MODIFIED ? ["  MODIFIED:", ...group(operations.MODIFIED)] : ["  MODIFIED: {}"]),
      ...(removed.length > 0 ? ["  REMOVED:", ...removed] : ["  REMOVED: {}"]),
      "",
    ].join("\n"),
    "utf8",
  );
}

function writeSource(root: string, relativePath: string, lines: readonly string[]): void {
  const fullPath = path.join(root, relativePath);
  mkdirSync(path.dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, `${lines.join("\n")}\n`, "utf8");
}

function citationDiagnostics(result: CommandResult): Diagnostic[] {
  const parsed = JSON.parse(result.stdout) as { diagnostics: Diagnostic[] };
  return parsed.diagnostics.filter((diagnostic) => diagnostic.source.startsWith("requirement_citation"));
}

export async function runRequirementCitationSuite(context: TestContext): Promise<void> {
  const yaml = await loadDistModule<YamlModule>("yaml.js");
  context.section("Requirement citations");

  {
    const root = makeWorkspace(undefined);
    try {
      const first = cli(["config-edit", "--citation-test-glob", "test/**/*.ts"], { cwd: root });
      const second = cli(["config-edit", "--citation-test-glob", "test/**/*.ts"], { cwd: root });
      const config = yaml.parseYamlDocument<{ context: string; requirement_citations?: { test_globs?: string[] } }>(
        readFileSync(path.join(root, ".strict-spec-driven", "config.yaml"), "utf8"),
      );
      context.assert(
        first.status === 0 && second.status === 0
          && JSON.stringify(config.requirement_citations?.test_globs) === JSON.stringify(["test/**/*.ts"])
          && config.context === "citation suite workspace",
        "[req:cli-foundation#cli-config-edit-records-citation-test-globs] config-edit appends a citation test glob once and leaves other fields unchanged",
        `${first.stderr}${second.stderr}${JSON.stringify(config)}`,
      );

      cli(["config-edit", "--citation-test-glob", "spec/**/*.js"], { cwd: root });
      const removed = cli(["config-edit", "--remove-citation-test-glob", "test/**/*.ts"], { cwd: root });
      const afterRemoval = yaml.parseYamlDocument<{ requirement_citations?: { test_globs?: string[] } }>(
        readFileSync(path.join(root, ".strict-spec-driven", "config.yaml"), "utf8"),
      );
      context.assert(
        removed.status === 0 && JSON.stringify(afterRemoval.requirement_citations?.test_globs) === JSON.stringify(["spec/**/*.js"]),
        "config-edit --remove-citation-test-glob removes only the named glob",
        JSON.stringify(afterRemoval),
      );

      cli(["config-edit", "--remove-citation-test-glob", "spec/**/*.js"], { cwd: root });
      const emptied = readFileSync(path.join(root, ".strict-spec-driven", "config.yaml"), "utf8");
      context.assert(
        !emptied.includes("requirement_citations"),
        "removing the last citation glob removes the emptied requirement_citations container",
        emptied,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace(undefined);
    try {
      const configPath = path.join(root, ".strict-spec-driven", "config.yaml");
      writeFileSync(configPath, `${readFileSync(configPath, "utf8")}requirement_citations:\n  test_globs: test/**/*.ts\n`, "utf8");
      const original = readFileSync(configPath, "utf8");
      for (const badList of ["['']", "[1]"]) {
        writeFileSync(configPath, `${original}requirement_citations:\n  test_globs: ${badList}\n`, "utf8");
        const snapshot = readFileSync(configPath, "utf8");
        const refused = cli(["config-edit", "--context", "changed"], { cwd: root });
        context.assert(
          refused.status !== 0 && readFileSync(configPath, "utf8") === snapshot,
          `the config schema rejects requirement_citations.test_globs ${badList}`,
          refused.stdout + refused.stderr,
        );
      }
      writeFileSync(configPath, original, "utf8");
      for (const badGlob of ["/abs/test/**/*.ts", "../outside/**/*.ts"]) {
        const refused = cli(["config-edit", "--citation-test-glob", badGlob], { cwd: root });
        context.assert(
          refused.status !== 0 && readFileSync(configPath, "utf8") === original,
          `config-edit refuses the non-repository citation test glob ${badGlob}`,
          refused.stderr,
        );
      }

      writeFileSync(configPath, `${original}requirement_citations:\n  test_globs: test/**/*.ts\n`, "utf8");
      const before = readFileSync(configPath, "utf8");
      const rejected = cli(["config-edit", "--context", "changed"], { cwd: root });
      context.assert(
        rejected.status !== 0 && readFileSync(configPath, "utf8") === before,
        "the config schema rejects a requirement_citations.test_globs value that is not a list and leaves the config unchanged",
        rejected.stdout + rejected.stderr,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace(["test/**/*.ts"]);
    try {
      writeMainSpec(root, "demo-spec", ["existing-requirement"]);
      writeDeltaSpec(root, "demo-change", "demo-spec", { ADDED: { "new-requirement": "MUST" } });
      writeSource(root, "test/unit/demo.test.ts", [`it("covers the old one ${cite("demo-spec", "existing-requirement")}", () => {});`]);

      const readiness = cli(["ready", "demo-change"], { cwd: root });
      context.assert(
        !readiness.stdout.includes("requirement_citation"),
        "ready does not block proposal handoff on a requirement whose citing test is not written yet",
        readiness.stdout,
      );

      const blocked = cli(["verify", "demo-change"], { cwd: root });
      const missing = citationDiagnostics(blocked).filter((diagnostic) => diagnostic.source === "requirement_citation_missing");
      context.assert(
        blocked.status !== 0
          && missing.length === 1
          && missing[0]?.fieldPath === "$.operations.ADDED.new-requirement"
          && (missing[0]?.message.includes(cite("demo-spec", "new-requirement")) ?? false),
        "[req:cli-foundation#cli-verify-requires-citations-for-delta-must-requirements] verify blocks an uncited ADDED MUST requirement and names the token to add",
        blocked.stdout,
      );

      writeSource(root, "test/unit/new.test.ts", [`it("covers the new one ${cite("demo-spec", "new-requirement")}", () => {});`]);
      const cited = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        citationDiagnostics(cited).length === 0,
        "verify reports no citation diagnostic once a scanned test cites the ADDED MUST requirement",
        cited.stdout,
      );

      writeSource(root, "node_modules/pkg/test/ignored.ts", [cite("demo-spec", "missing-in-dependency")]);
      writeSource(root, "test/dist/stale.ts", [cite("demo-spec", "missing-in-build-output")]);
      const skipped = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        citationDiagnostics(skipped).length === 0,
        "the citation scan skips node_modules and dist even when a glob would match beneath them",
        skipped.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace(["test/**/*.ts"]);
    try {
      writeMainSpec(root, "demo-spec", ["existing-requirement"]);
      writeDeltaSpec(root, "demo-change", "demo-spec", { MODIFIED: { "existing-requirement": "MUST" } });
      writeSource(root, "test/other.ts", ["no citations here"]);
      const modified = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        citationDiagnostics(modified).some((diagnostic) => diagnostic.fieldPath === "$.operations.MODIFIED.existing-requirement"),
        "verify gates a MODIFIED MUST requirement that no test cites",
        modified.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace(["test/**/*.ts"]);
    try {
      writeMainSpec(root, "demo-spec", ["existing-requirement"]);
      writeDeltaSpec(root, "demo-change", "demo-spec", { ADDED: { "optional-requirement": "SHOULD", "allowed-requirement": "MAY" } });
      writeSource(root, "test/other.ts", ["no citations here"]);
      const result = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        citationDiagnostics(result).length === 0,
        "verify does not gate SHOULD or MAY requirements a change adds",
        result.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace(undefined);
    try {
      writeMainSpec(root, "demo-spec", ["existing-requirement"]);
      writeDeltaSpec(root, "demo-change", "demo-spec", { ADDED: { "first-requirement": "MUST", "second-requirement": "MUST" } });
      const result = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        citationDiagnostics(result).length === 0,
        "a project that has not configured citation test globs is not gated, even for MUST requirements a change adds",
        result.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace(["test/**/*.ts"]);
    try {
      writeMainSpec(root, "demo-spec", ["kept-requirement", "retired-requirement"]);
      writeDeltaSpec(root, "demo-change", "demo-spec", { REMOVED: ["retired-requirement"] });
      writeSource(root, "test/legacy.ts", ["// header", `it("old ${cite("demo-spec", "retired-requirement")}", () => {});`]);
      const result = cli(["verify", "demo-change"], { cwd: root });
      const dangling = citationDiagnostics(result).filter((diagnostic) => diagnostic.source === "requirement_citation_dangling");
      context.assert(
        result.status !== 0
          && dangling.length === 1
          && dangling[0]?.artifactPath === "test/legacy.ts"
          && dangling[0]?.line === 2
          && (dangling[0]?.message.includes("retired-requirement") ?? false),
        "[req:cli-foundation#cli-verify-reports-dangling-requirement-citations] verify blocks a citation of a requirement the change removes and names its file and line",
        result.stdout,
      );

      writeSource(root, "test/legacy.ts", [`it("bad ${cite("ghost-spec", "kept-requirement")}", () => {});`]);
      const unknownSpec = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        citationDiagnostics(unknownSpec).some((diagnostic) => diagnostic.source === "requirement_citation_dangling"
          && diagnostic.message.includes("ghost-spec")),
        "verify blocks a citation naming a spec that no main spec or active delta declares",
        unknownSpec.stdout,
      );

      writeDeltaSpec(root, "other-change", "demo-spec", { ADDED: { "fresh-requirement": "SHOULD" } });
      writeSource(root, "test/legacy.ts", [`it("fresh ${cite("demo-spec", "fresh-requirement")}", () => {});`]);
      const otherActive = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        citationDiagnostics(otherActive).length === 0,
        "a citation of a requirement another active change adds is not reported as dangling",
        otherActive.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace(["test/**/*.ts"]);
    try {
      writeMainSpec(root, "demo-spec", ["cited-requirement", "uncited-requirement"]);
      writeSource(root, "test/a.ts", [cite("demo-spec", "cited-requirement"), cite("demo-spec", "vanished-requirement")]);
      const report = cli(["citation-status"], { cwd: root });
      const parsed = JSON.parse(report.stdout) as {
        configured: boolean;
        totals: { requirements: number; cited: number; uncited: number };
        specs: { specId: string; requirementCount: number; citedCount: number; uncited: string[] }[];
        danglingCitations: { file: string; line: number; requirementId: string }[];
      };
      context.assert(
        report.status === 0
          && parsed.configured
          && parsed.totals.requirements === 2
          && parsed.totals.cited === 1
          && JSON.stringify(parsed.specs[0]?.uncited) === JSON.stringify(["uncited-requirement"])
          && parsed.danglingCitations.length === 1
          && parsed.danglingCitations[0]?.file === "test/a.ts"
          && parsed.danglingCitations[0]?.line === 2,
        "[req:cli-foundation#cli-citation-status-reports-requirement-coverage] citation-status reports counts, uncited ids, and dangling citations and exits zero",
        report.stdout + report.stderr,
      );

      const unknown = cli(["citation-status", "--spec", "missing-spec"], { cwd: root });
      context.assert(
        unknown.status !== 0 && unknown.stderr.includes("missing-spec"),
        "citation-status exits non-zero naming an unknown --spec id",
        unknown.stderr,
      );

      writeMainSpec(root, "other-spec", ["other-requirement"]);
      writeSource(root, "test/b.ts", [cite("other-spec", "gone-requirement")]);
      const narrowed = cli(["citation-status", "--spec", "demo-spec"], { cwd: root });
      const narrowedReport = JSON.parse(narrowed.stdout) as {
        specs: { specId: string }[];
        danglingCitations: { specId: string }[];
      };
      context.assert(
        narrowed.status === 0
          && JSON.stringify(narrowedReport.specs.map((spec) => spec.specId)) === JSON.stringify(["demo-spec"])
          && narrowedReport.danglingCitations.length === 1
          && narrowedReport.danglingCitations.every((citation) => citation.specId === "demo-spec"),
        "citation-status --spec reports only that spec and only the dangling citations naming it",
        narrowed.stdout,
      );

      const repeated = cli(["citation-status", "--spec", "demo-spec", "--spec", "other-spec"], { cwd: root });
      const unknownFlag = cli(["citation-status", "--area", "x"], { cwd: root });
      context.assert(
        repeated.status !== 0 && unknownFlag.status !== 0,
        "citation-status exits non-zero for a repeated --spec or an unsupported flag",
        repeated.stderr + unknownFlag.stderr,
      );

      const listTree = (): string => {
        const files: string[] = [];
        const walk = (dir: string): void => {
          for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else files.push(`${path.relative(root, full)}:${statSync(full).mtimeMs}:${readFileSync(full, "utf8").length}`);
          }
        };
        walk(root);
        return files.sort().join("\n");
      };
      const treeBefore = listTree();
      cli(["citation-status"], { cwd: root });
      context.assert(listTree() === treeBefore, "citation-status creates and modifies no file");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace(undefined);
    try {
      writeMainSpec(root, "demo-spec", ["only-requirement"]);
      const report = cli(["citation-status"], { cwd: root });
      const parsed = JSON.parse(report.stdout) as { configured: boolean; scannedFileCount: number; totals: { uncited: number } };
      context.assert(
        report.status === 0 && !parsed.configured && parsed.scannedFileCount === 0 && parsed.totals.uncited === 1,
        "citation-status reports an unconfigured project as uncited and still exits zero",
        report.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
}
