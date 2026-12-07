#!/usr/bin/env bun
/**
 * Prints, one per line, the skills tool agents an installer must target with an explicit
 * `skills add --agent <agent>` pass after its default add pass.
 *
 * Both installers need the same answer, and the probe has to agree across bash and PowerShell, so
 * they call this rather than each testing for agent directories in their own language. The home
 * directory defaults to the one the skills tool itself resolves, `os.homedir()`.
 */

import os from "node:os";
import path from "node:path";
import { resolveExplicitInstallAgents } from "../src/skills/install-agents.js";

function usage(): string {
  return [
    "Usage: bun scripts/skill-install-agents.ts [--home <dir>]",
    "",
    "  Prints each agent the installer must name with --agent, one per line;",
    "  prints nothing when no such agent is installed on the machine.",
    "  --home  probe this directory instead of the current user's home directory",
  ].join("\n");
}

function main(argv: string[]): number {
  let homeDir = os.homedir();

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] as string;
    if (argument === "--help" || argument === "-h") {
      process.stdout.write(`${usage()}\n`);
      return 0;
    }
    if (argument === "--home") {
      const value = argv[index + 1];
      if (!value) {
        process.stderr.write("--home requires a directory\n");
        return 1;
      }
      homeDir = path.resolve(value);
      index += 1;
      continue;
    }
    process.stderr.write(`Unknown argument: ${argument}\n${usage()}\n`);
    return 1;
  }

  for (const agent of resolveExplicitInstallAgents(homeDir)) process.stdout.write(`${agent}\n`);
  return 0;
}

process.exit(main(process.argv.slice(2)));
