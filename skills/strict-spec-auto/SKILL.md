---
name: strict-spec-auto
description: Run the strict workflow end to end. Propose, implement, review (opening with the strict verify readiness gate), archive, and commit a strict YAML change without extra confirmation unless open questions block progress; never pushes.
metadata:
  skill_id: strict_spec_auto
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Carry one strict change from request to archive unattended. This skill is the
orchestration spine: it owns the sequence, the gates between phases, and the
decisions only the whole run can make; each phase procedure belongs to the skill
listed for it under Delegated Procedures.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
tech-status: strict-spec-cli tech-status
lesson-status: strict-spec-cli lesson-status [--category <category>]
lesson-create: strict-spec-cli lesson-create --title <text> --category <category> --context <text> --observation <text> --takeaway <text> --applies-when <text> --origin <text> --evidence <text>
lesson-edit: strict-spec-cli lesson-edit <lesson-id> --origin <text> --evidence <text>
propose: strict-spec-cli propose <change-name>
generate: strict-spec-cli generate <change-name> <proposal|design|questions|tasks|delta-spec|delta-tech> --<named-args>
generate-delta-scene: strict-spec-cli generate <change-name> delta-scene --<named-args>
scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]
apply: strict-spec-cli apply <change-name>
verify: strict-spec-cli verify <change-name>
evidence-run: strict-spec-cli evidence-run <change-name>
ready: strict-spec-cli ready <change-name>
next: strict-spec-cli next <change-name>
archive: strict-spec-cli archive <change-name>
ship: strict-spec-cli ship <change-name>
```

## Delegated Procedures

Each owner's guidance is authoritative: follow it at the step that needs it,
loaded however the running harness provides. Delegation moves where a procedure
is stated, never whether it runs; a delegated procedure that cannot be followed
stops the run exactly as an inline one would.

- requirement-interrogation: owned by `strict-spec-propose`
- scene-first-routing: owned by `strict-spec-propose`
- change-intake-gate: owned by `strict-spec-propose`
- spec-artifact-routing: owned by `strict-spec-propose`
- task-list-authoring: owned by `strict-spec-propose`
- delta-artifact-authoring: owned by `strict-spec-propose`
- implementation-order: owned by `strict-spec-apply`
- gitignore-hygiene: owned by `strict-spec-apply`
- review-readiness-gate: owned by `strict-spec-review`
- review-independence: owned by `strict-spec-review`
- lesson-outcome: owned by `strict-spec-review`
- archive-tech-sync: owned by `strict-spec-archive`
- archive-execution: owned by `strict-spec-archive`
- archive-commit: owned by `strict-spec-archive`

## CLI-Only YAML Authoring Protocol

This skill writes `change-planning-state`, `change-delta-state`, `spec-state`,
`tech-state`, `scene-state`, `lessons-state`. Before its first mutation, run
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

1. **Reset context from targeted files** — treat prior chat context as stale
   until revalidated from the change artifacts, relevant main specs, applicable
   standards (`tech-status`), the implementation and test files the change
   touches, repository status, and regression configuration; reread nothing
   unrelated. Check the lessons `lesson-status --category <category>` ranks
   against the work by their `applies_when`; they are warnings, not rules.

2. **Interrogate the need** — confirm the change is scoped inside this
   repository with a concrete definition of done, or stop and suggest
   `strict-spec-brainstorm`. Then follow the delegated
   requirement-interrogation procedure: the one checkpoint where the run stops,
   answered by the requester or replayed roadmap detail and never by repository
   evidence. After it the run continues unattended through archive.

3. **Propose or resume the change** — scaffold a new change with `propose` and
   author it through the delegated scene-first-routing, change-intake-gate,
   spec-artifact-routing, and delta-artifact-authoring procedures, the scene
   before the delta spec it covers. A task list is optional: for work spanning
   sessions, follow the delegated task-list-authoring procedure with a
   dedicated lint Testing task ahead of full test tasks when the project has a
   lint command.
   Then run the proposal checkpoint: a semantic self-check of every file in the
   change against the request, main specs, and standards for decision-ready
   detail in scope, unchanged behavior, design decisions, task coverage,
   unresolved-question impact, delta spec scenarios, and delta tech use when
   applicable. Fix safe, in-scope documentation gaps through `generate`; never
   expand scope or answer a human question, and record ambiguity in
   `questions.yaml`.
   - Resume a populated change directory, such as one `strict-roadmap-recommend`
     created, as it stands: never rerun `propose` or regenerate its planning
     artifacts. A roadmap-backed change's planned-change `summary`, `details`,
     `depends_on`, and labels and its milestone's `details` are intake evidence
     carried forward rather than re-asked; question context names which of
     scope, spec delta, implementation, tests, dependencies, or standards the
     uncertainty affects.
   - Run `ready <change-name>` (or `next`). While `questions.yaml.open` is
     non-empty, explain each question's missing decision, impact, and
     recommendation with tradeoffs, and stop for an explicit human answer.

4. **Implement, test, and clean up** — follow the delegated
   implementation-order procedure, preserving every `unchanged_behavior` item;
   never break a MUST rule to finish a task, and carry a needed standard change
   as delta tech, never as a live edit. A Testing task is complete only once
   its `command` has run. Then follow the delegated gitignore-hygiene
   procedure. `next` reports deterministic state, never judgment.

5. **Review** — pass the delegated review-readiness-gate procedure first, then
   follow the delegated review-independence procedure, including its
   fresh-context reviewer recommendation. The review must produce direct
   code review evidence — every changed implementation and test file read and
   the `strict-spec-review` checklist applied — never a `strict-spec-cli review`
   command or deterministic validation in its place. Fix safe in-scope
   findings, then rerun `verify` and the complete project regression command;
   an unsafe, ambiguous, or out-of-scope fix, or an unprovable MUST-strength
   item, stops the run before archive. Close with the non-blocking
   uncaptured-convention reflection, reporting each finding with the
   recommendation you derived rather than an operator choice, for step 6 to
   apply before archive and never after; and with the delegated lesson-outcome
   procedure.

6. **Archive** — archive only with passing complete regression evidence for the
   final state. The configured complete project regression command — the
   coverage gate when a coverage contract is declared — is blocking evidence,
   never advisory. A passing Testing task run that exactly matches it counts
   without a rerun while nothing it compiles or reads has changed since; a
   lesson or a change-local delta-tech artifact is not such a change, any other
   write is. When the project sets `require_cli_evidence`, record that run
   with `evidence-run <change-name>` so `verify` checks it against the final
   tree, rather than reporting a run yourself. When it cannot run, stop with
   actionable setup or waiting guidance. Then follow the delegated archive-tech-sync procedure, which
   applies the review's recommendation without pausing and must clear first,
   the delegated archive-execution procedure, and the delegated archive-commit
   procedure, stopping before its push hand-off: never run `git push`.
   Summarize the result, including reconciled roadmap statuses, the commit made
   or the reason it was skipped, and the `git push` command for the operator.

## Rules

- The run stops only at requirement interrogation and at open questions; each
  open question carries the problem, its impact, and a recommendation in
  `questions.yaml.open[*].context`.
- A delegated procedure is followed, not summarized: read the owning skill's
  guidance at the step that needs it.
- Archive requires, in order: a passing `verify`, direct code review evidence
  with no unprovable MUST-strength item, passing complete regression evidence
  for the final state, and a cleared technical-standard checkpoint.
- Commit only through the delegated archive-commit procedure, and never push:
  the push command is reported for the operator to run.
