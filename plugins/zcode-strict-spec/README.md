# zcode-strict-spec

[中文](README.zh.md)

Read-only ZCode MCP Apps document viewer plugin for `strict-spec-driven` workspaces (`.strict-spec-driven/`).

## Features

- **10-Family Collapsible Document Tree**: Displays present artifact families in canonical order — `config`, `architecture`, `roadmap`, `changes`, `scenes`, `specs`, `tech`, `lessons`, `sops`, and `design-system` — omitting absent families, labeling non-archived files from declared fields, showing milestone/planned-change status badges and active change task-completion counts, keeping archive groups collapsed and unread until expanded, and supporting pointer + keyboard navigation.
- **Dedicated Views for All 24 Known Artifact Types**:
  - Changes & deltas: `change_proposal`, `change_design`, `task_list`, `question_list`, `change_evidence`, `delta_spec`, `delta_scene`, `delta_tech` (active and archived).
  - Roadmap: `roadmap_index` (sorted by declared milestone `order`), `roadmap_milestone` (with clickable owned planned changes, including on-demand resolution for archived milestones), and `planned_change` (with clickable `depends_on` navigation and unresolved markers).
  - Specs & scenes: `main_spec` (emphasized `MUST`/`SHOULD`/`MAY` keywords, scenarios, stable requirement anchors), `spec_index`, `scene` (actors, preconditions, ordered main flow, exception flows, clickable coverage links to anchored spec requirements, waived reasons, uncovered flags, unresolved markers), and `scenes_index`.
  - Project context: `workflow_config`, `architecture`, `main_tech`, `tech_index`, `lesson`, `lessons_index`, `sop`, `sop_category`, `sops_index`, and `design_system`.
- **Generic Fallback, Additional Fields, and Source Toggle**: Unknown artifact types render generically; extra top-level fields on dedicated views append under Additional Fields; every parsed document toggles between Structured view and syntax-highlighted raw Source view.
- **Safety & Diagnostics**: Strictly read-only (never follows symlinks, confines paths inside `.strict-spec-driven/`), shows declared values only (plus task completion counts), located 1-based line/column parse errors with raw text, explicit empty state, truncation markers, refresh, workspace root switcher (`userConfig.workspaceRoot`), and ZCode dark/light theme + `zh`/`en` localization.
- **Lightweight Read-Only Agent Integration**: Exposes `open_viewer`, `show_in_viewer`, and `get_view` alongside `workspace_status`, `workspace_tree`, and `read_document`, paired with one companion skill (`strict-spec-viewer`). Does not bundle the repository workflow skills or CLI binary.

## Local Development Marketplace Installation (ZCode)

1. Open **Plugin Marketplace → Add → Add Plugin Marketplace** in ZCode.
2. Paste the repository's `plugins` directory (containing `marketplace.json`) and click **Add**.
3. Under **Personal**, locate the dev marketplace and install **Strict Docs (zcode-strict-spec)**.
4. In any project containing `.strict-spec-driven/`, click the persistent **Strict Docs** button in the left primary navigation bar (or ask the agent to open the panel) to open the **Strict Docs** side panel for the active project.

## Build & Smoke Check

```sh
cd plugins/zcode-strict-spec
bun install
bun run lint
bun run build
bun run smoke
```
