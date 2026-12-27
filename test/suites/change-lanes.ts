import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { cli, formatLocalDateStamp, loadDistModule, ROOT, TestContext } from "../support/harness.js";

type Diagnostic = { source: string; artifactPath: string; message: string };
type CheckResult = { status: number | null; diagnostics: Diagnostic[]; raw: string };

const LANES = "[req:cli-change-lifecycle#cli-change-lanes-light-and-full]";
const VERIFY_READS = "[req:cli-change-lifecycle#cli-verify-reads-active-change-artifacts]";
const SEEDS = "[req:cli-generation#cli-propose-seeds-requirement-questions]";
const INTAKE = "[req:cli-change-lifecycle#cli-ready-requirement-intake-diagnostics]";
const ENFORCEABLE = "[req:cli-change-lifecycle#cli-requirement-questions-remain-enforceable-workflow-state]";
const READINESS = "[req:cli-change-lifecycle#cli-question-gate-readiness-validation]";
const INTERROGATION = "[req:contracts-yaml-artifacts#proposal-skills-requirement-interrogation-pass]";

const CANONICAL_IDS = [
  "requirement-problem",
  "requirement-outcome",
  "requirement-trigger",
  "requirement-non-goals",
  "requirement-interpretation",
];

const PROPOSAL_ARGS = [
  "--what", "Tidy the release script.", "--why", "It repeats itself.",
  "--in", "scripts/release.sh", "--out", "Release behavior", "--unchanged", "Every release step and its output",
];

function freshProject(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-change-lanes-"));
  cli(["init"], { cwd: root });
  return root;
}

function check(root: string, command: "verify" | "ready", change: string): CheckResult {
  const result = cli([command, change], { cwd: root });
  const parsed = JSON.parse(result.stdout) as { diagnostics: Diagnostic[] };
  return { status: result.status, diagnostics: parsed.diagnostics, raw: result.stdout + result.stderr };
}

type ParseYaml = (text: string, options: { source: string }) => unknown;
let parseYaml: ParseYaml;

type QuestionEntry = { id?: string; kind?: string };
function questionIds(root: string, change: string): { open: string[]; resolved: string[]; requirementKinds: number } {
  const source = path.join(root, ".strict-spec-driven", "changes", change, "questions.yaml");
  const artifact = parseYaml(readFileSync(source, "utf8"), { source }) as { open?: QuestionEntry[]; resolved?: QuestionEntry[] };
  const entries = [...(artifact.open ?? []), ...(artifact.resolved ?? [])];
  return {
    open: (artifact.open ?? []).map((entry) => String(entry.id)),
    resolved: (artifact.resolved ?? []).map((entry) => String(entry.id)),
    requirementKinds: entries.filter((entry) => entry.kind === "requirement").length,
  };
}

function questionsExist(root: string, change: string): boolean {
  return existsSync(path.join(root, ".strict-spec-driven", "changes", change, "questions.yaml"));
}

function proposalLane(root: string, change: string): string | undefined {
  const source = path.join(root, ".strict-spec-driven", "changes", change, "proposal.yaml");
  const artifact = parseYaml(readFileSync(source, "utf8"), { source }) as { change?: { lane?: string } };
  return artifact.change?.lane;
}

function changeExists(root: string, change: string): boolean {
  return existsSync(path.join(root, ".strict-spec-driven", "changes", change));
}

