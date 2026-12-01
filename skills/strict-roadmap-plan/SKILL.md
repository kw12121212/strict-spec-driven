---
name: strict-roadmap-plan
description: Create or restructure a strict YAML roadmap under .strict-spec-driven/roadmap/.
metadata:
  skill_id: strict_roadmap_plan
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Create or restructure the roadmap so every milestone and planned change carries
executable, reviewable detail a later proposal can use without inventing intent.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
roadmap-generate-milestone: strict-spec-cli roadmap-generate milestone --<named-args>
roadmap-generate-planned-change: strict-spec-cli roadmap-generate planned-change --<named-args>
roadmap-delete-planned-change: strict-spec-cli roadmap-delete-planned-change <planned-change-id> [--allow-complete] [--detach-dependents]
roadmap-status: strict-spec-cli roadmap-status
roadmap-sync: strict-spec-cli roadmap-sync [--fix-names]
roadmap-defer: strict-spec-cli roadmap-defer <milestone-id> [--reason "..."]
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

1. **Load context** — read the config, the spec index, and the main specs that
   define the current system, then `roadmap-status`, whose order, declared and
   derived status, and diagnostics are the facts you plan from.

2. **Shape the milestones** — each planned change belongs to exactly one
   milestone, which holds at most ten; one that needs more or mixes unrelated
   work is split, or stopped for an explicit user decision. Milestone ids are
   slug-only and stable; order lives in the optional integer `order` field,
   owned by `strict-roadmap-reorder`, never in an id prefix or filename.

3. **Author executable detail** — milestones through `roadmap-generate
   milestone`, standalone planned changes through `roadmap-generate
   planned-change`, and dropped work through `roadmap-delete-planned-change`;
   read each one's `--help --json` for its arguments. Refine milestone goal,
   scope, done criteria, dependencies, risks, notes, and details, and each
   planned change's summary, details, dependencies, and status, until they
   state executable planning context rather than placeholders or intentions.
   The CLI computes the canonical `<milestone-id>-<planned-change-id>.yaml`
   filename; never choose or edit one by hand.

4. **Defer only an unmatured precondition** — a committed milestone that cannot
   be elaborated yet (an interface still moving, a dependency not landed, a
   decision owned elsewhere) is not padded: record the precondition as an
   intake question and `roadmap-defer` it with that reason. Unwritten detail is
   authoring work, not deferral. Warn that it suppresses later milestones' work
   until `strict-roadmap-transition` refines or pauses it.

5. **Review the roadmap plan before handoff** — run `roadmap-sync` (with
   `--fix-names` for non-canonical filenames), rerun `roadmap-status`, and
   reread the edited files for placeholders, overbroad milestones, unclear
   dependencies, unverifiable done criteria, weak planned-change detail, excess
   planned-change count, stale status, and diagnostics. Fix safe structural or
   wording issues; stop with the specific question for a scope, dependency,
   split, or prioritization decision. Then report the milestone set, the next
   candidate planned changes, and diagnostics still needing a human.

## Rules

- Keep roadmap state under `.strict-spec-driven/roadmap/`, mutated only
  through the mapped commands; never write roadmap YAML directly.
- Never hand-mark completion: status derives from planned-change state that
  `roadmap-sync` reconciles against active and archived changes.
