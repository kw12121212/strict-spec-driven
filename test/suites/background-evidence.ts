import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { spawnSync } from "child_process";
import os from "os";
import path from "path";
import { cli, loadDistModule, TestContext } from "../support/harness.js";

const START = "[req:cli-foundation#cli-evidence-run-starts-in-background]";
const CONCURRENT = "[req:cli-foundation#cli-evidence-run-refuses-concurrent-runs]";
const STATUS = "[req:cli-foundation#cli-evidence-status-reports-run-state]";
const MCP = "[req:cli-foundation#cli-mcp-evidence-tools-do-not-block]";
const RECORDS = "[req:cli-foundation#cli-evidence-run-records-regression-evidence]";

const CHANGE = "demo-change";
const RUNTIME = ".strict-spec-driven/.runtime";
/**
 * Counts its invocations and then waits for a release file, so tests observe a run that is still
 * executing without racing a timer. Both files sit under .runtime, outside the fingerprint.
 */
const GATED_COMMAND = "node -e \"const f=require('fs');const d='.strict-spec-driven/.runtime/';"
  + "f.appendFileSync(d+'invocations','x');(function w(){f.existsSync(d+'release')?console.log('suite done'):setTimeout(w,50)})()\"";

type StatusReport = {
  state: string;
  pid?: number;
  host?: string;
  logPath?: string;
  outcome?: string;
  exitStatus?: number;
  error?: string;
  nextCommand?: string;
};

type StartReport = { started?: boolean; pid?: number; logPath?: string; statusCommand?: string };

type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };
type RunnerResult = { status: number; stdout: string; stderr: string };
type Runner = (args: string[], options: { cwd: string }) => RunnerResult | Promise<RunnerResult>;
type ToolsModule = {
  READ_ONLY_TOOL_DEFINITIONS: Array<{ name: string; cliCommand: string; safety: string; mutates: boolean; toCliArgs: (args: Record<string, unknown>) => string[] }>;
  MUTATING_TOOL_DEFINITIONS: Array<{ name: string; cliCommand: string; toCliArgs: (args: Record<string, unknown>) => string[] }>;
  defaultStrictCliCommandRunner: Runner;
  callMutatingTool: (name: string, args: Record<string, unknown>, options: { projectRoot: string; runner?: Runner }) => Promise<ToolResult>;
  callReadOnlyTool: (name: string, args: Record<string, unknown>, options: { projectRoot: string; runner?: Runner }) => Promise<ToolResult>;
};
type EvidenceModule = {
  runRegressionEvidence: (rootDir: string, changeName: string, options?: { adoptToken?: string }) => unknown;
};

function makeWorkspace(command?: string): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-background-evidence-"));
  mkdirSync(path.join(root, ".strict-spec-driven", "changes", CHANGE), { recursive: true });
  setCommand(root, command);
  writeFileSync(path.join(root, "source.txt"), "original\n", "utf8");
  return root;
}

function setCommand(root: string, command?: string): void {
  const lines = [
    "schema: strict-spec-driven/config/v1",
    "schema_version: 1",
    "artifact_type: workflow_config",
    "preferred_human_language: English",
    "context: background evidence suite workspace",
  ];
  if (command !== undefined) lines.push("review_evidence:", "  project_regression:", `    command: ${JSON.stringify(command)}`);
  writeFileSync(path.join(root, ".strict-spec-driven", "config.yaml"), `${lines.join("\n")}\n`, "utf8");
}

function runRecordPath(root: string): string {
  return path.join(root, RUNTIME, "evidence", `${CHANGE}.run.json`);
}

function invocations(root: string): number {
  const counter = path.join(root, RUNTIME, "invocations");
  return existsSync(counter) ? readFileSync(counter, "utf8").length : 0;
}

function release(root: string): void {
  mkdirSync(path.join(root, RUNTIME), { recursive: true });
  writeFileSync(path.join(root, RUNTIME, "release"), "go\n");
}

function status(root: string): StatusReport {
  return JSON.parse(cli(["evidence-status", CHANGE], { cwd: root }).stdout) as StatusReport;
}

async function waitFor(predicate: () => boolean, timeoutMs = 30_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return true;
}

async function waitUntilSettled(root: string): Promise<StatusReport> {
  await waitFor(() => status(root).state !== "running");
  return status(root);
}

