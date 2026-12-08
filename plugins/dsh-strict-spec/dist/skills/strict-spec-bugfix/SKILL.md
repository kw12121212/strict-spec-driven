---
name: strict-spec-bugfix
description: Fix a known bug through a narrow strict YAML change. Use when a concrete defect, expected behavior, and enough reproduction evidence are in hand to implement a minimal fix with regression coverage; route unclear, unreproduced, or evidence-gathering investigations to strict-spec-brainstorm first, and route open-ended product ideas to strict-spec-brainstorm or strict-spec-propose.
metadata:
  skill_id: strict_spec_bugfix
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Fix a known bug through a narrow strict change: reproduce it before touching
production code, make the smallest fix, and prove it with regression evidence
that fails before the fix and passes after it.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
tech-status: strict-spec-cli tech-status
lesson-status: strict-spec-cli lesson-status [--category <category>]
lesson-create: strict-spec-cli lesson-create --title <text> --category <category> --context <text> --observation <text> --takeaway <text> --applies-when <text> --origin <text> --evidence <text>
lesson-edit: strict-spec-cli lesson-edit <lesson-id> --origin <text> --evidence <text>
propose: strict-spec-cli propose <change-name>
generate: strict-spec-cli generate <change-name> <proposal|design|questions|tasks|delta-spec|delta-tech> --<named-args>
ready: strict-spec-cli ready <change-name>
next: strict-spec-cli next <change-name>
apply: strict-spec-cli apply <change-name>
verify: strict-spec-cli verify <change-name>
archive: strict-spec-cli archive <change-name>
```

## CLI-Only YAML Authoring Protocol

This skill writes `change-planning-state`, `change-delta-state`, `spec-state`,
`tech-state`, `lessons-state`. Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli verify <change-name>`,
`strict-spec-cli lesson-status`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Delegated Procedures

Each procedure below is owned by the skill named beside it, whose guidance is
authoritative; follow it at the step that needs it, however the running harness
loads it.

- requirement-interrogation: owned by `strict-spec-propose`
- change-intake-gate: owned by `strict-spec-propose`
- spec-artifact-routing: owned by `strict-spec-propose`
- task-list-authoring: owned by `strict-spec-propose`
- delta-artifact-authoring: owned by `strict-spec-propose`
- implementation-order: owned by `strict-spec-apply`
- review-independence: owned by `strict-spec-review`
- lesson-outcome: owned by `strict-spec-review`

Delegation moves where a procedure is stated, never whether it runs: every gate
below still binds, and a delegated procedure that cannot be followed stops the
run. What a bugfix adds stays at the step that needs it, and the one that shapes
every step is to interrogate the defect's real impact and the outcome the
requester expects, not the patch already in mind.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Confirm bugfix fit** — a known bug has observed and expected behavior, an
   affected path, and reproduction evidence or a credible failing assertion.
   Route an issue that cannot be reproduced or still needs evidence gathering
   to `strict-spec-brainstorm`, and new product behavior or a broad design
   decision to `strict-spec-brainstorm` or `strict-spec-propose`, then stop.

2. **Load context** — treat prior chat as stale until revalidated. Read the
   config, the spec index and every main spec the bug violates or touches (for
   an internal defect, confirm none is implicated), the implementation and test
   files, the standards `tech-status` shows apply, and the lessons
   `lesson-status --category <category>` ranks for the failing area by
   `applies_when` — warnings weighted by occurrence, not rules. Then run the
   delegated change-intake-gate from that evidence.

3. **Reproduce before fixing** — prove the failure with an existing failing
   test, a new minimal failing regression test, or a deterministic command;
   code inspection alone never justifies a production edit. When reproduction
   is impossible locally, record the blocker in `questions.yaml` and stop, or
   route the investigation to `strict-spec-brainstorm`.

4. **Propose or resume a narrow change** — `propose` a short kebab-case name,
   usually `fix-…`; resume a populated change without regenerating it.

5. **Plan the fix** — every artifact stays scoped to the bug.
   - The proposal states observed and expected behavior, the spec or contract
     violated, affected paths, adjacent issues out of scope, and unchanged
     behavior; the design records the minimal fix, why it belongs at that
     layer, and its risk to unchanged behavior.
   - A task list is optional; when the fix spans sessions it follows the
     delegated task-list-authoring procedure, with the failing-regression task
     anchored ahead of the production fix. Either way a technical-only fix
     still covers reproduction evidence, validation commands, `ready`/`verify`,
     and archive or archive-merge checks.
   - The seeded requirement questions go through the delegated
     requirement-interrogation procedure; `open` empties only once
     reproduction, scope, expected behavior, and regression validation are
     clear.
   - Delta specs follow the delegated spec-artifact-routing and
     delta-artifact-authoring procedures, preferring `MODIFIED` when the bug
     corrects an existing requirement; `specs/` stays empty only for a purely
     internal defect.

6. **Run the proposal checkpoint** — check every change artifact against the
   bug, its reproduction evidence, expected behavior, main specs, standards,
   unchanged behavior, task coverage, unresolved-question impact, and delta
   spec and delta tech use. Fix safe in-scope documentation gaps; never expand
   scope or silently answer a human question.

7. **Validate readiness** — `ready <change-name>` must pass; with open
   questions, explain each blocker with recommended answers and stop.

8. **Implement the minimal fix** — follow the delegated implementation-order
   procedure under a narrower bar: the failing regression exists before any
   production edit, the change is the smallest that meets the expected
   behavior, every `unchanged_behavior` item holds, and no adjacent refactor,
   rename, reformat, or fix rides along unless the target fix requires it.

9. **Run regression evidence** — run the targeted regression test, and every
   Testing task's command when a task list exists: the targeted regression
   fails before the fix and passes after it, or the blocker is
   recorded and the bug is not claimed fixed. Then run the configured complete
   project regression command from `.strict-spec-driven/config.yaml`. That
   evidence survives step 11: a write the configured regression command neither
   compiles nor reads — currently a change-local delta-tech artifact or a
   lesson — does not invalidate passing complete project regression evidence.
   Any other later write, a delta spec, planning artifact, source, or test file
   included, forces a rerun before archive.

10. **Verify and review** — `verify <change-name>`, then direct review under the
    delegated review-independence procedure, reading the changed code, tests,
    strict artifacts, main specs, and diff yourself; no `strict-spec-cli review`
    command stands in for it. Fix safe in-scope findings, then rerun `verify`
    and the complete regression command.

11. **Declare the lesson outcome (required)** — follow the delegated
    lesson-outcome procedure. Record a lesson when the gap that let this defect
    through — a missing test shape, a misleading error, an unenforced invariant
    — will let the next one through too; a plain typo is "no lesson".

12. **Archive only when clean** — `archive <change-name>` once strict
    verification, direct review, targeted regression, and complete regression
    evidence pass; summarize the bug, evidence, updated specs, archive
    destination, and follow-up outside the fix's scope.

## Rules

- Known bugs only; unclear or unreproduced issues go to `strict-spec-brainstorm`.
- Reproduce before fixing, keep the fix minimal, preserve unchanged behavior,
  and stop for a human answer when reproduction, expected behavior, or scope is
  ambiguous.
