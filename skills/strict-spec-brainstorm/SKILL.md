---
name: strict-spec-brainstorm
description: Discuss and shape a strict YAML change from a rough idea, then after explicit confirmation scaffold the proposal artifacts.
metadata:
  skill_id: strict_spec_brainstorm
  author: strict-spec-driven
  type: agent_skill
  version: 1.0.0
---

Shape a rough idea into a decision-ready strict change through discussion, and
scaffold its proposal artifacts only after the user explicitly confirms the
summary.

## This Skill's Commands

```yaml
check-workflow-state: strict-spec-cli check-workflow-state
tech-status: strict-spec-cli tech-status
lesson-status: strict-spec-cli lesson-status [--category <category>]
propose: strict-spec-cli propose <change-name>
generate: strict-spec-cli generate <change-name> <proposal|design|questions|tasks|delta-spec|delta-tech> --<named-args>
generate-delta-scene: strict-spec-cli generate <change-name> delta-scene --<named-args>
scene-status: strict-spec-cli scene-status [--area <area>] [--scene <scene-id>]
ready: strict-spec-cli ready <change-name>
verify: strict-spec-cli verify <change-name>
```

## CLI-Only YAML Authoring Protocol

This skill writes `change-planning-state`, `change-delta-state`, `scene-state`.
Before its first mutation, run
`strict-spec-cli yaml-authoring-protocol <artifact-kind>` for each kind and
follow it, including its rule to stop and report a missing command rather than
work around it; validate the result with `strict-spec-cli verify <change-name>`.

## Preferred Human Language

Write user-facing and generated operator-facing text in the human language named
by `preferred_human_language` in `.strict-spec-driven/config.yaml`, unless the
active user message asks otherwise.

## Delegated Procedures

Each procedure below is owned by the skill named beside it, whose guidance is
authoritative; follow it at the step that needs it, however the running harness
loads it.

- requirement-interrogation: owned by `strict-spec-propose`
- scene-first-routing: owned by `strict-spec-propose`
- change-intake-gate: owned by `strict-spec-propose`
- spec-artifact-routing: owned by `strict-spec-propose`
- delta-artifact-authoring: owned by `strict-spec-propose`
- task-list-authoring: owned by `strict-spec-propose`

Delegation moves where a procedure is stated, never whether it runs: every gate
below still binds, and a delegated procedure that cannot be followed stops the
run. What brainstorming adds: the change-intake gate runs before this skill's
own confirmation checkpoint, not only before implementation handoff, because a
summary the user confirms is already a commitment.

## Steps

Before any other step, run `strict-spec-cli check-workflow-state`. If `.strict-spec-driven/` is
missing, stop immediately and tell the user to run `/strict-spec-init`. Do not
run `init` from this skill.

1. **Start from the idea** — what the user wants to achieve, the problem behind
   it, and known constraints; require no change name up front.

2. **Load context early** — read the config, the spec index, and every main
   spec the idea may touch (for a technical change, confirm none is
   implicated); the standards `tech-status` shows apply; and the lessons
   `lesson-status --category <category>` ranks, matched by `applies_when` —
   warnings weighted by occurrence, not rules. Run the delegated
   change-intake-gate from that evidence so the user is never asked what the
   repository already answers.

3. **Converge until decision-ready** — through discussion, settle:
   - the problem, outcome, trigger, non-goals, and intended reading, asked with
     the delegated requirement-interrogation procedure; only the requester can
     answer them
   - the situation, asked with the delegated scene-first-routing procedure
     before any requirement is discussed
   - scope in and out, unchanged behavior, tradeoffs, and risks, with
     standards' MUST rules as hard constraints and SHOULD rules as defaults
   - which spec areas change, or why none does, decided with the delegated
     spec-artifact-routing procedure
   - what still needs a human answer before implementation

4. **Confirm the proposal summary** — present the kebab-case change name (the
   user's, if given), goal and scope, expected spec areas or the technical-only
   rationale for none, settled decisions, and open questions. Scaffold nothing
   until the user explicitly confirms; on revisions, keep brainstorming and
   re-summarize.

5. **Scaffold and populate** — after confirmation, `propose <change-name>`,
   then generate the proposal, design, and questions from the confirmed
   summary (`strict-spec-cli generate <change-name> <artifact> --help --json`); for work spanning
   sessions, populate the optional `tasks.yaml` with the delegated
   task-list-authoring procedure; author the delta scene
   (after `scene-status`), delta specs, and delta tech with the delegated
   delta-artifact-authoring procedure, only where routing called for them.

6. **Run the proposal checkpoint** — before validation, check every change
   artifact against the confirmed brainstorm summary, main specs, standards,
   and project constraints for decision-ready detail in scope, unchanged
   behavior, design decisions, task coverage, unresolved-question impact, delta
   spec scenarios (or the justified absence of a delta spec), and delta tech
   use. Fix safe in-scope documentation gaps through `generate`; record a human
   question rather than answering it, and return to step 4 if scope changes.

7. **Validate** — `ready <change-name>` is the handoff gate and
   `verify <change-name>` the schema check; fix safe structural issues, and
   treat pending-task diagnostics as expected at proposal time.

8. **Hand off** — summarize scope, decisions, whether delta specs are present
   or deliberately absent, checkpoint refinements, task count, unchanged
   behavior, and open questions; open questions stop implementation until the
   user resolves them.

## Rules

- Implement no code, and scaffold nothing until the user explicitly confirms
  the summary and change name.
- Record ambiguity in `questions.yaml` rather than guessing.
