import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { cli, loadDistModule, TestContext } from "../support/harness.js";

type Diagnostic = { source: string; fieldPath: string; message: string };
type VerifyPayload = { valid: boolean; totalTasks: number; diagnostics: Diagnostic[] };
type ResourcesModule = {
  readStrictResourceText(projectRoot: string, uri: string): string;
  listTemplateResources(projectRoot: string, resource: { name: string; uri: string }): { resources: { uri: string }[] };
};
type ValidationModule = {
  loadBundledSchemaByArtifactType(artifactType: string): Record<string, unknown>;
  validateArtifact(schema: Record<string, unknown>, value: unknown, artifactPath: string): { diagnostics: unknown[] };
};

/** An initialized project holding one change whose required artifacts are authored and which has no task list. */
function changeWithoutTaskList(change: string): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-optional-tasks-"));
  cli(["init"], { cwd: root });
  cli(["propose", change], { cwd: root });
  cli([
    "generate", change, "proposal",
    "--what", "Change behavior without a task list", "--why", "Prove the task list is optional",
    "--in", "One scoped edit", "--out", "Everything else", "--unchanged", "Existing behavior",
  ], { cwd: root });
  cli([
    "generate", change, "design", "--approach", "Implement in one session",
    "--decision", "no-delta-spec", "--decision-text", "No spec change", "--rationale", "The fixture is technical only",
  ], { cwd: root });
  const resolve = ["generate", change, "questions"];
  for (const id of ["requirement-problem", "requirement-outcome", "requirement-trigger", "requirement-non-goals", "requirement-interpretation"]) {
    resolve.push("--resolve", id, "--answer", `Answer for ${id}`, "--answered-by", "roadmap");
  }
  cli(resolve, { cwd: root });
  return root;
}

function verify(root: string, change: string): VerifyPayload {
  return JSON.parse(cli(["verify", change], { cwd: root }).stdout) as VerifyPayload;
}

