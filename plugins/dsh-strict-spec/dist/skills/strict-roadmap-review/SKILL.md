---
name: strict-roadmap-review
description: Review all incomplete strict roadmap milestones and directly apply fixes that make their definitions concrete and executable.
metadata:
  skill_id: strict_roadmap_review
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Review every roadmap milestone whose status is not complete and apply, through
the CLI, the fixes that make it concrete and executable.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
roadmap-generate-milestone: strict-spec-cli roadmap-generate milestone --<named-args>
roadmap-generate-planned-change: strict-spec-cli roadmap-generate planned-change --<named-args>
roadmap-status: strict-spec-cli roadmap-status
roadmap-overview: strict-spec-cli roadmap-overview
roadmap-sync: strict-spec-cli roadmap-sync [--fix-names]
```

## CLI-Only YAML Authoring Protocol

This skill writes `roadmap-state`. Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli roadmap-status`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Load the review set** — run `roadmap-status` (`roadmap-overview` for wider
   context) and read each incomplete milestone, its owned planned changes, and
   the specs they affect, in the reported order — the optional integer `order`
   field, never an id prefix. Completed milestones are historical record and
   out of scope; when none is incomplete, report that and stop.

2. **Respect deliberate deferral** — a milestone declaring
   `awaiting_refinement` waits on the precondition in its reason. Report it as
   deliberately deferred with that reason and check only its structural
   validity; never fill in its content or clear the declaration, which only the
   `refine` operation of `strict-roadmap-transition` does on a human's word.

3. **Assess each milestone** — a clear goal, verifiable done criteria,
   coherent scope, dependencies, and risks, and planned changes covering the
   goal in enough detail to propose from; declared against derived status and
   archived evidence. Check its `intake_questions` for answer evidence in the
   milestone's planning fields and owned planned-change detail; an answer
   counts only when explicit enough to guide scope, tests, dependencies, risks,
   or standards.

4. **Apply fixes directly** — milestone fields through `roadmap-generate
   milestone`, planned-change detail through `roadmap-generate planned-change`,
   each per its `--help --json`. Tighten vague wording into verifiable
   statements, elaborate thin planned-change detail, and make a derivable
   intake answer explicit. A decision needing a human — product, compatibility,
   risk, dependency, or standard — or a boundary change moving work between
   milestones is reported with its impact, never invented and never written to
   a change's `questions.yaml`.

5. **Resync and report** — run `roadmap-sync` (`--fix-names` for a
   non-canonical filename) until the index and planned-change state agree with
   active and archived changes. Report per milestone the findings, the fixes
   with their paths, deferred milestones, and every unresolved human decision,
   in conversation only.

## Rules

- Never edit a completed milestone or hand-mark anything complete; completion
  flows from `roadmap-sync` reconciliation.
- Mutate roadmap state only through the mapped commands; the CLI owns the
  canonical `<milestone-id>-<planned-change-id>.yaml` filename.