export async function runChangeLanesSuite(context: TestContext): Promise<void> {
  context.section("Light and full change lanes");
  ({ parseYamlDocument: parseYaml } = await loadDistModule<{ parseYamlDocument: ParseYaml }>("yaml.js"));

  // A light change needs only a proposal, and archive accepts it as such.
  const light = freshProject();
  try {
    const proposal = cli(["generate", "tidy-release", "proposal", "--lane", "light", ...PROPOSAL_ARGS], { cwd: light });
    const proposalText = readFileSync(path.join(light, ".strict-spec-driven", "changes", "tidy-release", "proposal.yaml"), "utf8");
    const ready = check(light, "ready", "tidy-release");
    const verify = check(light, "verify", "tidy-release");
    context.assert(
      proposal.status === 0
        && /^  lane: light$/m.test(proposalText)
        && ready.status === 0 && ready.diagnostics.length === 0
        && verify.status === 0 && verify.diagnostics.length === 0,
      `${LANES} a light change with only a proposal passes ready and verify with no missing-artifact, missing-delta-spec, or requirement_intake diagnostic`,
      proposal.stderr + ready.raw + verify.raw,
    );
    context.assert(
      verify.status === 0 && !verify.diagnostics.some((diagnostic) => diagnostic.source === "missing_artifact"),
      `${VERIFY_READS} verify does not require design.yaml or questions.yaml for a light change`,
      verify.raw,
    );
    context.assert(
      ready.status === 0 && !ready.diagnostics.some((diagnostic) => diagnostic.message.includes("delta spec")),
      `${READINESS} ready accepts the light lane as the explicit no-delta-spec decision`,
      ready.raw,
    );

    const modify = cli(["modify", "tidy-release"], { cwd: light });
    context.assert(
      modify.status === 0
        && modify.stdout.includes("tidy-release/design.yaml (optional; not authored)")
        && modify.stdout.includes("tidy-release/questions.yaml (optional; not authored)"),
      `${LANES} modify lists a light change's absent design and questions as optional rather than missing`,
      modify.stdout + modify.stderr,
    );

    // Present optional artifacts are still validated in full: a schema-invalid design blocks.
    const designPath = path.join(light, ".strict-spec-driven", "changes", "tidy-release", "design.yaml");
    writeFileSync(designPath, "schema: strict-spec-driven/change-design/v1\nschema_version: 1\nartifact_type: change_design\nnot_a_design_field: true\n", "utf8");
    const invalidDesign = check(light, "verify", "tidy-release");
    const refusedArchive = cli(["archive", "tidy-release"], { cwd: light });
    rmSync(designPath);
    context.assert(
      invalidDesign.status === 1
        && invalidDesign.diagnostics.some((diagnostic) => diagnostic.artifactPath.endsWith("tidy-release/design.yaml"))
        && refusedArchive.status !== 0
        && changeExists(light, "tidy-release"),
      `${LANES} a light change's design.yaml, when present, is validated in full and an invalid one blocks verify and archive`,
      invalidDesign.raw + refusedArchive.stderr,
    );

    const kept = cli(["generate", "tidy-release", "proposal", "--what", "Also tidy its comments."], { cwd: light });
    const keptText = readFileSync(path.join(light, ".strict-spec-driven", "changes", "tidy-release", "proposal.yaml"), "utf8");
    const archived = cli(["archive", "tidy-release"], { cwd: light });
    context.assert(
      kept.status === 0
        && /^  lane: light$/m.test(keptText)
        && archived.status === 0
        && !changeExists(light, "tidy-release")
        && existsSync(path.join(light, ".strict-spec-driven", "changes", "archive", `${formatLocalDateStamp()}-tidy-release`, "proposal.yaml")),
      `${LANES} a proposal edit without --lane keeps the recorded lane, and archive needs only proposal.yaml for a light change`,
      kept.stderr + archived.stdout + archived.stderr,
    );
  } finally {
    rmSync(light, { recursive: true, force: true });
  }

  // A light change seeds no requirement questions; a delta spec or scene blocks it; the upgrade
  // seeds the missing canonical questions in the same write and keeps what was recorded.
  const upgrade = freshProject();
  try {
    cli(["generate", "tidy-release", "proposal", "--lane", "light", ...PROPOSAL_ARGS], { cwd: upgrade });

    // The upgrade and its seeding are one committed write: a rejected upgrade writes neither.
    const failedUpgrade = cli(["generate", "tidy-release", "proposal", "--lane", "full", "--status", "bogus"], { cwd: upgrade });
    context.assert(
      failedUpgrade.status === 1
        && proposalLane(upgrade, "tidy-release") === "light"
        && !questionsExist(upgrade, "tidy-release"),
      `${LANES} a rejected upgrade leaves the proposal light and writes no questions.yaml`,
      failedUpgrade.stdout + failedUpgrade.stderr,
    );
    cli(["propose", "fresh-upgrade"], { cwd: upgrade });
    cli(["generate", "fresh-upgrade", "proposal", "--lane", "light", ...PROPOSAL_ARGS], { cwd: upgrade });
    const freshUpgrade = cli(["generate", "fresh-upgrade", "proposal", "--lane", "full"], { cwd: upgrade });
    const freshJson = JSON.parse(freshUpgrade.stdout) as { companionArtifacts?: Array<{ artifact: string; replaced: boolean }> };
    const freshQuestions = questionIds(upgrade, "fresh-upgrade");
    context.assert(
      freshUpgrade.status === 0
        && proposalLane(upgrade, "fresh-upgrade") === "full"
        && freshJson.companionArtifacts?.[0]?.artifact === "questions"
        && freshJson.companionArtifacts[0].replaced === false
        && JSON.stringify(freshQuestions.open) === JSON.stringify(CANONICAL_IDS)
        && freshQuestions.requirementKinds === 5,
      `${LANES} upgrading a light change that has no questions.yaml creates it holding exactly the five canonical questions open`,
      freshUpgrade.stdout + freshUpgrade.stderr,
    );
    context.assert(
      freshQuestions.requirementKinds === 5 && freshQuestions.resolved.length === 0,
      `${ENFORCEABLE} upgrading a light change to full creates the canonical requirement questions as open workflow state`,
    );
    cli(["cancel", "fresh-upgrade"], { cwd: upgrade });

    const question = cli(["generate", "tidy-release", "questions", "--open", "release-window", "--question", "Which release window?", "--context", "The tidy must not land mid-release."], { cwd: upgrade });
    const lightQuestions = questionIds(upgrade, "tidy-release");
    context.assert(
      question.status === 0
        && JSON.stringify(lightQuestions.open) === JSON.stringify(["release-window"])
        && lightQuestions.requirementKinds === 0,
      `${SEEDS} creating questions.yaml for a light change records only the given question and no requirement-kind entry`,
      question.stdout + question.stderr,
    );
    context.assert(
      !check(upgrade, "ready", "tidy-release").diagnostics.some((diagnostic) => diagnostic.source === "requirement_intake"),
      `${INTAKE} ready reports no requirement_intake diagnostic for a light change without canonical requirement questions`,
    );

    const delta = cli([
      "generate", "tidy-release", "delta-spec", "--target-spec", "sample-spec", "--operation", "ADDED",
      "--requirement", "release-script-is-tidy", "--strength", "SHOULD", "--statement", "The release script SHOULD be tidy.",
    ], { cwd: upgrade });
    const blockedVerify = check(upgrade, "verify", "tidy-release");
    const blockedReady = check(upgrade, "ready", "tidy-release");
    const laneDiagnostic = blockedVerify.diagnostics.find((diagnostic) => diagnostic.source === "change_lane");
    context.assert(
      delta.status === 0
        && blockedVerify.status === 1
        && laneDiagnostic !== undefined
        && laneDiagnostic.artifactPath.endsWith("/changes/tidy-release/specs/sample-area.yaml")
        && laneDiagnostic.message.includes("strict-spec-cli generate tidy-release proposal --lane full")
        && laneDiagnostic.message.includes("strict-spec-cli generate tidy-release delta-spec --target-spec <spec-id> --delete")
        && blockedReady.status === 1
        && blockedReady.raw.includes('"command":"strict-spec-cli generate tidy-release proposal --lane full"')
        && blockedReady.diagnostics.some((diagnostic) => diagnostic.source === "change_lane"),
      `${LANES} verify and ready block a light change holding a delta spec with a change_lane diagnostic naming the delta and the upgrade command`,
      delta.stderr + blockedVerify.raw,
    );

    const upgraded = cli(["generate", "tidy-release", "proposal", "--lane", "full"], { cwd: upgrade });
    const upgradedJson = JSON.parse(upgraded.stdout) as { companionArtifacts?: Array<{ artifact: string }> };
    const upgradedQuestions = questionIds(upgrade, "tidy-release");
    const upgradedText = readFileSync(path.join(upgrade, ".strict-spec-driven", "changes", "tidy-release", "proposal.yaml"), "utf8");
    const afterUpgrade = check(upgrade, "ready", "tidy-release");
    context.assert(
      upgraded.status === 0
        && /^  lane: full$/m.test(upgradedText)
        && upgradedJson.companionArtifacts?.[0]?.artifact === "questions"
        && JSON.stringify(upgradedQuestions.open) === JSON.stringify(["release-window", ...CANONICAL_IDS])
        && upgradedQuestions.requirementKinds === 5
        && !afterUpgrade.diagnostics.some((diagnostic) => diagnostic.source === "change_lane")
        && afterUpgrade.diagnostics.some((diagnostic) => diagnostic.source === "requirement_intake"),
      `${LANES} upgrading to full records the lane and seeds the five canonical questions open while keeping the recorded question, and ready then asks for them`,
      upgraded.stdout + upgraded.stderr + afterUpgrade.raw,
    );

    const reupgraded = cli(["generate", "tidy-release", "proposal", "--lane", "full"], { cwd: upgrade });
    context.assert(
      reupgraded.status === 0 && !("companionArtifacts" in JSON.parse(reupgraded.stdout)),
      `${LANES} a repeated upgrade with every canonical question recorded writes no questions.yaml`,
      reupgraded.stdout,
    );
  } finally {
    rmSync(upgrade, { recursive: true, force: true });
  }

  // Recording light on a change that holds canonical questions keeps them, keeps them blocking while
  // open, and keeps holding their answers to the requester-attribution rule.
  const downgrade = freshProject();
  try {
    cli(["generate", "tidy-release", "proposal", ...PROPOSAL_ARGS], { cwd: downgrade });
    cli(["generate", "tidy-release", "design", "--decision", "no-delta-spec", "--decision-text", "No requirement changes.", "--rationale", "Script tidy only."], { cwd: downgrade });
    cli(["generate", "tidy-release", "questions", "--open", "seed-only", "--question", "Seed?", "--context", "Creates the seeded file."], { cwd: downgrade });
    cli(["generate", "tidy-release", "questions", "--remove-question", "seed-only"], { cwd: downgrade });
    const seededOnly = questionIds(downgrade, "tidy-release");
    const downgraded = cli(["generate", "tidy-release", "proposal", "--lane", "light"], { cwd: downgrade });
    const keptQuestions = questionIds(downgrade, "tidy-release");
    const openReady = check(downgrade, "ready", "tidy-release");
    const removal = cli(["generate", "tidy-release", "questions", "--remove-question", "requirement-problem"], { cwd: downgrade });
    context.assert(
      JSON.stringify(seededOnly.open) === JSON.stringify(CANONICAL_IDS)
        && downgraded.status === 0
        && JSON.stringify(keptQuestions) === JSON.stringify(seededOnly)
        && openReady.status === 1
        && openReady.diagnostics.some((diagnostic) => diagnostic.source === "open_questions")
        && removal.status !== 0,
      `${ENFORCEABLE} recording light keeps the canonical questions, which still block while open and cannot be removed`,
      downgraded.stderr + openReady.raw + removal.stderr,
    );

    const assumed = cli([
      "generate", "tidy-release", "questions",
      ...CANONICAL_IDS.flatMap((id) => ["--resolve", id, "--answer", "Guessed by the agent.", "--answered-by", "assumption"]),
    ], { cwd: downgrade });
    const assumedReady = check(downgrade, "ready", "tidy-release");
    context.assert(
      assumed.status === 0
        && assumedReady.status === 1
        && assumedReady.diagnostics.filter((diagnostic) => diagnostic.source === "requirement_intake").length === 5,
      `${INTAKE} a light change still reports requirement_intake for each canonical answer it records as an assumption`,
      assumed.stderr + assumedReady.raw,
    );
  } finally {
    rmSync(downgrade, { recursive: true, force: true });
  }

  // A delta scene blocks the light lane just as a delta spec does.
  const scene = freshProject();
  try {
    cli(["generate", "tidy-release", "proposal", "--lane", "light", ...PROPOSAL_ARGS], { cwd: scene });
    const deltaScene = cli([
      "generate", "tidy-release", "delta-scene", "--target-scene", "operator-cuts-release", "--title", "An operator cuts a release",
      "--area", "release", "--actor", "Operator", "--role", "Runs the release script.", "--precondition", "The tree is clean.",
      "--operation", "ADDED", "--step", "run-script", "--action", "The operator runs the release script.",
      "--no-coverage-reason", "Fixture scene for the lane gate.",
    ], { cwd: scene });
    const blocked = check(scene, "verify", "tidy-release");
    const blockedReady = check(scene, "ready", "tidy-release");
    context.assert(
      deltaScene.status === 0
        && blockedReady.status === 1
        && blockedReady.diagnostics.some((diagnostic) => diagnostic.source === "change_lane")
        && blocked.status === 1
        && blocked.diagnostics.some((diagnostic) =>
          diagnostic.source === "change_lane"
          && diagnostic.artifactPath.includes("/changes/tidy-release/scenes/")
          && diagnostic.message.includes("a delta scene")
          && diagnostic.message.includes("delta-scene --target-scene <scene-id> --delete")),
      `${LANES} verify and ready block a light change holding a delta scene, naming the delta-scene delete command`,
      deltaScene.stdout + deltaScene.stderr + blocked.raw,
    );
  } finally {
    rmSync(scene, { recursive: true, force: true });
  }

  // A change that never records a lane keeps every full-lane gate.
  const full = freshProject();
  try {
    const invalid = cli(["generate", "tidy-release", "proposal", "--lane", "medium", ...PROPOSAL_ARGS], { cwd: full });
    context.assert(
      invalid.status === 1
        && invalid.stderr.includes("invalid --lane 'medium'; lane must be one of: light, full")
        && !changeExists(full, "tidy-release"),
      `${LANES} an unknown lane is rejected naming light and full, and nothing is written`,
      invalid.stdout + invalid.stderr,
    );

    cli(["generate", "tidy-release", "proposal", ...PROPOSAL_ARGS], { cwd: full });
    const proposalText = readFileSync(path.join(full, ".strict-spec-driven", "changes", "tidy-release", "proposal.yaml"), "utf8");
    const verify = check(full, "verify", "tidy-release");
    const ready = check(full, "ready", "tidy-release");
    const archive = cli(["archive", "tidy-release"], { cwd: full });
    context.assert(
      !proposalText.includes("lane:")
        && verify.status === 1
        && verify.diagnostics.filter((diagnostic) => diagnostic.source === "missing_artifact")
          .map((diagnostic) => path.basename(diagnostic.artifactPath)).sort().join(",") === "design.yaml,questions.yaml"
        && ready.diagnostics.some((diagnostic) => diagnostic.message.includes("no delta spec"))
        && archive.status !== 0
        && changeExists(full, "tidy-release"),
      `${LANES} a proposal recording no lane keeps the full-lane gates: required design and questions, the missing-delta-spec diagnostic, and a refused archive`,
      verify.raw + ready.raw + archive.stderr,
    );
    context.assert(
      verify.diagnostics.some((diagnostic) => diagnostic.source === "missing_artifact" && diagnostic.artifactPath.endsWith("questions.yaml")),
      `${VERIFY_READS} verify still requires design.yaml and questions.yaml for a change recording no lane`,
      verify.raw,
    );

    const seeded = cli(["generate", "tidy-release", "questions", "--open", "release-window", "--question", "Which window?", "--context", "Timing."], { cwd: full });
    const fullQuestions = questionIds(full, "tidy-release");
    const fullReady = check(full, "ready", "tidy-release");
    context.assert(
      seeded.status === 0
        && CANONICAL_IDS.every((id) => fullQuestions.open.includes(id))
        && fullQuestions.requirementKinds === 5,
      `${SEEDS} creating questions.yaml for a change recording no lane seeds the five canonical requirement questions`,
      seeded.stdout + seeded.stderr,
    );
    context.assert(
      fullReady.diagnostics.filter((diagnostic) => diagnostic.source === "requirement_intake").length === 5,
      `${INTAKE} ready reports requirement_intake diagnostics for each unanswered canonical question of a full-lane change`,
      fullReady.raw,
    );
  } finally {
    rmSync(full, { recursive: true, force: true });
  }

  const propose = readFileSync(path.join(ROOT, "skills", "strict-spec-propose", "SKILL.md"), "utf8");
  const laneSection = propose.split("## Change Lane")[1]?.split("\n## ")[0] ?? "";
  const bugfix = readFileSync(path.join(ROOT, "skills", "strict-spec-bugfix", "SKILL.md"), "utf8");
  const auto = readFileSync(path.join(ROOT, "skills", "strict-spec-auto", "SKILL.md"), "utf8");
  context.assert(
    laneSection.includes("`generate <change-name> proposal --lane light`")
      && laneSection.includes("`generate <change-name> proposal --lane full`")
      && laneSection.includes("skip the interrogation")
      && propose.indexOf("## Change Lane") < propose.indexOf("## Requirement Interrogation")
      && bugfix.includes("- change-lane: owned by `strict-spec-propose`")
      && auto.includes("- change-lane: owned by `strict-spec-propose`")
      && auto.includes("for a full-lane change follow the delegated\n   requirement-interrogation procedure"),
    `${INTERROGATION} proposal-oriented skills decide the lane before authoring, interrogate only full-lane changes, and upgrade a light change that needs a delta`,
  );
}
