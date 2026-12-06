---
name: strict-spec-tech
description: Edit or synchronize strict YAML technical standards through the CLI — record a stated engineering rule, scan the repository's conventions for drift, or capture a change's conventions as delta tech — after user confirmation.
metadata:
  skill_id: strict_spec_tech
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Keep the technical standards under `.strict-spec-driven/tech/` in line with how
the code must be built and how it actually is. A main spec says what the system
does; a technical standard says how the code that implements it must be built —
technology choices, coding conventions, architecture rules, and security,
performance, or API baselines.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
tech-status: strict-spec-cli tech-status
tech-edit: strict-spec-cli tech-edit <standard-id> [--tech-path <path>] --<named-args>
schema-show: strict-spec-cli schema-show main-tech
lesson-status: strict-spec-cli lesson-status [--category <category>]
lesson-edit: strict-spec-cli lesson-edit <lesson-id> --promoted-standard <id> --promoted-rule <id>
modify: strict-spec-cli modify [change-name|archive-dir]
generate: strict-spec-cli generate <change-name> delta-tech --<named-args>
verify: strict-spec-cli verify <change-name>
```

## CLI-Only YAML Authoring Protocol

This skill writes `tech-state`, `change-delta-state`. Before its first mutation,
run `strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli tech-status`,
`strict-spec-cli verify <change-name>`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Choose the mode and scope** — the modes write to different places:
   - **edit** when the user states the rule to add, correct, or remove in the
     live standards.
   - **standalone sync** of the live standards, over the scope the user gave or
     the whole repository or a named area when asked.
   - **active-change sync** for a change still under
     `.strict-spec-driven/changes/` (`modify` without an argument lists them).
     Scope is that change only: its proposal, design, tasks, questions, delta
     specs, and delta tech, with attributable tracked and untracked files as
     supporting evidence. Surface ambiguous ownership instead of absorbing
     unrelated repository drift.

   Ask only when the request fits none of them.

2. **Read the recorded standards** — run `tech-status`, read the standards in
   scope (`schema-show main-tech` renders the rule shape), and run
   `lesson-status` per category in scope. A lesson with repeated occurrences is
   the strongest evidence a binding rule is needed, and its observation supplies
   the rationale; note it for linking.

3. **Decide what changes** —
   - In edit mode, place the rule in the existing standard that covers the
     area; create a new standard only when none fits, and keep each standard to
     one category.
   - In either sync mode, read the code, configuration, CI, and tests in scope
     and classify each finding: already covered, a consistent convention the
     standards lack, a rule the code contradicts or never enforces, an
     inconsistency needing a human decision, or a change-specific pattern that
     is not reusable.

4. **Report and confirm** — present the scope, findings with file references,
   inconsistencies, and clean areas in chat, stating for each proposed write the
   target standard, operation, stable rule id, strength, statement, rationale,
   and enforcement method. A rule without a rationale and an enforcement method
   is preference, not a standard.
   - In edit and standalone sync, write nothing until the operator explicitly
     approves the normative content and its strength; a convention becomes MUST
     only when the operator agrees it is mandatory.
   - When these steps run as the pre-archive checkpoint `strict-spec-archive`
     owns, that skill's rule replaces the confirmation: the decision follows the
     bounded evidence and is reported rather than put to the operator.
   - A pattern may be classified as not reusable, but a convention confirmed as
     reusable is never deferred until after its change is archived.

5. **Write the confirmed findings** — active-change sync writes delta tech under
   the selected change through `generate` and never edits a live standard; edit
   and standalone sync write through `tech-edit` with stable ids and only the
   named fields that change. Read the owning command's `--help --json` for its
   arguments. Link each lesson a rule came from through `lesson-edit`, which
   marks it promoted.

6. **Re-check and report** — in active-change sync, run `verify` and review each
   delta-tech operation against its finding. Rerun the regression command only
   when this sync changed a file outside the carve-out: a write the configured
   regression command neither compiles nor reads — currently a change-local
   delta-tech artifact or a lesson — does not invalidate passing complete
   project regression evidence. Done when `tech-status` reads the standards back
   correctly; summarize what changed and what stays unresolved.

## Rules

- Change no product code, create no strict change, and write no report file.
- Record the rule with its rationale and enforcement, not raw implementation
  detail.
- Use `tech-edit` for live standards only outside active-change sync; a
  standard change that ships with a code change travels as delta tech inside
  that change.
- Never delete a promoted lesson: the rule omits the failure that motivated it,
  and the lesson is the only remaining record of that failure.
- Never edit main-tech or tech-index YAML directly.
