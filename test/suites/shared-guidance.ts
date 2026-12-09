import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { cli, loadDistModule, TestContext } from "../support/harness.js";

type ProtocolModule = { YAML_AUTHORING_PROTOCOL_BOUNDARY: { id: string; statement: string } };

const CONFIRMATION = "strict workflow state exists: .strict-spec-driven/";

/** An initialized project whose config.yaml has its preferred_human_language line rewritten. */
function projectWithLanguageLine(languageLine: string | undefined): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-shared-guidance-"));
  cli(["init"], { cwd: root });
  const configPath = path.join(root, ".strict-spec-driven", "config.yaml");
  const lines = readFileSync(configPath, "utf8").split("\n");
  const index = lines.findIndex((line) => line.startsWith("preferred_human_language:"));
  if (languageLine === undefined) lines.splice(index, 1);
  else lines[index] = languageLine;
  writeFileSync(configPath, lines.join("\n"), "utf8");
  return root;
}

export async function runSharedGuidanceSuite(context: TestContext): Promise<void> {
  context.section("Shared guidance from check-workflow-state");
  const { YAML_AUTHORING_PROTOCOL_BOUNDARY } = await loadDistModule<ProtocolModule>("yaml-authoring-protocol.js");

  const chinese = projectWithLanguageLine("preferred_human_language: Chinese");
  const unset = projectWithLanguageLine(undefined);
  const blank = projectWithLanguageLine('preferred_human_language: "  "');
  const noConfig = projectWithLanguageLine("preferred_human_language: Chinese");
  rmSync(path.join(noConfig, ".strict-spec-driven", "config.yaml"));
  const missing = mkdtempSync(path.join(os.tmpdir(), "strict-shared-guidance-missing-"));
  try {
    const configured = cli(["check-workflow-state"], { cwd: chinese });
    const configuredLines = configured.stdout.trimEnd().split("\n");
    context.assert(
      configured.status === 0
        && configuredLines[0] === CONFIRMATION
        && configuredLines.some((line) => line.includes("Chinese") && line.includes("preferred_human_language")),
      "[req:cli-foundation#cli-check-workflow-state-reports-shared-guidance] check-workflow-state keeps its confirmation line first and reports the configured preferred human language",
      configured.stdout + configured.stderr,
    );

    const defaulted = cli(["check-workflow-state"], { cwd: unset });
    const blanked = cli(["check-workflow-state"], { cwd: blank });
    const configless = cli(["check-workflow-state"], { cwd: noConfig });
    context.assert(
      defaulted.status === 0
        && defaulted.stdout.startsWith(CONFIRMATION)
        && /preferred human language: English \(the default; preferred_human_language is not set/.test(defaulted.stdout)
        && blanked.status === 0
        && /preferred human language: English \(the default; preferred_human_language is not set/.test(blanked.stdout)
        && configless.status === 0
        && /preferred human language: English \(the default; the project has no \.strict-spec-driven\/config\.yaml/.test(configless.stdout),
      "[req:cli-foundation#cli-check-workflow-state-reports-shared-guidance] check-workflow-state reports English as the default, naming whether the field is unset or blank or the config file is absent",
      defaulted.stdout + blanked.stdout + configless.stdout,
    );

    // The pointer must lead to the protocol's stop-rather-than-edit boundary, which is what a skill
    // no longer restates.
    const protocol = cli(["yaml-authoring-protocol", "change-planning-state"], { cwd: chinese });
    const boundary = (JSON.parse(protocol.stdout) as { boundary?: { id?: string } }).boundary;
    context.assert(
      configured.stdout.includes("yaml-authoring-protocol <artifact-kind>")
        && configured.stdout.includes(YAML_AUTHORING_PROTOCOL_BOUNDARY.statement)
        && protocol.status === 0
        && boundary?.id === "no-direct-edit-fallback",
      "[req:cli-foundation#cli-check-workflow-state-reports-shared-guidance] check-workflow-state points at yaml-authoring-protocol and states the protocol module's no-fallback boundary verbatim",
      configured.stdout,
    );
    context.assert(
      protocol.status === 0 && boundary?.id === "no-direct-edit-fallback",
      "[req:cli-foundation#cli-mutation-capable-skills-carry-authoring-protocol] the protocol command check-workflow-state names reports the no-fallback boundary bound to the artifact kind",
      protocol.stderr,
    );

    const absent = cli(["check-workflow-state"], { cwd: missing });
    const extra = cli(["check-workflow-state", "extra"], { cwd: chinese });
    context.assert(
      absent.status === 1
        && absent.stderr.includes("strict workflow state is missing: .strict-spec-driven/")
        && !absent.stdout.includes("preferred human language")
        && !absent.stdout.includes("yaml authoring")
        && extra.status === 1,
      "[req:cli-foundation#cli-check-workflow-state-reports-shared-guidance] missing state keeps its message and exit status with no guidance lines, and arguments are still refused",
      absent.stdout + absent.stderr,
    );
  } finally {
    for (const dir of [chinese, unset, blank, noConfig, missing]) rmSync(dir, { recursive: true, force: true });
  }
}
