# Quick Start: strict-spec-driven

English | [中文](QUICKSTART.zh.md)

This guide walks you through installing the strict workflow skills and running your first change lifecycle from scratch.

## Prerequisites

- [Bun](https://bun.sh) — runtime, package manager, and test runner
- Node.js with `npx` — required by the Agent Skills installer

Verify both are available:

```sh
bun --version
node --version
```

## Install the Strict Skills

Clone this repository, then register the strict skill packages so Claude Code can invoke them:

**Global install** (available in all projects):
```sh
bash install.sh
```

The command uses `npx skills add <repo-dir>` to register the skill packages in place. The source repository must remain at the registered path — the install does not copy files.

**Uninstall:**
```sh
bash install.sh --uninstall
```

### Verify the Install

After installing, the strict skills should be available in Claude Code. You can also verify skill packaging directly:

```sh
bun run build
bun run validate-skills
```

`validate-skills` reports any packaging issues (missing metadata, stale command references, broken symlinks).

## Configure the MCP Server

After building this repository, MCP-compatible clients can use the local stdio server. Configure the client with an explicit project root:

```json
{
  "mcpServers": {
    "strict-spec-driven": {
      "command": "node",
      "args": [
        "/path/to/strict-spec-driven/dist/scripts/strict-spec-driven-mcp.js",
        "--project",
        "/path/to/your/project"
      ]
    }
  }
}
```

Build output must exist before launching the server:

```sh
bun run build
```

Example user requests for an MCP client:
- "Check whether this project has strict workflow state." Expected tool: `check_workflow_state`.
- "Read the proposal for change `my-change`." Expected resource: `strict://changes/my-change/proposal`.
- "Guide me through reviewing `my-change`." Expected prompt: `strict_review_change` with `{ "change": "my-change" }`.
- "Archive `my-change`." Expected tool: `archive_change` with `{ "change": "my-change", "confirm": true }`; it is release-class and mutates workflow state.
- "Cancel `my-change`." Expected tool: `cancel_change` with `{ "change": "my-change", "confirm": true }`; it is destructive and permanently deletes the active change.

The MCP server does not replace the CLI or skills. Read-only tools report diagnostics without changing files. Mutating tools such as `propose_change`, `mark_next_task_complete`, `roadmap_sync`, `archive_change`, and `cancel_change` require an explicit `confirm: true`; without it the server refuses the call and does not run the underlying strict command. Hosts should surface these as write, release, or destructive actions before execution.

## Set Up a New Project

Navigate to the project directory where you want to use the strict workflow, then initialize the `.strict-spec-driven/` scaffold:

**Via Claude Code slash command:**
```
/strict-spec-init
```

**Or via CLI directly:**
```sh
node /path/to/strict-spec-driven/dist/strict-spec-cli.js init
```

This creates:
- `.strict-spec-driven/config.yaml` — project context and rules
- `.strict-spec-driven/specs/INDEX.yaml` — spec index
- `.strict-spec-driven/roadmap/INDEX.yaml` — roadmap index
- `.strict-spec-driven/changes/` — active and archived changes directory

If a `.spec-driven/` bootstrap directory already exists, `init` emits a warning and continues. Run `strict-spec-cli migrate` to convert bootstrap artifacts to strict YAML.

## Your First Change Lifecycle

### 1. Propose a change

Choose a kebab-case name for the change, then scaffold its planning artifacts:

**Via Claude Code:**
```
/strict-spec-propose my-first-change
```

**Via CLI:**
```sh
node dist/strict-spec-cli.js propose my-first-change
```

This creates the change container `.strict-spec-driven/changes/my-first-change/` without writing any planning artifact. Artifact creation is lazy: each planning file is written by the first `generate` call that authors it, from named semantic arguments — no placeholder file is ever created, and a rejected first write leaves nothing behind. Author each artifact through the CLI:

```sh
node dist/strict-spec-cli.js generate my-first-change proposal --what "..." --why "..."
node dist/strict-spec-cli.js generate my-first-change design --approach "..."
# Optional: a task list only for work that spans sessions
node dist/strict-spec-cli.js generate my-first-change tasks --implementation --task first-task --text "..."
node dist/strict-spec-cli.js generate my-first-change questions --resolve requirement-problem --answer "..." --answered-by human
node dist/strict-spec-cli.js generate my-first-change delta-scene --target-scene my-scene --title "..." --area workflow --actor "..." --role "..." --precondition "..." --operation ADDED --step first-step --action "..." --covered-by <spec-id>:<requirement-id>
```

Before drafting a single requirement, the proposal skills ask who acts, what must already be true, what happens step by ordered step, and what happens when the main flow fails. When the change touches user-observable behavior, that answer is written down as a delta scene *before* the delta spec, and each requirement is then derived from a flow step it covers. A purely technical change has no actor flow to describe and records why no scene applies instead.

The artifacts this authors:
- `proposal.yaml` — what and why
- `design.yaml` — approach and key decisions
- `tasks.yaml` — optional implementation and testing tasks, written only for work that spans sessions
- `questions.yaml` — seeded requirement questions plus open questions, surfaced and resolved by `/strict-spec-auto` or `/strict-spec-apply` before implementation
- `scenes/` — delta scene files, when the change touches user-observable behavior; authored before `specs/`, so each requirement is derived from a flow step
- `specs/` — delta spec files, only when the change has observable spec impact

CLI code owns YAML shape and filesystem mutation for these artifacts: AI workflows describe every change through `generate`'s named arguments and never write the YAML text themselves. Before authoring an unfamiliar artifact, run `strict-spec-cli yaml-authoring-protocol` for the full CLI-only authoring protocol, `<command> --help --json` for the owning command's contract, and `schema-show` / `sample-show` for the artifact's schema and a minimal valid example. An artifact's declared `schema_file` resolves beneath the shared schema cache root `~/.strict-spec-schemas/` (or `STRICT_SPEC_SCHEMA_CACHE_DIR`), and schema `example_ref` paths resolve beneath the cached examples tree — installed skills never assume a source-repository `templates` directory.

### 2. Implement the change

Implement what the proposal and design describe, working through each pending
task in `tasks.yaml` when the change carries one. `/strict-spec-auto` is the
default next step for running the full lifecycle, and `/strict-spec-apply`
guides you through the implementation when you want manual control:

```
/strict-spec-auto
```

Or:

```
/strict-spec-apply my-first-change
```

With a task list, each invocation reads the next pending task, implements it, marks it complete, and verifies unchanged behaviors are intact.

You can also check the change's next step from the CLI (`apply` marks a task complete, so it is never used to inspect status):
```sh
node dist/strict-spec-cli.js next my-first-change
```

### 3. Review the change

Once the implementation is complete, run the review:

```
/strict-spec-review my-first-change
```

The review opens with a readiness gate that runs `strict-spec-cli verify` and fixes safe structural issues until it passes. Verification checks:
- Every task in a present `tasks.yaml` has `status: complete` (the task list itself is optional)
- No open questions remain in `questions.yaml`
- All planning artifacts pass strict YAML schema validation
- Delta specs in `specs/` pass delta-spec schema validation
- Every flow step of a scene the change touches names a covering requirement or an explicit no-coverage reason; the diagnostic names the runnable command that records it
- No two active changes target the same requirement ID with conflicting modifications

An unfinished task or open question stops the review and sends you back to `/strict-spec-apply` or to answering the question. Once verification passes, the review reconstructs the requirement from the planning artifacts before reading any changed file, records a verdict for every acceptance item, and requires the configured complete regression command to pass.

### 4. Archive the change

After the review is clean, archive the change to merge its delta specs into the main strict specs:

```
/strict-spec-archive my-first-change
```

Archiving:
- Merges delta specs into `.strict-spec-driven/specs/` main spec files
- Merges delta scenes into `.strict-spec-driven/scenes/` and regenerates the scene index
- Moves the change directory to `.strict-spec-driven/changes/archive/YYYY-MM-DD-my-first-change/`
- Regenerates the strict spec index
- Commits only the archived change's files with a message built from its summary, then hands off `git push` to you for explicit confirmation; when unrelated work in progress makes the commit ambiguous, the archive stands and the commit is skipped with a report

## Automated End-to-End Lifecycle

For changes where the scope is already clear, `/strict-spec-auto` runs the full lifecycle — propose, apply, review (opening with verification), archive and commit — automatically, leaving `git push` to you:

```
/strict-spec-auto
```

The skill pauses only when open questions require user input or when an unrecoverable error is encountered.

## Migrating from Bootstrap State

If your project uses the legacy `.spec-driven/` Markdown workflow, migrate it to strict YAML:

```sh
strict-spec-cli migrate
```

The migration converts supported legacy specs, changes, and roadmap artifacts to `.strict-spec-driven/` YAML format. Unsupported or ambiguous shapes are reported as manual follow-up items. The source `.spec-driven/` directory is not modified.

Every artifact the migration produces is CLI-owned from that point on: later creations, updates, named-entry removals, and deletions go through each artifact's owning strict CLI command, exactly as for a freshly initialized project. Legacy scaffolds that once shipped placeholder planning files are replaced by lazy authoring — a migrated or new change gains each planning artifact only when a `generate` call first writes it.