/** Ends a detached run left behind by a failed assertion before its workspace is removed. */
async function cleanUp(root: string): Promise<void> {
  release(root);
  try {
    const record = JSON.parse(readFileSync(runRecordPath(root), "utf8")) as { pid?: number };
    if (typeof record.pid === "number" && record.pid !== process.pid
      && !(await waitFor(() => !existsSync(runRecordPath(root)), 5_000))) {
      try {
        process.kill(process.platform === "win32" ? record.pid : -record.pid);
      } catch {
        // Already gone.
      }
    }
  } catch {
    // No record: nothing is running.
  }
  rmSync(root, { recursive: true, force: true });
}

/** A pid that belonged to a process which has already exited. */
function deadPid(): number {
  return spawnSync(process.execPath, ["-e", ""]).pid ?? 999_999;
}

function writeRecord(root: string, fields: Record<string, unknown>): void {
  mkdirSync(path.dirname(runRecordPath(root)), { recursive: true });
  writeFileSync(runRecordPath(root), JSON.stringify({
    change: CHANGE,
    pid: deadPid(),
    token: "recorded-token",
    started_at: "2026-12-09T00:00:00.000Z",
    command: "node -e \"\"",
    log_path: `${RUNTIME}/evidence/${CHANGE}.log`,
    ...fields,
  }));
}