export async function runOptionalTaskListSuite(context: TestContext): Promise<void> {
  context.section("Optional change task list");
  const validation = await loadDistModule<ValidationModule>("validation.js");
  const resources = await loadDistModule<ResourcesModule>("mcp/resources.js");

  {
    const change = "no-task-list";
    const root = changeWithoutTaskList(change);
    try {
      const tasksPath = path.join(root, ".strict-spec-driven", "changes", change, "tasks.yaml");
      const payload = verify(root, change);
      const ready = JSON.parse(cli(["ready", change], { cwd: root }).stdout) as { ready: boolean };
      context.assert(
        !existsSync(tasksPath)
          && payload.valid === true
          && payload.totalTasks === 0
          && !payload.diagnostics.some((diagnostic) => diagnostic.source === "missing_artifact")
          && ready.ready === true,
        "[req:cli-change-lifecycle#cli-change-task-list-is-optional] [req:cli-change-lifecycle#cli-verify-reads-active-change-artifacts] [req:cli-change-lifecycle#cli-checks-proposal-readiness] verify and ready accept a change that has no tasks.yaml",
        JSON.stringify(payload),
      );

      const apply = cli(["apply", change], { cwd: root });
      context.assert(
        apply.status === 1
          && apply.stderr.includes("has no task list")
          && apply.stderr.includes(`strict-spec-cli generate ${change} tasks`)
          && !existsSync(tasksPath),
        "[req:cli-change-lifecycle#cli-apply-reads-tasks-yaml] apply on a change without a task list says so, names generate tasks, and writes nothing",
        apply.stderr,
      );
      const missingChange = cli(["apply", "absent-change"], { cwd: root });
      context.assert(
        missingChange.status === 1 && missingChange.stderr.includes("not found"),
        "apply still reports a change that does not exist as not found",
        missingChange.stderr,
      );

      // An unrelated archived change whose name ends with this one, carrying a task list.
      const otherArchive = path.join(root, ".strict-spec-driven", "changes", "archive", `2026-01-01-other-${change}`);
      mkdirSync(otherArchive, { recursive: true });
      writeFileSync(path.join(otherArchive, "tasks.yaml"), "schema: strict-spec-driven/task-list/v2\n", "utf8");
      let resourceError = "";
      try {
        resources.readStrictResourceText(root, `strict://changes/${change}/tasks`);
      } catch (error) {
        resourceError = error instanceof Error ? error.message : String(error);
      }
      const listed = resources.listTemplateResources(root, { name: "change_tasks", uri: "strict://changes/{change}/tasks" });
      context.assert(
        resourceError.includes("not found") && listed.resources.length === 0,
        "the MCP task resource neither lists nor substitutes another change's task list for a change without one",
        `${resourceError} ${JSON.stringify(listed)}`,
      );

      const archive = cli(["archive", change], { cwd: root });
      context.assert(
        archive.status === 0,
        "[req:cli-change-lifecycle#cli-change-task-list-is-optional] archive accepts an otherwise valid change that has no tasks.yaml",
        archive.stderr,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const change = "pending-task-list";
    const root = changeWithoutTaskList(change);
    try {
      cli(["generate", change, "tasks", "--implementation", "--task", "do-work", "--text", "Do the work."], { cwd: root });
      const pending = verify(root, change);
      const archive = cli(["archive", change], { cwd: root });
      context.assert(
        pending.valid === false
          && pending.totalTasks === 1
          && pending.diagnostics.some((diagnostic) => diagnostic.source === "task_completion")
          && archive.status !== 0,
        "[req:cli-change-lifecycle#cli-change-task-list-is-optional] a present task list is still checked, so its pending task blocks verify and archive",
        JSON.stringify(pending.diagnostics),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const change = "gated-task-list";
    const root = changeWithoutTaskList(change);
    const tasksPath = path.join(root, ".strict-spec-driven", "changes", change, "tasks.yaml");
    try {
      cli([
        "generate", change, "tasks",
        "--testing", "--task", "run-tests", "--text", "Run the tests.", "--status", "complete", "--command", "true",
      ], { cwd: root });
      const ungated = verify(root, change);
      const written = readFileSync(tasksPath, "utf8");

      writeFileSync(tasksPath, `${written}testing_gates:\n  validation_task: ""\n  unit_test_task: ""\n`, "utf8");
      const emptyGates = verify(root, change);

      writeFileSync(tasksPath, `${written}testing_gates:\n  validation_task: missing-task\n  unit_test_task: run-tests\n`, "utf8");
      const dangling = verify(root, change);
      context.assert(
        !written.includes("testing_gates")
          && !ungated.diagnostics.some((diagnostic) => diagnostic.source === "testing_gates")
          && !emptyGates.diagnostics.some((diagnostic) => diagnostic.source === "testing_gates")
          && dangling.diagnostics.some((diagnostic) => diagnostic.source === "testing_gates"
            && diagnostic.fieldPath === "$.testing_gates.validation_task"),
        "[req:cli-change-lifecycle#cli-verify-validates-testing-gates] unset or empty testing gates are accepted while a set gate naming a missing Testing task is reported",
        JSON.stringify({ ungated: ungated.diagnostics, emptyGates: emptyGates.diagnostics, dangling: dangling.diagnostics }),
      );

      const cleared = cli(["generate", change, "tasks", "--validation-task=", "--unit-test-task="], { cwd: root });
      const afterClear = verify(root, change);
      context.assert(
        cleared.status === 0
          && !readFileSync(tasksPath, "utf8").includes("testing_gates")
          && !afterClear.diagnostics.some((diagnostic) => diagnostic.source === "testing_gates"),
        "passing empty gate values clears a dangling testing gate, as the generate help documents",
        cleared.stderr + JSON.stringify(afterClear.diagnostics),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const schema = validation.loadBundledSchemaByArtifactType("task_list");
    const base = {
      schema: "strict-spec-driven/task-list/v2",
      schema_version: 2,
      artifact_type: "task_list",
      schema_file: "templates/strict-spec-driven/schemas/task-list.yaml",
      change: "schema-check",
      sections: { Implementation: { "do-work": { text: "Do the work.", status: "pending" } } },
    };
    const withoutGates = validation.validateArtifact(schema, base, "tasks.yaml").diagnostics;
    const withGates = validation.validateArtifact(
      schema,
      { ...base, testing_gates: { validation_task: "run-tests", unit_test_task: "run-tests" } },
      "tasks.yaml",
    ).diagnostics;
    context.assert(
      withoutGates.length === 0 && withGates.length === 0,
      "[req:contracts-yaml-artifacts#yaml-task-testing-gates] the task-list schema accepts a list without testing_gates and still accepts one that carries them",
      JSON.stringify({ withoutGates, withGates }),
    );
  }
}
