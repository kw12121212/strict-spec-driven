---
name: strict-roadmap-recommend
description: Recommend the next strict roadmap-backed change, then scaffold it as a normal strict change without extra user interaction.
metadata:
  skill_id: strict_roadmap_recommend
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Turn the next roadmap planned change into a populated strict change and carry
it into the automatic workflow without pausing for confirmation;
`roadmap-recommend` owns selection, so its result is authoritative.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
roadmap-status: strict-spec-cli roadmap-status
roadmap-recommend: strict-spec-cli roadmap-recommend [--milestone <milestone-id>] [--allow-unrefined] [--create]
generate: strict-spec-cli generate <change-name> <proposal|design|questions|tasks|delta-spec|delta-tech> --<named-args>
ready: strict-spec-cli ready <change-name>
```

## Delegated Procedures

Each owner's guidance is authoritative; follow it at the step that needs it.

- change-intake-gate: owned by `strict-spec-propose`
- spec-artifact-routing: owned by `strict-spec-propose`
- task-list-authoring: owned by `strict-spec-propose`
- delta-artifact-authoring: owned by `strict-spec-propose`

## CLI-Only YAML Authoring Protocol

This skill writes `change-planning-state`, `change-delta-state`. Before its
first mutation, run `strict-spec-cli yaml-authoring-protocol <artifact-kind>`
for each kind and follow it, including its rule to stop and report a missing
command rather than work around it; validate the result with
`strict-spec-cli verify <change-name>`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Recommend and create in one call** — before reading broad roadmap
   context, run `strict-spec-cli roadmap-recommend --create`, or with a
   milestone hint `strict-spec-cli roadmap-recommend --milestone <resolved-milestone-id> --create`.
   Resolve the hint from `roadmap-status` or the roadmap index alone: an exact
   id; a bare number by numeric id prefix, ignoring leading zeros; else an
   exact id, then a case-insensitive substring of an id or title. Zero or
   several matches: report the ambiguity and stop. `createdChange.name` is
   `<change-name>` from here on, since roadmap status matches a change by
   directory name alone; never rerun the command, `propose`, or pick a name.

2. **Stop when nothing was created** — on a `roadmap-error`, `refine-milestone`,
   or `no-candidate` status, or a null `createdChange`, report the diagnostics,
   refine action, or blockers (`--details` explains them) and stop. Never add
   `--allow-unrefined` yourself; that override is the human's.

3. **Read only targeted context, as intake evidence** — the planned-change
   artifact at the recommendation's path, its owning milestone, the config, the
   spec index, and the main specs the change likely touches. The planned
   change's `summary`, `details`, `depends_on`, and labels and the milestone's
   `details` answer intake items: carry them into the generated artifacts
   instead of asking again, extracting only what concerns this planned change.
   Where they are thin and focused search leaves scope, spec delta,
   implementation files, tests, dependencies, or technical standards unknown,
   the delegated change-intake-gate records a `questions.yaml.open` entry.

4. **Populate the change** — proposal, design, and questions, then delta
   artifacts and, for work spanning sessions, an optional task list through the
   delegated task-list-authoring, spec-artifact-routing, and
   delta-artifact-authoring procedures; link the
   proposal with `--milestone` and `--planned-change`. Summarize the milestone,
   path, why it is next, and expected spec impact, without waiting.

5. **Run the proposal checkpoint, then `ready`** — check every artifact against
   the planned change, main specs, and standards for decision-ready scope,
   unchanged behavior, design decisions, task coverage, question impact, and
   delta spec and delta tech use or justified absence; fix safe in-scope gaps
   and record real ambiguity as a question. `ready <change-name>` is the
   handoff gate; open questions and any pending tasks are expected here.

6. **Continue automatically** — hand off to `strict-spec-auto` and follow its
   guidance, however the running harness loads it, for `<change-name>`; it
   resumes the populated scaffold and surfaces open questions first.

## Rules

- Convert exactly one planned change already under `.strict-spec-driven/roadmap/`
  into one strict change; never choose among planned changes.
- The roadmap stays the canonical home of planning metadata: copy no full
  milestone plan and mutate no roadmap file. Legacy inline milestone
  `planned_changes` are first materialized by `strict-roadmap-transition` sync.
