---
name: strict-spec-specs
description: Edit or synchronize the live strict YAML main specs through the CLI — record an intended requirement change, or scan repository behavior for drift — after user confirmation.
metadata:
  skill_id: strict_spec_specs
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Keep the live main specs under `.strict-spec-driven/specs/` in line with the
behavior the project intends and the behavior the repository implements,
outside the change workflow. Behavior changes that ship with code belong in a
change's delta spec, not here.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
spec-edit: strict-spec-cli spec-edit <spec-id> [--spec-path <path>] --<named-args>
scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]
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

1. **Choose the mode and scope** — the request decides:
   - **edit** when the user states the content to record — a requirement or
     scenario to add, correct, or remove;
   - **sync** when the user asks to find where the specs and the repository
     disagree, over the scope they gave; otherwise ask whether to scan the
     whole repository or a named directory, module, or feature area.

   Ask only when the request fits neither.

2. **Read the recorded specs** — read the spec index and every main spec the
   request or scope touches. In sync mode, when the project records scenes, run
   `scene-status` for the scope: a covered step names the requirement that
   should describe it, which turns a drift question into a located comparison,
   and a waived step is a recorded decision, not a coverage gap.

3. **Decide what changes** —
   - In edit mode, place the content in an existing spec that covers the
     behavior; create a new spec, or a new category, only when none fits.
   - In sync mode, compare the code, tests, and nearby docs in scope against the
     specs, and classify each finding as behavior missing from the specs, a
     requirement that is outdated or incomplete (including a scene step whose
     covering requirement no longer matches the code), or an ambiguity that
     needs a human decision.

   Either way a requirement states observable behavior; internal implementation
   detail is not a requirement, and an implementation rule belongs in a
   technical standard through `strict-spec-tech`.

4. **Confirm the exact edit** — show the user each spec file that changes and
   the requirements and scenarios being added, modified (before and after), or
   removed. In sync mode also present the scope analyzed, each finding with
   file references, the ambiguities, and the clean areas. Write nothing until
   the user explicitly approves.

5. **Apply** — express each approved edit through `spec-edit` with stable ids
   and only the named fields that change; read
   `strict-spec-cli spec-edit --help --json` for creation, update, removal, and
   whole-spec deletion arguments. Done when each result reports the spec and the
   reconciled index and `check-workflow-state` passes.

6. **Report** — summarize the files changed, what was added, modified, or
   removed in each, and any finding left unresolved and why.

## Rules

- Change no product code, create no strict change, write no report file, and do
  not touch `.strict-spec-driven/changes/`.
- Prefer existing categories and files.
- Never edit main-spec or spec-index YAML directly; every mutation goes through
  `spec-edit`.
