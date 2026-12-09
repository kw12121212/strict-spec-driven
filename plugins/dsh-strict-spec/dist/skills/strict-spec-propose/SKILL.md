---
name: strict-spec-propose
description: Propose a new strict change from a user request, standalone or scoped to a named roadmap milestone. Use to scaffold proposal.yaml, the design.yaml and questions.yaml its change lane requires, an optional tasks.yaml, and optional delta artifacts under .strict-spec-driven/changes/<name>/, sourcing the planned change from roadmap-recommend when the request names a milestone and stopping at proposal validation either way.
metadata:
  skill_id: strict_spec_propose
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Turn a user request into a strict change whose planning artifacts pass proposal
validation, pausing for no question or confirmation: derive the strongest
proposal the evidence supports and leave what remains unknown in
`questions.yaml` for `strict-spec-auto` or `strict-spec-apply` to surface.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
tech-status: strict-spec-cli tech-status
lesson-status: strict-spec-cli lesson-status [--category <category>]
roadmap-status: strict-spec-cli roadmap-status
roadmap-recommend: strict-spec-cli roadmap-recommend [--milestone <milestone-selector>] [--create]
propose: strict-spec-cli propose <change-name>
generate: strict-spec-cli generate <change-name> <proposal|design|questions|tasks|delta-spec|delta-tech> --<named-args>
generate-delta-scene: strict-spec-cli generate <change-name> delta-scene --<named-args>
scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]
ready: strict-spec-cli ready <change-name>
verify: strict-spec-cli verify <change-name>
```

## Shared Guidance

Run `strict-spec-cli check-workflow-state` first for the preferred human
language of user-facing text, and before this skill's first write of
`change-planning-state`, `change-delta-state`, or `scene-state`, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for that kind and
follow it.

## Change Lane

Decide the lane first: does any main-spec requirement or scene change? If not
(refactor, tooling, script, skill guidance, standards, or a fix restoring
specified behavior), record `generate <change-name> proposal --lane light`:
only a proposal is needed, design and questions only for a real trade-off or
decision, and skip the interrogation below; if so or unsure, leave it full. A
light change gaining a delta spec or scene is blocked until
`generate <change-name> proposal --lane full` seeds its requirement questions.

## Requirement Interrogation

Interrogate the need before the intake gate interrogates the solution: a
well-scoped change built against a misread need is still the wrong change.

A full-lane change's `questions.yaml` is created with five open requirement
questions — `requirement-problem`, `requirement-outcome`, `requirement-trigger`,
`requirement-non-goals`, and `requirement-interpretation` — that block a fresh
change until answered. They are **never answered from repository evidence**:
code shows what the system does, not what a person wants. Only the requester's
own words or replayed roadmap planned-change and milestone detail answer them,
and nothing the requester already said is asked again. Resolve each through
`generate <change-name> questions` with the `--answered-by` source; leave the
rest open for the skill that surfaces them.

Whoever asks them:

- **Explain before you ask**: why the question matters, what a sufficient
  answer contains, a concrete example of one, and what the answer changes,
  with workflow vocabulary — problem versus solution, observable outcome,
  non-goal — defined in plain terms.
- Ask one question at a time with a concrete guess the requester can correct,
  anchored on the last concrete occurrence rather than the general case.
- Reject an answer that names a solution — a button, field, endpoint — and
  **state the reason for the pushback** with the missing criterion instead of
  silently re-asking.
- When interrogation cannot land, record `--answered-by assumption`, never a
  plausible invention: an assumption blocks `ready` and forces a human
  decision, while a fabricated answer passes silently.

## Scene-First Requirement Routing

After the interrogation and before any requirement is drafted, ask in every
proposal: who acts and what each actor does; what must already be true before
the main flow begins; what happens, step by ordered step, when nothing goes
wrong; and what can go wrong, what triggers each exception flow, and what
happens then.

**Author the scene before the delta spec.** Find a recorded scene describing
the situation with `scene-status`, write the change's delta scene from the
answers, and derive each delta-spec requirement from a flow step it covers; a
step may cite requirements across spec areas.

The scene is mandatory as a question and optional as an artifact. A purely
technical change — refactor, build or test tooling, repository maintenance,
architecture constraint, script, or skill guidance — has no actor flow:
**record why no scene applies** as a design decision and leave `scenes/`
absent. Never invent an actor flow to fill the artifact.

## Change Intake Question Gate

Before proposal validation or implementation handoff, run the plain
change-intake checklist: what changes, what stays the same, where the work
likely lives, how it will be tested, and which technical rules apply.

- Answer every recoverable item from project evidence first — the config,
  relevant specs and standards, existing change artifacts, the implementation
  and test files the change touches, `git status`, and focused code search —
  and never ask the human for what the request or repository already answers.
- Ask when a required answer is still absent after discovery, even with a
  plausible guess: record it in `questions.yaml.open` under a stable
  language-neutral id, with question text in `preferred_human_language` and a
  `--context` carrying the impact and a recommended answer or options.
- Stop before implementation while `questions.yaml.open` is non-empty; resolve
  each answered item into `questions.yaml.resolved` before work continues.

## Spec and Technical Artifact Routing

A strict change may legitimately have no delta spec; never invent one to
satisfy artifact shape.

- A delta spec exists only when a main-spec requirement changes — usually
  user-observable behavior. A purely technical change leaves `specs/` empty and
  records the light lane (or, in a full lane, `no-delta-spec` in `design.yaml`;
  the `ready` diagnostic lists the other accepted ids).
- Every MUST requirement a delta spec ADDs or MODIFIES needs a test that cites
  it (token grammar: `citation-status --help`); plan that test, since `verify`
  blocks an uncited one in a project that configures citations.
- Delta tech exists only when the change adds, modifies, or retires an
  engineering rule or standard; a change that merely complies leaves `tech/`
  absent. Live standards are never edited during a change.
- UI work splits: observable behavior is spec, engineering and design rules a
  `ui`-category standard, pixel fidelity visual-regression snapshots.
- A technical-only change still plans complete coverage — the script, tooling,
  asset, or skill edits, focused tests, validation commands, `ready`/`verify`,
  and archive or archive-merge checks when archive consumes what it changes —
  in its design and, when it carries one, its task list.

## Roadmap-Backed Milestone Mode

A request naming a milestone — exact id, bare number, or recognizable part of
an id or title — is roadmap-backed: the roadmap, not the request, sets scope.

1. Run `strict-spec-cli roadmap-recommend --milestone <milestone-selector> --create`
   with the selector exactly as the user gave it; the command resolves it and
   reports `resolvedMilestone`. The change is created in the same call that
   recommends it, named after the recommended planned change; the command owns
   resolution, order, dependencies, pauses, and refinement, so its selection is
   authoritative. Never choose among planned changes, rerun it, `propose`, or
   take a name from the request: use `createdChange.name` as `<change-name>`
   everywhere after, because roadmap status matches a change by directory name
   alone.
2. Read only the selected planned change and its owning milestone; carry its
   `summary`, `details`, `depends_on`, and labels forward as intake evidence and
   replayed requirement detail (`--answered-by roadmap`), and link the proposal
   with `--milestone` and `--planned-change`.

**When no planned change comes back, report the reason and stop.** On a null
`createdChange` or a `no-candidate`, `refine-milestone`, or `roadmap-error`
result, report the selector or resolved milestone id, the returned status, and
its `milestoneCandidates` or named blockers — a selector matching no milestone
or several, an incomplete dependency, a paused milestone, a milestone awaiting
refinement, or invalid roadmap state. Never select a planned change by hand,
fall back to a standalone proposal, or add `--allow-unrefined`, which is the
human's decision to take.

A request naming no milestone is a standalone proposal and never runs
`roadmap-recommend`; whole-roadmap selection belongs to
`strict-roadmap-recommend`.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Determine the mode and change name** — a milestone selector means
   roadmap-backed mode above, whose planned change supplies scope and name;
   otherwise use the user's kebab-case name or derive one from the request.

2. **Load context** — read `.strict-spec-driven/config.yaml`, the spec index,
   and every main spec the change may touch (for a technical change, confirm no
   requirement is implicated); the standards `tech-status` shows govern the
   touched code, whose MUST rules bind and SHOULD rules are the default; and the
   lessons `lesson-status --category <category>` ranks, matched by
   `applies_when` — warnings, not rules, weighted by occurrence count. Then run
   the interrogation, scene questions, and intake gate above. Done when every
   gap is an answer or an open question.

3. **Scaffold the change** — `propose <change-name>`, unless roadmap-backed
   `--create` already made it.

4. **Generate `proposal.yaml`, `design.yaml`, and `questions.yaml`** — the
   proposal states what, why, scope, and unchanged behavior in observable
   terms; the design records approach, decisions, alternatives, and risks,
   citing a shaping standard in a decision's rationale, justifying any SHOULD
   deviation as a decision, and raising a would-be MUST violation as an open
   question. Questions carry intake gaps open and given answers resolved.

5. **Generate `tasks.yaml` with one CLI invocation per task** — only when the
   work spans sessions or needs a durable checklist; otherwise skip this step.
   `verify` and `archive` never require a task list, and the configured
   regression command — recorded by `evidence-run` where the project opts in —
   is the proof that tests ran. Read `strict-spec-cli generate <change-name> tasks --help --json`
   first; it owns the argument semantics. Each task is one
   `generate <change-name> tasks` invocation opened
   by a valueless section selector — `--implementation`, `--testing`, or
   `--verification` — owning the fields after it. Restating a task merges only
   the fields passed. Task order is the order `apply` walks: a task that must
   run before existing pending work is placed with `--before` or `--after`,
   never appended. Testing tasks carry a runnable command; testing gates are
   optional legacy references. `valid` without `ready` is a successful,
   incomplete write.
   Done when every scoped edit, test, and validation command has a task.

6. **Author the delta scene** — for user-observable behavior, as the scene
   routing above directs; skip for a technical change.

7. **Generate strict YAML delta specs only when specs change** — one
   `generate <change-name> delta-spec` invocation per target spec carrying every
   operation for it, so the files mirror the main spec paths; prefer `MODIFIED`
   when correcting an existing requirement. Scenarios and requirements are
   added incrementally and removed by id through the same command, never
   rebuilt (`strict-spec-cli generate <change-name> delta-spec --help --json`).
   Delta tech takes the same shape: one invocation per altered standard
   (`schema-show delta-tech`).

8. **Run the proposal checkpoint** — before validation, self-check every change
   artifact against the request, main specs, standards, and project
   constraints for decision-ready detail in scope, unchanged behavior, design
   decisions, task coverage, unresolved-question impact, delta spec scenarios
   (or the justified absence of a delta spec), and delta tech use. Fix safe
   in-scope documentation gaps by rerunning `generate`; never expand scope or
   answer a human question here — record it in `questions.yaml`.

9. **Validate** — `ready <change-name>` is the proposal-handoff gate: fix every
   structural blocker it names, leaving open questions recorded for the next
   skill. `verify <change-name>` then checks schema and shape; pending-task
   diagnostics are expected at proposal time.

10. **Hand off** — summarize scope, key decisions, checkpoint refinements, task
    count when a task list exists, unchanged behavior, and open questions, and recommend
    `strict-spec-auto` without invoking it; open questions are resolved through
    `strict-spec-auto` or `strict-spec-apply` before coding starts.

## Rules

- Never implement, pause for confirmation, resolve ambiguity by guessing, or
  auto-invoke `strict-spec-auto`.
- Ask the scene questions in every proposal and never invent an actor flow; a
  standard that must change travels as delta tech, never as a live edit.