export async function runBackgroundEvidenceSuite(context: TestContext): Promise<void> {
  context.section("Background regression evidence runs");
  const tools = await loadDistModule<ToolsModule>("mcp/tools.js");
  const evidence = await loadDistModule<EvidenceModule>("regression-evidence.js");

  {
    const root = makeWorkspace(GATED_COMMAND);
    try {
      context.assert(status(root).state === "none", `${STATUS} evidence-status reports none before any run`);

      const started = cli(["evidence-run", CHANGE, "--background"], { cwd: root });
      const report = JSON.parse(started.stdout) as StartReport;
      context.assert(
        started.status === 0 && report.started === true && typeof report.pid === "number"
          && report.logPath === `${RUNTIME}/evidence/${CHANGE}.log`
          && report.statusCommand === `strict-spec-cli evidence-status ${CHANGE}`
          && !existsSync(path.join(root, ".strict-spec-driven", "changes", CHANGE, "evidence.yaml")),
        `${START} evidence-run --background exits zero while the regression command is still running and names the pid, log, and status command`,
        started.stdout + started.stderr,
      );

      const running = status(root);
      context.assert(
        running.state === "running" && running.pid === report.pid && running.logPath === report.logPath,
        `${STATUS} evidence-status reports a background run as running with its pid and log path`,
        JSON.stringify(running),
      );

      await waitFor(() => invocations(root) === 1, 15_000);
      const secondForeground = cli(["evidence-run", CHANGE], { cwd: root });
      const secondBackground = cli(["evidence-run", CHANGE, "--background"], { cwd: root });
      context.assert(
        [secondForeground, secondBackground].every((attempt) => attempt.status !== 0
          && attempt.stderr.includes(`strict-spec-cli evidence-status ${CHANGE}`)
          && attempt.stderr.includes(`pid ${report.pid}`))
          && invocations(root) === 1,
        `${CONCURRENT} a second foreground or background run is refused while one is running, names evidence-status and the running pid, and starts no second command`,
        `${secondForeground.stderr}${secondBackground.stderr} invocations=${invocations(root)}`,
      );

      release(root);
      const settled = await waitUntilSettled(root);
      context.assert(
        settled.state === "finished" && settled.outcome === "passed" && settled.exitStatus === 0
          && existsSync(path.join(root, ".strict-spec-driven", "changes", CHANGE, "evidence.yaml"))
          && !existsSync(runRecordPath(root)),
        `${START} the background run records passing evidence and removes its run record when it finishes`,
        JSON.stringify(settled),
      );
      context.assert(
        settled.state === "finished" && settled.outcome === "passed",
        `${STATUS} evidence-status reports a finished run with its recorded outcome`,
        JSON.stringify(settled),
      );
      const verify = cli(["verify", CHANGE], { cwd: root });
      context.assert(
        !verify.stdout.includes("regression_evidence"),
        `${START} evidence recorded by a background run satisfies verify exactly as a foreground run does`,
        verify.stdout,
      );
    } finally {
      await cleanUp(root);
    }
  }

  {
    const root = makeWorkspace("node -e \"process.exit(1)\"");
    try {
      const failed = cli(["evidence-run", CHANGE], { cwd: root });
      const report = status(root);
      context.assert(
        failed.status === 1 && report.state === "finished" && report.outcome === "failed" && report.exitStatus === 1,
        `${STATUS} evidence-status reports a finished failing run with its exit status`,
        JSON.stringify(report),
      );
      context.assert(
        failed.status === 1 && !existsSync(runRecordPath(root)),
        `${RECORDS} a foreground evidence-run still exits 1 for a failing command and leaves no run record`,
        failed.stderr,
      );
    } finally {
      await cleanUp(root);
    }
  }

  {
    const root = makeWorkspace();
    try {
      const refused = cli(["evidence-run", CHANGE, "--background"], { cwd: root });
      context.assert(
        refused.status !== 0 && refused.stderr.includes("config-edit") && !existsSync(runRecordPath(root)),
        `${START} evidence-run --background validates the configured command before starting anything`,
        refused.stderr,
      );
    } finally {
      await cleanUp(root);
    }
  }

  {
    const root = makeWorkspace("node -e \"console.log('quick')\"");
    try {
      writeRecord(root, {});
      const interrupted = status(root);
      context.assert(
        interrupted.state === "interrupted" && interrupted.nextCommand === `strict-spec-cli evidence-run ${CHANGE}`
          && existsSync(runRecordPath(root)),
        `${STATUS} evidence-status reports a record left by a dead process as interrupted and leaves it in place`,
        JSON.stringify(interrupted),
      );
      const rerun = cli(["evidence-run", CHANGE], { cwd: root });
      context.assert(
        rerun.status === 0 && !existsSync(runRecordPath(root)) && status(root).state === "finished",
        `${CONCURRENT} a run record whose process is gone is replaced by the next foreground run`,
        rerun.stderr,
      );

      writeFileSync(runRecordPath(root), "{ not json");
      const unreadable = status(root);
      const overUnreadable = cli(["evidence-run", CHANGE, "--background"], { cwd: root });
      const afterUnreadable = await waitUntilSettled(root);
      context.assert(
        unreadable.state === "interrupted" && typeof unreadable.error === "string"
          && overUnreadable.status === 0 && afterUnreadable.state === "finished" && afterUnreadable.outcome === "passed",
        `${CONCURRENT} an unreadable run record reads as interrupted and a background run replaces it`,
        JSON.stringify(unreadable) + overUnreadable.stderr + JSON.stringify(afterUnreadable),
      );

      // A live pid recorded before the host's last boot is a reused pid, not the run.
      writeRecord(root, { pid: process.pid, host: os.hostname(), boot_time: Date.now() - os.uptime() * 1000 - 86_400_000 });
      context.assert(
        status(root).state === "interrupted" && cli(["evidence-run", CHANGE], { cwd: root }).status === 0,
        `${CONCURRENT} a record from before the host's last boot is treated as gone even when its pid is in use`,
      );

      writeRecord(root, { pid: process.pid, host: "another-host.example" });
      const foreign = cli(["evidence-run", CHANGE], { cwd: root });
      const foreignStatus = status(root);
      context.assert(
        foreign.status !== 0 && foreign.stderr.includes("another-host.example") && foreign.stderr.includes(".run.json")
          && foreignStatus.state === "running" && foreignStatus.host === "another-host.example",
        `${CONCURRENT} a record from another host is refused naming that host and the record to remove`,
        foreign.stderr + JSON.stringify(foreignStatus),
      );
      rmSync(runRecordPath(root), { force: true });

      // A detached run that fails after adopting its record keeps the record, with the error, for status.
      writeRecord(root, { pid: process.pid, token: "adopted-token", host: os.hostname(), boot_time: Date.now() - os.uptime() * 1000 });
      setCommand(root);
      let thrown = "";
      try {
        evidence.runRegressionEvidence(root, CHANGE, { adoptToken: "adopted-token" });
      } catch (error) {
        thrown = error instanceof Error ? error.message : String(error);
      }
      const failedAfterAdoption = JSON.parse(readFileSync(runRecordPath(root), "utf8")) as { error?: string };
      const failedStatus = status(root);
      context.assert(
        thrown.includes("config-edit") && (failedAfterAdoption.error ?? "").includes("config-edit")
          && failedStatus.state === "interrupted" && (failedStatus.error ?? "").includes("config-edit"),
        `${STATUS} a background run that fails after starting keeps its error on the record and reports interrupted`,
        thrown + JSON.stringify(failedStatus),
      );
    } finally {
      await cleanUp(root);
    }
  }

  {
    // The detached run's token must not leak into the regression command, which may run evidence-run itself.
    const root = makeWorkspace("node -e \"process.exit(process.env.STRICT_SPEC_EVIDENCE_RUN_TOKEN ? 3 : 0)\"");
    try {
      const started = cli(["evidence-run", CHANGE, "--background"], { cwd: root });
      const settled = await waitUntilSettled(root);
      context.assert(
        started.status === 0 && settled.outcome === "passed",
        `${START} the regression command of a background run does not inherit the run token`,
        JSON.stringify(settled),
      );
    } finally {
      await cleanUp(root);
    }
  }

  // MCP: evidence_run backgrounds, evidence_status reads, and the default runner never blocks.
  const evidenceRun = tools.MUTATING_TOOL_DEFINITIONS.find((tool) => tool.name === "evidence_run");
  const evidenceStatus = tools.READ_ONLY_TOOL_DEFINITIONS.find((tool) => tool.name === "evidence_status");
  context.assert(
    JSON.stringify(evidenceRun?.toCliArgs({ change: CHANGE, confirm: true })) === JSON.stringify(["evidence-run", CHANGE, "--background"])
      && evidenceStatus?.cliCommand === "evidence-status" && evidenceStatus.safety === "read" && evidenceStatus.mutates === false
      && JSON.stringify(evidenceStatus.toCliArgs({ change: CHANGE })) === JSON.stringify(["evidence-status", CHANGE]),
    `${MCP} MCP evidence_run delegates to evidence-run --background and evidence_status is a read-only tool for evidence-status`,
  );

  {
    const root = makeWorkspace(GATED_COMMAND);
    try {
      const result = await tools.callMutatingTool("evidence_run", { change: CHANGE, confirm: true }, { projectRoot: root });
      const envelope = JSON.parse(result.content[0]?.text ?? "{}") as { status?: number; parsedJson?: StartReport };
      const polled = await tools.callReadOnlyTool("evidence_status", { change: CHANGE }, { projectRoot: root });
      const polledEnvelope = JSON.parse(polled.content[0]?.text ?? "{}") as { parsedJson?: StatusReport };
      context.assert(
        envelope.status === 0 && envelope.parsedJson?.started === true && polledEnvelope.parsedJson?.state === "running",
        `${MCP} the MCP evidence_run call returns while the suite is still running and evidence_status reports the run`,
        `${result.content[0]?.text} ${polled.content[0]?.text}`,
      );
      release(root);
      await waitUntilSettled(root);

      // A command still running through the default runner leaves the event loop free.
      rmSync(path.join(root, RUNTIME, "release"), { force: true });
      let timerFiredFirst = false;
      let commandDone = false;
      const run = Promise.resolve(tools.defaultStrictCliCommandRunner(["evidence-run", CHANGE], { cwd: root }))
        .then((outcome) => { commandDone = true; return outcome; });
      await new Promise((resolve) => setTimeout(resolve, 300));
      timerFiredFirst = !commandDone;
      release(root);
      const outcome = await run;
      context.assert(
        timerFiredFirst && outcome.status === 0,
        `${MCP} the default MCP command runner does not block the event loop while a command runs`,
        `${outcome.stdout}${outcome.stderr}`,
      );
    } finally {
      await cleanUp(root);
    }
  }

  {
    // Mutating calls for one project run one at a time; a read-only call is answered meanwhile.
    let active = 0;
    let maxActive = 0;
    let releaseFirst: () => void = () => undefined;
    const firstHeld = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let mutationCalls = 0;
    const runner: Runner = async (args) => {
      if (args[0] === "list") return { status: 0, stdout: "{}", stderr: "" };
      active += 1;
      maxActive = Math.max(maxActive, active);
      mutationCalls += 1;
      if (mutationCalls === 1) await firstHeld;
      active -= 1;
      return { status: 0, stdout: "{}", stderr: "" };
    };
    const projectRoot = os.tmpdir();
    const first = tools.callMutatingTool("mark_next_task_complete", { change: CHANGE, confirm: true }, { projectRoot, runner });
    const second = tools.callMutatingTool("mark_next_task_complete", { change: CHANGE, confirm: true }, { projectRoot, runner });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const read = await tools.callReadOnlyTool("list_changes", {}, { projectRoot, runner });
    const readAnswered = read.isError !== true;
    const secondWaited = mutationCalls === 1;
    releaseFirst();
    await Promise.all([first, second]);
    context.assert(
      readAnswered && secondWaited && maxActive === 1 && mutationCalls === 2,
      `${MCP} the MCP server answers a read-only call while a mutating call runs and runs mutating calls one at a time`,
      `read=${readAnswered} secondWaited=${secondWaited} maxActive=${maxActive} calls=${mutationCalls}`,
    );
  }
}
