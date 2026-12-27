/**
 * The workspace-files port: the only seam the discovery model uses to reach
 * the Session workspace.
 *
 * The interface mirrors the wire contract the supported dsh lines share in
 * their `remote.workspaceFiles` namespace — every method takes the sessionId first,
 * because the Host authorizes the call against that Session; `list` reports
 * direct children only, cut to the entry cap with a `truncated` flag and no
 * paging; `readBytes` without a range
 * returns the complete file under the complete-file cap; and `changes` yields
 * watch frames for one file or one directory's direct entries and is not
 * recursive. Addressing is where the lines differ: the port always speaks
 * workspace-relative paths, which the 0.3.0 wire takes as they are and the
 * 0.4.0 wire takes as an absolute location, so the adapter is given the
 * address form of the running host. Expressing that seam as a plugin-owned interface keeps every
 * model module free of dsh imports, so the whole model runs under
 * `bun test/run.ts` against a scripted fake while the client passes the real
 * remote face through `createRemotePort`.
 */
import { resolveWorkspacePath } from "@deepseek-ai/dsh-util-workspace-path";
import type { SessionRootResolver } from "./sessionRoot.ts";

/** One direct child of a listed workspace directory, as the wire reports it. */
export interface DirectoryEntry {
  /** Basename inside the listed directory. */
  readonly name: string;
  /** What the child resolves to: file, directory, or anything else. */
  readonly type: "file" | "directory" | "other";
  /** Byte size, present only for a regular file whose backend reports it. */
  readonly size?: number;
}

/** Direct children of one workspace directory, cut to the host entry cap. */
export interface DirectoryListing {
  /** The listed directory as a workspace-relative path; empty for the root. */
  readonly path: string;
  /** Direct children in the backend's stable name order. */
  readonly entries: readonly DirectoryEntry[];
  /** Whether the entry cap dropped children from `entries`; list has no paging. */
  readonly truncated: boolean;
}

/** One page of a workspace text file: lines joined by `\n`, 1-based offset. */
export interface TextPage {
  /** First line of the page, as requested. */
  readonly offset: number;
  /** The page's lines joined by `\n`, without a terminator after the last one. */
  readonly text: string;
  /** How many lines the page holds. */
  readonly lines: number;
  /** Whether the page includes the file's last line. */
  readonly eof: boolean;
}

/** One byte window of a workspace file; `data` holds the read bytes raw. */
export interface ByteWindow {
  /** First byte of the window, as requested. */
  readonly offset: number;
  /** Native file bytes; the complete file when no range was requested. */
  readonly data: Uint8Array;
  /** Whether the window includes the file's last byte. */
  readonly eof: boolean;
}

/** A filesystem invalidation of one watched target, as the wire reports it. */
export type FileChange =
  | { readonly absolutePath: string; readonly version: string }
  | { readonly absolutePath: string; readonly absent: true };

/** One frame of a watch generation: readiness, then invalidations. */
export type WatchFrame =
  | { readonly kind: "ready" }
  | { readonly kind: "change"; readonly change: FileChange };

/** A line window one `read` may request. */
export interface TextRange {
  readonly offset?: number;
  readonly limit?: number;
}

/** A byte window one `readBytes` may request. */
export interface ByteRange {
  readonly offset?: number;
  readonly length?: number;
}

/** Target resolution and optional byte range for one binary read. */
export interface ByteReadOptions {
  readonly range?: ByteRange;
}

/**
 * The `workspaceFiles` methods the discovery model calls, each taking the
 * sessionId first and naming files by workspace-relative paths.
 */
export interface WorkspaceFilesPort {
  /** List the direct children of one workspace directory. */
  list(sessionId: string, path: string, signal?: AbortSignal): Promise<DirectoryListing>;
  /** Read one page of lines from a workspace text file. */
  read(sessionId: string, path: string, range?: TextRange, signal?: AbortSignal): Promise<TextPage>;
  /** Read a byte window, or the complete file when no range is given. */
  readBytes(sessionId: string, path: string, options?: ByteReadOptions, signal?: AbortSignal): Promise<ByteWindow>;
  /** Watch one file or one directory's direct entries; not recursive. */
  changes(sessionId: string, path: string, signal?: AbortSignal): AsyncIterable<WatchFrame>;
}

/**
 * The wire's result envelope, mirrored structurally: every generated
 * workspace-files method resolves to ok-with-value or fails-with-error, and
 * the Remote face folds carrier failures into the error branch, so the port
 * adapter unwraps instead of catching.
 */
export type RemoteOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: { readonly code?: string; readonly message?: string } };

