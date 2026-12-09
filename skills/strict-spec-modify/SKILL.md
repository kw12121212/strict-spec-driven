---
name: strict-spec-modify
description: Modify an existing strict YAML change artifact while preserving completed task state and keeping strict delta specs aligned with main spec paths.
metadata:
  skill_id: strict_spec_modify
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Change an existing strict change's artifacts to say what the user now intends,
without losing completed work or drifting from the main specs.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
modify: strict-spec-cli modify [change-name|archive-dir]
generate: strict-spec-cli generate <change-name> <proposal|design|questions|tasks|delta-spec|delta-tech> --<named-args>
verify: strict-spec-cli verify <change-name>
```

## Shared Guidance

Run `strict-spec-cli check-workflow-state` first for the preferred human
language of user-facing text, and before this skill's first write of
`change-planning-state` or `change-delta-state`, run `strict-spec-cli
yaml-authoring-protocol <artifact-kind>` for that kind and follow it.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Select the change** — use the change the user named; otherwise `modify`
   without an argument lists the active ones.

2. **Understand the edit** — pin down the content change the user wants, not
   only which file it lands in.

3. **Read what it affects** — the change's proposal, design, tasks, questions,
   and delta artifacts it touches; for a delta-spec edit, also the config, the
   spec index, and the target main specs.

4. **Apply targeted edits through `generate`** — read
   `strict-spec-cli generate <change-name> <artifact> --help --json` for each artifact's named, removal,
   and deletion arguments, and change only the entries the edit names.
   - Delta specs and delta tech keep their `target_spec` or `target_standard`
     identity, so each delta file stays aligned with its main spec path.
   - Tasks are addressed by fixed section selector and task id
     (`--implementation`, `--testing`, `--verification`); restating a task
     merges only the fields passed, so completed status and commands survive.
     A task that must run before existing pending work is moved with `--before`
     or `--after` rather than appended, and a rename or section move is a
     remove-and-restate in one invocation.
   - Canonical requirement questions cannot be removed; they are resolved.
   Done when each requested change is recorded and nothing else moved.

5. **Validate** — run `verify <change-name>`. While tasks are pending or
   questions open, its lifecycle diagnostics are expected and only structural
   ones need fixing.

6. **Summarize** — what changed in each artifact and the resulting proposal
   state.

## Rules

- Preserve completed task state unless the user explicitly asks to change
  completed work.
- Keep strict delta specs aligned to their target main spec paths.
- Every mutation flows through `generate`.
