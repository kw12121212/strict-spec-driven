import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { cli, loadDistModule, TestContext, type YamlModule } from "../support/harness.js";

type Diagnostic = { source: string; fieldPath: string; message: string; actual?: string };

const SPEC_ID = "demo";
const CHANGE = "demo-change";
const GATE = "[req:cli-change-lifecycle#cli-verify-limits-requirement-statement-length]";
const CONFIG = "[req:cli-change-lifecycle#cli-config-edit-records-statement-limit]";

/** A statement of exactly `length` characters. */
function statement(length: number): string {
  return "The system MUST ".padEnd(length, "x");
}

function requirement(text: string): Record<string, unknown> {
  return {
    strength: "MUST",
    statement: text,
    scenarios: { only: [{ GIVEN: "a precondition" }, { WHEN: "an action happens" }, { THEN: "an outcome is observable" }] },
  };
}

export async function runRequirementStatementSuite(context: TestContext): Promise<void> {
  const yaml = await loadDistModule<YamlModule>("yaml.js");
  context.section("Requirement statement length");

  const root = mkdtempSync(path.join(os.tmpdir(), "strict-statements-"));
  const configPath = path.join(root, ".strict-spec-driven", "config.yaml");
  const write = (relativePath: string, value: unknown): void => {
    const target = path.join(root, ".strict-spec-driven", relativePath);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, yaml.stringifyYamlDocument(value), "utf8");
  };
  const lengthDiagnostics = (command: "ready" | "verify", operations: Record<string, unknown>): { status: number | null; found: Diagnostic[] } => {
    write(`changes/${CHANGE}/specs/${SPEC_ID}.yaml`, {
      schema: "strict-spec-driven/delta-spec/v1",
      schema_version: 1,
      artifact_type: "delta_spec",
      schema_file: "templates/strict-spec-driven/schemas/delta-spec.yaml",
      target_spec: SPEC_ID,
      operations: { ADDED: {}, MODIFIED: {}, REMOVED: {}, ...operations },
    });
    const result = cli([command, CHANGE], { cwd: root });
    const { diagnostics } = JSON.parse(result.stdout) as { diagnostics: Diagnostic[] };
    return { status: result.status, found: diagnostics.filter((entry) => entry.source === "requirement_statement_length") };
  };

  try {
    write("config.yaml", {
      schema: "strict-spec-driven/config/v1",
      schema_version: 1,
      artifact_type: "workflow_config",
      preferred_human_language: "English",
      context: "statement suite workspace",
    });
    write(`specs/${SPEC_ID}.yaml`, {
      schema: "strict-spec-driven/main-spec/v1",
      schema_version: 1,
      artifact_type: "main_spec",
      schema_file: "templates/strict-spec-driven/schemas/main-spec.yaml",
      spec: { id: SPEC_ID, title: "Demo" },
      requirements: { recorded: requirement(statement(80)) },
    });

    const unconfigured = lengthDiagnostics("verify", { ADDED: { fresh: requirement(statement(5000)) } });
    context.assert(
      unconfigured.found.length === 0,
      `${GATE} a project that configures no maximum observes no statement-length diagnostic`,
      JSON.stringify(unconfigured.found),
    );

    const original = readFileSync(configPath, "utf8");
    for (const bad of ["0", "-5", "1.5", "many"]) {
      const refused = cli(["config-edit", `--statement-max-length=${bad}`], { cwd: root });
      context.assert(
        refused.status !== 0 && readFileSync(configPath, "utf8") === original,
        `${CONFIG} config-edit refuses the statement limit ${bad} and leaves the config unchanged`,
        refused.stdout + refused.stderr,
      );
    }
    const recorded = cli(["config-edit", "--statement-max-length", "50"], { cwd: root });
    const config = yaml.parseYamlFile<{ context: string; requirement_statements?: { max_length?: number } }>(configPath);
    context.assert(
      recorded.status === 0 && config.requirement_statements?.max_length === 50 && config.context === "statement suite workspace",
      `${CONFIG} config-edit records the statement limit and leaves other fields unchanged`,
      recorded.stdout + recorded.stderr,
    );

    for (const command of ["ready", "verify"] as const) {
      const blocked = lengthDiagnostics(command, { ADDED: { fresh: requirement(statement(51)) } });
      context.assert(
        blocked.status !== 0
          && blocked.found.length === 1
          && blocked.found[0].fieldPath === "$.operations.ADDED.fresh.statement"
          && ["'fresh'", "51", "50"].every((part) => blocked.found[0].message.includes(part)),
        `${GATE} ${command} blocks an added statement over the maximum, naming the requirement, its length, and the limit`,
        JSON.stringify(blocked),
      );
    }

    const wide = "\u{1F600}".repeat(50);
    const atLimit = lengthDiagnostics("verify", { ADDED: { fresh: requirement(statement(50)), wide: requirement(wide) } });
    context.assert(
      atLimit.found.length === 0,
      `${GATE} a statement of exactly the maximum passes, counting characters rather than UTF-16 units`,
      JSON.stringify(atLimit.found),
    );

    const restated = lengthDiagnostics("verify", { MODIFIED: { recorded: requirement(statement(80)) } });
    const lengthened = lengthDiagnostics("verify", { MODIFIED: { recorded: requirement(statement(81)) } });
    context.assert(
      restated.found.length === 0 && lengthened.found.length === 1,
      `${GATE} a recorded over-long statement may be restated but not lengthened`,
      JSON.stringify({ restated: restated.found, lengthened: lengthened.found }),
    );

    const removed = cli(["config-edit", "--remove-statement-max-length"], { cwd: root });
    context.assert(
      removed.status === 0 && !readFileSync(configPath, "utf8").includes("requirement_statements"),
      `${CONFIG} config-edit removes the statement limit together with the container it empties`,
      removed.stdout + removed.stderr,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
