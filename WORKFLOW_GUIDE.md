# Workflow Guide: Roadmap, Change, and Bugfix

How an AI agent chooses between the roadmap, an ordinary spec change, and a
bugfix, and how the three connect. Detail lives in
[ROADMAP_GUIDE.md](ROADMAP_GUIDE.md) and [QUICKSTART.md](QUICKSTART.md); this
page only routes.

## The Three, in One Sentence Each

- **Roadmap** — plans *many* changes: milestones holding planned changes, with
  order and dependencies. It never implements anything itself.
- **Change** — the one unit of implemented work: a directory under
  `.strict-spec-driven/changes/` that is proposed, applied, reviewed, and
  archived. Every code change in a strict project goes through one.
- **Bugfix** — a change, narrowed: same lifecycle, but it starts from a
  reproduced defect and must prove the fix with a regression that failed first.

So there is really one execution unit, the change. The roadmap decides *which*
change comes next; the bugfix is a stricter way to *run* one.

## Choose the Entry Point

| The request | Start with |
|---|---|
| A rough idea, unclear scope or motivation | `/strict-spec-brainstorm` |
| A clear request with a definition of done | `/strict-spec-propose`, or `/strict-spec-auto` to run it end to end |
| A known bug: observed vs expected behavior, reproducible | `/strict-spec-bugfix` |
| A suspected bug that cannot be reproduced yet | `/strict-spec-brainstorm` (gather evidence first) |
| Work too large for one change, or a sequence of changes | `/strict-roadmap-plan` |
| "What should we do next?" on a project with a roadmap | `/strict-roadmap-recommend` |
| A change for one named milestone | `/strict-spec-propose` naming the milestone |
| Correct a live spec or standard without code work | `/strict-spec-specs` or `/strict-spec-tech` |

When in doubt between change and bugfix: if you cannot write a failing test or
deterministic command that shows the defect, it is not a bugfix yet.

## The Change Lifecycle (Shared by All Paths)

```
propose / brainstorm / bugfix / roadmap-recommend
        → apply → review → archive (and commit)
```

- `/strict-spec-apply` implements the change, in task order when it carries an
  optional task list.
- `/strict-spec-review` opens with the `verify` readiness gate, then reviews the
  code from evidence and requires the full regression to pass.
- `/strict-spec-archive` merges delta specs, delta tech, and delta scenes into
  the live artifacts, reconciles roadmap status, moves the change to
  `changes/archive/`, and commits only that change. `git push` always waits for
  the operator.
- `/strict-spec-auto` runs all of the above unattended, stopping only for
  requirement questions and open questions; it commits but never pushes.
- Scope moves mid-flight go through `/strict-spec-modify`, never by editing
  artifacts directly.

## Light and Full Lanes

Every change is in one of two lanes, decided before it is authored by one
question: does any main-spec requirement or scene change?

- **Light** — no: a refactor, tooling, script, skill-guidance, or
  standards-only change, or a fix restoring behavior a spec already states.
  Record it with `generate <change-name> proposal --lane light`. It needs only
  a proposal; `design.yaml` and `questions.yaml` are written only for a real
  trade-off or open decision, and no requirement questions are seeded.
- **Full** — yes, or unsure: the default whenever no lane is recorded. The
  requirement questions are seeded and must be answered, and the change
  carries a design.
- A light change that gains a delta spec or delta scene is blocked by `ready`
  and `verify` until `generate <change-name> proposal --lane full` upgrades it,
  which seeds the requirement questions open for the requester to answer.

## How the Roadmap Connects to Changes

1. `/strict-roadmap-plan` writes milestones and their planned changes.
   `/strict-roadmap-review` makes incomplete milestones concrete enough to
   execute.
2. `/strict-roadmap-recommend` picks the first eligible planned change (order,
   dependencies, pauses respected), scaffolds it as a normal change with the
   roadmap link recorded, and hands off to `/strict-spec-auto`. To target one
   milestone instead, use `/strict-spec-propose` naming it.
3. The change runs the shared lifecycle. Its archive reconciles the planned
   change's and milestone's status from the archived work — no manual roadmap
   edit.
4. State moves that are not new work — pause, resume, defer, refine, move,
   reopen, archive, sync — go through `/strict-roadmap-transition`; milestone
   order through `/strict-roadmap-reorder`.

A recommend that stops (no candidate, milestone needs refinement, roadmap
error) is an answer, not a failure: report the blocker; never force it with
`--allow-unrefined`, which is the human's override.

## What Makes a Bugfix Different

- **Reproduce before fixing**: a failing test or deterministic command must
  exist before any production edit; code reading alone is not evidence.
- **Minimal fix**: no adjacent refactor, rename, or cleanup rides along.
- **Spec impact**: usually a `MODIFIED` requirement correcting the contract the
  bug violated (full lane); a fix restoring behavior a spec already states is
  a light change.
- **Evidence**: the targeted regression fails before and passes after, then the
  full regression passes.
- **Lesson**: it must declare whether the gap that let the bug through deserves
  a lesson.

A bugfix that turns out to need new behavior or a design decision stops and
goes to `/strict-spec-brainstorm` or `/strict-spec-propose`.

## Rules That Hold on Every Path

- For a full-lane change, ask the requester the requirement questions —
  especially what must not change — and never answer them from repository
  evidence.
- Write strict YAML only through the owning CLI command.
- Archive only with a passing `verify`, direct review evidence, and a passing
  complete regression.
- Never push without explicit operator confirmation.
