---
name: strict-spec-verify
description: Verify a strict YAML change before archive. Checks strict artifact structure, task completion, open questions, and unchanged behavior.
metadata:
  skill_id: strict_spec_verify
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Establish, from repository evidence rather than checked boxes, that an
implemented strict change is complete and consistent enough to review.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
modify: strict-spec-cli modify [change-name|archive-dir]
verify: strict-spec-cli verify <change-name>
```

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

2. **Run strict verification** — run `verify <change-name>`; every diagnostic
   it returns is a blocker until resolved. A scene coverage gap is a finding to
   resolve, not something to waive.

3. **Check the evidence behind the tasks** — read the change's planning
   artifacts and delta specs, the relevant main specs, and the implementation
   and test files the change touches, and confirm the repository matches every
   completed task. Blockers: an unfinished task, a non-empty
   `questions.yaml.open`, a delta spec that does not describe what was built,
   and any regression of a `proposal.yaml.unchanged_behavior` item.

4. **Honor the declared coverage contract** — when the workflow config declares
   one under `review_evidence.project_regression.coverage`, the configured
   regression command enforces it through its exit code. The coverage contract
   is blocking evidence, never advisory: a coverage failure blocks exactly like
   a failing test. Never measure coverage yourself or second-guess the
   threshold.

5. **Fix safe blockers** — fix what is clearly fixable within the change's
   scope and rerun `verify`; done when it passes and no blocker remains.

6. **Report** — give a tiered summary of blockers, warnings, and optional
   suggestions, and recommend `strict-spec-review` when the change is clean.

## Rules

- Be honest: a checked task is not proof by itself, and the current YAML
  artifacts and repository state are the source of truth.
