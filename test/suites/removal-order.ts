import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { cli, loadDistModule, TestContext } from "../support/harness.js";

const ORDER = "[req:cli-foundation#cli-generate-removals-match-recorded-entries]";
const ROADMAP = "[req:roadmap-domain-behavior#roadmap-milestone-entries-are-individually-removable]";

type ParseYaml = (text: string, options: { source: string }) => unknown;
let parseYaml: ParseYaml;

function freshProject(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "strict-removal-order-"));
  cli(["init"], { cwd: root });
  return root;
}

function readArtifact<T>(root: string, relativePath: string): { text: string; value: T } {
  const source = path.join(root, ".strict-spec-driven", relativePath);
  const text = readFileSync(source, "utf8");
  return { text, value: parseYaml(text, { source }) as T };
}

type Proposal = { summary: { what: string[]; why: string[] }; scope: { in: string[]; out: string[] }; unchanged_behavior: string[] };
type Design = { approach: string[]; risks?: string[]; alternatives?: Array<{ option: string; reason: string }> };
type Milestone = { risks?: string[]; notes?: string[]; intake_questions?: Array<{ id: string }> };

export async function runRemovalOrderSuite(context: TestContext): Promise<void> {
  context.section("generate removals match recorded entries before new entries are appended");
  ({ parseYamlDocument: parseYaml } = await loadDistModule<{ parseYamlDocument: ParseYaml }>("yaml.js"));

  const root = freshProject();
  try {
    const proposalPath = "changes/reword/proposal.yaml";
    const seeded = cli(["generate", "reword", "proposal",
      "--what", "Lines measured 2203 before.", "--why", "Skills are long.",
      "--in", "skills/a scope", "--out", "Nothing else", "--unchanged", "Behavior stays put"], { cwd: root });
    context.assert(seeded.status === 0, "removal-order setup writes the proposal", seeded.stderr);

    // The replacement shares the removal substring; before the fix this matched both entries.
    const replaced = cli(["generate", "reword", "proposal",
      "--remove-what", "measured 2203", "--what", "Lines measured 2203 before and 2188 after.",
      "--remove-in", "skills/a", "--in", "skills/a and skills/b scope",
      "--remove-unchanged", "stays put", "--unchanged", "Behavior stays put everywhere",
      "--remove-why", "are long", "--why", "Skills are long and repetitive.",
      "--remove-out", "Nothing else", "--out", "Nothing else changes"], { cwd: root });
    const proposal = readArtifact<Proposal>(root, proposalPath).value;
    context.assert(
      replaced.status === 0
        && proposal.summary.what.length === 1
        && proposal.summary.what[0] === "Lines measured 2203 before and 2188 after.",
      `${ORDER} generate proposal replaces the sole summary.what entry with one sharing the removal substring`,
    );
    context.assert(
      proposal.scope.in.length === 1 && proposal.scope.in[0] === "skills/a and skills/b scope"
        && proposal.unchanged_behavior.length === 1 && proposal.unchanged_behavior[0] === "Behavior stays put everywhere"
        && JSON.stringify(proposal.summary.why) === JSON.stringify(["Skills are long and repetitive."])
        && JSON.stringify(proposal.scope.out) === JSON.stringify(["Nothing else changes"]),
      `${ORDER} generate proposal list removals ignore entries appended by the same invocation`,
    );

    // A removal still has to name exactly one recorded entry; new entries never count as candidates.
    const designSeeded = cli(["generate", "reword", "design", "--approach", "Measure the lines.",
      "--risk", "The fingerprint misses ignored files.", "--risk", "A fingerprint changes on comment edits.",
      "--alternative", "Keep the old order.", "--reason", "It forces artificial substrings."], { cwd: root });
    context.assert(designSeeded.status === 0, "removal-order setup writes the design", designSeeded.stderr);
    const designPath = "changes/reword/design.yaml";
    const designBefore = readArtifact<Design>(root, designPath).text;
    const ambiguous = cli(["generate", "reword", "design", "--remove-risk", "fingerprint"], { cwd: root });
    context.assert(
      ambiguous.status !== 0
        && (ambiguous.stdout + ambiguous.stderr).includes("The fingerprint misses ignored files.")
        && (ambiguous.stdout + ambiguous.stderr).includes("A fingerprint changes on comment edits.")
        && readArtifact<Design>(root, designPath).text === designBefore,
      `${ORDER} generate design refuses a removal matching several recorded entries and leaves design.yaml unchanged`,
    );
    const absent = cli(["generate", "reword", "design", "--remove-risk", "brand new", "--risk", "A brand new risk."], { cwd: root });
    context.assert(
      absent.status !== 0 && readArtifact<Design>(root, designPath).text === designBefore,
      `${ORDER} generate design refuses a removal that matches only an entry appended by the same invocation`,
    );
    const designReplaced = cli(["generate", "reword", "design",
      "--remove-risk", "misses ignored", "--risk", "The fingerprint misses ignored and untracked files.",
      "--remove-approach", "Measure the lines", "--approach", "Measure the lines per skill."], { cwd: root });
    const design = readArtifact<Design>(root, designPath).value;
    context.assert(
      designReplaced.status === 0
        && design.approach.length === 1 && design.approach[0] === "Measure the lines per skill."
        && (design.risks ?? []).includes("The fingerprint misses ignored and untracked files.")
        && !(design.risks ?? []).includes("The fingerprint misses ignored files.")
        && (design.risks ?? []).includes("A fingerprint changes on comment edits."),
      `${ORDER} generate design replaces approach and risk entries with ones sharing the removal substring`,
    );
    const alternativeReplaced = cli(["generate", "reword", "design",
      "--remove-alternative", "old order", "--alternative", "Keep the old order for ids only.", "--reason", "Ids never share substrings."], { cwd: root });
    const alternatives = readArtifact<Design>(root, designPath).value.alternatives ?? [];
    context.assert(
      alternativeReplaced.status === 0
        && alternatives.length === 1 && alternatives[0]?.option === "Keep the old order for ids only.",
      `${ORDER} generate design replaces an alternative with one whose option shares the removal substring`,
      alternativeReplaced.stderr,
    );

    // roadmap-generate milestone merges its lists the same way.
    const created = cli(["roadmap-generate", "milestone", "--id", "followups", "--title", "Follow-ups", "--goal", "Fix things.",
      "--intake-question", "scope|What is covered?|Planning needs a boundary|Scope|Cover the named work",
      "--risk", "A slow suite lengthens the loop."], { cwd: root });
    const milestoneReplaced = cli(["roadmap-generate", "milestone", "--id", "followups",
      "--remove-risk", "slow suite", "--risk", "A slow suite lengthens every evidence run."], { cwd: root });
    const milestonePath = "roadmap/milestones/followups.yaml";
    const milestone = readArtifact<Milestone>(root, milestonePath).value;
    context.assert(
      created.status === 0 && milestoneReplaced.status === 0
        && JSON.stringify(milestone.risks) === JSON.stringify(["A slow suite lengthens every evidence run."]),
      `${ROADMAP} roadmap-generate milestone removes the recorded risk and records the replacement sharing its substring`,
      created.stderr + milestoneReplaced.stderr,
    );
    // A hand edit can record the same entry twice; removal collapses the duplicate instead of
    // reporting an ambiguity no substring could resolve.
    const duplicatedText = readArtifact<Milestone>(root, milestonePath).text.replace(
      "  - A slow suite lengthens every evidence run.\n",
      "  - A slow suite lengthens every evidence run.\n  - A slow suite lengthens every evidence run.\n",
    );
    writeFileSync(path.join(root, ".strict-spec-driven", milestonePath), duplicatedText);
    const duplicateRemoved = cli(["roadmap-generate", "milestone", "--id", "followups", "--remove-risk", "every evidence run"], { cwd: root });
    context.assert(
      duplicatedText.split("A slow suite lengthens every evidence run.").length === 3
        && duplicateRemoved.status === 0
        && (readArtifact<Milestone>(root, milestonePath).value.risks ?? []).length === 0,
      `${ROADMAP} roadmap-generate milestone removes a risk recorded twice by one substring`,
      duplicateRemoved.stderr,
    );
    const milestoneBefore = readArtifact<Milestone>(root, milestonePath).text;
    const noteMissing = cli(["roadmap-generate", "milestone", "--id", "followups",
      "--remove-note", "brand new note", "--note", "A brand new note."], { cwd: root });
    context.assert(
      noteMissing.status !== 0 && noteMissing.stderr.includes("--remove-note")
        && readArtifact<Milestone>(root, milestonePath).text === milestoneBefore,
      `${ROADMAP} roadmap-generate milestone refuses a substring removal that matches only an entry appended by the same invocation`,
      noteMissing.stderr,
    );
    const intakeAbsent = cli(["roadmap-generate", "milestone", "--id", "followups", "--remove-intake-question", "no-such-question"], { cwd: root });
    context.assert(
      intakeAbsent.status === 0
        && JSON.stringify(readArtifact<Milestone>(root, milestonePath).value.intake_questions?.map((question) => question.id)) === JSON.stringify(["scope"]),
      `${ROADMAP} roadmap-generate milestone treats removing an unrecorded intake question as a no-op`,
      intakeAbsent.stderr,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
