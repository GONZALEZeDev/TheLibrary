/**
 * Tests of the rule that picks the measured counters of a hero.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { measuredHeroes, opponentRates } from './counter-stats';

/**
 * The counters of one hero met in 4,000 of 10,000 matches.
 *
 * @param rates - By item: the rate in every match, then against the hero.
 * @param matches - The matches against the hero.
 * @returns The ids of the items that stand out, in order.
 */
function countersOf(rates: Readonly<Record<number, readonly [number, number]>>, matches = 4_000) {
  const entries = Object.entries(rates).map(([id, [usual, rate]]) => ({
    itemId: Number(id),
    usual,
    rate,
  }));
  const [hero] = measuredHeroes({
    heroMatches: 10_000,
    purchases: entries.map(({ itemId, usual }) => ({ itemId, matches: usual * 10_000 })),
    against: entries.map(({ itemId, rate }) => ({
      enemyHeroId: 3,
      itemId,
      matches: rate * matches,
    })),
    matchesAgainst: new Map([[3, matches]]),
  });
  return hero?.counters.map((counter) => counter.itemId);
}

describe('measuredHeroes', () => {
  it('keeps the items bought clearly more against the hero, the largest gap first', () => {
    // An item bought as often as usual, or less, is no counter.
    expect(countersOf({ 1: [0.4, 0.51], 2: [0.5, 0.7], 3: [0.9, 0.9], 4: [0.6, 0.4] })).toEqual([
      2, 1,
    ]);
  });

  it('leaves out a rare item, a small gap and a gap that chance explains', () => {
    // Bought in 4 % of the matches; two points more; ten points more over 100 purchases or so.
    expect(countersOf({ 1: [0.01, 0.04], 2: [0.5, 0.52] })).toEqual([]);
    expect(countersOf({ 1: [0.5, 0.57] }, 500)).toEqual([]);
    expect(countersOf({ 1: [0.5, 0.57] }, 4_000)).toEqual([1]);
  });

  it('keeps four counters at most, and gives their rates', () => {
    expect(
      countersOf({ 1: [0.1, 0.5], 2: [0.1, 0.4], 3: [0.1, 0.3], 4: [0.1, 0.25], 5: [0.1, 0.2] }),
    ).toEqual([1, 2, 3, 4]);
    const [hero] = measuredHeroes({
      heroMatches: 1_000,
      purchases: [{ itemId: 7, matches: 500 }],
      against: [{ enemyHeroId: 3, itemId: 7, matches: 700 }],
      matchesAgainst: new Map([[3, 1_000]]),
    });
    expect(hero?.counters).toEqual([{ itemId: 7, rate: 0.7, usualRate: 0.5 }]);
  });

  it('gives a hero with no counter, and leaves out one met too rarely', () => {
    expect(
      measuredHeroes({
        heroMatches: 10_000,
        purchases: [],
        against: [],
        matchesAgainst: new Map([
          [9, 499],
          [5, 500],
        ]),
      }),
    ).toEqual([{ heroId: 5, counters: [] }]);
  });

  it('measures nothing without a match', () => {
    expect(
      measuredHeroes({
        heroMatches: 0,
        purchases: [],
        against: [],
        matchesAgainst: new Map([[5, 900]]),
      }),
    ).toEqual([]);
  });
});

describe('opponentRates', () => {
  it('shares the purchases over the six opponents of each match', () => {
    expect(opponentRates([{ itemId: 1, matches: 150 }], 100)).toEqual([{ itemId: 1, rate: 0.25 }]);
    expect(opponentRates([{ itemId: 1, matches: 150 }], 0)).toEqual([]);
  });
});
