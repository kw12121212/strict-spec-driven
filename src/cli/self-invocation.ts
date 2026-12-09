import type { CliSelfInvocation } from "../regression-evidence.js";

/**
 * How this CLI starts itself again, for a detached child such as a background evidence run.
 *
 * A `bun build --compile` binary carries its script inside the executable: process.argv[1] names a
 * path in Bun's virtual filesystem ("/$bunfs/..." or "/~BUN/..."), which the binary would read as a
 * command name, so the binary is started on its own. A script run by node or bun is started as the
 * same interpreter, with the same interpreter flags, on the same script.
 */
export function cliSelfInvocation(): CliSelfInvocation {
  const modulePath = decodeURIComponent(import.meta.url);
  if (modulePath.includes("~BUN") || modulePath.includes("$bunfs")) {
    return { executable: process.execPath, leadingArgs: [] };
  }
  const script = process.argv[1];
  if (!script) {
    throw new Error("cannot locate the strict-spec-cli script to start a background run; run evidence-run without --background");
  }
  return { executable: process.execPath, leadingArgs: [...process.execArgv, script] };
}
