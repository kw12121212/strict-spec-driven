import { mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { cli, TestContext } from "../support/harness.js";

const READY_APPLY = "[req:cli-change-lifecycle#cli-ready-suggests-implementation-when-ready]";
const LIST_PROGRESS = "[req:cli-change-lifecycle#cli-list-reports-task-less-change-progress]";

type Suggestion = { command: string };

function freshProject(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-task-less-progress-"));
  cli(["init"], { cwd: root });
  return root;
}

type EvidenceOptions = { treeChanged?: boolean; recordedChange?: string; digest?: string };

const VALID_DIGEST = `sha256:${"0".repeat(64)}`;

function writeEvidence(root: string, change: string, exitStatus: number, options: EvidenceOptions = {}): void {
  writeFileSync(
    path.join(root, ".strict-spec-driven", "changes", change, "evidence.yaml"),
    [
      "schema: strict-spec-driven/change-evidence/v1",
      "schema_version: 1",
      "artifact_type: change_evidence",
      "schema_file: templates/strict-spec-driven/schemas/change-evidence.yaml",
      `change: ${options.recordedChange ?? change}`,
      "project_regression:",
      "  command: bun test/run.ts",
      `  exit_status: ${exitStatus}`,
      "  started_at: '2026-12-09T00:00:00.000Z'",
      "  finished_at: '2026-12-09T00:01:00.000Z'",
      `  log_path: .strict-spec-driven/.runtime/evidence/${change}.log`,
      "  fingerprint:",
      "    method: git-worktree",
      `    digest: ${options.digest ?? VALID_DIGEST}`,
      "    excludes:",
      "      - .strict-spec-driven/",
      ...(options.treeChanged ? ["  tree_changed_during_run: true"] : []),
      "",
    ].join("\n"),
  );
}

function listedStatus(root: string, change: string): string | undefined {
  const listed = cli(["list"], { cwd: root });
  const line = listed.stdout.split("\n").find((entry) => entry.trim().startsWith(`${change} `));
  return line?.trim().slice(change.length).trim();
}

export async function runTaskLessProgressSuite(context: TestContext): Promise<void> {
  context.section("Progress reporting for changes without a task list");

  const root = freshProject();
  try {
    const change = "tidy-release";
    const proposal = cli(["generate", change, "proposal", "--lane", "light",
      "--what", "Tidy the release script.", "--why", "It repeats itself.",
      "--in", "scripts/release.sh", "--out", "Release behavior", "--unchanged", "Every release step"], { cwd: root });
    context.assert(proposal.status === 0, "task-less progress setup writes a light proposal", proposal.stderr);

    const ready = cli(["ready", change], { cwd: root });
    const readyResult = JSON.parse(ready.stdout) as { ready: boolean; suggestions: Suggestion[] };
    const commands = readyResult.suggestions.map((suggestion) => suggestion.command);
    context.assert(
      ready.status === 0 && readyResult.ready
        && commands.includes(`/strict-spec-apply ${change}`)
        && !commands.includes(`/strict-spec-review ${change}`),
      `${READY_APPLY} ready points a ready change at the apply skill and not at review`,
      ready.stdout,
    );

    const next = cli(["next", change], { cwd: root });
    const nextResult = JSON.parse(next.stdout) as { suggestions: Suggestion[] };
    context.assert(
      !nextResult.suggestions.some((suggestion) => suggestion.command === `/strict-spec-apply ${change}`)
        && nextResult.suggestions.some((suggestion) => suggestion.command === `/strict-spec-review ${change}`),
      `${READY_APPLY} next keeps suggesting review for a clean change and does not adopt ready's apply suggestion`,
      next.stdout,
    );

    // A change that is not ready keeps ready's diagnostics-driven suggestions and gains no apply step.
    const full = cli(["generate", "full-change", "proposal",
      "--what", "Change a behavior.", "--why", "Users need it.",
      "--in", "src/feature.ts", "--out", "Nothing else", "--unchanged", "Other behavior"], { cwd: root });
    const notReady = cli(["ready", "full-change"], { cwd: root });
    const notReadyResult = JSON.parse(notReady.stdout) as { ready: boolean; suggestions: Suggestion[] };
    context.assert(
      full.status === 0 && notReady.status !== 0 && !notReadyResult.ready
        && !notReadyResult.suggestions.some((suggestion) => suggestion.command.startsWith("/strict-spec-apply")),
      `${READY_APPLY} ready on a change that is not ready suggests no apply step`,
      notReady.stdout,
    );

    context.assert(
      listedStatus(root, change) === "proposed",
      `${LIST_PROGRESS} list reports a task-less change without evidence as proposed`,
      cli(["list"], { cwd: root }).stdout,
    );

    writeEvidence(root, change, 0);
    context.assert(
      listedStatus(root, change) === "evidence passed",
      `${LIST_PROGRESS} list reports a task-less change whose evidence passed`,
      cli(["list"], { cwd: root }).stdout,
    );
    const modifyListing = cli(["modify"], { cwd: root });
    context.assert(
      modifyListing.stdout.includes(`${change}    evidence passed`),
      `${LIST_PROGRESS} modify lists the same evidence-derived status`,
      modifyListing.stdout,
    );

    writeEvidence(root, change, 1);
    context.assert(
      listedStatus(root, change) === "evidence failed",
      `${LIST_PROGRESS} list reports a task-less change whose evidence failed`,
      cli(["list"], { cwd: root }).stdout,
    );

    writeEvidence(root, change, 0, { treeChanged: true });
    context.assert(
      listedStatus(root, change) === "evidence failed",
      `${LIST_PROGRESS} list does not report a run whose tree changed during it as passed`,
      cli(["list"], { cwd: root }).stdout,
    );

    writeEvidence(root, change, 0, { digest: "sha256:0000" });
    context.assert(
      listedStatus(root, change) === "invalid",
      `${LIST_PROGRESS} list reports a schema-invalid evidence record as invalid`,
      cli(["list"], { cwd: root }).stdout,
    );

    writeEvidence(root, change, 0, { recordedChange: "another-change" });
    context.assert(
      listedStatus(root, change) === "invalid",
      `${LIST_PROGRESS} list reports an evidence record naming another change as invalid`,
      cli(["list"], { cwd: root }).stdout,
    );

    // An open question keeps a change blocked, whatever its evidence says.
    const opened = cli(["generate", "full-change", "questions", "--open", "scope-edge",
      "--question", "Does the change cover the edge case?", "--context", "Scope decides the tests."], { cwd: root });
    writeEvidence(root, "full-change", 0);
    context.assert(
      opened.status === 0 && listedStatus(root, "full-change") === "blocked",
      `${LIST_PROGRESS} a task-less change with open questions stays blocked whatever its evidence says`,
      cli(["list"], { cwd: root }).stdout,
    );

    // A task list still decides the status once present, whatever the evidence says.
    writeEvidence(root, change, 0);
    const task = cli(["generate", change, "tasks", "--implementation", "--task", "tidy", "--text", "Tidy the script."], { cwd: root });
    context.assert(
      task.status === 0 && listedStatus(root, change) === "proposed",
      `${LIST_PROGRESS} a change with a task list keeps its task-derived status`,
      task.stderr + cli(["list"], { cwd: root }).stdout,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
