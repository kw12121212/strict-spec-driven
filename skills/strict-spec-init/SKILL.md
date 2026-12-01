---
name: strict-spec-init
description: Initialize a .strict-spec-driven/ directory in a project. Creates strict YAML scaffold files, then guides the user to fill in project context and initial specs.
metadata:
  skill_id: strict_spec_init
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Initialize the strict workflow and leave the project with real context, a
runnable regression gate, an `AGENTS.md`, and specs for existing behavior.

## This Skill's Commands

```yaml
init: strict-spec-cli init
config-edit: strict-spec-cli config-edit --<named-args>
spec-edit: strict-spec-cli spec-edit <spec-id> [--spec-path <path>] --<named-args>
```

## CLI-Only YAML Authoring Protocol

This skill writes `workflow-config` and `spec-state`. Before its first mutation,
run `strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli check-workflow-state`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Steps

1. **Confirm the target project** — the directory must exist and be the project
   root the user means; use the current directory when it already is.

2. **Run init** — `strict-spec-cli init` bootstraps `.strict-spec-driven/`, or
   repairs missing scaffold files without overwriting existing artifacts.

3. **Configure the workflow** — from `README.md`, `AGENTS.md`, manifests, and
   similar evidence, set these through `config-edit`:
   - `context`: a few sentences on what the project does, its stack, and the
     conventions worth preserving.
   - `preferred_human_language`: the user's human language for AI interaction
     (for example English or Chinese), not a programming language. Keep an
     existing value; default to `English` when nothing stronger is known.
   - `review_evidence.project_regression.command`: the project's real complete
     regression command (build plus full test run), replacing the scaffold's
     placeholder.
   - Recommend declaring the coverage contract. A declared contract is blocking
     review evidence enforced through the regression command's exit code: the
     command must exit non-zero below the threshold, because the CLI validates
     the declaration but never measures coverage itself.

4. **Ensure AGENTS.md exists** — when the project root has no `AGENTS.md`,
   generate a concise one describing the project, its stack, and the
   conventions and commands worth preserving. Leave an existing one untouched.

5. **Capture existing behavior** — when the project already has stable
   behavior, record it as main specs through `spec-edit`, describing current
   observable behavior rather than plans. `spec-edit` reconciles the spec index;
   never write it. Done when `strict-spec-cli check-workflow-state` passes.

6. **Hand off** — summarize what was created and suggest `strict-roadmap-plan`
   or `strict-spec-propose` next.

## Rules

- Create no change during initialization.
- Never overwrite existing `.strict-spec-driven/` artifacts, and never overwrite
  an existing `AGENTS.md`.
- Mutate `config.yaml` only through `config-edit`; never edit it directly.