/** A file or directory as the wire addresses it. */
export interface WorkspaceLocation {
  /** Non-local execution host identifier; omitted for the local filesystem. */
  readonly hostId?: string;
  /** Absolute path on that host; the host refuses a relative one. */
  readonly path: string;
}

/** Turns one Session's workspace-relative path into the address a wire takes. */
export type WorkspaceAddresser<Address> = (sessionId: string, path: string) => Promise<Address>;

/** The 0.3.0 address form: the host resolves the relative path itself. */
export const addressByPath: WorkspaceAddresser<string> = async (_sessionId, path) => path;

/** The 0.4.0 address form: an absolute path under the Session's own root. */
export function addressByLocation(resolveRoot: SessionRootResolver): WorkspaceAddresser<WorkspaceLocation> {
  return async (sessionId, path) => {
    const { hostId, directory } = await resolveRoot(sessionId);
    const absolute = resolveWorkspacePath(directory, path);
    return hostId === undefined ? { path: absolute } : { hostId, path: absolute };
  };
}

/** The slice of a generated method descriptor that names its address form. */
export interface RemoteMethodShape {
  readonly parameters: readonly { readonly name: string }[];
}

/**
 * Whether the running host's wire takes plain paths, read from the method
 * descriptor its own client registered. The parameter after the sessionId is
 * named `path` on the 0.3.0 line and `location` from 0.4.0 on, so nothing is
 * inferred from a version string or from how a wrong call fails.
 */
export function takesPlainPaths(list: RemoteMethodShape | undefined): boolean {
  return list?.parameters[1]?.name === "path";
}

/**
 * The structural slice of the generated client remote the port adapts. The
 * shapes are the wire's own — `read`'s range and `readBytes`' options are
 * required objects on the wire, where the host dereferences them without a
 * guard, and every method resolves the wire's result envelope — so a real
 * `ctx.remote` satisfies them without any dsh import in this module.
 */
export interface RemoteWorkspaceFilesFace<Address> {
  readonly workspaceFiles: {
    list(sessionId: string, address: Address, signal?: AbortSignal): Promise<RemoteOutcome<DirectoryListing>>;
    read(sessionId: string, address: Address, range: TextRange, signal?: AbortSignal): Promise<RemoteOutcome<TextPage>>;
    readBytes(sessionId: string, address: Address, options: ByteReadOptions, signal?: AbortSignal): Promise<RemoteOutcome<ByteWindow>>;
    changes(sessionId: string, address: Address, signal?: AbortSignal): AsyncIterable<WatchFrame>;
  };
}

/**
 * Unwraps one wire outcome: the ok branch's value resolves, the error
 * branch's failure throws carrying its code, which is what
 * workspaceFileErrorCode reads. Only assembly faults reject on the wire
 * itself, and those keep their own throw shape.
 */
function unwrapOutcome<T>(outcome: RemoteOutcome<T>): T {
  if (outcome.ok) {
    return outcome.value;
  }
  throw outcome.error;
}

/**
 * Adapts the generated client remote face to the model's port, normalizing
 * omitted option objects to the empty objects the wire requires and the
 * wire's result envelope to plain values and thrown failures: a call that
 * passes no range or options still reaches the host as `{}`, never as
 * `undefined`, and a failed call rejects with the failure the model's
 * error-code reader expects. Every call is addressed first, so a Session
 * whose root is unknown rejects the call the same way a host refusal does.
 */
export function createRemotePort<Address>(remote: RemoteWorkspaceFilesFace<Address>, address: WorkspaceAddresser<Address>): WorkspaceFilesPort {
  return {
    list: async (sessionId, path, signal) => unwrapOutcome(await remote.workspaceFiles.list(sessionId, await address(sessionId, path), signal)),
    read: async (sessionId, path, range, signal) => unwrapOutcome(await remote.workspaceFiles.read(sessionId, await address(sessionId, path), range ?? {}, signal)),
    readBytes: async (sessionId, path, options, signal) => unwrapOutcome(await remote.workspaceFiles.readBytes(sessionId, await address(sessionId, path), options ?? {}, signal)),
    changes: async function* (sessionId, path, signal) {
      const target = await address(sessionId, path);
      // A watch closed while it was being addressed must never open a stream.
      if (signal?.aborted !== true) {
        yield* remote.workspaceFiles.changes(sessionId, target, signal);
      }
    },
  };
}

/**
 * The error code of a failed workspace-files call, when the thrown error
 * carries one. Callers branch on the code — `not-found`, `outside-workspace`,
 * `watch-unsupported`, `too-large`, `not-text`, `not-regular-file`,
 * `not-directory` — never on message text.
 */
export function workspaceFileErrorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && code.length > 0) {
      return code;
    }
  }
  return undefined;
}
