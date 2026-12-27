import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { CORE_SCHEMA, load } from "js-yaml";
import { cli, loadDistModule, TestContext, type YamlModule } from "../support/harness.js";

const CITATION = "[req:cli-foundation#cli-yaml-parsing-uses-core-schema]";

export async function runYamlCoreSchemaSuite(context: TestContext): Promise<void> {
  const yaml = await loadDistModule<YamlModule>("yaml.js");
  context.section("YAML core schema");

  const text = "day: 2026-12-26\nat: 2026-12-26T10:00:00Z\nanswer: no\nbase: &b\n  x: 1\nmerged:\n  <<: *b\n  y: 2\nalias: *b\n";
  const parsed = yaml.parseYamlDocument<Record<string, unknown>>(text);
  context.assert(
    JSON.stringify(parsed) === JSON.stringify(load(text, { schema: CORE_SCHEMA }))
      && parsed.day === "2026-12-26"
      && parsed.at === "2026-12-26T10:00:00Z",
    `${CITATION} an unquoted date or timestamp reads as the string written, exactly as the viewers read it`,
    JSON.stringify(parsed),
  );
  context.assert(
    JSON.stringify(parsed.merged) === JSON.stringify({ "<<": { x: 1 }, y: 2 }) && JSON.stringify(parsed.alias) === JSON.stringify({ x: 1 }),
    `${CITATION} a << key merges nothing while a plain alias still resolves`,
    JSON.stringify(parsed),
  );
  const written = yaml.stringifyYamlDocument({ day: "2026-12-26" });
  context.assert(written === "day: '2026-12-26'\n", `${CITATION} a date-like string is serialized quoted`, written);

  const root = mkdtempSync(path.join(os.tmpdir(), "strict-core-schema-"));
  try {
    mkdirSync(path.join(root, ".strict-spec-driven"), { recursive: true });
    const configPath = path.join(root, ".strict-spec-driven", "config.yaml");
    writeFileSync(
      configPath,
      "schema: strict-spec-driven/config/v1\nschema_version: 1\nartifact_type: workflow_config\npreferred_human_language: English\ncontext: 2026-12-26\n",
      "utf8",
    );
    const checked = cli(["check-workflow-state"], { cwd: root });
    const edited = cli(["config-edit", "--rule", "specs:Keep it short"], { cwd: root });
    const after = readFileSync(configPath, "utf8");
    context.assert(
      checked.status === 0 && edited.status === 0 && after.includes("context: '2026-12-26'"),
      `${CITATION} the CLI validates a string field holding an unquoted date and rewrites it quoted`,
      `${checked.stderr}${edited.stdout}${edited.stderr}\n${after}`,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
