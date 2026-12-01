---
name: strict-spec-design-sync
description: Scan user interface code and the strict YAML design-system artifact for drift, then synchronize the live artifact and re-render the generated design document after user confirmation.
metadata:
  skill_id: strict_spec_design_sync
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Bring `.strict-spec-driven/design-system.yaml` back in line with the visual
identity the interface code implements, then re-render `DESIGN.md`.
`design-status` only catches mapped paths that no longer exist; judging that a
stylesheet value has diverged from a recorded token is this skill's job.
Authoring the artifact from scratch belongs to `strict-spec-design`.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
design-status: strict-spec-cli design-status
design-init: strict-spec-cli design-init
design-edit: strict-spec-cli design-edit [named semantic fields or removals]
design-generate: strict-spec-cli design-generate
design-check: strict-spec-cli design-generate --check
schema-show: strict-spec-cli schema-show design-system
tech-status: strict-spec-cli tech-status
```

## CLI-Only YAML Authoring Protocol

This skill writes `design-system-state`. Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli design-status`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, including
generated design prose, unless the active user message asks otherwise.

## Scope of This Skill

This skill edits the live artifact directly and has no active-change mode:
there is no delta-design artifact and archive has no design-system merge path,
so never invent one. Drift that is really observable UI behavior belongs in a
main spec — route it to `strict-spec-brainstorm` or `strict-spec-propose`.
Drift that is really a UI engineering rule belongs in a `ui`-category standard —
route it to `strict-tech-sync` or `strict-tech-edit`.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If
`.strict-spec-driven/` is missing, stop immediately and tell the user to run
`/strict-spec-init`. Do not run `init` from this skill.

1. **Read the recorded identity** — run `design-status`. When the artifact is
   absent there is nothing to synchronize: say the project either has no
   interface or needs `design-init` and `strict-spec-design` first, and stop.

2. **Choose the scan scope** — use the scope the user gave; otherwise ask
   whether to scan the whole interface or one component family, theme, or token
   group. Do not widen it.

3. **Find the drift** — read the stylesheets, theme and token files,
   component-library configuration, and consuming UI source in scope, and run
   `tech-status` for any `ui` standard; `schema-show design-system` renders the
   shape. Classify each finding as a value recorded differently, a token or
   component missing from the artifact, one recorded that the code no longer
   has, a mapped path that no longer resolves, an inconsistency the team must
   decide, or a finding that belongs elsewhere.

4. **Report and confirm** — present in chat the scope, each divergence with its
   file reference and current versus recorded value, the inconsistencies, the
   findings routed elsewhere, and the clean areas. For each proposed edit, name
   the token or component id, the operation, and the exact value. Write nothing
   until the user explicitly approves; a value the code uses inconsistently is
   the user's decision, not a majority vote.

5. **Write through `design-edit`** — one named upsert or exact removal per
   approved finding; read `strict-spec-cli design-edit --help --json` for its
   arguments. Keep ids stable and authoring order intact, reference tokens by
   dotted path, and fix mapping drift by correcting the path or removing the
   component that no longer exists.

6. **Re-render and confirm** — run `design-generate`, then `design-status` and
   `design-generate --check`. Done when status is clean and the check passes;
   report what changed and any inconsistency left unresolved.

## Rules

- Change no product code; write no report file, strict change, or new
  design-system artifact.
- Never hand-edit `DESIGN.md` or edit `.strict-spec-driven/design-system.yaml`
  directly; use `design-edit` and re-render.
- Keep component links in mappings, not in guidance prose.
