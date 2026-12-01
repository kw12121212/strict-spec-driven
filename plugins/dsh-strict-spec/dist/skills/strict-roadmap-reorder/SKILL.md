---
name: strict-roadmap-reorder
description: Reorder strict roadmap milestones by changing one active milestone's order value through the strict roadmap CLI, renumbering canonical spacing only when no integer gap remains.
metadata:
  skill_id: strict_roadmap_reorder
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Move one active milestone in roadmap order with a single `roadmap-reorder`
call, after raising the dependency-order concern the command does not check.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
roadmap-status: strict-spec-cli roadmap-status
roadmap-overview: strict-spec-cli roadmap-overview
roadmap-reorder: strict-spec-cli roadmap-reorder <milestone-id> (--before <milestone-id> | --after <milestone-id> | --order <integer>)
roadmap-renumber: strict-spec-cli roadmap-renumber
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

1. **Confirm it is a reorder** — one active milestone and a target position.
   Moving a planned change, pausing or deferring, and editing content belong to
   `strict-roadmap-transition`, `strict-roadmap-plan`, or
   `strict-roadmap-review`; an archived milestone is frozen history, so report
   it and stop.

2. **Read the order** — run `roadmap-status` (`roadmap-overview` for
   readability) and resolve blocking diagnostics. Order comes from each
   milestone's optional integer `order` field, never an id prefix or filename.

3. **Resolve one placement** — `--before` or `--after` a named neighbour for a
   relative request, since a hand-picked `--order` can collide; `--order` only
   for a specific stored position. An ambiguous neighbour stops for the user.

4. **Check dependency order** — the command ignores `depends_on`. If the new
   position puts the milestone or its owned planned changes before work they
   depend on, or after work depending on them, report the dependency-order
   concern and stop for an explicit human answer.

5. **Renumber only when the gap is exhausted** — run `roadmap-renumber` when no
   integer gap remains between the requested neighbours, or when the user asks,
   since it rewrites every active milestone's `order`; then reread the order.

6. **Reorder once and report** — run `roadmap-reorder` with the one placement,
   confirm it changed only that milestone's `order` and the roadmap index, and
   report the previous and new position, any renumber and why, any dependency
   concern with the user's answer, and relayed warnings; suggest
   `strict-roadmap-recommend` to see what now comes first.

## Rules

- Pass exactly one placement; never change order by hand-editing a milestone or
  renaming a file. Owned planned changes move with their milestone untouched.
- Write nothing under `.strict-spec-driven/changes/`.
