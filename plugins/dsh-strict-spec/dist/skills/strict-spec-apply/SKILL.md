---
name: strict-spec-apply
description: Implement a strict YAML change. Read the current change artifacts, work through its tasks in order when it carries a task list, and use the strict apply command only to mark the next pending task complete.
metadata:
  skill_id: strict_spec_apply
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Implement an active strict change task by task, so the repository matches its
planning artifacts and every task marked complete is actually done.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
tech-status: strict-spec-cli tech-status
lesson-status: strict-spec-cli lesson-status [--category <category>]
modify: strict-spec-cli modify [change-name|archive-dir]
generate: strict-spec-cli generate <change-name> tasks --<named-args>
apply: strict-spec-cli apply <change-name>
scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]
verify: strict-spec-cli verify <change-name>
evidence-run: strict-spec-cli evidence-run <change-name>
```

## CLI-Only YAML Authoring Protocol

This skill writes `change-planning-state`. Before its first mutation, run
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

2. **Load current context** — treat prior chat context as stale until it is
   revalidated. Read the change's planning artifacts, delta specs, delta
   scenes, and delta tech; the relevant main specs; and the standards governing
   the files you will touch (`tech-status`). Check the lessons
   `lesson-status --category <category>` ranks for the affected area against
   this work by their `applies_when`: they are warnings rather than rules, and
   a high occurrence count deserves weight.

3. **Gate on open questions** — while `questions.yaml.open` is non-empty, infer
   no answer: explain each question's missing decision, its impact on scope,
   implementation, tests, or spec behavior, and a recommended answer with
   tradeoffs, then stop until every entry is resolved by an explicit answer.

4. **Implement tasks in order** — take pending tasks top to bottom, reading the
   relevant code before editing it. A change without `tasks.yaml` is
   implemented from its proposal, design, and delta artifacts; `apply` exits 1
   for it, so the task bullets below apply only when a task list exists.
   - Preserve every `proposal.yaml.unchanged_behavior` item.
   - Never break a MUST rule of an applicable standard, and follow each SHOULD
     rule unless `design.yaml` justifies a deviation. When a task can only be
     finished by breaking a MUST rule, raise an open question. A standard that
     must itself change is carried as delta tech under `changes/<name>/tech/`
     (`schema-show delta-tech`), never as a live edit.
   - A Testing task is done only when its `command` has run and passed; when
     the project sets `require_cli_evidence`, run the regression through
     `evidence-run <change-name>` so the run is recorded, not self-reported.
   - Cite each MUST requirement the change ADDs or MODIFIES from the test that
     demonstrates it (token grammar: `citation-status --help`); `verify` blocks
     an uncited one and names the token.
   - Mark each task complete as soon as it is done: `apply` marks the
     next pending task complete, and the `taskId` it returns must be the task
     you just finished.
   - `apply` is positional, not addressed. Work finished out of list order is
     recorded by addressing the task by id through `generate <change-name>
     tasks` rather than by running `apply` again, and a task that must run
     before existing pending work is placed with its `--before`/`--after`
     anchors rather than appended (`strict-spec-cli generate <change-name> tasks --help --json`).
   - `apply` mutates `tasks.yaml`; read the file, never `apply`, for status.

5. **Reconcile the delta artifacts with what was built** — the delta specs and
   delta tech must describe the implementation; resolve a mismatch before
   verify, through `strict-spec-modify` when an artifact must change. For each
   delta scene, run `scene-status --scene <scene-id>`: `verify` blocks an
   uncovered flow step and its diagnostic names the command that records the
   coverage. A step needing a requirement nobody wrote is a finding to raise,
   never a waiver to invent.

6. **Gitignore hygiene** — once the implementation is complete, run `git status --short`
   and add `.gitignore` entries for generated non-source artifacts such as
   build output, dependency and cache directories, and logs; never ignore
   source, configuration, or deliberate project output.

7. **Finish** — done when `tasks.yaml` holds no pending task, or, for a change
   without a task list, when the proposal's scope is implemented and tested;
   suggest `strict-spec-review`.

## Rules

- Complete tasks in list order unless a clear dependency requires otherwise,
  and never run `apply` to inspect status.
- An open question carries the problem, its impact, and a recommendation in
  `questions.yaml.open[*].context`.
