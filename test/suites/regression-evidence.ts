import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { spawnSync } from "child_process";
import os from "os";
import path from "path";
import { cli, loadDistModule, TestContext, type CommandResult, type YamlModule } from "../support/harness.js";

type Diagnostic = { source: string; message: string };

type EvidenceFile = {
  change: string;
  project_regression: {
    command: string;
    exit_status: number;
    log_path: string;
    fingerprint: { digest: string };
    tree_changed_during_run?: boolean;
  };
};

function makeWorkspace(options: { command?: string; requireEvidence?: boolean } = {}): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-evidence-"));
  mkdirSync(path.join(root, ".strict-spec-driven", "changes", "demo-change"), { recursive: true });
  const lines = [
    "schema: strict-spec-driven/config/v1",
    "schema_version: 1",
    "artifact_type: workflow_config",
    "preferred_human_language: English",
    "context: evidence suite workspace",
  ];
  if (options.command !== undefined || options.requireEvidence) {
    lines.push("review_evidence:", "  project_regression:");
    if (options.command !== undefined) lines.push(`    command: ${JSON.stringify(options.command)}`);
    if (options.requireEvidence) lines.push("    require_cli_evidence: true");
  }
  writeFileSync(path.join(root, ".strict-spec-driven", "config.yaml"), `${lines.join("\n")}\n`, "utf8");
  writeFileSync(path.join(root, "source.txt"), "original\n", "utf8");
  return root;
}

function evidenceDiagnostics(result: CommandResult): Diagnostic[] {
  return (JSON.parse(result.stdout) as { diagnostics: Diagnostic[] }).diagnostics
    .filter((diagnostic) => diagnostic.source.startsWith("regression_evidence"));
}

