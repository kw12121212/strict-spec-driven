import { spawn, spawnSync } from "child_process";
import { createHash } from "crypto";
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, rmSync, writeFileSync } from "fs";
import path from "path";
import { DEFAULT_ARCHITECTURE_DOCUMENT_PATH } from "./architecture.js";
import { DEFAULT_DESIGN_DOCUMENT_PATH } from "./design-system.js";
import { loadBundledSchemaByArtifactType, validateArtifact } from "./validation.js";
import { commitYamlMutation } from "./yaml-mutation.js";
import { parseYamlDocument } from "./yaml.js";

/**
 * CLI-executed regression evidence. verify used to accept a Testing task marked complete as proof
 * that tests ran, which is a self-report. evidence-run runs the configured project regression
 * command itself and records the outcome with a digest of the tree the command started from, and
 * verify compares that digest with the current tree, so a skipped, failed, or stale run is visible.
 * One digest covers edits made during the run as well as after it: neither matches the start.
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
];

export type WorkingTreeFingerprint = { digest: string };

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
    /** Written only by an earlier CLI, whose digest describes the tree after such a run. */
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
  const files = [...new Set(listed ?? walkedFiles(rootDir))]
    .filter((file) => !FINGERPRINT_EXCLUDES.some((prefix) => file.startsWith(prefix)))
    .sort(compareText);
  const hash = createHash("sha256");
  for (const file of files) {
    const entry = hashFileEntry(path.join(rootDir, file));
    if (entry !== undefined) hash.update(`${file}\0${entry}\n`);
  }
  return { digest: `sha256:${hash.digest("hex")}` };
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

const EVIDENCE_RUNTIME_DIR = `${RUNTIME_DIR}/evidence`;
const RECORD_REREAD_MS = 50;

/**
 * Transient process state for one change's evidence run, naming the process that executes it. It
 * lives beside the log under the ignored .runtime directory and is never committed, so it is JSON
 * rather than a YAML workflow artifact. error marks a run that failed before it could finish.
 */
