---
name: strict-spec-maintenance
description: Run configured maintenance checks against the strict workflow repository state, seed a maintenance change from findings, and guide through task completion and archive.
metadata:
  skill_id: strict_spec_maintenance
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Turn the configured maintenance checks' findings into an auditable maintenance
change that is worked, verified, and archived.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
run-maintenance: strict-spec-cli maintenance
seed-maintenance-change: strict-spec-cli maintenance --seed
list-changes: strict-spec-cli list
verify-change: strict-spec-cli verify <change-name>
archive-change: strict-spec-cli archive <change-name>
retire-lesson: strict-spec-cli lesson-obsolete <lesson-id> --reason <text>
```

The checks that run come from `maintenance.checks` in
`.strict-spec-driven/config.yaml`; `strict-spec-cli maintenance --help --json`
lists the supported check types, which of them apply a correction, and the
output keys.

## CLI-Only YAML Authoring Protocol

This skill writes `change-planning-state`, `change-delta-state`,
`lessons-state`. Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli verify <change-name>`,
`strict-spec-cli lesson-status`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Report the findings** — run `strict-spec-cli maintenance`, which reports
   without creating a change. With zero findings, report the clean state and
   stop.

2. **Seed the change** — run `strict-spec-cli maintenance --seed`. When it
   still generates no change, report its `seedingSkippedReason` (for example
   the active-change limit) and stop.

3. **Work the seeded change** — author its `design.yaml` through `generate`,
   then complete its tasks through `strict-spec-apply`. Each finding needs a
   judgment, not a mechanical fix:
   - `roadmap-sync-check` already applied its sync; confirm the result is
     correct.
   - `generated-doc-check` applied nothing; run the re-render command the
     finding names, and when the stale source artifact is itself wrong, fix it
     through `strict-spec-architecture` or `strict-spec-design` first.
   - `lesson-staleness-check` only nominates. Retire a lesson whose experience
     has truly expired with `lesson-obsolete`, or correct its `applies_when`; a
     rarely triggered lesson is not stale, and a wrongly retired one loses the
     failure context its promoted rule omits.

4. **Verify and archive** — once every task is complete, run `verify` until it
   passes, then `archive`.

## Rules

- Only `--seed` creates a change; resolve every finding inside it so the
  archive records what was done.
- Never retire a lesson merely because a check nominated it.
