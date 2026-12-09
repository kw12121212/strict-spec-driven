/**
 * Milestone selector resolution for roadmap-recommend --milestone.
 *
 * Skills used to restate this order in prose and resolve a hint by hand from roadmap-status; the
 * command owns it now so every caller resolves the same hint the same way. Tiers are tried in
 * order and resolution stops at the first tier with any match, so an exact id always wins over
 * other ids that merely contain it, and a tie is only ever reported within one tier.
 */

import type { MilestoneSelectorCandidate, MilestoneSelectorMatch } from "./model.js";

export type { MilestoneSelectorCandidate, MilestoneSelectorMatch };

export type MilestoneSelectorResolution =
  | { resolved: true; id: string; title: string; matchedBy: MilestoneSelectorMatch }
  | { resolved: false; reason: "no-match" | "ambiguous"; matchedBy: MilestoneSelectorMatch | null; candidates: MilestoneSelectorCandidate[] };

export const MILESTONE_SELECTOR_ORDER =
  "an exact milestone id, then for a number a numeric id prefix ignoring leading zeros, then a display ordinal, "
  + "otherwise a case-insensitive substring of a milestone id or title";

const DIGITS_ONLY = /^\d+$/;
const NUMERIC_ID_PREFIX = /^(\d+)-/;

function candidateOf(milestone: MilestoneSelectorCandidate): MilestoneSelectorCandidate {
  return { id: milestone.id, title: milestone.title, displayOrdinal: milestone.displayOrdinal };
}

// BigInt keeps an arbitrarily long run of digits exact; Number would round two distinct long
// selectors onto the same value.
function idPrefixMatches(selector: string, milestone: MilestoneSelectorCandidate): boolean {
  const prefix = NUMERIC_ID_PREFIX.exec(milestone.id)?.[1];
  return prefix !== undefined && BigInt(prefix) === BigInt(selector);
}

/**
 * Resolves `selector` against `milestones`, which must be in roadmap order so candidate lists are
 * deterministic. A digits-only selector never falls through to substring matching: a number
 * names a position, and matching it inside a title such as a year would select unrelated work.
 */
export function resolveMilestoneSelector(
  selector: string,
  milestones: readonly MilestoneSelectorCandidate[],
): MilestoneSelectorResolution {
  // Surrounding whitespace is never part of an id, and a blank selector would otherwise be a
  // substring of every title that contains a space.
  const wanted = selector.trim();
  if (wanted.length === 0) {
    return { resolved: false, reason: "no-match", matchedBy: null, candidates: milestones.map(candidateOf) };
  }
  const tiers: Array<[MilestoneSelectorMatch, (milestone: MilestoneSelectorCandidate) => boolean]> = [
    ["exact-id", (milestone) => milestone.id === wanted],
  ];
  if (DIGITS_ONLY.test(wanted)) {
    // The id prefix is tried before the ordinal: a prefix is part of the id and never moves, while
    // ordinals shift as earlier milestones are archived, so '3' keeps naming '0003-x' even once it
    // is displayed first.
    tiers.push(["id-prefix", (milestone) => idPrefixMatches(wanted, milestone)]);
    tiers.push(["ordinal", (milestone) => BigInt(milestone.displayOrdinal) === BigInt(wanted)]);
  } else {
    const needle = wanted.toLowerCase();
    tiers.push(["substring", (milestone) =>
      milestone.id.toLowerCase().includes(needle) || milestone.title.toLowerCase().includes(needle)]);
  }

  for (const [matchedBy, matches] of tiers) {
    const found = milestones.filter(matches);
    if (found.length === 1) {
      return { resolved: true, id: found[0].id, title: found[0].title, matchedBy };
    }
    if (found.length > 1) {
      return { resolved: false, reason: "ambiguous", matchedBy, candidates: found.map(candidateOf) };
    }
  }
  return { resolved: false, reason: "no-match", matchedBy: null, candidates: milestones.map(candidateOf) };
}
