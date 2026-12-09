import { spawnSync } from "child_process";
import { createHash } from "crypto";
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, writeFileSync } from "fs";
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

/** Runs the configured regression command for a change and records its outcome as change evidence. */
export function runRegressionEvidence(rootDir: string, changeName: string): EvidenceRunResult {
  if (changeName === "archive" || !existsSync(changeDirectory(rootDir, changeName))) {
    throw new Error(`change '${changeName}' not found under ${STRICT_WORKFLOW_DIR}/changes/`);
  }
  const resolved = resolveRegressionCommand(rootDir);
  if ("problem" in resolved) throw new Error(resolved.problem);

  const logDirectory = `${RUNTIME_DIR}/evidence`;
  ensureRuntimeDirectory(rootDir, logDirectory);
  const logPath = `${logDirectory}/${changeName}.log`;
  const logFd = openSync(path.join(rootDir, logPath), "w");
  const before = computeWorkingTreeFingerprint(rootDir);
  const startedAt = new Date().toISOString();
  let exitStatus: number;
  try {
    const run = spawnSync(resolved.command, { cwd: rootDir, shell: true, stdio: ["ignore", logFd, logFd], env: process.env });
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
