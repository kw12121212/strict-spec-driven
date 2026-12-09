import { spawn, spawnSync } from "child_process";
import { createHash, randomUUID } from "crypto";
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { DEFAULT_ARCHITECTURE_DOCUMENT_PATH } from "./architecture.js";
import { DEFAULT_DESIGN_DOCUMENT_PATH } from "./design-system.js";
import { loadBundledSchemaByArtifactType, validateArtifact } from "./validation.js";
import { commitYamlMutation } from "./yaml-mutation.js";
import { parseYamlDocument } from "./yaml.js";

/**
 * CLI-executed regression evidence. verify used to accept a Testing task marked complete as proof
 * that tests ran, which is a self-report. evidence-run runs the configured project regression
 * command itself and records the outcome with a fingerprint of the tree it ran against, and verify
 * compares that fingerprint with the current tree, so a skipped, failed, or stale run is visible.
 * Writes to workflow state never invalidate evidence: the fingerprint excludes .strict-spec-driven/.
 */

const STRICT_WORKFLOW_DIR = ".strict-spec-driven";
const CONFIG_PATH = `${STRICT_WORKFLOW_DIR}/config.yaml`;
const EVIDENCE_FILE = "evidence.yaml";
const EVIDENCE_SCHEMA_ID = "strict-spec-driven/change-evidence/v1";
const RUNTIME_DIR = `${STRICT_WORKFLOW_DIR}/.runtime`;
/**
 * Workflow state, plus the documents workflow commands re-render from it: writing evidence, marking
 * tasks, recording lessons, editing config, and archiving must not stale the evidence.
 */
const FINGERPRINT_EXCLUDES = [`${STRICT_WORKFLOW_DIR}/`, DEFAULT_ARCHITECTURE_DOCUMENT_PATH, DEFAULT_DESIGN_DOCUMENT_PATH] as const;
const HASH_CHUNK_BYTES = 1024 * 1024;
const WALK_SKIPPED_DIRECTORIES = new Set([".git", "node_modules", STRICT_WORKFLOW_DIR]);
const PLACEHOLDER_PREFIX = "REPLACE WITH";

/** Diagnostic sources only implementation can satisfy; ready filters these while verify reports them. */
export const REGRESSION_EVIDENCE_DIAGNOSTIC_SOURCES: readonly string[] = [
  "regression_evidence_missing",
  "regression_evidence_failed",
  "regression_evidence_stale",
  "regression_evidence_invalid",
  "regression_evidence_unstable",
];

export type WorkingTreeFingerprint = {
  method: "git-worktree" | "filesystem-walk";
  digest: string;
  excludes: string[];
};

export type ChangeEvidenceArtifact = {
  schema: string;
  schema_version: number;
  artifact_type: "change_evidence";
  schema_file: string;
  change: string;
  project_regression: {
    command: string;
    exit_status: number;
    started_at: string;
    finished_at: string;
    log_path: string;
    fingerprint: WorkingTreeFingerprint;
    tree_changed_during_run?: boolean;
  };
};

export type EvidenceDiagnostic = {
  source: string;
  artifactPath: string;
  fieldPath: string;
  message: string;
  expected?: string;
  actual?: string;
};

