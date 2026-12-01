---
name: strict-spec-sync-specs
description: Scan repository behavior and strict YAML specs for drift, then synchronize strict specs through the CLI after user confirmation.
metadata:
  skill_id: strict_spec_sync_specs
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Bring the live main specs under `.strict-spec-driven/specs/` back in line with
observable behavior the repository already implements. This skill owns
repository-drift synchronization; intent edits belong to
`strict-spec-spec-edit`.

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

1. **Choose the scan scope** — use the scope the user gave; otherwise ask
   whether to scan the whole repository or a named directory, module, or
   feature area.

2. **Read the recorded specs first** — read the spec index and every main spec
   relevant to the scope. When the project records scenes, run `scene-status`
   for the scope: a covered step names the requirement that should describe it,
   which turns a drift question into a located comparison, and a waived step is
   a recorded decision, not a coverage gap.

3. **Find the drift** — compare the code, tests, and nearby docs in scope
   against the specs. Classify each finding as behavior missing from the specs,
   a requirement that is outdated or incomplete (including a scene step whose
   covering requirement no longer matches the code), or an ambiguity that needs
   a human decision. Only observable behavior counts; internal implementation
   detail is not a requirement.

4. **Report and confirm** — present in chat the scope analyzed, each finding
   with file references, the ambiguities, and the clean areas, plus every spec
   file to be added, modified, or removed. Write nothing until the user
   explicitly approves.

5. **Synchronize** — apply each approved finding through `spec-edit` with the
   stable spec id and only the named fields that change; read
   `strict-spec-cli spec-edit --help --json` for creation, update, and removal
   arguments. Done when every mutation reports the reconciled spec index and
   `check-workflow-state` passes.

6. **Report** — summarize the files changed, the drift fixed in each, and any
   finding left unresolved and why.

## Rules

- Change no product code, create no strict change, and write no report file.
- Never edit main-spec or spec-index YAML directly; every mutation goes through
  `spec-edit`.
