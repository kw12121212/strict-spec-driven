---
name: strict-spec-review
description: Review a completed strict YAML change before archive. Opens with the strict verify readiness gate, then reviews code quality through direct repository evidence, changed-file reading, and complete regression evidence.
metadata:
  skill_id: strict_spec_review
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Review a completed strict change from repository evidence, as someone who did
not write it, and decide whether it is ready to archive.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
tech-status: strict-spec-cli tech-status
modify: strict-spec-cli modify [change-name|archive-dir]
scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]
verify: strict-spec-cli verify <change-name>
evidence-run: strict-spec-cli evidence-run <change-name>
lesson-status: strict-spec-cli lesson-status [--category <category>]
lesson-create: strict-spec-cli lesson-create --title <text> --category <category> --context <text> --observation <text> --takeaway <text> --applies-when <text> --origin <text> --evidence <text>
lesson-edit: strict-spec-cli lesson-edit <lesson-id> --origin <text> --evidence <text>
```

## CLI-Only YAML Authoring Protocol

This skill writes `lessons-state`. Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli lesson-status`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Review Independence

A review written from the author's seat explains the code instead of testing
it, so the review runs in two stances with a written artifact between them.

**Stance one — reconstruct the requirement.** Before any implementation file,
diff, or test file is read, write down from `proposal.yaml`, `design.yaml`,
`questions.yaml`, and the delta specs alone: the problem and the observable
outcome that proves it solved, the non-goals and `unchanged_behavior` items,
and numbered acceptance items, each checkable from outside the system. Never
derive the requirement from the implementation: a requirement read off the
diff is satisfied by whatever the diff does. Without a delta spec, build the
items from the proposal's `summary.what`, `scope.in`, and `unchanged_behavior`
and the design decisions, so the list is never empty.

**Stance two — verify from outside.** Read the changed files as an outside
reviewer who did not write them; a justification that exists only in your
memory of writing the code is not evidence.

**Verdicts.** Give every item exactly one of `satisfied`, `not satisfied`, or
`unprovable from evidence`, with an implementation reference and a test
reference — file and line, or what is missing. A blanket claim that the
implementation matches the proposal replaces no per-item verdict, and an item
no test covers is not `satisfied`. `unprovable from evidence` on a
MUST-strength requirement is a MUST FIX finding that blocks the archive
recommendation until a test or an explicit human decision resolves it; on any
other item it is a non-blocking SHOULD FIX.

**Fresh-context reviewer.** When the running harness provides one, once step
2 passes, hand steps 3 to 6 to a sub-agent started with a fresh context and
briefed with the change name and this skill, never with how the change was
implemented. It edits no file and returns the verdict table, its findings, and
any convention candidate; the implementing agent resumes at step 7. This is a
recommendation, not a requirement: otherwise review in the current context
under the same stances.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Select the change** — use the change the user named; otherwise `modify`
   without an argument lists the active ones.

2. **Pass the readiness gate** — run `verify <change-name>`; every diagnostic
   is a blocker. Route each safe structural fix through `strict-spec-modify`
   and rerun until it passes, without opening any implementation file. For a
   scene coverage gap, inspect the scene with `scene-status --scene <scene-id>`
   and record coverage that is real through the same route; a step needing a
   requirement nobody wrote stops review as a finding, because a no-coverage
   reason written to clear the diagnostic is not a safe fix. An unfinished task
   or a non-empty `questions.yaml.open` is not review work: stop and route back
   to `strict-spec-apply` or to the human. Done when `verify` passes.

3. **Reconstruct the requirement** — stance one, from the planning artifacts,
   delta specs, delta scenes, and delta tech only. Done when the numbered
   acceptance items are written and no changed file, diff, or test is open.

4. **Read the change as an outside reviewer** — only now read
   `git status --short`, the tracked diff, every changed or new file belonging
   to the change, and the standards governing them (`tech-status`). Read every
   changed file yourself; no `strict-spec-cli review` command or deterministic
   script substitutes for code review.

5. **Record a verdict for every acceptance item** — before any finding, each
   located in the repository rather than recalled from writing it.