type EvidenceRunRecord = {
  change: string;
  pid: number;
  started_at: string;
  command: string;
  log_path: string;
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

function parseRunRecord(recordPath: string): EvidenceRunRecord | undefined {
  try {
    const parsed = asRecord(JSON.parse(readFileSync(recordPath, "utf8")));
    if (parsed && typeof parsed.pid === "number" && typeof parsed.started_at === "string"
      && typeof parsed.command === "string" && typeof parsed.log_path === "string") {
      return parsed as EvidenceRunRecord;
    }
  } catch {
    // Reported as unreadable by the caller.
  }
  return undefined;
}

/** The run record, null when absent, or "unreadable" when a record exists but cannot be used. */
function readRunRecord(rootDir: string, changeName: string): EvidenceRunRecord | null | "unreadable" {
  const recordPath = runRecordPath(rootDir, changeName);
  if (!existsSync(recordPath)) return null;
  const record = parseRunRecord(recordPath);
  if (record) return record;
  // A record another process is writing right now is complete a moment later; a damaged one is not.
  sleepSync(RECORD_REREAD_MS);
  if (!existsSync(recordPath)) return null;
  return parseRunRecord(recordPath) ?? "unreadable";
}

/** Creates the record only when none exists, so of two concurrent creators exactly one succeeds. */
function createRunRecord(rootDir: string, changeName: string, pid: number, command: string, startedAt: string): boolean {
  const record: EvidenceRunRecord = {
    change: changeName,
    pid,
    started_at: startedAt,
    command,
    log_path: evidenceLogPath(changeName),
  };
  try {
    writeFileSync(runRecordPath(rootDir, changeName), `${JSON.stringify(record, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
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

/** Whether a record names a running process: it records no error and its pid is alive. */
function isRunning(record: EvidenceRunRecord): boolean {
  return record.error === undefined && isProcessAlive(record.pid);
}

/** Refuses while the change's record names a running process, and removes any other record. */
function clearFinishedRunRecord(rootDir: string, changeName: string): void {
  const existing = readRunRecord(rootDir, changeName);
  // Removing nothing is not a no-op: another run may have created its record since the read.
  if (existing === null) return;
  if (existing !== "unreadable" && isRunning(existing)) {
    throw new Error(
      `an evidence run for change '${changeName}' is already running (pid ${existing.pid}, started ${existing.started_at}); `
      + `check it with 'strict-spec-cli evidence-status ${changeName}' and run evidence-run again once it has finished, `
      + `or remove ${EVIDENCE_RUNTIME_DIR}/${changeName}.run.json if that process is not an evidence run`,
    );
  }
  rmSync(runRecordPath(rootDir, changeName), { force: true });
}

/** The unfailed record naming one run's process; a run finds the one its background starter wrote. */
function readOwnRunRecord(rootDir: string, changeName: string, pid: number = process.pid): EvidenceRunRecord | undefined {
  const record = readRunRecord(rootDir, changeName);
  return record && record !== "unreadable" && record.pid === pid && record.error === undefined ? record : undefined;
}

/** Takes the change's run record for this process, refusing while it names another running one. */
function takeRunRecord(rootDir: string, changeName: string, command: string): void {
  ensureRuntimeDirectory(rootDir, EVIDENCE_RUNTIME_DIR);
  while (!createRunRecord(rootDir, changeName, process.pid, command, new Date().toISOString())) {
    if (readOwnRunRecord(rootDir, changeName)) return;
    clearFinishedRunRecord(rootDir, changeName);
  }
}

function releaseRunRecord(rootDir: string, changeName: string, pid: number = process.pid): void {
  if (readOwnRunRecord(rootDir, changeName, pid)) rmSync(runRecordPath(rootDir, changeName), { force: true });
}

/** Keeps a failed run's record with its error: nobody reads a detached run's output, so status reports it. */
function failRunRecord(rootDir: string, changeName: string, error: string): void {
  const record = readOwnRunRecord(rootDir, changeName);
  if (!record) return;
  const failed: EvidenceRunRecord = { ...record, error, finished_at: new Date().toISOString() };
  writeFileSync(runRecordPath(rootDir, changeName), `${JSON.stringify(failed, null, 2)}\n`, "utf8");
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
 * regression command. The record names the child's pid, by which the child recognizes it as its own;
 * a child that gets there first writes the same record itself. The child's stdout and stderr go to
 * the run log, so a child that fails to start leaves its error there.
 */
export function startBackgroundEvidenceRun(
  rootDir: string,
  changeName: string,
  invocation: CliSelfInvocation,
): BackgroundEvidenceRunResult {
  const command = resolveRunTarget(rootDir, changeName);
  ensureRuntimeDirectory(rootDir, EVIDENCE_RUNTIME_DIR);
  clearFinishedRunRecord(rootDir, changeName);
  // Truncated now so a status check before the child starts never shows a previous run's log, then
  // opened for appending so the child's own output lands after the regression command's.
  const logPath = evidenceLogPath(changeName);
  writeFileSync(path.join(rootDir, logPath), "", "utf8");
  const logFd = openSync(path.join(rootDir, logPath), "a");
  const startedAt = new Date().toISOString();
  let pid: number | undefined;
  try {
    const child = spawn(invocation.executable, [...invocation.leadingArgs, "evidence-run", changeName], {
      cwd: rootDir,
      detached: true,
      stdio: ["ignore", logFd, logFd],
      windowsHide: true,
    });
    child.on("error", () => undefined);
    pid = child.pid;
    child.unref();
  } finally {
    closeSync(logFd);
  }
  if (pid === undefined) {
    throw new Error(`could not start a background evidence run for change '${changeName}'`);
  }
  if (createRunRecord(rootDir, changeName, pid, command, startedAt)) {
    // A child that finished before its record existed had none to remove; it wrote its evidence
    // first, so evidence finished since the start means this record already outlived its run.
    const finishedAt = readRecordedEvidence(rootDir, changeName)?.project_regression.finished_at;
    if (finishedAt !== undefined && finishedAt >= startedAt) releaseRunRecord(rootDir, changeName, pid);
  } else {
    const existing = readRunRecord(rootDir, changeName);
    // Another run took the record first; the child finds the same record and refuses itself.
    if (existing && existing !== "unreadable" && existing.pid !== pid) clearFinishedRunRecord(rootDir, changeName);
  }

  return {
    started: true,
    changeName,
    pid,
    startedAt,
    command,
    logPath,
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
      startedAt: record.started_at,
      command: record.command,
      logPath: record.log_path,
      ...(record.error !== undefined ? { error: record.error } : {}),
      ...(record.finished_at !== undefined ? { finishedAt: record.finished_at } : {}),
    };
    return isRunning(record)
      ? { changeName, state: "running", evidencePath, ...recorded, nextCommand: `strict-spec-cli evidence-status ${changeName}` }
      : { changeName, state: "interrupted", evidencePath, ...recorded, nextCommand: rerun };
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
 * Runs the configured regression command for a change and records its outcome as change evidence,
 * holding the change's run record meanwhile so two runs for one change never overlap.
 */
export function runRegressionEvidence(rootDir: string, changeName: string): EvidenceRunResult {
  let result: EvidenceRunResult;
  try {
    const command = resolveRunTarget(rootDir, changeName);
    takeRunRecord(rootDir, changeName, command);
    result = executeRegressionRun(rootDir, changeName, command);
  } catch (error) {
    failRunRecord(rootDir, changeName, error instanceof Error ? error.message : String(error));
    throw error;
  }
  if (result.valid) releaseRunRecord(rootDir, changeName);
  else failRunRecord(rootDir, changeName, result.diagnostics.map((diagnostic) => diagnostic.message).join("; ") || "the evidence record could not be written");
  return result;
}

function executeRegressionRun(rootDir: string, changeName: string, command: string): EvidenceRunResult {
  const logPath = evidenceLogPath(changeName);
  // Taken before the command starts, so an edit made while it runs is as stale as one made after.
  const fingerprint = computeWorkingTreeFingerprint(rootDir);
  const logFd = openSync(path.join(rootDir, logPath), "w");
  const startedAt = new Date().toISOString();
  let exitStatus: number;
  try {
    const run = spawnSync(command, { cwd: rootDir, shell: true, stdio: ["ignore", logFd, logFd] });
    exitStatus = run.error ? 127 : run.status ?? 1;
  } finally {
    closeSync(logFd);
  }
  const finishedAt = new Date().toISOString();
  const artifactPath = evidenceArtifactPath(changeName);
  const absolutePath = path.join(rootDir, artifactPath);
  const artifact: ChangeEvidenceArtifact = {
    schema: EVIDENCE_SCHEMA_ID,
    schema_version: 1,
    artifact_type: "change_evidence",
    schema_file: "templates/strict-spec-driven/schemas/change-evidence.yaml",
    change: changeName,
    project_regression: {
      command,
      exit_status: exitStatus,
      started_at: startedAt,
      finished_at: finishedAt,
      log_path: logPath,
      fingerprint,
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
    passed: mutation.valid && exitStatus === 0,
    exitStatus,
    command,
    logPath,
    evidencePath: artifactPath,
    fingerprint,
    diagnostics,
  };
}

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
 * change whose run exited 0 and that no earlier CLI marked as run on a changing tree. Freshness
 * against the current tree stays verify's job.
 */
export function recordedEvidenceOutcome(rootDir: string, changeName: string): "absent" | "invalid" | "passed" | "failed" {
  if (!existsSync(path.join(rootDir, evidenceArtifactPath(changeName)))) return "absent";
  const evidence = readRecordedEvidence(rootDir, changeName);
  if (!evidence || evidence.change !== changeName) return "invalid";
  const recorded = evidence.project_regression;
  return recorded.exit_status === 0 && recorded.tree_changed_during_run !== true ? "passed" : "failed";
}

/** The blocking evidence diagnostics verify reports for one change; none unless the project opted in. */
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
  if (recorded.tree_changed_during_run === true || current.digest !== recorded.fingerprint.digest) {
    return [{
      source: "regression_evidence_stale",
      artifactPath,
      fieldPath: "$.project_regression.fingerprint.digest",
      message: `files outside ${STRICT_WORKFLOW_DIR}/ changed during or after the regression run recorded from ${recorded.started_at}; rerun '${rerun}' without editing during the run so the evidence covers the current tree (a command that rewrites tracked output passes on the next run once that output is current)`,
      expected: recorded.fingerprint.digest,
      actual: recorded.tree_changed_during_run === true ? "tree_changed_during_run: true" : current.digest,
    }];
  }
  return [];
}