export async function runRegressionEvidenceSuite(context: TestContext): Promise<void> {
  const yaml = await loadDistModule<YamlModule>("yaml.js");
  const readEvidence = (root: string): EvidenceFile => yaml.parseYamlDocument<EvidenceFile>(
    readFileSync(path.join(root, ".strict-spec-driven", "changes", "demo-change", "evidence.yaml"), "utf8"),
  );
  context.section("CLI-executed regression evidence");

  {
    const root = makeWorkspace({ command: "node -e \"console.log('suite output')\"", requireEvidence: true });
    try {
      const run = cli(["evidence-run", "demo-change"], { cwd: root });
      const evidence = readEvidence(root);
      const log = readFileSync(path.join(root, evidence.project_regression.log_path), "utf8");
      context.assert(
        run.status === 0
          && evidence.project_regression.exit_status === 0
          && evidence.project_regression.command.includes("suite output")
          && /^sha256:[0-9a-f]{64}$/.test(evidence.project_regression.fingerprint.digest)
          && Object.keys(evidence.project_regression.fingerprint).join() === "digest"
          && log.includes("suite output"),
        "[req:cli-foundation#cli-evidence-run-records-regression-evidence] evidence-run records a passing run with its command, log, and one fingerprint digest",
        run.stdout + run.stderr,
      );
      context.assert(
        readFileSync(path.join(root, ".strict-spec-driven", ".runtime", ".gitignore"), "utf8").trim() === "*",
        "evidence-run makes the runtime log directory ignore itself so logs are never committed",
      );

      const fresh = cli(["verify", "demo-change"], { cwd: root });
      context.assert(evidenceDiagnostics(fresh).length === 0, "verify accepts passing evidence that matches the current tree", fresh.stdout);

      cli(["config-edit", "--context", "workflow state edit"], { cwd: root });
      writeFileSync(path.join(root, ".strict-spec-driven", "changes", "demo-change", "notes.yaml"), "note: workflow write\n", "utf8");
      const afterWorkflowWrite = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        evidenceDiagnostics(afterWorkflowWrite).length === 0,
        "writes under .strict-spec-driven/ after the run keep the evidence fresh",
        afterWorkflowWrite.stdout,
      );

      const readiness = cli(["ready", "demo-change"], { cwd: root });
      writeFileSync(path.join(root, "source.txt"), "edited after the run\n", "utf8");
      const stale = cli(["verify", "demo-change"], { cwd: root });
      const staleDiagnostics = evidenceDiagnostics(stale);
      context.assert(
        stale.status !== 0
          && staleDiagnostics.length === 1
          && staleDiagnostics[0]?.source === "regression_evidence_stale"
          && (staleDiagnostics[0]?.message.includes("strict-spec-cli evidence-run demo-change") ?? false),
        "[req:cli-foundation#cli-verify-requires-passing-regression-evidence] verify blocks evidence recorded before a source edit and names evidence-run",
        stale.stdout,
      );
      const staleReady = cli(["ready", "demo-change"], { cwd: root });
      const next = cli(["next", "demo-change"], { cwd: root });
      context.assert(
        !readiness.stdout.includes("regression_evidence") && !staleReady.stdout.includes("regression_evidence"),
        "ready never reports evidence diagnostics",
        staleReady.stdout,
      );
      context.assert(
        next.stdout.includes("strict-spec-cli evidence-run demo-change"),
        "next suggests evidence-run while an evidence diagnostic is reported",
        next.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace({ command: "node -e \"process.exit(3)\"", requireEvidence: true });
    try {
      const run = cli(["evidence-run", "demo-change"], { cwd: root });
      const evidence = readEvidence(root);
      const verify = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        run.status === 1 && evidence.project_regression.exit_status === 3,
        "evidence-run exits 1 for a failing command and still records the failure",
        run.stdout + run.stderr,
      );
      context.assert(
        evidenceDiagnostics(verify).some((diagnostic) => diagnostic.source === "regression_evidence_failed"
          && diagnostic.message.includes(evidence.project_regression.log_path)),
        "verify blocks failed evidence and names the log to read",
        verify.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace({ requireEvidence: true });
    try {
      const missing = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        evidenceDiagnostics(missing).some((diagnostic) => diagnostic.source === "regression_evidence_missing"
          && diagnostic.message.includes("strict-spec-cli evidence-run demo-change")),
        "verify blocks an opted-in change with no evidence and names evidence-run",
        missing.stdout,
      );

      const unconfigured = cli(["evidence-run", "demo-change"], { cwd: root });
      const placeholderRoot = makeWorkspace({ command: "REPLACE WITH the complete project regression command" });
      try {
        const placeholder = cli(["evidence-run", "demo-change"], { cwd: placeholderRoot });
        context.assert(
          unconfigured.status !== 0
            && placeholder.status !== 0
            && unconfigured.stderr.includes("config-edit --regression-command")
            && placeholder.stderr.includes("placeholder")
            && !existsSync(path.join(root, ".strict-spec-driven", "changes", "demo-change", "evidence.yaml"))
            && !existsSync(path.join(placeholderRoot, ".strict-spec-driven", "changes", "demo-change", "evidence.yaml")),
          "evidence-run refuses a missing or placeholder command, names config-edit, and records nothing",
          unconfigured.stderr + placeholder.stderr,
        );
      } finally {
        rmSync(placeholderRoot, { recursive: true, force: true });
      }

      const unknownChange = cli(["evidence-run", "no-such-change"], { cwd: root });
      context.assert(unknownChange.status !== 0 && unknownChange.stderr.includes("no-such-change"), "evidence-run refuses an unknown change");

      writeFileSync(path.join(root, ".strict-spec-driven", "changes", "demo-change", "evidence.yaml"), "schema: wrong\n", "utf8");
      const invalid = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        evidenceDiagnostics(invalid).some((diagnostic) => diagnostic.source === "regression_evidence_invalid"),
        "verify reports schema-invalid evidence instead of trusting it",
        invalid.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace({ command: "node -e \"0\"", requireEvidence: true });
    try {
      const git = (...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
      git("init", "-q");
      writeFileSync(path.join(root, ".gitignore"), "build/\n", "utf8");
      mkdirSync(path.join(root, "build"), { recursive: true });
      writeFileSync(path.join(root, "build", "output.txt"), "first build\n", "utf8");
      const run = cli(["evidence-run", "demo-change"], { cwd: root });
      writeFileSync(path.join(root, "build", "output.txt"), "second build\n", "utf8");
      const ignoredEdit = cli(["verify", "demo-change"], { cwd: root });
      writeFileSync(path.join(root, "untracked-source.txt"), "new\n", "utf8");
      const untrackedEdit = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        run.status === 0
          && evidenceDiagnostics(ignoredEdit).length === 0
          && evidenceDiagnostics(untrackedEdit).some((diagnostic) => diagnostic.source === "regression_evidence_stale"),
        "in a git work tree the fingerprint ignores git-ignored files and covers untracked sources",
        `${ignoredEdit.stdout} ${untrackedEdit.stdout}`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    // The command edits a source file while it runs, standing in for an operator editing mid-run.
    const root = makeWorkspace({
      command: "node -e \"require('fs').writeFileSync('source.txt','edited during the run')\"",
      requireEvidence: true,
    });
    try {
      const evidenceModule = await loadDistModule<{ computeWorkingTreeFingerprint: (rootDir: string) => { digest: string } }>("regression-evidence.js");
      const beforeRun = evidenceModule.computeWorkingTreeFingerprint(root).digest;
      const run = cli(["evidence-run", "demo-change"], { cwd: root });
      const recorded = readEvidence(root).project_regression;
      const verify = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        run.status === 0
          && recorded.exit_status === 0
          && recorded.fingerprint.digest === beforeRun
          && recorded.tree_changed_during_run === undefined,
        "[req:cli-foundation#cli-evidence-run-records-regression-evidence] evidence-run records the digest of the tree the command started from, not of the tree it left behind",
        run.stdout,
      );
      context.assert(
        evidenceDiagnostics(verify).length === 1
          && evidenceDiagnostics(verify)[0]?.source === "regression_evidence_stale"
          && (evidenceDiagnostics(verify)[0]?.message.includes("strict-spec-cli evidence-run demo-change") ?? false),
        "[req:cli-foundation#cli-verify-requires-passing-regression-evidence] verify blocks evidence whose tree was edited during the run",
        verify.stdout,
      );
      cli(["evidence-run", "demo-change"], { cwd: root });
      const rerun = cli(["verify", "demo-change"], { cwd: root });
      context.assert(evidenceDiagnostics(rerun).length === 0, "rerunning once the tree is stable records fresh evidence", rerun.stdout);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    // Evidence an earlier CLI recorded carries the retired fields; it stays valid and is compared by digest.
    const root = makeWorkspace({ command: "node -e \"0\"", requireEvidence: true });
    try {
      cli(["evidence-run", "demo-change"], { cwd: root });
      const evidencePath = path.join(root, ".strict-spec-driven", "changes", "demo-change", "evidence.yaml");
      const legacy = readFileSync(evidencePath, "utf8").trimEnd()
        + "\n    method: git-worktree\n    excludes:\n      - .strict-spec-driven/\n";
      writeFileSync(evidencePath, legacy, "utf8");
      const accepted = cli(["verify", "demo-change"], { cwd: root });
      writeFileSync(evidencePath, `${legacy}  tree_changed_during_run: true\n`, "utf8");
      const unstable = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        legacy.includes("    digest: sha256:")
          && evidenceDiagnostics(accepted).length === 0
          && evidenceDiagnostics(unstable).map((diagnostic) => diagnostic.source).join() === "regression_evidence_stale",
        "[req:cli-foundation#cli-verify-requires-passing-regression-evidence] evidence in the earlier format is still read, and an earlier record of a changing tree never passes",
        `${legacy}${accepted.stdout}${unstable.stdout}`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace({ command: "node -e \"0\"", requireEvidence: true });
    try {
      cli(["evidence-run", "demo-change"], { cwd: root });
      cli(["config-edit", "--regression-command", "node -e \"1\""], { cwd: root });
      const changedCommand = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        evidenceDiagnostics(changedCommand).some((diagnostic) => diagnostic.source === "regression_evidence_stale"
          && diagnostic.message.includes("configured regression command")),
        "evidence recorded with a different command than the configured one is stale",
        changedCommand.stdout,
      );

      cli(["config-edit", "--regression-command", "node -e \"0\""], { cwd: root });
      writeFileSync(path.join(root, "ARCHITECTURE.md"), "regenerated\n", "utf8");
      const regenerated = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        evidenceDiagnostics(regenerated).length === 0,
        "re-rendered generated documents do not stale evidence",
        regenerated.stdout,
      );

      cli(["config-edit", "--remove-regression-command"], { cwd: root });
      const removedCommand = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        evidenceDiagnostics(removedCommand).some((diagnostic) => diagnostic.source === "regression_evidence_stale"
          && diagnostic.message.includes("no longer configures a regression command")),
        "evidence is stale once the project no longer configures the command it was recorded with",
        removedCommand.stdout,
      );

      cli(["config-edit", "--regression-command", "node -e \"0\""], { cwd: root });
      mkdirSync(path.join(root, ".strict-spec-driven", "changes", "other-change"), { recursive: true });
      writeFileSync(
        path.join(root, ".strict-spec-driven", "changes", "other-change", "evidence.yaml"),
        readFileSync(path.join(root, ".strict-spec-driven", "changes", "demo-change", "evidence.yaml"), "utf8"),
        "utf8",
      );
      const copied = cli(["verify", "other-change"], { cwd: root });
      context.assert(
        evidenceDiagnostics(copied).some((diagnostic) => diagnostic.source === "regression_evidence_invalid"
          && diagnostic.message.includes("'demo-change'")),
        "evidence copied from another change is rejected as invalid",
        copied.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace({ command: "node -e \"0\"", requireEvidence: true });
    try {
      const ready = cli(["ready", "demo-change"], { cwd: root });
      context.assert(
        !ready.stdout.includes("regression_evidence"),
        "ready does not report missing evidence, which only exists after implementation",
        ready.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace({ command: "node -e \"0\"", requireEvidence: true });
    try {
      const git = (...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
      git("init", "-q");
      git("add", "source.txt");
      rmSync(path.join(root, "source.txt"));
      const run = cli(["evidence-run", "demo-change"], { cwd: root });
      git("rm", "-q", "--cached", "source.txt");
      const staged = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        run.status === 0 && evidenceDiagnostics(staged).length === 0,
        "staging an already-deleted file keeps evidence fresh because a missing path is fingerprinted as absent",
        staged.stdout,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const root = mkdtempSync(path.join(os.tmpdir(), "strict-evidence-archive-"));
    try {
      const change = "evidence-archive";
      cli(["init"], { cwd: root });
      cli(["config-edit", "--regression-command", "node -e \"0\"", "--require-regression-evidence"], { cwd: root });
      writeFileSync(path.join(root, "source.txt"), "original\n", "utf8");
      cli(["propose", change], { cwd: root });
      cli([
        "generate", change, "proposal",
        "--what", "Archive with regression evidence", "--why", "Prove the evidence gate at archive",
        "--in", "One documentation-only change", "--out", "Everything else", "--unchanged", "Existing behavior",
      ], { cwd: root });
      cli([
        "generate", change, "design", "--approach", "Record evidence before archive",
        "--decision", "record-first", "--decision-text", "Record evidence first", "--rationale", "Archive requires it",
      ], { cwd: root });
      const resolve = ["generate", change, "questions"];
      for (const id of ["requirement-problem", "requirement-outcome", "requirement-trigger", "requirement-non-goals", "requirement-interpretation"]) {
        resolve.push("--resolve", id, "--answer", `Answer for ${id}`, "--answered-by", "roadmap");
      }
      cli(resolve, { cwd: root });
      cli(["generate", change, "tasks", "--implementation", "--task", "implement", "--text", "Implement", "--status", "complete"], { cwd: root });
      cli([
        "generate", change, "tasks", "--testing", "--task", "test", "--text", "Test", "--status", "complete",
        "--command", "node -e \"0\"", "--validation-task", "test", "--unit-test-task", "test",
      ], { cwd: root });
      cli(["generate", change, "tasks", "--verification", "--task", "verify", "--text", "Verify", "--status", "complete"], { cwd: root });

      const missing = cli(["archive", change], { cwd: root });
      cli(["evidence-run", change], { cwd: root });
      writeFileSync(path.join(root, "source.txt"), "edited after the run\n", "utf8");
      const stale = cli(["archive", change], { cwd: root });
      const staleSources = (JSON.parse(cli(["verify", change], { cwd: root }).stdout) as { diagnostics: Diagnostic[] })
        .diagnostics.map((diagnostic) => diagnostic.source);
      cli(["evidence-run", change], { cwd: root });
      const fresh = cli(["archive", change], { cwd: root });
      context.assert(
        missing.status !== 0 && (missing.stdout + missing.stderr).includes("regression_evidence_missing")
          && stale.status !== 0 && (stale.stdout + stale.stderr).includes("regression_evidence_stale")
          && JSON.stringify(staleSources) === JSON.stringify(["regression_evidence_stale"])
          && fresh.status === 0,
        "[req:cli-foundation#cli-verify-requires-passing-regression-evidence] archive refuses missing or stale evidence and archives once fresh evidence is recorded",
        `${missing.stdout}${missing.stderr}\n${stale.stdout}${stale.stderr}\n${staleSources.join(",")}\n${fresh.stdout}${fresh.stderr}`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  if (process.platform !== "win32" && process.getuid?.() !== 0) {
    const root = makeWorkspace({ command: "node -e \"0\"", requireEvidence: true });
    const unreadable = path.join(root, "secret.txt");
    try {
      writeFileSync(unreadable, "hidden\n", "utf8");
      chmodSync(unreadable, 0o000);
      const run = cli(["evidence-run", "demo-change"], { cwd: root });
      const verify = cli(["verify", "demo-change"], { cwd: root });
      const ready = cli(["ready", "demo-change"], { cwd: root });
      context.assert(
        run.status === 0 && evidenceDiagnostics(verify).length === 0 && !ready.stderr.includes("EACCES"),
        "an unreadable file is fingerprinted as a marker instead of crashing evidence-run, verify, or ready",
        run.stderr + verify.stderr + ready.stderr,
      );
    } finally {
      chmodSync(unreadable, 0o644);
      rmSync(root, { recursive: true, force: true });
    }
  }

  {
    const parent = mkdtempSync(path.join(os.tmpdir(), "strict-evidence-parent-"));
    try {
      spawnSync("git", ["init", "-q"], { cwd: parent });
      writeFileSync(path.join(parent, ".gitignore"), "project/\n", "utf8");
      const root = path.join(parent, "project");
      mkdirSync(path.join(root, ".strict-spec-driven", "changes", "demo-change"), { recursive: true });
      writeFileSync(path.join(root, ".strict-spec-driven", "config.yaml"), [
        "schema: strict-spec-driven/config/v1",
        "schema_version: 1",
        "artifact_type: workflow_config",
        "review_evidence:",
        "  project_regression:",
        "    command: node -e \"0\"",
        "    require_cli_evidence: true",
        "",
      ].join("\n"), "utf8");
      writeFileSync(path.join(root, "source.txt"), "original\n", "utf8");
      cli(["evidence-run", "demo-change"], { cwd: root });
      writeFileSync(path.join(root, "source.txt"), "edited\n", "utf8");
      const verify = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        evidenceDiagnostics(verify).some((diagnostic) => diagnostic.source === "regression_evidence_stale"),
        "a project directory its enclosing repository ignores is walked instead of fingerprinting nothing",
        verify.stdout,
      );
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  }

  {
    const root = makeWorkspace({ command: "node -e \"0\"" });
    try {
      const verify = cli(["verify", "demo-change"], { cwd: root });
      context.assert(
        evidenceDiagnostics(verify).length === 0,
        "a project that does not set require_cli_evidence observes no evidence diagnostic",
        verify.stdout,
      );

      const optIn = cli(["config-edit", "--require-regression-evidence"], { cwd: root });
      const config = yaml.parseYamlDocument<{ review_evidence: { project_regression: { command: string; require_cli_evidence?: boolean } } }>(
        readFileSync(path.join(root, ".strict-spec-driven", "config.yaml"), "utf8"),
      );
      context.assert(
        optIn.status === 0
          && config.review_evidence.project_regression.require_cli_evidence === true
          && config.review_evidence.project_regression.command === "node -e \"0\"",
        "[req:cli-foundation#cli-config-edit-records-regression-evidence-requirement] config-edit records the evidence opt-in and leaves the regression command unchanged",
        optIn.stdout + optIn.stderr,
      );
      const gated = cli(["verify", "demo-change"], { cwd: root });
      cli(["config-edit", "--remove-require-regression-evidence"], { cwd: root });
      const optedOut = readFileSync(path.join(root, ".strict-spec-driven", "config.yaml"), "utf8");
      context.assert(
        evidenceDiagnostics(gated).length === 1 && !optedOut.includes("require_cli_evidence"),
        "the opt-in gates verify and --remove-require-regression-evidence removes it",
        gated.stdout + optedOut,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
}
