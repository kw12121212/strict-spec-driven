---
name: strict-spec-spec-edit
description: Create or modify individual strict YAML main spec files through the CLI for lightweight spec corrections.
metadata:
  skill_id: strict_spec_spec_edit
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Make a lightweight, intent-driven edit to the live main specs under
`.strict-spec-driven/specs/` outside the change workflow. Drift found by
scanning the repository belongs to `strict-spec-sync-specs`; behavior changes
that ship with code belong in a change's delta spec.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
spec-edit: strict-spec-cli spec-edit <spec-id> [--spec-path <path>] --<named-args>
```

## CLI-Only YAML Authoring Protocol

This skill writes `spec-state`. Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli check-workflow-state`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Read the recorded specs** — read the spec index and every main spec the
   request touches.

2. **Place the content** — put it in an existing spec that covers the behavior;
   create a new spec, or a new category, only when none fits. A requirement
   states observable behavior; an implementation rule belongs in a technical
   standard through `strict-tech-edit`.

3. **Confirm the exact edit** — show the user each spec file that changes and
   the requirements and scenarios being added, modified (before and after), or
   removed. Write nothing until the user explicitly approves.

4. **Apply** — express each approved edit through `spec-edit` with stable ids
   and only the named fields that change; read
   `strict-spec-cli spec-edit --help --json` for creation, update, removal, and
   whole-spec deletion arguments. Done when each result reports the spec and the
   reconciled index and `check-workflow-state` passes.

5. **Summarize** — report the files changed and what was added, modified, or
   removed.

## Rules

- Change no product code and do not touch `.strict-spec-driven/changes/`.
- Prefer existing categories and files.
- Never edit main-spec or spec-index YAML directly; every mutation goes through
  `spec-edit`.