6. **Apply the review checklist** — correctness and regressions; spec
   alignment and `unchanged_behavior`; test coverage, independence, and
   assertions; error handling and edge cases; security; performance;
   maintainability and needless abstraction; user-visible CLI and docs;
   generated artifacts and packaging. A standard's MUST violation is MUST FIX
   and an unjustified SHOULD violation at least SHOULD FIX, unless `design.yaml`
   justifies the deviation. A delta spec that disagrees with what was built
   is MUST FIX: fix the code when the implementation is wrong, correct the
   delta spec through `strict-spec-modify` when it is stale and scope is
   unchanged, and stop for a human scope decision through `strict-spec-modify`
   when scope would change. An unjustified or malformed
   delta-tech operation
   (`schema-show delta-tech`) is MUST FIX. For each delta scene, run
   `scene-status --scene <scene-id>` and judge what `verify` cannot: whether a
   no-coverage reason is a real decision and a covering requirement truly
   covers its step; a hollow waiver or mismatched reference is MUST FIX.
   `verify` proves each ADDED or MODIFIED MUST requirement is cited by a test;
   read each citing test and judge whether it exercises the requirement — a
   citation on an unrelated assertion is MUST FIX.

7. **Fix safe in-scope findings** — repair MUST FIX issues safe within scope,
   then rerun `verify` and the configured complete regression command. Unsafe,
   ambiguous, blocked, or out-of-scope fixes stay reported as blockers.

8. **Confirm complete regression evidence** — require a passing run of the
   complete project regression command configured under
   `review_evidence.project_regression.command` for the final state; when the
   project sets `require_cli_evidence`, that run is `evidence-run
   <change-name>`, whose recorded evidence `verify` checks against the tree. With a
   declared coverage contract, that command is the coverage gate: its non-zero
   exit is blocking evidence, never advisory, and you never measure coverage
   yourself. When it cannot run (dependencies, services, credentials,
   fixtures), the archive recommendation is blocked; give actionable setup or
   waiting guidance. Steps 9 and 10 cost no rerun: a write the configured
   regression command neither compiles nor reads — currently a change-local
   delta-tech artifact or a lesson — does not invalidate passing complete
   project regression evidence. Any other write, delta specs and planning
   artifacts included, does.

9. **Reflect on uncaptured engineering conventions (non-blocking)** — did the
   change establish a reusable convention not yet captured under
   `.strict-spec-driven/tech/`? Report each finding with the recommendation you
   derived — target standard, operation, rule id, strength, statement,
   rationale, and enforcement — or why it is specific to this change. Do not
   put that choice to the operator. Carry it now as delta tech, or leave it to
   the mandatory final current-change tech sync in `strict-spec-archive`, which
   applies it before archive. The reflection blocks nothing, but a convention
   confirmed as reusable may not be deferred until after archive.

10. **Declare the lesson outcome (required)** — state the lesson recorded, or
    "no lesson" with a one-line reason, judged from the objective
    proposal-versus-implementation difference: a lesson applies when a design
    decision was overturned, a question surfaced the proposal did not foresee,
    a task was added for a discovery rather than a scope change, or a
    regression failure exposed a trap this change did not introduce. Check
    `lesson-status --category <category>` before `lesson-create`, and append a
    recurrence with `lesson-edit` when a lesson already covers the same
    `applies_when` — the key that decides whether anyone sees it again. Never
    manufacture an entry to fill the slot.

11. **Report** — first the evidence: files and artifacts read, and the
    verification and regression commands run with pass/fail, including
    post-fix reruns. Then the verdict table, so a review that verified nothing
    is distinguishable from one that found nothing. Then MUST FIX, SHOULD FIX,
    and NITS with file and line references. Recommend `strict-spec-archive`
    only when the review is clean and complete regression evidence has passed,
    noting that archive still runs its bounded final current-change tech sync.

## Rules

- Never recommend archive without direct code review evidence, a verdict for
  every acceptance item, and passing complete regression evidence or setup
  guidance explaining why it is blocked.
- Review from repository evidence, never from authorship; focus on real
  issues, not style churn handled elsewhere.
- A checked task is not proof by itself; the current YAML artifacts and
  repository state are the source of truth.
