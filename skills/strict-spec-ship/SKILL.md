---
name: strict-spec-ship
description: Ship an archived strict YAML change. Verifies the archived change, snapshots roadmap state, constructs a focused git commit message, and hands off git push to the operator.
metadata:
  skill_id: strict_spec_ship
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Ship an archived strict change as one focused git commit, and leave the push to
the operator. The change must already be archived under
`.strict-spec-driven/changes/archive/`, the only ship source; run
`strict-spec-archive` first when it is not.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
ship: strict-spec-cli ship <change-name>
```

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Collect the ship record** — run `ship <change-name>`; it resolves the
   archived change, reads its proposal summary, and snapshots roadmap state as
   structured output (`strict-spec-cli ship --help --json` describes it). Stop
   when it exits non-zero.

2. **Build the commit message from that output** — a conventional title under
   72 characters naming the change: `feat:` by default, or `fix:`, `chore:`,
   or `docs:` when the proposal summary clearly says so. Add a short body line
   only when the summary adds context the title lacks.

3. **Stage only this change** — read `git status` and confirm the changes
   correspond to the archived change; stop when unrelated work in progress is
   present. Stage the implementation, test, skill, spec, and workflow files
   that belong to the change, and nothing else.

4. **Commit** — run `git commit` with the constructed message.

5. **Hand off the push** — show the operator the `git push` command and run it
   only after explicit confirmation.

## Rules

- Never push without explicit operator confirmation.
- The `ship` output is the source for the change name and summary.
- Do not rerun verify or archive; both are already done.
