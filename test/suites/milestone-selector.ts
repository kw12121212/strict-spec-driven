import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "fs";
import os from "os";
import path from "path";
import { cli, formatLocalDateStamp, loadDistModule, ROOT, TestContext } from "../support/harness.js";

type SelectorCandidate = { id: string; title: string; displayOrdinal: number };
type SelectorModule = {
  resolveMilestoneSelector: (
    selector: string,
    milestones: SelectorCandidate[],
  ) => { resolved: boolean; id?: string; matchedBy: string | null; reason?: string; candidates?: SelectorCandidate[] };
};
type RecommendOutput = {
  valid: boolean;
  status: string;
  diagnostics: Array<{ message: string; expected?: string }>;
  recommendation: { id: string; milestone: { id: string } } | null;
  resolvedMilestone?: { selector: string; id: string; title: string; matchedBy: string };
  milestoneCandidates?: SelectorCandidate[];
  detailsCommand: string;
  createdChange?: { name: string } | null;
};

const ROADMAP_DOMAIN = "[req:roadmap-domain-behavior#roadmap-recommend-contract]";
const PROPOSE_GUIDANCE = "[req:cli-foundation#cli-propose-roadmap-backed-guidance]";
const SCRIPTED_SELECTION = "[req:contracts-yaml-artifacts#strict-roadmap-scripted-selection]";

// Roadmap order is creation order. '0001-retired' is created first and then archived, so the
// active milestones below carry display ordinals 1..6 in this list's order, as a real roadmap does
// once earlier milestones leave it. The ids are chosen so every tier has a trap: 'search' is an
// exact id that is also a substring of 'search-api'; '0003-legacy-import' has a numeric prefix equal
// to another milestone's ordinal; the two '0002-' ids tie on prefix; '1' is the archived
// milestone's prefix and an active milestone's ordinal; and '2027' appears in a title but is a number.
const RETIRED = { id: "0001-retired", title: "Retired Groundwork" };
const MILESTONES = [
  { id: "0003-legacy-import", title: "Legacy Import Cleanup" },
  { id: "search", title: "Search UI Polish" },
  { id: "search-api", title: "Search API Hardening" },
  { id: "billing", title: "Billing for 2027" },
  { id: "0002-archive-sweep", title: "Archive Sweep" },
  { id: "0002-audit-trail", title: "Audit Trail" },
];

const plannedChangeOf = (milestoneId: string): string => `${milestoneId.replace(/^\d+-/, "")}-work`;

function seedRoadmap(root: string): void {
  cli(["init"], { cwd: root });
  for (const milestone of [RETIRED, ...MILESTONES]) {
    const created = cli([
      "roadmap-generate", "milestone", "--id", milestone.id, "--title", milestone.title,
      "--goal", `Deliver ${milestone.title}.`,
      "--intake-question", "scope|What does it cover?|Fixture|Scope|Cover the named work only",
    ], { cwd: root });
    if (created.status !== 0) throw new Error(`fixture milestone ${milestone.id}: ${created.stdout}${created.stderr}`);
    const planned = cli([
      "roadmap-generate", "planned-change", "--id", plannedChangeOf(milestone.id), "--milestone", milestone.id,
      "--summary", `Work for ${milestone.title}.`, "--details", `Fixture work owned by ${milestone.id}.`,
    ], { cwd: root });
    if (planned.status !== 0) throw new Error(`fixture planned change for ${milestone.id}: ${planned.stdout}${planned.stderr}`);
  }
  // An archived change named after the planned change completes the retired milestone, which
  // roadmap-archive then moves out of the active roadmap.
  mkdirSync(
    path.join(root, ".strict-spec-driven", "changes", "archive", `${formatLocalDateStamp()}-${plannedChangeOf(RETIRED.id)}`),
    { recursive: true },
  );
  const archived = cli(["roadmap-archive"], { cwd: root });
  if (archived.status !== 0 || !archived.stdout.includes(`"${RETIRED.id}"`)) {
    throw new Error(`fixture roadmap-archive: ${archived.stdout}${archived.stderr}`);
  }
}

