---
name: strict-tech-sync
description: Scan repository implementation conventions and strict YAML technical standards for drift, then synchronize standalone standards or active-change delta tech after user confirmation.
metadata:
  skill_id: strict_tech_sync
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Reconcile the technical standards under `.strict-spec-driven/tech/` with the
implementation conventions the repository actually follows: capture reusable
conventions the standards lack, and correct rules the code contradicts.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
tech-status: strict-spec-cli tech-status
tech-edit: strict-spec-cli tech-edit <standard-id> [--tech-path <path>] --<named-args>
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

1. **Choose the mode and scope** — the two modes write to different places:
   - **active-change sync** for a change still under
     `.strict-spec-driven/changes/` (`modify` without an argument lists them).
     Scope is that change only: its proposal, design, tasks, questions, delta
     specs, and delta tech, with attributable tracked and untracked files as
     supporting evidence. Surface ambiguous ownership instead of absorbing
     unrelated repository drift.
   - **standalone sync** of the live standards, over the scope the user gave or
     the whole repository or a named area when asked.

2. **Find the drift** — run `tech-status`, read the standards in scope, and run
   `lesson-status` per category in scope; a repeatedly recurring lesson is the
   strongest case for a binding rule. Then read the code, configuration, CI, and
   tests in scope and classify each finding: already covered, a consistent
   convention the standards lack, a rule the code contradicts or never enforces,
   an inconsistency needing a human decision, or a change-specific pattern that
   is not reusable.

3. **Report and confirm** — present the scope, findings with file references,
   inconsistencies, and clean areas in chat, stating for each proposed write the
   target standard, operation, stable rule id, strength, statement, rationale,
   and enforcement method.
   - Standalone, get operator confirmation before writing: proceed only when the
     operator explicitly approves the normative content and its strength; a
     convention becomes MUST only when the operator agrees it is mandatory.
   - When these steps run as the pre-archive checkpoint `strict-spec-archive`
     owns, that skill's rule replaces the confirmation: the decision follows the
     bounded evidence and is reported rather than put to the operator.
   - A pattern may be classified as not reusable, but a convention confirmed as
     reusable is never deferred until after its change is archived.

4. **Write the confirmed findings** — active-change mode writes delta tech under
   the selected change through `generate` and never edits a live standard;
   standalone mode writes through `tech-edit`. Read the owning command's
   `--help --json` for its arguments. Link each lesson a rule came from through
   `lesson-edit`; never delete a promoted lesson, the only record of the failure
   its rule omits.

5. **Re-check and report** — in active-change mode, run `verify` and review each
   delta-tech operation against its finding. Rerun the regression command only
   when this sync changed a file outside the carve-out: a write the configured
   regression command neither compiles nor reads — currently a change-local
   delta-tech artifact or a lesson — does not invalidate passing complete
   project regression evidence. Done when `tech-status` reads the
   standards back correctly; summarize what changed and what stays unresolved.

## Rules

- Change no product code, create no strict change, and write no report file.
- Record the rule with its rationale and enforcement, not raw implementation
  detail.
- Use `tech-edit` for live standards only in standalone mode.
- Never edit main-tech or tech-index YAML directly.
