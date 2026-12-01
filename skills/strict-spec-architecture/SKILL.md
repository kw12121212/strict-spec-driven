---
name: strict-spec-architecture
description: Author or refresh the strict YAML architecture artifact from repository evidence, then render the generated ARCHITECTURE.md through the strict architecture CLI.
metadata:
  skill_id: strict_spec_architecture
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Author or refresh `.strict-spec-driven/architecture.yaml` from repository
evidence and render `ARCHITECTURE.md` from it. The document is generated and
never hand-edited; the CLI owns rendering, comparison, and validation.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
architecture-status: strict-spec-cli architecture-status
architecture-edit: strict-spec-cli architecture-edit [named semantic fields or removals]
architecture-generate: strict-spec-cli architecture-generate
architecture-check: strict-spec-cli architecture-generate --check
schema-show: strict-spec-cli schema-show architecture
sample-show: strict-spec-cli sample-show architecture
tech-status: strict-spec-cli tech-status
```

## CLI-Only YAML Authoring Protocol

This skill writes `architecture-state`. Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli architecture-status`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, including
generated architecture prose, unless the active user message asks otherwise.

## What Belongs in the Architecture Artifact

Only what no other strict artifact holds: components (responsibility,
boundaries, dependencies, implementation paths), data flows, and architectural
decisions with their rationale and rejected alternatives. The renderer already
projects spec ids and requirements from the specs, technical-standard rules from
`.strict-spec-driven/tech/`, and project context from `config.yaml`; copying any
of them into the artifact creates a second source of truth that drifts.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If
`.strict-spec-driven/` is missing, stop immediately and tell the user to run
`/strict-spec-init`. Do not run `init` from this skill.

1. **Read the current state** — run `architecture-status`. A component mapped
   to a deleted file is a stale mapping or a removed component; fix it, never
   delete the mapping to silence it.

2. **Gather evidence** — derive components and flows from the real source
   layout, entry-point wiring, and tests, not from an idealized picture, and run
   `tech-status` so the description agrees with the standards binding the code.
   `schema-show architecture` and `sample-show architecture` render the shape.

3. **Write through `architecture-edit`** — one named upsert or exact removal at
   a time; read `strict-spec-cli architecture-edit --help --json` for its
   arguments. Keep ids stable, since renaming one reads as a deletion plus an
   addition, and keep authoring order, which is render order. Record a decision
   only when it constrains future work.

4. **Render and confirm** — run `architecture-generate`, then
   `architecture-status` and `architecture-generate --check`. Done when status
   is clean with no mapping drift and the check passes.

`architecture-generate --check` is the on-demand drift gate; it is not wired
into `verify`, `ready`, or `archive`.

## Rules

- Never hand-edit `ARCHITECTURE.md` or any file carrying the generated banner;
  change the source artifact and re-render.
- Never edit `.strict-spec-driven/architecture.yaml` directly; use
  `architecture-edit`.
- Do not invent components, flows, or decisions the repository does not
  support; ask the user when a boundary is genuinely ambiguous.
