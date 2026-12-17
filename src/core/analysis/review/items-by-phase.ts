/**
 * The items a player buys most in each phase of the match: for each phase, the shop items whose
 * first purchase fell in that phase in the most matches.
 *
 * It reads the first purchase of each shop item that the review stores for a match (see
 * `itemBoughtAtKey`), and places it in the phase of its second (see `PHASE_START_S`): an item first
 * bought at 7:30 counts for the early game, one first bought at 14:00 for the mid game. A match
 * whose items are not known (no purchase stored at all) says nothing, and does not count.
 *
 * @packageDocumentation
 */
import { PHASES, PHASE_START_S, type Phase } from '../phases';
import { hasShopPurchases, itemBoughtAtIdOf } from './review-values';

/** How many items each phase lists at most. */
export const MOST_BOUGHT_PER_PHASE = 6;

/** One item of a phase, and how often its first purchase fell in that phase. */
export interface PhaseItemCount {
  /** The asset id of the shop item. */
  readonly itemId: number;
  /** In how many of the matches its first purchase fell in the phase. */
  readonly matches: number;
  /** That count over the matches whose items are known, from 0 to 1. */
  readonly share: number;
}

/** The items most bought in each phase. */
export interface ItemsByPhase {
  /** How many of the matches have known items: the count each share is taken over. */
  readonly matches: number;
  /**
   * The items of each phase, the most often bought first, at most {@link MOST_BOUGHT_PER_PHASE}.
   * At the same count the item first bought earlier on average comes first, then the lower id, so
   * that the order never depends on the order of the matches.
   */
  readonly phases: Readonly<Record<Phase, readonly PhaseItemCount[]>>;
}

/**
 * The phase a second of the match falls in.
 *
 * @param timeS - Seconds since the start of the match.
 * @returns The last phase that starts at or before it.
 */
function phaseOfSecond(timeS: number): Phase {
  let phase: Phase = 'early';
  for (const candidate of PHASES) {
    if (timeS >= PHASE_START_S[candidate]) {
      phase = candidate;
    }
  }
  return phase;
}

/** The running count of an item in a phase. */
interface Tally {
  /** In how many matches its first purchase fell in the phase. */
  matches: number;
  /** The sum of the seconds of those purchases, for the average that settles a tie. */
  totalS: number;
}

/**
 * Count the items most bought in each phase.
 *
 * @param matches - The values stored for each match.
 * @returns The items of each phase; each list is empty when no match has known items.
 */
export function itemsByPhase(matches: readonly ReadonlyMap<string, number | null>[]): ItemsByPhase {
  const tallies: Record<Phase, Map<number, Tally>> = {
    early: new Map(),
    mid: new Map(),
    late: new Map(),
  };
  let known = 0;
  for (const values of matches) {
    if (!hasShopPurchases(values)) {
      continue;
    }
    known += 1;
    for (const [key, boughtAtS] of values) {
      const itemId = itemBoughtAtIdOf(key);
      if (itemId === null || boughtAtS === null) {
        continue;
      }
      const phase = tallies[phaseOfSecond(boughtAtS)];
      const tally = phase.get(itemId) ?? { matches: 0, totalS: 0 };
      tally.matches += 1;
      tally.totalS += boughtAtS;
      phase.set(itemId, tally);
    }
  }
  const listOf = (phase: Phase): readonly PhaseItemCount[] =>
    [...tallies[phase]]
      .toSorted(
        ([firstId, first], [secondId, second]) =>
          second.matches - first.matches ||
          first.totalS / first.matches - second.totalS / second.matches ||
          firstId - secondId,
      )
      .slice(0, MOST_BOUGHT_PER_PHASE)
      .map(([itemId, tally]) => ({
        itemId,
        matches: tally.matches,
        share: tally.matches / known,
      }));
  return {
    matches: known,
    phases: { early: listOf('early'), mid: listOf('mid'), late: listOf('late') },
  };
}
