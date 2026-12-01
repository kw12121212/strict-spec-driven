---
name: strict-scene-edit
description: Create or modify individual strict YAML scene files through the CLI, describing who acts, what must already be true, the main flow, and the exception flows before requirements are recalled.
metadata:
  skill_id: strict_scene_edit
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Author or correct a live scene under `.strict-spec-driven/scenes/` outside the
change workflow. A scene is one end-to-end situation a real actor goes through:
its actors, preconditions, ordered main flow, and the exception flows that branch
off it. Every flow step names the requirements covering it — possibly across
several specs — or an explicit reason it is deliberately covered by none.

A scene that belongs to an active change is a delta scene, authored by the
change workflow through `strict-spec-cli generate <change-name> delta-scene`,
not here.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
scene-edit: strict-spec-cli scene-edit <scene-id> [named fields and removals | --delete]
scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]
```

## CLI-Only YAML Authoring Protocol

This skill writes `scene-state`. Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli scene-status`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Read the recorded scenes and specs** — run `scene-status` (narrowed by area
   or scene when there are many) and read the spec index, since every covering
   reference names a recorded spec and requirement.

2. **Interrogate the situation** — ask the user, and do not infer from the
   code: who acts and what each actor does; what must already be true; what
   happens step by ordered step when nothing goes wrong; and what can go wrong,
   what triggers each exception flow, and what happens then. A scene filled in
   from the code reproduces the blind spot it exists to expose. Keep an answer
   you could not get as an open question rather than a plausible guess.

3. **Place the scene** — edit the recorded scene that already describes the
   situation; otherwise choose its area, reusing a recorded one unless the
   situation clearly belongs to a new one.

4. **Resolve coverage for every step** — name the covering spec and requirement
   ids, or a no-coverage reason when the step is deliberately uncovered. A
   requirement that ought to exist but does not is a finding to report, never a
   reason to invent a covering reference.

5. **Confirm the exact edit** — show the user the scene and area, the actors,
   preconditions, flows, and the coverage or waiver of each step. Write nothing
   until the user explicitly approves.

6. **Apply** — express each approved edit through `scene-edit` with stable ids
   and only the named fields that change; read
   `strict-spec-cli scene-edit --help --json` for its arguments.

7. **Validate and summarize** — done when each result reports the scene and the
   reconciled index and `scene-status` shows every step covered or deliberately
   waived with no unresolved reference; report what changed and any step that
   still has a coverage gap.

## Rules

- Describe observable situations, not implementation details; change no product
  code and do not touch `.strict-spec-driven/changes/`.
- Never edit scene or scene-index YAML directly; every mutation goes through
  `scene-edit`.
