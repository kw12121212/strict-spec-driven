/**
 * Workspace root resolution and strict relative-path validation.
 *
 * Pure logic with injected path/probe dependencies so root precedence,
 * exclusive userConfig pinning, panel path-switch rejection, and strict
 * `.strict-spec-driven/` containment can be tested deterministically across
 * POSIX and Windows paths.
 */
import path from "node:path";

export const WORKFLOW_ROOT = ".strict-spec-driven";
export const INIT_COMMAND = "strict-spec-cli init";

export type RootSource = "config" | "server-cwd" | "panel-override";

export interface RootCandidate {
  readonly source: Exclude<RootSource, "panel-override">;
  readonly path: string;
}

export interface CandidateProbe {
  readonly source: Exclude<RootSource, "panel-override">;
  readonly path: string;
  readonly exists: boolean;
}

export interface LocateResult {
  readonly root: string | null;
  readonly source: Exclude<RootSource, "panel-override"> | null;
  readonly workspaceDir: string | null;
  readonly candidates: readonly CandidateProbe[];
}

export type PanelRootResult =
  | { readonly kind: "none" }
  | { readonly kind: "ok"; readonly path: string }
  | { readonly kind: "invalid"; readonly reason: string };

const MAX_PATH_LENGTH = 4096;

/** Trim a raw config or env path; empty strings mean unset. */
export function normalizePathInput(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  // Unexpanded placeholder tokens (e.g. literal "${user_config.workspaceRoot}")
  // count as unset rather than as a broken path.
  if (/^\$\{[^}]+\}$/u.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/** Reject UNC shares, Windows device namespaces, NUL bytes, and oversized inputs. */
function isUnsafeAbsolutePath(candidate: string): string | null {
  if (candidate.includes("\0")) {
    return "path must not contain NUL bytes";
  }
  if (candidate.length > MAX_PATH_LENGTH) {
    return `path exceeds maximum length (${MAX_PATH_LENGTH})`;
  }
  if (candidate.startsWith("//") || candidate.startsWith("\\\\")) {
    return "UNC and device paths are not allowed";
  }
  return null;
}

/**
 * Validate a panel-supplied explicit workspace root override.
 * Must be an absolute path without NUL bytes, UNC prefixes, or excessive length.
 */
export function parsePanelRoot(
  raw: unknown,
  helpers: {
    readonly isAbsolute: (input: string) => boolean;
    readonly resolve: (input: string) => string;
  } = { isAbsolute: (input) => isAnyAbsolute(input), resolve: (input) => path.resolve(input) },
): PanelRootResult {
  if (raw === undefined || raw === null) {
    return { kind: "none" };
  }
  if (typeof raw !== "string") {
    return { kind: "invalid", reason: "root must be a string" };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { kind: "none" };
  }
  const unsafe = isUnsafeAbsolutePath(trimmed);
  if (unsafe !== null) {
    return { kind: "invalid", reason: unsafe };
  }
  if (!helpers.isAbsolute(trimmed)) {
    return { kind: "invalid", reason: "root must be an absolute directory path" };
  }
  return { kind: "ok", path: helpers.resolve(trimmed) };
}

/** Recognize both POSIX (/foo) and Windows drive (C:\foo or C:/foo) absolute paths. */
export function isAnyAbsolute(input: string): boolean {
  return path.isAbsolute(input) || /^[A-Za-z]:[\\/]/u.test(input);
}

/** Deduplicate candidates by normalized path while preserving priority order. */
export function dedupeCandidates(candidates: readonly RootCandidate[]): RootCandidate[] {
  const seen = new Set<string>();
  const result: RootCandidate[] = [];
  for (const candidate of candidates) {
    const key = path.resolve(candidate.path);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push({ source: candidate.source, path: key });
  }
  return result;
}

/**
 * Build workspace candidates from userConfig and startup cwd.
 * An explicit `workspaceRoot` is an exclusive pin: when set, no fallback occurs.
 */
export function collectCandidates(
  config: { readonly workspaceRoot?: unknown } | undefined,
  processCwd: string,
): RootCandidate[] {
  const configured = normalizePathInput(config?.workspaceRoot);
  if (configured !== null) {
    return [{ source: "config", path: configured }];
  }
  const cwd = normalizePathInput(processCwd);
  if (cwd === null) {
    return [];
  }
  return dedupeCandidates([{ source: "server-cwd", path: cwd }]);
}

/** Probe candidates in priority order and return the first existing `.strict-spec-driven/`. */
export async function locateWorkspace(
  candidates: readonly RootCandidate[],
  existsAt: (root: string) => Promise<boolean>,
): Promise<LocateResult> {
  const probed: CandidateProbe[] = [];
  for (const candidate of candidates) {
    const unsafe = isUnsafeAbsolutePath(candidate.path);
    const exists = unsafe === null && isAnyAbsolute(candidate.path) ? await existsAt(candidate.path) : false;
    probed.push({ source: candidate.source, path: candidate.path, exists });
    if (exists) {
      return {
        root: candidate.path,
        source: candidate.source,
        workspaceDir: path.join(candidate.path, WORKFLOW_ROOT),
        candidates: probed,
      };
    }
  }
  return {
    root: null,
    source: null,
    workspaceDir: null,
    candidates: probed,
  };
}

/**
 * Validate and normalize a workspace-relative path strictly inside `.strict-spec-driven`.
 * Rejects absolute paths, drive letters, NUL bytes, `..` traversal, and paths outside `.strict-spec-driven`.
 */
export function normalizeWorkflowRelativePath(
  raw: unknown,
): { readonly ok: true; readonly path: string } | { readonly ok: false; readonly code: string } {
  if (typeof raw !== "string") {
    return { ok: false, code: "invalid-path" };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.includes("\0") || trimmed.length > MAX_PATH_LENGTH) {
    return { ok: false, code: "invalid-path" };
  }
  if (/^[A-Za-z]:/u.test(trimmed) || trimmed.startsWith("/") || trimmed.startsWith("\\")) {
    return { ok: false, code: "outside-workspace" };
  }
  const normalized = trimmed.replaceAll("\\", "/").replace(/^\.\//u, "").replace(/\/+$/u, "");
  const segments = normalized.split("/");
  if (segments.some((segment) => segment.length === 0 || segment === "." || segment === "..")) {
    return { ok: false, code: "outside-workspace" };
  }
  if (segments[0] !== WORKFLOW_ROOT) {
    return { ok: false, code: "outside-workspace" };
  }
  return { ok: true, path: segments.join("/") };
}
