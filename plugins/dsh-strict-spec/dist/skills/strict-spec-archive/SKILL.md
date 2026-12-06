---
name: strict-spec-archive
description: Archive a completed strict YAML change and commit it. Uses the strict archive command to merge delta specs into main specs, regenerate the spec index, reconcile roadmap status when present, and move the change into archive, then commits only that change and hands git push to the operator.
metadata:
  skill_id: strict_spec_archive
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Archive a completed strict change: settle its final technical-standard
checkpoint, then let the archive command do the rest. `archive` alone merges the
delta specs, scenes, and tech into the live artifacts, regenerates their
indexes, reconciles roadmap status, and moves the change under
`.strict-spec-driven/changes/archive/`; none of that is done by hand. The
archived change is then committed on its own, and pushing stays the operator's
call.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
modify: strict-spec-cli modify [change-name|archive-dir]
verify: strict-spec-cli verify <change-name>
generate: strict-spec-cli generate <change-name> delta-tech --<named-args>
archive: strict-spec-cli archive <change-name>
ship: strict-spec-cli ship <change-name>
scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]
lesson-status: strict-spec-cli lesson-status [--category <category>]
```

## CLI-Only YAML Authoring Protocol

This skill writes `change-planning-state`, `change-delta-state`, `spec-state`,
`tech-state`, `scene-state`. Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli verify <change-name>`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Select the change** — use the change the user named; otherwise `modify`
   without an argument lists the active ones.

2. **Run the final current-change tech sync** — before final verification and
   the raw archive command, apply `strict-spec-tech`'s active-change sync procedure
   to this change, bounded to its planning artifacts, delta specs, delta tech,
   attributable tracked and untracked files, and the applicable standards;
   surface ambiguous file ownership rather than absorbing unrelated drift.
   - When the standards and current delta tech already cover the change,
     continue immediately.
   - For each uncovered possible reusable convention, apply the recommendation
     the bounded evidence supports without pausing for operator confirmation:
     capture a reusable convention as current-change delta tech through
     `generate <change-name> delta-tech`, or record the classification that
     the pattern is not reusable, with the reason it is specific to this change.
   - Report the applied decision in the archive summary — target standard,
     operation, rule id, strength, statement, rationale, and enforcement, or
     the not-reusable reason — since it is the operator's only view of it.
   - Never defer a confirmed reusable convention until after archive, and never
     edit a live main standard.
   - After any delta-tech write, review the final delta artifact and rerun
     `verify`. Rerun the regression command only when this step changed a file
     outside the carve-out: a write the configured regression command neither
     compiles nor reads — currently a change-local delta-tech artifact or a
     lesson — does not invalidate passing complete project regression evidence.

3. **Confirm readiness** — review must have declared the lesson outcome; if it
   did not, declare it now under `strict-spec-review`'s criteria, which costs no
   rerun because a lesson is inside the carve-out. Then `verify <change-name>`
   must pass; stop on any blocker.

4. **Archive the change** — run `archive <change-name>`, the only mechanism for
   the delta merge, index regeneration, roadmap reconciliation, and change
   move. Delta scenes merge in the same transaction; `verify` already blocked
   any uncovered flow step, so nothing is re-derived (`scene-status` shows a
   merged scene's state).

5. **Commit the change** — run `ship <change-name>`; it resolves the archived
   change, reads its proposal summary, and snapshots roadmap state as structured
   output (`strict-spec-cli ship --help --json` describes it). When it exits
   non-zero, commit nothing and report it; the archive stands.
   - Build a conventional title under 72 characters naming the change from that
     output: `feat:` by default, or `fix:`, `chore:`, or `docs:` when the
     proposal summary clearly says so. Add a short body line only when the
     summary adds context the title lacks.
   - Read `git status` and stage only the implementation, test, skill, spec,
     and workflow files that belong to this change. When unrelated work in
     progress makes that attribution ambiguous, commit nothing: the archive
     stands, and the report names the files that blocked the commit.
   - Run `git commit` with the constructed message, then show the operator the
     `git push` command and run it only after explicit confirmation.

6. **Report the result** — the archive destination, main specs updated, scenes
   merged, roadmap files reconciled, the step 2 decision or that the checkpoint
   found nothing uncovered, and the commit made or the reason it was skipped.

## Rules

- Never archive with verification blockers or before the final current-change
  tech sync is resolved.
- Never put an archive-time tech-sync finding to the operator as a question;
  decide it from the bounded evidence, apply it, and report what was applied.
- Never push without explicit operator confirmation.
