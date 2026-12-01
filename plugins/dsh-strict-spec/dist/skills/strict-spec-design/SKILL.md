---
name: strict-spec-design
description: Author or refresh the strict YAML design-system artifact from repository and design evidence, then render the generated DESIGN.md through the strict design CLI.
metadata:
  skill_id: strict_spec_design
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Author or refresh `.strict-spec-driven/design-system.yaml` from the interface's
real visual identity and render `DESIGN.md` from it. The document is generated
and never hand-edited; the CLI owns rendering, comparison, and validation. The
artifact is optional: a project with no user interface has none, and `init`
never scaffolds one.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
design-status: strict-spec-cli design-status
design-init: strict-spec-cli design-init
design-edit: strict-spec-cli design-edit [named semantic fields or removals]
design-generate: strict-spec-cli design-generate
design-check: strict-spec-cli design-generate --check
schema-show: strict-spec-cli schema-show design-system
sample-show: strict-spec-cli sample-show design-system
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

## What Belongs in the Design-System Artifact

User interface work splits three ways, and this artifact owns only the first:

- **Visual identity** — design tokens, the components that consume them, and the
  guidance explaining the identity. Pixel fidelity stays in visual-regression
  snapshots the components reference by path, never inlined.
- **Observable UI behavior** — what is shown, what is interactive, state
  changes, and loading, error, and empty conditions — belongs in a main spec.
- **UI engineering rules** — design-system usage, styling, accessibility, and
  internationalization — belong in a `ui`-category technical standard.

Declare only token groups and entries the project actually has; an undeclared
group is omitted from the rendered document.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If
`.strict-spec-driven/` is missing, stop immediately and tell the user to run
`/strict-spec-init`. Do not run `init` from this skill.

1. **Read the current state** — run `design-status`; it exits non-zero when the
   artifact is absent, which is expected for a project with no interface.
   Fix reported mapping drift; never delete a mapping to silence it.

2. **Create the artifact when absent** — only once the project is confirmed to
   have a user interface, run `design-init` for a valid skeleton; it never
   overwrites an existing artifact.

3. **Gather evidence** — derive tokens and components from the stylesheets,
   theme files, component-library configuration, and UI source the interface
   actually uses, and run `tech-status` to read any `ui` standard.
   `schema-show design-system` and `sample-show design-system` render the shape.

4. **Write through `design-edit`** — one named upsert or exact removal at a
   time; read `strict-spec-cli design-edit --help --json` for its arguments.
   Keep token and component ids stable, since components reference tokens by
   dotted path such as `colors.primary`, and keep authoring order, which is
   render order.

5. **Render and confirm** — run `design-generate`, then `design-status` and
   `design-generate --check`. Done when status is clean with no mapping drift
   and the check passes.

`design-generate --check` is the on-demand artifact-to-document drift gate
(schedulable as the `generated-doc-check` maintenance check); drift between the
artifact and the interface code is `strict-spec-design-sync`'s job.

## Rules

- Never hand-edit `DESIGN.md` or any file carrying the generated banner; change
  the source artifact and re-render.
- Never edit `.strict-spec-driven/design-system.yaml` directly; use
  `design-edit`.
- Do not create an artifact for a project with no user interface, and do not
  invent tokens or components; ask the user when the identity is ambiguous.
