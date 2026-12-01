---
name: strict-roadmap-transition
description: Perform one strict roadmap state transition — pause, resume, defer, refine, move, reopen, archive, or sync — through its owning strict CLI command, selected by an explicit operation named in the request.
metadata:
  skill_id: strict_roadmap_transition
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Move roadmap state with exactly one owning CLI command: take the operation the
request names, check what the command does not, run it once, report what moved.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
roadmap-status: strict-spec-cli roadmap-status
roadmap-overview: strict-spec-cli roadmap-overview
roadmap-recommend: strict-spec-cli roadmap-recommend [--details] [--milestone <milestone-id>]
roadmap-pause: strict-spec-cli roadmap-pause <milestone-id> [--reason "..."]
roadmap-resume: strict-spec-cli roadmap-resume <milestone-id> [--reason "..."]
roadmap-defer: strict-spec-cli roadmap-defer <milestone-id> [--reason "..."]
roadmap-refine: strict-spec-cli roadmap-refine <milestone-id> [--reason "..."]
roadmap-move-planned-change: strict-spec-cli roadmap-move-planned-change <planned-change-id> --milestone <milestone-id> [--allow-complete]
roadmap-reopen: strict-spec-cli roadmap-reopen <milestone-id> [--reason "..."]
roadmap-archive: strict-spec-cli roadmap-archive [milestone-id]
roadmap-sync: strict-spec-cli roadmap-sync
roadmap-sync-materialize: strict-spec-cli roadmap-sync --materialize-planned-changes
roadmap-sync-fix-names: strict-spec-cli roadmap-sync --fix-names
```

## Operations

`pause`/`resume`, `defer`/`refine`, and `archive`/`reopen` undo each other, so
a wrong pick is never a safe guess.

| operation | command | binding constraints |
| --- | --- | --- |
| `pause` | `roadmap-pause` | Holds a non-archived milestone out of recommendation, forced `blocked`; the reason names the resume criterion. A complete milestone with no pending work gets `archive` instead, since a paused one cannot be archived. |
| `resume` | `roadmap-resume` | Clears a recorded pause; status re-derives from planned-change state. |
| `defer` | `roadmap-defer` | Declares an incomplete milestone not yet elaborated; unlike a pause its status keeps deriving. The unmatured precondition becomes an intake question and the reason; warn that a deferred earliest milestone stops all later recommendations, with `pause` as the release valve. |
| `refine` | `roadmap-refine` | Clears a deferral only after the user confirms the precondition matured (gained content is not maturity); elaborates nothing and never splits or replaces the milestone. |
| `move` | `roadmap-move-planned-change` | Reassigns one planned change to an existing active milestone under its canonical filename. `--allow-complete` only after the user confirms moving completed work; leaving an earlier milestone depending on later work stops for a human answer. Relay the reported proposal refresh; never run it. |
| `reopen` | `roadmap-reopen` | Complete milestones only (otherwise add work through `strict-roadmap-plan`); seeds one follow-up planned change, completed ones stay frozen; follow with `sync`. |
| `archive` | `roadmap-archive` | Without an id considers every unarchived milestone and archives only those whose derived status is complete, with their completed planned changes; relay why each skipped one stayed. |
| `sync` | `roadmap-sync` | Reconciles completion against active and archived changes; the mapped variants materialize legacy inline planned changes and repair filenames. Invents nothing; an unreconcilable roadmap stops for the user. |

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

1. **Resolve the operation** — exactly one of the eight, by name, slash form,
   or unambiguous restatement. When none is named or the wording fits several,
   stop and ask which is intended; never infer it from roadmap state. Content
   authoring belongs to `strict-roadmap-plan` and `strict-roadmap-review`, the
   next change to `strict-roadmap-recommend`, and milestone order — not one of
   the eight — to `strict-roadmap-reorder`.

2. **Check preconditions** — run `roadmap-status` (`roadmap-overview` for
   readability), read only what the operation touches, and resolve blocking
   diagnostics. Archived milestones and planned changes are frozen history:
   report and stop. Stop for an explicit human answer when a constraint above is
   unmet or ambiguous, and ask for a concrete reason naming an observable
   condition when pause, resume, defer, refine, or reopen lacks one.

3. **Run the owning command once** — needing two commands means the operation
   was misidentified. Confirm the result is valid, names the expected target,
   and changed only that artifact and the roadmap index. After pause, resume,
   defer, or refine, check with `roadmap-recommend --details` that the
   milestone's skip reason or refine action appeared or cleared.

4. **Report** — operation, target, previous and new status, the field written
   or cleared, relayed warnings, what was left untouched, and the next step:
   the inverse operation, `strict-roadmap-recommend`, or `strict-roadmap-plan`
   to elaborate a reopened follow-up.

## Rules

- One operation per invocation, through its one owning command.
- Never hand-edit a pause, deferral, ownership, status, or filename, or
  hand-mark completion; the CLI computes canonical
  `<milestone-id>-<planned-change-id>.yaml` names and `roadmap-sync
  --fix-names` repairs them.
- Completed planned changes are immutable; write nothing under
  `.strict-spec-driven/changes/`, and invent no planned change or content.
