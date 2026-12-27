/**
 * What the counter pages read from the community, and the rule that picks the measured counters of a
 * hero: the items good Paige players buy clearly more against that hero than in their other matches.
 *
 * Only what is bought is read, never what wins: over a month, the win rate of one item against one
 * hero still moves by several points at random, and a list built on it would be noise.
 *
 * Every function here is pure.
 *
 * @packageDocumentation
 */
import type { ItemPurchases } from '../deadlock-api/item-stats.schema';

/** The matches one item was bought in against one enemy hero, among the players of a hero. */
export interface ItemPurchasesAgainst {
  /** The enemy hero. */
  readonly enemyHeroId: number;
  /** The item, by its id in the item catalogue. */
  readonly itemId: number;
  /** How many matches against that hero the item was bought in. */
  readonly matches: number;
}

/** An item bought more against a hero than usually. */
export interface MeasuredCounter {
  /** The item, by its id in the item catalogue. */
  readonly itemId: number;
  /** The share of the matches against the hero the item was bought in, from 0 to 1. */
  readonly rate: number;
  /** The share of all the matches it was bought in, from 0 to 1. */
  readonly usualRate: number;
}

/** What is measured about one enemy hero. */
export interface MeasuredHero {
  readonly heroId: number;
  /** The items bought clearly more against that hero, the largest gap first; often none. */
  readonly counters: readonly MeasuredCounter[];
}

/** How often the opponents of Paige buy an item. */
export interface OpponentRate {
  /** The item, by its id in the item catalogue. */
  readonly itemId: number;
  /** The share of the opponents who bought it, from 0 to 1. */
  readonly rate: number;
}

/** The first rank tier the pages read: Oracle, where the players know what to buy against whom. */
export const COUNTER_MIN_TIER = 8;

/** The fewest matches against a hero to say anything about that hero. */
export const MEASURED_MIN_MATCHES = 500;

/** The fewest matches, in share, an item is bought in against a hero to be one of the counters. */
export const MEASURED_MIN_RATE = 0.05;

/** How much more often an item is bought against a hero than usually: three points of rate. */
export const MEASURED_MIN_GAP = 0.03;

/**
 * How many standard errors the gap must be of. With some forty heroes and a hundred items, chance
 * alone gives dozens of gaps of two standard errors, and next to none of three and a half.
 */
export const MEASURED_MIN_ERRORS = 3.5;

/** The most measured counters kept for a hero. */
export const MAX_MEASURED_COUNTERS = 4;

/** How many opponents a player has in a match. */
const OPPONENTS_PER_MATCH = 6;

/** What {@link measuredHeroes} reads. */
export interface MeasuredHeroesInput {
  /** The matches of Paige in the period. */
  readonly heroMatches: number;
  /** The matches each item was bought in, whoever the enemies were. */
  readonly purchases: readonly ItemPurchases[];
  /** The matches each item was bought in against each enemy hero. */
  readonly against: readonly ItemPurchasesAgainst[];
  /** The matches of Paige against each enemy hero, by hero id. */
  readonly matchesAgainst: ReadonlyMap<number, number>;
}

/**
 * The measured counters of every enemy hero.
 *
 * @param input - See {@link MeasuredHeroesInput}.
 * @returns One entry per hero met in at least {@link MEASURED_MIN_MATCHES} matches, by hero id, even
 *   when no item stands out against that hero.
 */
export function measuredHeroes(input: MeasuredHeroesInput): readonly MeasuredHero[] {
  const { heroMatches, purchases, against, matchesAgainst } = input;
  if (heroMatches === 0) {
    return [];
  }
  const usualRates = new Map(
    purchases.map(({ itemId, matches }) => [itemId, Math.min(1, matches / heroMatches)]),
  );
  return [...matchesAgainst]
    .filter(([, matches]) => matches >= MEASURED_MIN_MATCHES)
    .toSorted(([first], [second]) => first - second)
    .map(([heroId, matches]) => ({
      heroId,
      counters: against
        .filter((row) => row.enemyHeroId === heroId)
        .flatMap(({ itemId, matches: bought }): MeasuredCounter[] => {
          const usualRate = usualRates.get(itemId);
          const rate = Math.min(1, bought / matches);
          return usualRate !== undefined && standsOut(rate, usualRate, matches)
            ? [{ itemId, rate, usualRate }]
            : [];
        })
        .toSorted(
          (first, second) =>
            second.rate - second.usualRate - (first.rate - first.usualRate) ||
            first.itemId - second.itemId,
        )
        .slice(0, MAX_MEASURED_COUNTERS),
    }));
}

/**
 * Whether an item is bought clearly more against a hero than usually.
 *
 * @param rate - Its rate against the hero.
 * @param usualRate - Its rate in every match.
 * @param matches - The matches against the hero.
 * @returns `true` when the rate, the gap and the gap over its standard error all pass their minimum.
 */
function standsOut(rate: number, usualRate: number, matches: number): boolean {
  const gap = rate - usualRate;
  const standardError = Math.sqrt((usualRate * (1 - usualRate)) / matches);
  return (
    rate >= MEASURED_MIN_RATE &&
    gap >= MEASURED_MIN_GAP &&
    gap >= MEASURED_MIN_ERRORS * standardError
  );
}

/**
 * How often the opponents of Paige buy each item.
 *
 * @param purchases - The players who bought each item in a match against Paige.
 * @param heroMatches - The matches of Paige: each one has six opponents.
 * @returns The rates, in the order given; none without a match.
 */
export function opponentRates(
  purchases: readonly ItemPurchases[],
  heroMatches: number,
): readonly OpponentRate[] {
  return heroMatches === 0
    ? []
    : purchases.map(({ itemId, matches }) => ({
        itemId,
        rate: Math.min(1, matches / (heroMatches * OPPONENTS_PER_MATCH)),
      }));
}
