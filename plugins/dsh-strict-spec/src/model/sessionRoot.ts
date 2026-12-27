/**
 * Session root resolution: where one Session's workspace lives, as the
 * workspace-files wire addresses it.
 *
 * From 0.4.0 on, dsh authorizes every workspace-files call against the
 * Session's execution host and takes an absolute path on it, while the
 * viewer's model addresses documents by workspace-relative path. This module
 * supplies the missing half from the host session catalog, behind a
 * structural face the real `ctx.sessions` satisfies, so the model keeps no
 * dsh service import and tests script the catalog.
 */

/** The execution host and absolute directory a Session works in. */
export interface SessionRoot {
  /** Non-local execution host identifier; absent for the local filesystem. */
  readonly hostId?: string;
  /** Absolute workspace directory on that host. */
  readonly directory: string;
}

/** Resolves one Session's current root; rejects with a coded error when unknown. */
export type SessionRootResolver = (sessionId: string) => Promise<SessionRoot>;

/** The catalog slice the resolver reads. */
export interface SessionRootsSnapshot {
  readonly byId: Readonly<Record<string, { readonly cwd?: string }>>;
  readonly phase: "pending" | "ready";
  readonly projectionsBySession: Readonly<Record<string, {
    readonly values: { readonly workingDirectory?: unknown; readonly workingDirectoryHost?: unknown };
    readonly state: string;
  }>>;
}

/** The structural slice of the host sessions face the resolver reads. */
export interface HostSessionRootsFace {
  readonly list: {
    getSnapshot(): SessionRootsSnapshot;
    subscribe(listener: () => void): () => void;
  };
  /** Reads a Session's projections once without opening its conversation. */
  refreshProjections(sessionId: string): Promise<void>;
  /** The live binding of a Session some surface has open. */
  binding(sessionId: string): { readonly session: { workingDirectory(): string | undefined } } | undefined;
}

/** Reads the projected execution host; null and malformed values mean local. */
function executionHost(value: unknown): SessionRoot | undefined {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const { id, cwd } = value as { id?: unknown; cwd?: unknown };
  return typeof id === "string" && id.length > 0 && typeof cwd === "string" ? { hostId: id, directory: cwd } : undefined;
}

/**
 * Creates the resolver over the host session catalog. The root is read on
 * every call, so a Session that moves to another directory is followed by
 * its next read. A catalog row never carries the execution host, so when no
 * projection names it yet the resolver asks the host once before deciding
 * the Session is local.
 */
export function createSessionRootResolver(sessions: HostSessionRootsFace): SessionRootResolver {
  const projections = (sessionId: string): SessionRootsSnapshot["projectionsBySession"][string] | undefined =>
    sessions.list.getSnapshot().projectionsBySession[sessionId];

  const readRoot = (sessionId: string): SessionRoot | undefined => {
    const values = projections(sessionId)?.values;
    const remote = executionHost(values?.workingDirectoryHost);
    if (remote !== undefined) {
      return remote;
    }
    const projected = values?.workingDirectory;
    const directory = typeof projected === "string"
      ? projected
      : sessions.binding(sessionId)?.session.workingDirectory() ?? sessions.list.getSnapshot().byId[sessionId]?.cwd;
    return directory === undefined || directory.length === 0 ? undefined : { directory };
  };

  /** Resolves once the first catalog pull has landed. */
  const catalogReady = (): Promise<void> =>
    new Promise((resolve) => {
      let unsubscribe: (() => void) | undefined;
      const check = (): void => {
        if (sessions.list.getSnapshot().phase === "ready") {
          unsubscribe?.();
          resolve();
        }
      };
      unsubscribe = sessions.list.subscribe(check);
      check();
    });

  return async (sessionId) => {
    const known = projections(sessionId);
    // A Session awaiting migration only ever offers cached values, so asking
    // again would repeat the same answer on every read.
    if (known?.values.workingDirectoryHost === undefined && known?.state !== "migration-required") {
      await sessions.refreshProjections(sessionId);
    }
    let root = readRoot(sessionId);
    if (root === undefined && sessions.list.getSnapshot().phase === "pending") {
      await catalogReady();
      root = readRoot(sessionId);
    }
    if (root === undefined) {
      throw Object.assign(new Error(`the working directory of Session ${sessionId} is unknown`), {
        code: "workspace-file/host-unavailable",
      });
    }
    return root;
  };
}
