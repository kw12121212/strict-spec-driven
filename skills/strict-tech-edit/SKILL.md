---
name: strict-tech-edit
description: Create or modify individual strict YAML technical standard files through the CLI for lightweight engineering-standard corrections.
metadata:
  skill_id: strict_tech_edit
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Make a lightweight, standalone edit to the live technical standards under
`.strict-spec-driven/tech/`. A main spec says what the system does; a technical
standard says how the code that implements it must be built — technology
choices, coding conventions, architecture rules, and security, performance, or
API baselines. A standard change that ships with a code change is not edited
here: it travels as delta tech inside that change through `strict-spec-propose`
and `strict-spec-apply`.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
tech-edit: strict-spec-cli tech-edit <standard-id> [--tech-path <path>] --<named-args>
tech-status: strict-spec-cli tech-status
lesson-status: strict-spec-cli lesson-status [--category <category>]
lesson-edit: strict-spec-cli lesson-edit <lesson-id> --promoted-standard <id> --promoted-rule <id>
schema-show: strict-spec-cli schema-show main-tech
```

## CLI-Only YAML Authoring Protocol

This skill writes `tech-state`. Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli tech-status`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Read the recorded standards** — run `tech-status` and read the standards
   the request touches; `schema-show main-tech` renders the rule shape.

2. **Check for a lesson behind the rule** — run `lesson-status` for the target
   category. A lesson with repeated occurrences is the strongest evidence a rule
   is needed, and its observation supplies the rationale; note it for linking.

3. **Place the rule** — use the existing standard that covers the area; create
   a new standard only when none fits, and keep each standard to one category.

4. **Confirm the exact edit** — show the user each standard that changes and
   every rule added, modified, or removed, with its strength, statement,
   rationale, and enforcement. A rule without a rationale and an enforcement
   method is preference, not a standard. Write nothing until the user
   explicitly approves.

5. **Apply** — express each approved edit through `tech-edit` with stable ids
   and only the named fields that change; read
   `strict-spec-cli tech-edit --help --json` for its arguments. Then link each
   originating lesson through `lesson-edit`, which marks it promoted.

6. **Validate and summarize** — done when each result reports the reconciled
   tech index and `tech-status` reads the standards back correctly; report what
   changed.

## Rules

- Change no product code and do not touch `.strict-spec-driven/changes/`.
- Never delete a promoted lesson: the rule omits the failure that motivated it,
  and the lesson is the only remaining record of that failure.
- Never edit main-tech or tech-index YAML directly; every mutation goes through
  `tech-edit`.