function recommend(root: string, ...args: string[]): { status: number | null; json: RecommendOutput; raw: string } {
  const result = cli(["roadmap-recommend", ...args], { cwd: root });
  return { status: result.status, json: JSON.parse(result.stdout) as RecommendOutput, raw: result.stdout + result.stderr };
}

export async function runMilestoneSelectorSuite(context: TestContext): Promise<void> {
  context.section("roadmap-recommend milestone selector resolution");
  const { resolveMilestoneSelector } = await loadDistModule<SelectorModule>("roadmap/selector.js");

  const root = mkdtempSync(path.join(os.tmpdir(), "strict-milestone-selector-"));
  try {
    seedRoadmap(root);
    const status = JSON.parse(cli(["roadmap-status"], { cwd: root }).stdout) as { milestones: SelectorCandidate[] };
    context.assert(
      status.milestones.length === MILESTONES.length
        && MILESTONES.every((milestone, index) =>
          status.milestones.find((entry) => entry.id === milestone.id)?.displayOrdinal === index + 1),
      "the selector fixture archives its first milestone and carries display ordinals 1..6 for the rest",
      JSON.stringify(status.milestones.map((entry) => [entry.id, entry.displayOrdinal])),
    );

    const exact = recommend(root, "--milestone", "search");
    context.assert(
      exact.status === 0
        && exact.json.recommendation?.milestone.id === "search"
        && exact.json.resolvedMilestone?.id === "search"
        && exact.json.resolvedMilestone.matchedBy === "exact-id"
        && exact.json.resolvedMilestone.selector === "search"
        && exact.json.detailsCommand === "strict-spec-cli roadmap-recommend --milestone search --details",
      `${ROADMAP_DOMAIN} an exact id resolves by exact-id even when it is a substring of another milestone id`,
      exact.raw,
    );

    const prefixed = recommend(root, "--milestone", "3");
    const zeroPadded = recommend(root, "--milestone", "0003");
    const ordinal = recommend(root, "--milestone", "4");
    context.assert(
      prefixed.status === 0
        && prefixed.json.resolvedMilestone?.id === "0003-legacy-import"
        && prefixed.json.resolvedMilestone.matchedBy === "id-prefix"
        && zeroPadded.status === 0
        && zeroPadded.json.resolvedMilestone?.id === "0003-legacy-import"
        && ordinal.status === 0
        && ordinal.json.resolvedMilestone?.id === "billing"
        && ordinal.json.resolvedMilestone.matchedBy === "ordinal"
        && ordinal.json.recommendation?.milestone.id === "billing"
        && ordinal.json.detailsCommand === "strict-spec-cli roadmap-recommend --milestone billing --details",
      `${ROADMAP_DOMAIN} a bare number resolves by numeric id prefix ignoring leading zeros before display ordinal, and follow-up commands name the resolved id`,
      prefixed.raw + zeroPadded.raw + ordinal.raw,
    );

    const substring = recommend(root, "--milestone", "HARDENING");
    context.assert(
      substring.status === 0
        && substring.json.resolvedMilestone?.id === "search-api"
        && substring.json.resolvedMilestone.title === "Search API Hardening"
        && substring.json.resolvedMilestone.matchedBy === "substring"
        && substring.json.recommendation?.id === "search-api-work",
      `${ROADMAP_DOMAIN} a mixed-case title substring resolves case-insensitively and scopes the recommendation to that milestone`,
      substring.raw,
    );

    const ambiguousSubstring = recommend(root, "--milestone", "sear", "--create");
    const ambiguousNumber = recommend(root, "--milestone", "2");
    context.assert(
      ambiguousSubstring.status === 1
        && ambiguousSubstring.json.status === "roadmap-error"
        && ambiguousSubstring.json.valid === false
        && ambiguousSubstring.json.recommendation === null
        && ambiguousSubstring.json.createdChange === null
        && JSON.stringify(ambiguousSubstring.json.milestoneCandidates) === JSON.stringify([
          { id: "search", title: "Search UI Polish", displayOrdinal: 2 },
          { id: "search-api", title: "Search API Hardening", displayOrdinal: 3 },
        ])
        && ambiguousSubstring.json.diagnostics.some((diagnostic) =>
          diagnostic.message.includes('"sear" matches 2 milestones by substring') && diagnostic.message.includes("'search-api' (#3"))
        && ambiguousSubstring.json.detailsCommand === "strict-spec-cli roadmap-status"
        && !existsSync(path.join(root, ".strict-spec-driven", "changes", "search-work"))
        && ambiguousNumber.status === 1
        && ambiguousNumber.json.diagnostics.some((diagnostic) => diagnostic.message.includes("by id-prefix"))
        && JSON.stringify(ambiguousNumber.json.milestoneCandidates?.map((entry) => entry.id))
          === JSON.stringify(["0002-archive-sweep", "0002-audit-trail"]),
      `${ROADMAP_DOMAIN} a selector matching several milestones within one tier is refused with the tied candidates' id, title, and ordinal, and creates no change`,
      ambiguousSubstring.raw + ambiguousNumber.raw,
    );

    const year = recommend(root, "--milestone", "2027");
    const unknown = recommend(root, "--milestone", "no-such-milestone");
    context.assert(
      year.status === 1
        && year.json.status === "roadmap-error"
        && year.json.resolvedMilestone === undefined
        && year.json.milestoneCandidates?.length === MILESTONES.length
        && unknown.status === 1
        && unknown.json.status === "roadmap-error"
        && unknown.json.recommendation === null
        && unknown.json.milestoneCandidates?.length === MILESTONES.length
        && unknown.json.diagnostics.some((diagnostic) =>
          diagnostic.message.includes('"no-such-milestone" matches no active milestone')
          && (diagnostic.expected ?? "").includes("case-insensitive substring")),
      `${ROADMAP_DOMAIN} a selector matching nothing lists every active milestone, and a number never falls through to a title substring`,
      year.raw + unknown.raw,
    );

    const archivedById = recommend(root, "--milestone", RETIRED.id);
    const archivedByTitle = recommend(root, "--milestone", "retired");
    const archivedPrefix = recommend(root, "--milestone", "1");
    context.assert(
      archivedById.status === 1
        && archivedById.json.status === "roadmap-error"
        && archivedById.json.milestoneCandidates?.every((entry) => entry.id !== RETIRED.id) === true
        && archivedByTitle.status === 1
        && archivedByTitle.json.status === "roadmap-error"
        && archivedPrefix.status === 0
        && archivedPrefix.json.resolvedMilestone?.id === "0003-legacy-import"
        && archivedPrefix.json.resolvedMilestone.matchedBy === "ordinal",
      `${ROADMAP_DOMAIN} only active milestones are candidates: an archived milestone's id, title, and numeric prefix resolve to nothing of it`,
      archivedById.raw + archivedByTitle.raw + archivedPrefix.raw,
    );

    const unscoped = recommend(root);
    context.assert(
      unscoped.status === 0
        && unscoped.json.recommendation?.milestone.id === "0003-legacy-import"
        && !("resolvedMilestone" in unscoped.json)
        && !("milestoneCandidates" in unscoped.json)
        && unscoped.json.detailsCommand === "strict-spec-cli roadmap-recommend --details",
      `${ROADMAP_DOMAIN} roadmap-recommend without --milestone keeps its global recommendation and output keys`,
      unscoped.raw,
    );

    const deferred = cli(["roadmap-defer", "billing", "--reason", "fixture precondition"], { cwd: root });
    const refusedDeferred = recommend(root, "--milestone", "billing for");
    context.assert(
      deferred.status === 0
        && refusedDeferred.status === 1
        && refusedDeferred.json.resolvedMilestone?.id === "billing"
        && refusedDeferred.json.diagnostics.some((diagnostic) =>
          diagnostic.message.includes("milestone 'billing' is awaiting refinement")
          && diagnostic.message.includes("roadmap-refine billing")),
      `${ROADMAP_DOMAIN} the awaiting-refinement refusal applies to the resolved milestone and names its id`,
      deferred.stdout + deferred.stderr + refusedDeferred.raw,
    );

    const created = recommend(root, "--milestone", "hardening", "--create");
    context.assert(
      created.status === 0
        && created.json.resolvedMilestone?.id === "search-api"
        && created.json.createdChange?.name === "search-api-work"
        && existsSync(path.join(root, ".strict-spec-driven", "changes", "search-api-work")),
      `${ROADMAP_DOMAIN} --create composes with a resolved selector and creates the change named after the recommended planned change`,
      created.raw,
    );

    // Two active changes exhaust the reservation limit, so the next --create is refused with a
    // rerun command, which must name the resolved id rather than the substring typed.
    const filler = cli(["propose", "filler-change"], { cwd: root });
    const refusedCreate = recommend(root, "--milestone", "LEGACY", "--create");
    context.assert(
      filler.status === 0
        && refusedCreate.status === 1
        && refusedCreate.json.createdChange === null
        && refusedCreate.json.resolvedMilestone?.id === "0003-legacy-import"
        && refusedCreate.json.diagnostics.some((diagnostic) =>
          diagnostic.message.includes("rerun 'strict-spec-cli roadmap-recommend --milestone 0003-legacy-import --create'")),
      `${ROADMAP_DOMAIN} a refused --create names the resolved milestone id in its rerun command`,
      filler.stdout + filler.stderr + refusedCreate.raw,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  const fixture: SelectorCandidate[] = [
    { id: "alpha", title: "Alpha", displayOrdinal: 1 },
    { id: "0012-beta", title: "Beta", displayOrdinal: 2 },
  ];
  const padded = resolveMilestoneSelector("  alpha ", fixture);
  const blank = resolveMilestoneSelector("   ", fixture);
  const huge = resolveMilestoneSelector("00000000000000000000012", fixture);
  // 2^53 + 1 and 2^53 are the same JavaScript Number, so only an exact comparison tells them apart.
  const beyondSafe = resolveMilestoneSelector("9007199254740993", [
    { id: "9007199254740992-edge", title: "Edge", displayOrdinal: 1 },
  ]);
  context.assert(
    padded.resolved && padded.id === "alpha" && padded.matchedBy === "exact-id"
      && !blank.resolved && blank.reason === "no-match" && blank.candidates?.length === 2
      && huge.resolved && huge.id === "0012-beta" && huge.matchedBy === "id-prefix"
      && !beyondSafe.resolved && beyondSafe.reason === "no-match",
    `${ROADMAP_DOMAIN} the resolver trims surrounding whitespace, refuses a blank selector, and compares long numbers exactly`,
    JSON.stringify({ padded, blank, huge, beyondSafe }),
  );

  const proposeSkill = readFileSync(path.join(ROOT, "skills", "strict-spec-propose", "SKILL.md"), "utf8").replace(/\s+/g, " ");
  const recommendSkill = readFileSync(path.join(ROOT, "skills", "strict-roadmap-recommend", "SKILL.md"), "utf8").replace(/\s+/g, " ");
  const restatesResolution = (text: string): boolean =>
    /numeric id prefix|case-insensitive substring|resolved-milestone-id|Resolve the (selector|hint)/i.test(text);
  context.assert(
    proposeSkill.includes("strict-spec-cli roadmap-recommend --milestone <milestone-selector> --create")
      && proposeSkill.includes("with the selector exactly as the user gave it")
      && proposeSkill.includes("`milestoneCandidates`")
      && !restatesResolution(proposeSkill),
    `${PROPOSE_GUIDANCE} strict-spec-propose passes the milestone selector through unchanged and restates no resolution order`,
  );
  context.assert(
    recommendSkill.includes("strict-spec-cli roadmap-recommend --milestone <milestone-selector> --create")
      && recommendSkill.includes("passing the hint exactly as given")
      && recommendSkill.includes("`milestoneCandidates`")
      && !restatesResolution(recommendSkill),
    `${SCRIPTED_SELECTION} strict-roadmap-recommend passes the hint through unchanged and reports the command's candidates on refusal`,
  );
}