export type EvidenceRunResult = {
  valid: boolean;
  changeName: string;
  passed: boolean;
  exitStatus: number;
  command: string;
  logPath: string;
  evidencePath: string;
  fingerprint: WorkingTreeFingerprint;
  treeChangedDuringRun: boolean;
  diagnostics: EvidenceDiagnostic[];
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function toPosix(relativePath: string): string {
  return relativePath.split(path.sep).join("/");
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function readConfig(rootDir: string): Record<string, unknown> | undefined {
  const configPath = path.join(rootDir, CONFIG_PATH);
  if (!existsSync(configPath)) return undefined;
  try {
    return asRecord(parseYamlDocument<unknown>(readFileSync(configPath, "utf8"), { source: CONFIG_PATH }));
  } catch {
    return undefined;
  }
}

function readProjectRegression(rootDir: string): Record<string, unknown> | undefined {
  return asRecord(asRecord(readConfig(rootDir)?.review_evidence)?.project_regression);
}

/** Whether the project opted in to requiring CLI-executed regression evidence. */
export function requiresCliEvidence(rootDir: string): boolean {
  return readProjectRegression(rootDir)?.require_cli_evidence === true;
}

/** The configured regression command, or the reason none can be run. */
export function resolveRegressionCommand(rootDir: string): { command: string } | { problem: string } {
  const command = readProjectRegression(rootDir)?.command;
  const remedy = "set one with 'strict-spec-cli config-edit --regression-command <command>'";
  if (typeof command !== "string" || command.trim().length === 0) {
    return { problem: `no review_evidence.project_regression.command is configured in ${CONFIG_PATH}; ${remedy}` };
  }
  if (command.trim().startsWith(PLACEHOLDER_PREFIX)) {
    return { problem: `review_evidence.project_regression.command in ${CONFIG_PATH} is still the scaffold placeholder; ${remedy}` };
  }
  return { command };
}

/** A deterministic marker for a path whose content cannot be read, so hashing never throws. */
function errorMarker(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "error";
  return `unreadable:${code}`;
}

/**
 * The content digest of one listed path, or undefined for a path that no longer exists: git keeps
 * listing a deleted tracked file until the deletion is staged, and skipping it makes the digest
 * the same whether or not the deletion is staged, and the same as the filesystem walk sees.
 */
function hashFileEntry(absolutePath: string): string | undefined {
  let stats;
  try {
    stats = lstatSync(absolutePath);
  } catch (error) {
    return (error as { code?: string }).code === "ENOENT" ? undefined : errorMarker(error);
  }
  try {
    if (stats.isSymbolicLink()) return `symlink:${readlinkSync(absolutePath)}`;
    if (!stats.isFile()) return "not-a-file";
    // Hashed in chunks so a file larger than one buffer can hold still fingerprints.
    const hash = createHash("sha256");
    const buffer = Buffer.allocUnsafe(HASH_CHUNK_BYTES);
    const fd = openSync(absolutePath, "r");
    try {
      let bytesRead: number;
      while ((bytesRead = readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, bytesRead));
    } finally {
      closeSync(fd);
    }
    return hash.digest("hex");
  } catch (error) {
    return errorMarker(error);
  }
}

function gitListedFiles(rootDir: string): string[] | undefined {
  const result = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: rootDir,
    encoding: "buffer",
    maxBuffer: 512 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (result.error || result.status !== 0) return undefined;
  return result.stdout.toString("utf8").split("\0").filter((entry) => entry.length > 0);
}

function walkedFiles(rootDir: string): string[] {
  const files: string[] = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const directory = stack.pop() as string;
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      // An unreadable directory still contributes its own path, so gaining or losing access is visible.
      files.push(`${toPosix(path.relative(rootDir, directory))}/`);
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!WALK_SKIPPED_DIRECTORIES.has(entry.name)) stack.push(fullPath);
      } else {
        files.push(toPosix(path.relative(rootDir, fullPath)));
      }
    }
  }
  return files;
}

/**
 * A digest of the files the regression command compiles or reads: in a git work tree, every tracked
 * or untracked-but-not-ignored file; elsewhere, every file outside .git and node_modules. Workflow
 * state and the documents rendered from it are excluded, so workflow writes keep evidence fresh.
 */
export function computeWorkingTreeFingerprint(rootDir: string): WorkingTreeFingerprint {
  // An empty listing means git sees nothing here, for example a project directory the enclosing
  // repository ignores; fingerprinting nothing would make every edit invisible, so walk instead.
  const gitListed = gitListedFiles(rootDir);
  const listed = gitListed && gitListed.length > 0 ? gitListed : undefined;
  const method: WorkingTreeFingerprint["method"] = listed ? "git-worktree" : "filesystem-walk";
  const files = [...new Set(listed ?? walkedFiles(rootDir))]
    .filter((file) => !FINGERPRINT_EXCLUDES.some((prefix) => file.startsWith(prefix)))
    .sort(compareText);
  const hash = createHash("sha256");
  for (const file of files) {
    const entry = hashFileEntry(path.join(rootDir, file));
    if (entry !== undefined) hash.update(`${file}\0${entry}\n`);
  }
  return { method, digest: `sha256:${hash.digest("hex")}`, excludes: [...FINGERPRINT_EXCLUDES] };
}

