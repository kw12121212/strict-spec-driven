---
name: strict-spec-design
description: Author, refresh, or synchronize the strict YAML design-system artifact from repository and design evidence, then render the generated DESIGN.md through the strict design CLI.
metadata:
  skill_id: strict_spec_design
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Author or refresh `.strict-spec-driven/design-system.yaml` from the interface's
real visual identity, bring it back in line when the interface code has drifted,
and render `DESIGN.md` from it. The document is generated and never hand-edited;
the CLI owns rendering, comparison, and validation. The artifact is optional: a
project with no user interface has none, and `init` never scaffolds one.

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
  changes, and loading, error, and empty conditions — belongs in a main spec:
  route it to `strict-spec-specs`, or to `strict-spec-brainstorm` or
  `strict-spec-propose` when it ships with code.
- **UI engineering rules** — design-system usage, styling, accessibility, and
  internationalization — belong in a `ui`-category technical standard through
  `strict-spec-tech`.

Declare only token groups and entries the project actually has; an undeclared
group is omitted from the rendered document. This skill edits the live artifact
directly and has no active-change mode: there is no delta-design artifact and
archive has no design-system merge path, so never invent one.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If
`.strict-spec-driven/` is missing, stop immediately and tell the user to run
`/strict-spec-init`. Do not run `init` from this skill.

1. **Read the current state** — run `design-status`; it exits non-zero when the
   artifact is absent, which is expected for a project with no interface.
   Fix reported mapping drift by correcting the path or removing the component
   that no longer exists; never delete a mapping to silence it.

2. **Choose the mode and scope** — the request decides:
   - **author** when the artifact is absent or the user asks to author or
     refresh it from the interface as a whole. Create a missing artifact with
     `design-init` only once the project is confirmed to have a user interface;
     it never overwrites an existing one.
   - **sync** when the user asks whether the recorded identity still matches
     the code, over the scope they gave — the whole interface, or one component
     family, theme, or token group; otherwise ask which, and do not widen it.
     `design-status` only catches mapped paths that no longer exist; judging
     that a stylesheet value has diverged from a recorded token is this mode's
     job. Sync needs an existing artifact: when it is absent, say so and switch
     to author mode only with the user's agreement.

3. **Gather evidence** — read the stylesheets, theme and token files,
   component-library configuration, and consuming UI source in scope, and run
   `tech-status` for any `ui` standard; `schema-show design-system` and
   `sample-show design-system` render the shape. In sync mode, classify each
   finding as a value recorded differently, a token or component missing from
   the artifact, one recorded that the code no longer has, a mapped path that no
   longer resolves, an inconsistency the team must decide, or a finding that
   belongs elsewhere.

4. **Confirm in sync mode** — present in chat the scope, each divergence with
   its file reference and current versus recorded value, the inconsistencies,
   the findings routed elsewhere, and the clean areas, naming for each proposed
   edit the token or component id, the operation, and the exact value. Write
   nothing until the user explicitly approves; a value the code uses
   inconsistently is the user's decision, not a majority vote. In author mode,
   ask the user whenever the identity is ambiguous.

5. **Write through `design-edit`** — one named upsert or exact removal at a
   time; read `strict-spec-cli design-edit --help --json` for its arguments.
   Keep token and component ids stable, since components reference tokens by
   dotted path such as `colors.primary`, and keep authoring order, which is
   render order.

6. **Render and confirm** — run `design-generate`, then `design-status` and
   `design-generate --check`. Done when status is clean with no mapping drift
   and the check passes; report what changed and any inconsistency left
   unresolved.

`design-generate --check` is the on-demand artifact-to-document drift gate,
schedulable as the `generated-doc-check` maintenance check.

## Rules

- Never hand-edit `DESIGN.md` or any file carrying the generated banner; change
  the source artifact and re-render.
- Never edit `.strict-spec-driven/design-system.yaml` directly; use
  `design-edit`.
- Change no product code and write no report file or strict change.
- Do not create an artifact for a project with no user interface, and do not
  invent tokens or components.
- Keep component links in mappings, not in guidance prose.
