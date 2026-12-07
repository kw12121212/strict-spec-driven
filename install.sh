#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UNINSTALL=false
SKILL_REMOVAL_FAILED=false

usage() {
  cat >&2 <<'EOF'
Usage: bash install.sh [--uninstall]

Registers or removes the strict skill package from this repository.
  --uninstall      Remove the strict skill registration instead of installing it.

Installing also removes the skills this repository has retired, listed in
retired-skills.json, so upgrading over an older checkout does not leave a
deleted slash command installed. Both paths name the skills they remove;
the skills CLI opens an interactive menu when given none.

The install path bootstraps its own dependencies, so bun is the only runtime
that must already be present (and it is auto-installed if missing):
  * bun is installed from https://bun.sh/install when not on PATH.
  * project dependencies are installed with `bun install` when node_modules
    is absent.
  * the global `skills` CLI is run through bunx, falling back to npm exec / npx
    on uninstall (when bun may already have been removed).

Environment:
  STRICT_SPEC_BIN_DIR  Override the user bin directory for the native CLI.
  BUN_INSTALL          Override the bun install prefix (default ~/.bun).
EOF
}

while (($#)); do
  case "$1" in
    --uninstall)
      UNINSTALL=true
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      printf 'Unknown argument: %s\n' "$1" >&2
      usage
      exit 1
      ;;
  esac
done

DEFAULT_BIN_DIR="${XDG_BIN_HOME:-${HOME:-}/.local/bin}"
BIN_DIR="${STRICT_SPEC_BIN_DIR:-$DEFAULT_BIN_DIR}"

# The global `skills` package. In the pinned release the Antigravity agents
# install globally into Antigravity's own directory (~/.gemini/config/skills);
# the 1.5 line this pin replaced sent them to ~/.agents/skills, which Antigravity
# does not read as its global skill set. Agents without a global skills
# directory, such as PromptScript, are reported as skipped and do not fail the
# install.
SKILLS_PKG="skills@1.10.1"

# Pick a runtime that can execute the pinned skills package. bunx is preferred
# and, unlike npx, runs the package's bin directly instead of a colliding
# `npm run skills` script. npm exec / npx are kept as uninstall fallbacks so
# `skills remove -g` still works after bun has been removed.
#
# The trailing `--` is needed for npm exec / npx to separate their own flags
# from the package's args, but bun passes `--` through to the skills CLI, which
# then rejects it as an unknown command ("Unknown command: --"), so the bunx
# invocation must omit it.
resolve_skills_cmd() {
  if command -v bun >/dev/null 2>&1; then
    printf 'bunx %s\n' "$SKILLS_PKG"
  elif command -v npm >/dev/null 2>&1; then
    printf 'npm exec %s --\n' "$SKILLS_PKG"
  elif command -v npx >/dev/null 2>&1; then
    printf 'npx %s --\n' "$SKILLS_PKG"
  else
    return 1
  fi
}

# Install bun from the official installer when it is not already on PATH.
ensure_bun() {
  if command -v bun >/dev/null 2>&1; then
    return 0
  fi

  printf 'bun not found; installing bun from https://bun.sh/install\n' >&2
  if ! { command -v curl >/dev/null 2>&1 && curl -fsSL https://bun.sh/install | bash; }; then
    if ! { command -v wget >/dev/null 2>&1 && wget -qO- https://bun.sh/install | bash; }; then
      printf 'curl or wget is required to install bun\n' >&2
      return 1
    fi
  fi

  # The installer updates shell rc files but not this process; expose bun now so
  # the build and bunx resolve it without restarting the shell.
  local bun_install="${BUN_INSTALL:-${HOME:-}/.bun}"
  export BUN_INSTALL="$bun_install"
  export PATH="$bun_install/bin:$PATH"

  if ! command -v bun >/dev/null 2>&1; then
    printf 'bun was installed but is not on PATH; add %s/bin to PATH and rerun.\n' "$bun_install" >&2
    return 1
  fi
}

# node_modules is gitignored while bun.lock is tracked, so a fresh checkout must
# install project dependencies before building the native CLI. A non-empty
# node_modules can still be incomplete (a partially-resolved install, or deps
# added since the last install), so run `bun install` unconditionally: it is
# idempotent and fast against the tracked lockfile and guarantees the build
# sees every dependency.
ensure_project_deps() {
  printf 'Installing project dependencies (bun install)\n'
  ( cd "$SCRIPT_DIR" && bun install )
}

# Build and install the native strict-spec-cli executable into the user bin
# directory. Used as the fallback when npm is unavailable or the npm-global
# install fails on permissions.
install_native() {
  echo "Building strict-spec-cli native executable"
  ( cd "$SCRIPT_DIR" && bun scripts/build-native-cli.ts --install --bin-dir "$BIN_DIR" )
}

# The skill names this repository ships (`packaged`), the ones it used to ship (`retired`), and
# both together (`removable`). One implementation answers for both installers, so bash and
# PowerShell cannot drift apart, and the retired names cannot be guessed from a name prefix:
# strict-ticket, strict-ticket-archive, and strict-ticket-dispatch carry none of the packaged
# family prefixes.
skill_names() {
  ( cd "$SCRIPT_DIR" && bun scripts/skill-package-names.ts "$1" )
}

if $UNINSTALL; then
  if ! SKILLS_CMD="$(resolve_skills_cmd)"; then
    printf 'No runtime available to run the skills CLI (need bun, npm, or npx).\n' >&2
    exit 1
  fi
  echo "Uninstalling strict skills from: $SCRIPT_DIR"
  # Removal is always given explicit names. `skills remove -g` with none opens an interactive
  # selection menu, and a non-interactive session answers nothing and exits 0, so the uninstall
  # reports success having removed not one skill. Retired names are included so an uninstall also
  # clears skills that an older version of this repository installed.
  if command -v bun >/dev/null 2>&1 && REMOVABLE_SKILLS="$(skill_names removable)" && [ -n "$REMOVABLE_SKILLS" ]; then
    # shellcheck disable=SC2086 # the name list is intentionally split into separate arguments
    $SKILLS_CMD remove -g -y $REMOVABLE_SKILLS
  else
    SKILL_REMOVAL_FAILED=true
    printf 'Could not resolve the strict skill names, so no skill was removed.\n' >&2
    printf 'Install bun and rerun this script; skill removal needs the name list it prints.\n' >&2
  fi
  # npm/Node is the preferred install channel; remove the npm-global CLI when
  # npm is available. The native executable is always cleaned up because a
  # prior fallback install may have left it.
  if command -v npm >/dev/null 2>&1; then
    echo "Uninstalling strict-spec-cli via npm"
    npm uninstall -g strict-spec-driven
  fi
  rm -f "$BIN_DIR/strict-spec-cli"
  if $SKILL_REMOVAL_FAILED; then
    exit 1
  fi
else
  ensure_bun
  ensure_project_deps
  echo "Building strict-spec-cli bundle"
  ( cd "$SCRIPT_DIR" && bun run build )
  # npm/Node is the preferred install channel on Unix: `npm install -g .` puts
  # the CLI shim into npm's global bin directory, which is already on PATH, so
  # the command is usable immediately with no PATH edits and no ~95MB native
  # executable. Fall back to the bun native executable when npm is unavailable
  # or the npm-global install fails on permissions (a system-managed global
  # prefix that would need sudo).
  if command -v npm >/dev/null 2>&1; then
    echo "Installing strict-spec-cli via npm (global)"
    if ( cd "$SCRIPT_DIR" && npm install -g . ); then
      # npm-global install supersedes any native executable from a prior fallback install.
      if [ -f "$BIN_DIR/strict-spec-cli" ]; then
        rm -f "$BIN_DIR/strict-spec-cli"
        echo "Removed stale native executable at: $BIN_DIR/strict-spec-cli"
      fi
      echo "strict-spec-cli installed via npm; available immediately on PATH (npm global bin)."
    else
      echo "npm global install failed (possible permission error); falling back to native executable"
      install_native
    fi
  else
    echo "npm not found; installing native executable"
    install_native
  fi
  echo "Installing strict skills from: $SCRIPT_DIR"
  SKILLS_CMD="$(resolve_skills_cmd)" # bun is guaranteed present here -> bunx
  $SKILLS_CMD add "$SCRIPT_DIR" -g -y
  # The pass above targets whatever the skills CLI detects, and run from inside one agent's
  # session it targets that agent and ~/.agents/skills only. Antigravity reads its global skills
  # from ~/.gemini/config/skills instead, so when it is installed it gets its own named pass and
  # the result no longer depends on where this script was launched from.
  if ! EXPLICIT_AGENTS="$( cd "$SCRIPT_DIR" && bun scripts/skill-install-agents.ts )"; then
    printf 'Could not resolve the agents that need an explicit skills pass.\n' >&2
    exit 1
  fi
  for agent in $EXPLICIT_AGENTS; do
    echo "Installing strict skills for agent: $agent"
    $SKILLS_CMD add "$SCRIPT_DIR" -g -y --agent "$agent"
  done
  # Adding never removes. Without this an upgrade over an older checkout leaves every skill this
  # repository has since retired installed on the machine, still offering a slash command that no
  # longer resolves. Names already absent are reported as not found and cost nothing, so the whole
  # list is passed rather than first working out which ones are installed.
  RETIRED_SKILLS="$(skill_names retired)"
  if [ -n "$RETIRED_SKILLS" ]; then
    echo "Removing retired strict skills:"
    # shellcheck disable=SC2086 # the name list is intentionally split into separate arguments
    printf '  %s\n' $RETIRED_SKILLS
    # shellcheck disable=SC2086 # the name list is intentionally split into separate arguments
    $SKILLS_CMD remove -g -y $RETIRED_SKILLS
  fi
fi