function changeDirectory(rootDir: string, changeName: string): string {
  return path.join(rootDir, STRICT_WORKFLOW_DIR, "changes", changeName);
}

function evidenceArtifactPath(changeName: string): string {
  return `${STRICT_WORKFLOW_DIR}/changes/${changeName}/${EVIDENCE_FILE}`;
}

/** Creates the runtime directory with an ignore file that ignores everything, so logs are never committed. */
function ensureRuntimeDirectory(rootDir: string, relativeDirectory: string): void {
  const runtimeRoot = path.join(rootDir, RUNTIME_DIR);
  mkdirSync(path.join(rootDir, relativeDirectory), { recursive: true });
  const ignorePath = path.join(runtimeRoot, ".gitignore");
  if (!existsSync(ignorePath)) writeFileSync(ignorePath, "*\n", "utf8");
}

/**
 * The environment variable a background starter hands its detached run, so the run adopts the run
 * record the starter took instead of being refused by it.
 */
export const EVIDENCE_RUN_TOKEN_ENV = "STRICT_SPEC_EVIDENCE_RUN_TOKEN";

const EVIDENCE_RUNTIME_DIR = `${RUNTIME_DIR}/evidence`;
const RECORD_LOCK_WAIT_MS = 2_000;
const RECORD_LOCK_STALE_MS = 30_000;
const RECORD_LOCK_POLL_MS = 25;
const RENAME_RETRIES = 20;
/** A recorded boot time this much earlier than the current one means the host rebooted since. */
const BOOT_TIME_SLACK_MS = 60_000;

/**
 * Transient process state for one change's evidence run. It lives beside the log under the ignored
 * .runtime directory and is never committed, so it is JSON rather than a YAML workflow artifact.
 * host and boot_time let a reader tell a live run from a pid that outlived a reboot or belongs to
 * another machine sharing the workspace; error marks a background run that failed after starting.
 */
type EvidenceRunRecord = {
  change: string;
  pid: number;
  token: string;
  started_at: string;
  command: string;
  log_path: string;
  host?: string;
  boot_time?: number;
  error?: string;
  finished_at?: string;
};

/** How the CLI starts itself again: the executable and the arguments placed before the command. */
export type CliSelfInvocation = { executable: string; leadingArgs: string[] };

export type BackgroundEvidenceRunResult = {
  started: true;
  changeName: string;
  pid: number;
  startedAt: string;
  command: string;
  logPath: string;
  evidencePath: string;
  statusCommand: string;
};

export type EvidenceRunState = "none" | "running" | "interrupted" | "finished";

export type EvidenceStatusResult = {
  changeName: string;
  state: EvidenceRunState;
  evidencePath: string;
  pid?: number;
  host?: string;
  startedAt?: string;
  command?: string;
  logPath?: string;
  error?: string;
  outcome?: "passed" | "failed" | "invalid";
  exitStatus?: number;
  finishedAt?: string;
  nextCommand?: string;
};

function evidenceLogPath(changeName: string): string {
  return `${EVIDENCE_RUNTIME_DIR}/${changeName}.log`;
}

function runRecordPath(rootDir: string, changeName: string): string {
  return path.join(rootDir, EVIDENCE_RUNTIME_DIR, `${changeName}.run.json`);
}

