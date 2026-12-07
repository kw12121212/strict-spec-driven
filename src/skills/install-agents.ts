/**
 * The agents an installer has to name explicitly, beyond the ones the skills tool picks by itself.
 *
 * The skills tool chooses its default targets by detection, and since 1.10 it prefers the agent
 * whose session launched it: run from inside one agent, it installs for that agent and the shared
 * `~/.agents/skills` directory and nothing else. Antigravity reads neither of those globally — its
 * skills live in `~/.gemini/config/skills` — so an install launched from another agent's session
 * would leave it without the strict skills. The installers therefore add one explicit pass per
 * agent this module returns.
 *
 * Presence is probed at the same two paths the skills tool probes, so the explicit pass agrees with
 * what that tool calls an installed Antigravity. The tool accepts any entry at those paths; this
 * module requires a directory, so a stray plain file there does not trigger an install. Antigravity
 * and Antigravity CLI share one global skills directory, so a single `antigravity-cli` pass serves
 * both.
 */

import { statSync } from "node:fs";
import path from "node:path";

/** Home-relative directories whose presence means Antigravity is installed on the machine. */
export const ANTIGRAVITY_PROBE_DIRS = [
  path.join(".gemini", "antigravity-cli"),
  path.join(".gemini", "antigravity"),
] as const;

/** The skills tool agent id whose global directory Antigravity reads. */
export const ANTIGRAVITY_CLI_AGENT = "antigravity-cli";

function isDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Returns the skills tool agent ids the installer must target with its own `--agent` pass for the
 * given home directory, in a stable order; empty when no such agent is present.
 */
export function resolveExplicitInstallAgents(homeDir: string): string[] {
  const antigravityPresent = ANTIGRAVITY_PROBE_DIRS.some((relative) => isDirectory(path.join(homeDir, relative)));
  return antigravityPresent ? [ANTIGRAVITY_CLI_AGENT] : [];
}
