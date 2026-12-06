/**
 * Read-only filesystem port confined strictly beneath `<workspaceRoot>/.strict-spec-driven/`.
 *
 * Security invariants:
 * - Zero write-capable `node:fs` imports or calls.
 * - Every path is validated via `normalizeWorkflowRelativePath` (no `..`, no absolute paths, no NUL).
 * - Every path segment from `.strict-spec-driven` downwards is checked via `lstat`, refusing symlinks.
 * - Directory listings enforce a deterministic entry cap (`maxDirEntries`, default 2000) and report `truncated`.
 * - File reads enforce a byte ceiling (`maxFileBytes`, default 4 MiB) and fatal UTF-8 decoding.
 */
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { normalizeWorkflowRelativePath, WORKFLOW_ROOT } from "./root.ts";

export const DEFAULT_MAX_DIR_ENTRIES = 2000;
export const DEFAULT_MAX_FILE_BYTES = 4 * 1024 * 1024;

export interface DirEntry {
  readonly name: string;
  readonly type: "file" | "directory";
}

export interface DirListing {
  readonly path: string;
  readonly entries: readonly DirEntry[];
  readonly truncated: boolean;
}

export type ListDirResult =
  | { readonly ok: true; readonly listing: DirListing }
  | { readonly ok: false; readonly code: string; readonly message?: string };

export type ReadTextResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly code: string; readonly message?: string };

export interface ReadOnlyFsPort {
  listDir(relativePath: string): Promise<ListDirResult>;
  readText(relativePath: string): Promise<ReadTextResult>;
}

const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

function mapFsError(error: unknown): { code: string; message: string } {
  const err = error as { code?: unknown; message?: unknown } | null;
  const rawCode = typeof err?.code === "string" ? err.code : "";
  const message = typeof err?.message === "string" ? err.message : String(error);
  switch (rawCode) {
    case "ENOENT":
      return { code: "not-found", message };
    case "ENOTDIR":
      return { code: "not-directory", message };
    case "EISDIR":
      return { code: "is-directory", message };
    case "EACCES":
    case "EPERM":
      return { code: "permission-denied", message };
    default:
      return { code: "io-error", message };
  }
}

/**
 * Check whether `<root>/.strict-spec-driven` exists as a real non-symlink directory.
 */
export async function workflowDirExistsAt(workspaceRoot: string): Promise<boolean> {
  try {
    const info = await lstat(path.join(workspaceRoot, WORKFLOW_ROOT));
    return info.isDirectory() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Walk every path component from `workspaceRoot` through `segments`, verifying
 * via `lstat` that no segment is a symbolic link and returning the final resolved path.
 */
async function resolveNoSymlinkPath(
  workspaceRoot: string,
  normalizedRelativePath: string,
): Promise<{ readonly ok: true; readonly absolutePath: string; readonly isDirectory: boolean; readonly isFile: boolean; readonly size: number } | { readonly ok: false; readonly code: string; readonly message?: string }> {
  const segments = normalizedRelativePath.split("/");
  const baseRoot = path.resolve(workspaceRoot);
  let current = baseRoot;
  let lastInfo: Awaited<ReturnType<typeof lstat>> | null = null;
  for (let index = 0; index < segments.length; index += 1) {
    current = path.join(current, segments[index]);
    const relativeBack = path.relative(baseRoot, current);
    if (relativeBack.startsWith("..") || path.isAbsolute(relativeBack)) {
      return { ok: false, code: "outside-workspace", message: "path escaped workspace root" };
    }
    try {
      lastInfo = await lstat(current);
    } catch (error) {
      const mapped = mapFsError(error);
      return { ok: false, code: mapped.code, message: mapped.message };
    }
    if (lastInfo.isSymbolicLink()) {
      return { ok: false, code: "symlink-refused", message: `symbolic links are refused: ${normalizedRelativePath}` };
    }
    if (index < segments.length - 1 && !lastInfo.isDirectory()) {
      return { ok: false, code: "not-directory", message: `non-directory segment in ${normalizedRelativePath}` };
    }
  }
  if (lastInfo === null) {
    return { ok: false, code: "not-found" };
  }
  return {
    ok: true,
    absolutePath: current,
    isDirectory: lastInfo.isDirectory(),
    isFile: lastInfo.isFile(),
    size: lastInfo.size,
  };
}

/**
 * Real Node.js read-only FsPort confined strictly beneath `<workspaceRoot>/.strict-spec-driven/`.
 */
export function realReadOnlyFsPort(
  workspaceRoot: string,
  options: { readonly maxDirEntries?: number; readonly maxFileBytes?: number } = {},
): ReadOnlyFsPort {
  const maxDirEntries = options.maxDirEntries ?? DEFAULT_MAX_DIR_ENTRIES;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;

  return {
    async listDir(relativePath: string): Promise<ListDirResult> {
      const validated = normalizeWorkflowRelativePath(relativePath);
      if (!validated.ok) {
        return { ok: false, code: validated.code, message: `invalid workflow path: ${relativePath}` };
      }
      const checked = await resolveNoSymlinkPath(workspaceRoot, validated.path);
      if (!checked.ok) {
        return checked;
      }
      if (!checked.isDirectory) {
        return { ok: false, code: "not-directory", message: `not a directory: ${validated.path}` };
      }
      try {
        const dirents = await readdir(checked.absolutePath, { withFileTypes: true });
        const entries: DirEntry[] = [];
        for (const dirent of dirents) {
          if (dirent.isSymbolicLink()) {
            continue;
          }
          if (dirent.isDirectory()) {
            entries.push({ name: dirent.name, type: "directory" });
          } else if (dirent.isFile()) {
            entries.push({ name: dirent.name, type: "file" });
          }
        }
        entries.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
        const truncated = entries.length > maxDirEntries;
        return {
          ok: true,
          listing: {
            path: validated.path,
            entries: truncated ? entries.slice(0, maxDirEntries) : entries,
            truncated,
          },
        };
      } catch (error) {
        const mapped = mapFsError(error);
        return { ok: false, code: mapped.code, message: mapped.message };
      }
    },

    async readText(relativePath: string): Promise<ReadTextResult> {
      const validated = normalizeWorkflowRelativePath(relativePath);
      if (!validated.ok) {
        return { ok: false, code: validated.code, message: `invalid workflow path: ${relativePath}` };
      }
      const checked = await resolveNoSymlinkPath(workspaceRoot, validated.path);
      if (!checked.ok) {
        return checked;
      }
      if (!checked.isFile) {
        return { ok: false, code: checked.isDirectory ? "is-directory" : "not-file", message: `not a regular file: ${validated.path}` };
      }
      if (checked.size > maxFileBytes) {
        return { ok: false, code: "too-large", message: `file exceeds ${maxFileBytes} bytes: ${validated.path}` };
      }
      try {
        const rawBytes = await readFile(checked.absolutePath);
        try {
          const text = utf8Decoder.decode(rawBytes);
          return { ok: true, text };
        } catch {
          return { ok: false, code: "not-text", message: `file is not valid UTF-8: ${validated.path}` };
        }
      } catch (error) {
        const mapped = mapFsError(error);
        return { ok: false, code: mapped.code, message: mapped.message };
      }
    },
  };
}