function sleepSync(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function currentBootTime(): number {
  return Date.now() - os.uptime() * 1000;
}

/** The run record, null when absent, or "unreadable" when a record exists but cannot be used. */
function readRunRecord(rootDir: string, changeName: string): EvidenceRunRecord | null | "unreadable" {
  const recordPath = runRecordPath(rootDir, changeName);
  if (!existsSync(recordPath)) return null;
  try {
    const parsed = asRecord(JSON.parse(readFileSync(recordPath, "utf8")));
    if (parsed && typeof parsed.pid === "number" && typeof parsed.token === "string"
      && typeof parsed.started_at === "string" && typeof parsed.command === "string" && typeof parsed.log_path === "string") {
      return parsed as EvidenceRunRecord;
    }
  } catch {
    // Writes are atomic renames, so an unreadable record is damaged rather than half-written.
  }
  return "unreadable";
}

/** Writes through a temporary file and a rename, so a concurrent reader never sees a partial record. */
function writeRunRecord(rootDir: string, record: EvidenceRunRecord): void {
  const recordPath = runRecordPath(rootDir, record.change);
  const temporaryPath = `${recordPath}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(temporaryPath, recordPath);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // Windows refuses to replace a file another process has open for a moment.
      if ((code === "EPERM" || code === "EBUSY" || code === "EACCES") && attempt < RENAME_RETRIES) {
        sleepSync(RECORD_LOCK_POLL_MS);
        continue;
      }
      rmSync(temporaryPath, { force: true });
      throw error;
    }
  }
}

/**
 * Serializes every run-record mutation for one change across processes with an exclusive lock
 * directory, so check-then-replace, adoption, pid attachment, and release never interleave. A lock
 * older than any record mutation can take is left by a crashed process and is broken.
 */
function withRunRecordLock<T>(rootDir: string, changeName: string, action: () => T): T {
  ensureRuntimeDirectory(rootDir, EVIDENCE_RUNTIME_DIR);
  const lockPath = path.join(rootDir, EVIDENCE_RUNTIME_DIR, `${changeName}.run.lock`);
  const deadline = Date.now() + RECORD_LOCK_WAIT_MS;
  for (;;) {
    try {
      mkdirSync(lockPath);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      let lockAge = 0;
      try {
        lockAge = Date.now() - statSync(lockPath).mtimeMs;
      } catch {
        continue;
      }
      if (lockAge > RECORD_LOCK_STALE_MS) {
        rmSync(lockPath, { recursive: true, force: true });
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(
          `another evidence command is updating the run record for change '${changeName}'; retry, or remove `
          + `${toPosix(path.relative(rootDir, lockPath))} if no evidence command is running`,
        );
      }
      sleepSync(RECORD_LOCK_POLL_MS);
    }
  }
  try {
    return action();
  } finally {
    rmSync(lockPath, { recursive: true, force: true });
  }
}

/** Whether a process with this id exists; a permission error still means it exists. */
export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Whether a record still stands for a running process: alive, gone (finished with an error, from
 * before the host's last boot, or a dead pid), or foreign (recorded on another host, whose process
 * table cannot be checked from here).
 */
function recordLiveness(record: EvidenceRunRecord): "alive" | "gone" | "foreign" {
  if (record.error !== undefined) return "gone";
  if (record.host !== undefined && record.host !== os.hostname()) return "foreign";
  if (typeof record.boot_time === "number" && currentBootTime() - record.boot_time > BOOT_TIME_SLACK_MS) return "gone";
  return isProcessAlive(record.pid) ? "alive" : "gone";
}

function concurrentRunError(changeName: string, record: EvidenceRunRecord, foreign: boolean): Error {
  const where = foreign
    ? ` on host '${record.host}', which this host cannot check; if that run is no longer running, remove ${toPosix(path.join(EVIDENCE_RUNTIME_DIR, `${changeName}.run.json`))}`
    : "";
  return new Error(
    `an evidence run for change '${changeName}' is already running (pid ${record.pid}, started ${record.started_at})${where}; `
    + `check it with 'strict-spec-cli evidence-status ${changeName}' and run evidence-run again once it has finished`,
  );
}

/**
 * Takes the change's run record for a new run, refusing while it stands for a running process and
 * replacing one that does not.
 */
function acquireRunRecord(rootDir: string, changeName: string, command: string): EvidenceRunRecord {
  return withRunRecordLock(rootDir, changeName, () => {
    const existing = readRunRecord(rootDir, changeName);
    if (existing && existing !== "unreadable") {
      const liveness = recordLiveness(existing);
      if (liveness !== "gone") throw concurrentRunError(changeName, existing, liveness === "foreign");
    }
    const record: EvidenceRunRecord = {
      change: changeName,
      pid: process.pid,
      token: randomUUID(),
      started_at: new Date().toISOString(),
      command,
      log_path: evidenceLogPath(changeName),
      host: os.hostname(),
      boot_time: currentBootTime(),
    };
    writeRunRecord(rootDir, record);
    return record;
  });
}

/** Rewrites the record only while it still belongs to this run, so no other run's record is touched. */
function updateOwnRunRecord(
  rootDir: string,
  changeName: string,
  token: string,
  update: (record: EvidenceRunRecord) => EvidenceRunRecord | null,
): boolean {
  return withRunRecordLock(rootDir, changeName, () => {
    const existing = readRunRecord(rootDir, changeName);
    if (!existing || existing === "unreadable" || existing.token !== token) return false;
    const next = update(existing);
    if (next) writeRunRecord(rootDir, next);
    else rmSync(runRecordPath(rootDir, changeName), { force: true });
    return true;
  });
}

function releaseRunRecord(rootDir: string, changeName: string, token: string): void {
  updateOwnRunRecord(rootDir, changeName, token, () => null);
}

/** Keeps a failed background run's record with its error, so evidence-status reports why it stopped. */
function failRunRecord(rootDir: string, changeName: string, token: string, error: string): void {
  updateOwnRunRecord(rootDir, changeName, token, (record) => ({
    ...record,
    pid: process.pid,
    error,
    finished_at: new Date().toISOString(),
  }));
}

function resolveRunTarget(rootDir: string, changeName: string): string {
  if (changeName === "archive" || !existsSync(changeDirectory(rootDir, changeName))) {
    throw new Error(`change '${changeName}' not found under ${STRICT_WORKFLOW_DIR}/changes/`);
  }
  const resolved = resolveRegressionCommand(rootDir);
  if ("problem" in resolved) throw new Error(resolved.problem);
  return resolved.command;
}

/**
 * Starts the change's evidence run as a detached CLI process and returns without waiting for the
 * regression command. The starter holds the run record under its own pid until it attaches the
 * child's pid, so the record names a live process from the moment it exists; the child's stdout and
 * stderr go to the run log, so a child that fails to start leaves its error there.
 */
export function startBackgroundEvidenceRun(
  rootDir: string,
  changeName: string,
  invocation: CliSelfInvocation,
): BackgroundEvidenceRunResult {
  const command = resolveRunTarget(rootDir, changeName);
  const record = acquireRunRecord(rootDir, changeName, command);
  let childPid: number | undefined;
  try {
    // Truncated now so a status check before the child starts never shows a previous run's log.
    const logPath = path.join(rootDir, record.log_path);
    writeFileSync(logPath, "", "utf8");
    const logFd = openSync(logPath, "a");
    try {
      const child = spawn(invocation.executable, [...invocation.leadingArgs, "evidence-run", changeName], {
        cwd: rootDir,
        detached: true,
        stdio: ["ignore", logFd, logFd],
        windowsHide: true,
        env: { ...process.env, [EVIDENCE_RUN_TOKEN_ENV]: record.token },
      });
      child.on("error", () => undefined);
      childPid = child.pid;
      child.unref();
    } finally {
      closeSync(logFd);
    }
  } catch (error) {
    releaseRunRecord(rootDir, changeName, record.token);
    throw error;
  }
  if (childPid === undefined) {
    releaseRunRecord(rootDir, changeName, record.token);
    throw new Error(`could not start a background evidence run for change '${changeName}'`);
  }
  const startedChild = childPid;
  // Under the lock and only while the record is still this starter's: a child that already finished
  // has released it, and its pid must not be written back over the absence.
  updateOwnRunRecord(rootDir, changeName, record.token, (current) =>
    current.error === undefined ? { ...current, pid: startedChild } : current);

  return {
    started: true,
    changeName,
    pid: startedChild,
    startedAt: record.started_at,
    command,
    logPath: record.log_path,
    evidencePath: evidenceArtifactPath(changeName),
    statusCommand: `strict-spec-cli evidence-status ${changeName}`,
  };
}

/** Reports a change's evidence run state from the run record and evidence.yaml, writing nothing. */
export function readEvidenceStatus(rootDir: string, changeName: string): EvidenceStatusResult {
  if (changeName === "archive" || !existsSync(changeDirectory(rootDir, changeName))) {
    throw new Error(`change '${changeName}' not found under ${STRICT_WORKFLOW_DIR}/changes/`);
  }
  const evidencePath = evidenceArtifactPath(changeName);
  const rerun = `strict-spec-cli evidence-run ${changeName}`;
  const record = readRunRecord(rootDir, changeName);
  if (record === "unreadable") {
    return { changeName, state: "interrupted", evidencePath, logPath: evidenceLogPath(changeName), error: "the run record is unreadable", nextCommand: rerun };
  }
  if (record) {
    const recorded = {
      pid: record.pid,
      ...(record.host !== undefined ? { host: record.host } : {}),
      startedAt: record.started_at,
      command: record.command,
      logPath: record.log_path,
      ...(record.error !== undefined ? { error: record.error } : {}),
      ...(record.finished_at !== undefined ? { finishedAt: record.finished_at } : {}),
    };
    return recordLiveness(record) === "gone"
      ? { changeName, state: "interrupted", evidencePath, ...recorded, nextCommand: rerun }
      : { changeName, state: "running", evidencePath, ...recorded, nextCommand: `strict-spec-cli evidence-status ${changeName}` };
  }
  const outcome = recordedEvidenceOutcome(rootDir, changeName);
  if (outcome === "absent") return { changeName, state: "none", evidencePath, nextCommand: rerun };
  const evidence = readRecordedEvidence(rootDir, changeName);
  return {
    changeName,
    state: "finished",
    evidencePath,
    outcome,
    ...(evidence ? {
      command: evidence.project_regression.command,
      logPath: evidence.project_regression.log_path,
      exitStatus: evidence.project_regression.exit_status,
      startedAt: evidence.project_regression.started_at,
      finishedAt: evidence.project_regression.finished_at,
    } : {}),
  };
}

/**
 * Runs the configured regression command for a change and records its outcome as change evidence.
 * A run started by startBackgroundEvidenceRun passes the starter's token and adopts its run record;
 * any other run takes the record itself, so two runs for one change never overlap.
 */
export function runRegressionEvidence(rootDir: string, changeName: string, options: { adoptToken?: string } = {}): EvidenceRunResult {
  if (options.adoptToken === undefined) {
    const command = resolveRunTarget(rootDir, changeName);
    const record = acquireRunRecord(rootDir, changeName, command);
    try {
      return executeRegressionRun(rootDir, changeName, command);
    } finally {
      releaseRunRecord(rootDir, changeName, record.token);
    }
  }

  const token = options.adoptToken;
  const adopted = updateOwnRunRecord(rootDir, changeName, token, (record) => ({ ...record, pid: process.pid }));
  if (!adopted) {
    throw new Error(`the evidence run record for change '${changeName}' no longer belongs to this run; start a new run with 'strict-spec-cli evidence-run ${changeName}'`);
  }
  // Nobody reads a detached run's output, so a failure is kept on its record for evidence-status.
  let result: EvidenceRunResult;
  try {
    result = executeRegressionRun(rootDir, changeName, resolveRunTarget(rootDir, changeName));
  } catch (error) {
    failRunRecord(rootDir, changeName, token, error instanceof Error ? error.message : String(error));
    throw error;
  }
  if (result.valid) releaseRunRecord(rootDir, changeName, token);
  else failRunRecord(rootDir, changeName, token, result.diagnostics.map((diagnostic) => diagnostic.message).join("; ") || "the evidence record could not be written");
  return result;
}

function executeRegressionRun(rootDir: string, changeName: string, command: string): EvidenceRunResult {
  const resolved = { command };
  ensureRuntimeDirectory(rootDir, EVIDENCE_RUNTIME_DIR);
  const logPath = evidenceLogPath(changeName);
  const logFd = openSync(path.join(rootDir, logPath), "w");
  const before = computeWorkingTreeFingerprint(rootDir);
  const startedAt = new Date().toISOString();
  // The regression command may itself run evidence-run (this repository's suite does, in fixture
  // projects); it must not inherit this run's token and try to adopt a record that is not its own.
  const { [EVIDENCE_RUN_TOKEN_ENV]: _ownToken, ...commandEnv } = process.env;
  let exitStatus: number;
  try {
    const run = spawnSync(resolved.command, { cwd: rootDir, shell: true, stdio: ["ignore", logFd, logFd], env: commandEnv });
    exitStatus = run.error ? 127 : run.status ?? 1;
  } finally {
    closeSync(logFd);
  }
  const finishedAt = new Date().toISOString();
  // Fingerprinted before and after the run: a tree that changed while the command ran was not the
  // tree the command tested, whether an operator edited it or the command rewrote tracked output, so
  // such a run is recorded but never counts as passing evidence.
  const fingerprint = computeWorkingTreeFingerprint(rootDir);
  const treeChangedDuringRun = fingerprint.digest !== before.digest;

  const artifactPath = evidenceArtifactPath(changeName);
  const absolutePath = path.join(rootDir, artifactPath);
  const artifact: ChangeEvidenceArtifact = {
    schema: EVIDENCE_SCHEMA_ID,
    schema_version: 1,
    artifact_type: "change_evidence",
    schema_file: "templates/strict-spec-driven/schemas/change-evidence.yaml",
    change: changeName,
    project_regression: {
      command: resolved.command,
      exit_status: exitStatus,
      started_at: startedAt,
      finished_at: finishedAt,
      log_path: logPath,
      fingerprint,
      ...(treeChangedDuringRun ? { tree_changed_during_run: true } : {}),
    },
  };
  const mutation = commitYamlMutation({
    rootDir,
    mutations: [{
      artifactFamily: "change-planning-state",
      artifactId: `${changeName}/evidence`,
      schemaId: "change_evidence",
      familyRoot: changeDirectory(rootDir, changeName),
      absolutePath,
      operation: existsSync(absolutePath) ? "update" : "create",
      candidate: artifact,
      validateCandidate: (candidate, context) =>
        validateArtifact(loadBundledSchemaByArtifactType("change_evidence"), candidate, context.artifactPath).diagnostics
          .map((entry) => ({ code: entry.source, fieldPath: entry.fieldPath, message: entry.message, expected: entry.expected, actual: entry.actual })),
    }],
  });
  const diagnostics: EvidenceDiagnostic[] = mutation.diagnostics.map((entry) => ({
    source: entry.code,
    artifactPath: entry.artifactPath,
    fieldPath: entry.fieldPath,
    message: entry.message,
  }));
  return {
    valid: mutation.valid,
    changeName,
    passed: mutation.valid && exitStatus === 0 && !treeChangedDuringRun,
    exitStatus,
    command: resolved.command,
    logPath,
    evidencePath: artifactPath,
    fingerprint,
    treeChangedDuringRun,
    diagnostics,
  };
}

/** The blocking evidence diagnostics verify reports for one change; none unless the project opted in. */
/**
 * The change's evidence record when it parses and is schema-valid, otherwise undefined. It reads
 * only the record: no fingerprint, no command, so listing code can afford it per change.
 */
export function readRecordedEvidence(rootDir: string, changeName: string): ChangeEvidenceArtifact | undefined {
  const artifactPath = evidenceArtifactPath(changeName);
  const absolutePath = path.join(rootDir, artifactPath);
  if (!existsSync(absolutePath)) return undefined;
  try {
    const parsed = parseYamlDocument<unknown>(readFileSync(absolutePath, "utf8"), { source: artifactPath });
    return validateArtifact(loadBundledSchemaByArtifactType("change_evidence"), parsed, artifactPath).diagnostics.length === 0
      ? parsed as ChangeEvidenceArtifact
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The recorded outcome list reports for a change: passed only for a schema-valid record of this
 * change whose run exited 0 on a tree that did not change during it, the same conditions verify
 * applies before its freshness check. Freshness against the current tree stays verify's job.
 */
export function recordedEvidenceOutcome(rootDir: string, changeName: string): "absent" | "invalid" | "passed" | "failed" {
  if (!existsSync(path.join(rootDir, evidenceArtifactPath(changeName)))) return "absent";
  const evidence = readRecordedEvidence(rootDir, changeName);
  if (!evidence || evidence.change !== changeName) return "invalid";
  const recorded = evidence.project_regression;
  return recorded.exit_status === 0 && recorded.tree_changed_during_run !== true ? "passed" : "failed";
}

export function collectRegressionEvidenceDiagnostics(rootDir: string, changeName: string): EvidenceDiagnostic[] {
  if (!requiresCliEvidence(rootDir)) return [];
  const artifactPath = evidenceArtifactPath(changeName);
  const absolutePath = path.join(rootDir, artifactPath);
  const rerun = `strict-spec-cli evidence-run ${changeName}`;

  if (!existsSync(absolutePath)) {
    return [{
      source: "regression_evidence_missing",
      artifactPath,
      fieldPath: "$",
      message: `the project requires CLI-executed regression evidence and this change has none; run '${rerun}', which runs the configured regression command and records ${artifactPath}`,
      expected: "a recorded passing regression run",
      actual: "no evidence.yaml",
    }];
  }

  const evidence = readRecordedEvidence(rootDir, changeName);
  if (!evidence) {
    return [{
      source: "regression_evidence_invalid",
      artifactPath,
      fieldPath: "$",
      message: `${artifactPath} is not valid change evidence; rerun '${rerun}' to record it again`,
      expected: "evidence matching strict-spec-driven/change-evidence/v1",
      actual: "unparseable or schema-invalid evidence",
    }];
  }

  if (evidence.change !== changeName) {
    return [{
      source: "regression_evidence_invalid",
      artifactPath,
      fieldPath: "$.change",
      message: `${artifactPath} records evidence for change '${evidence.change}', not '${changeName}'; rerun '${rerun}' to record this change's own run`,
      expected: changeName,
      actual: evidence.change,
    }];
  }

  const recorded = evidence.project_regression;
  if (recorded.exit_status !== 0) {
    return [{
      source: "regression_evidence_failed",
      artifactPath,
      fieldPath: "$.project_regression.exit_status",
      message: `the recorded regression run of '${recorded.command}' exited ${recorded.exit_status}; read ${recorded.log_path}, fix the failure, and rerun '${rerun}'`,
      expected: "exit status 0",
      actual: String(recorded.exit_status),
    }];
  }

  if (recorded.tree_changed_during_run === true) {
    return [{
      source: "regression_evidence_unstable",
      artifactPath,
      fieldPath: "$.project_regression.tree_changed_during_run",
      message: `files outside ${STRICT_WORKFLOW_DIR}/ changed while the recorded regression run was executing, so it did not test one tree; rerun '${rerun}' without editing during the run (a command that rewrites tracked output passes on the next run once that output is current)`,
      expected: "a run during which the working tree did not change",
      actual: "tree_changed_during_run: true",
    }];
  }

  const configured = resolveRegressionCommand(rootDir);
  if (!("command" in configured)) {
    return [{
      source: "regression_evidence_stale",
      artifactPath,
      fieldPath: "$.project_regression.command",
      message: `the recorded run used '${recorded.command}' but the project no longer configures a regression command, so the evidence cannot be bound to one; set it with 'strict-spec-cli config-edit --regression-command <command>' and rerun '${rerun}'`,
      expected: "a configured regression command",
      actual: recorded.command,
    }];
  }
  if (configured.command !== recorded.command) {
    return [{
      source: "regression_evidence_stale",
      artifactPath,
      fieldPath: "$.project_regression.command",
      message: `the recorded run used '${recorded.command}' but the configured regression command is now '${configured.command}'; rerun '${rerun}' with the configured command`,
      expected: configured.command,
      actual: recorded.command,
    }];
  }

  const current = computeWorkingTreeFingerprint(rootDir);
  if (current.method !== recorded.fingerprint.method) {
    return [{
      source: "regression_evidence_stale",
      artifactPath,
      fieldPath: "$.project_regression.fingerprint.method",
      message: `the evidence was fingerprinted by ${recorded.fingerprint.method} but the tree is now fingerprinted by ${current.method}, so the two cannot be compared; rerun '${rerun}'`,
      expected: recorded.fingerprint.method,
      actual: current.method,
    }];
  }
  if (current.digest !== recorded.fingerprint.digest) {
    return [{
      source: "regression_evidence_stale",
      artifactPath,
      fieldPath: "$.project_regression.fingerprint.digest",
      message: `files outside ${STRICT_WORKFLOW_DIR}/ changed after the recorded regression run finished at ${recorded.finished_at}; rerun '${rerun}' so the evidence covers the current tree`,
      expected: recorded.fingerprint.digest,
      actual: current.digest,
    }];
  }
  return [];
}
