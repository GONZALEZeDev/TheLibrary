/**
 * Tests of the items a player buys most in each phase of the match.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { itemsByPhase, MOST_BOUGHT_PER_PHASE } from './items-by-phase';
import { itemBoughtAtIdOf, itemBoughtAtKey } from './review-values';

/**
 * The values of a match that first bought each item at the given second.
 *
 * @param purchases - The second of the first purchase, by item id.
 * @returns The values, under the keys the review stores.
 */
function match(purchases: Readonly<Record<number, number>>): ReadonlyMap<string, number | null> {
  return new Map(
    Object.entries(purchases).map(([itemId, timeS]) => [itemBoughtAtKey(Number(itemId)), timeS]),
  );
}

describe('itemsByPhase', () => {
  it('counts each item in the phase of its first purchase, the most often bought first', () => {
    const result = itemsByPhase([
      // 1 in the early game (7:30), 2 at the very start of the mid game, 3 in the late game.
      match({ 1: 450, 2: 600, 3: 1_600 }),
      match({ 1: 300, 2: 900 }),
      match({ 4: 200, 2: 1_499 }),
    ]);

    expect(result.matches).toBe(3);
    expect(result.phases.early).toEqual([
      { itemId: 1, matches: 2, share: 2 / 3 },
      { itemId: 4, matches: 1, share: 1 / 3 },
    ]);
    expect(result.phases.mid).toEqual([{ itemId: 2, matches: 3, share: 1 }]);
    expect(result.phases.late).toEqual([{ itemId: 3, matches: 1, share: 1 / 3 }]);
  });

  it('puts first, at the same count, the item bought earlier on average, then the lower id', () => {
    const result = itemsByPhase([match({ 9: 500, 5: 100, 7: 100 })]);

    expect(result.phases.early.map(({ itemId }) => itemId)).toEqual([5, 7, 9]);
  });

  it(`lists at most ${String(MOST_BOUGHT_PER_PHASE)} items in a phase`, () => {
    const purchases = Object.fromEntries(
      Array.from({ length: MOST_BOUGHT_PER_PHASE + 3 }, (_, index) => [index + 1, index * 10]),
    );

    expect(itemsByPhase([match(purchases)]).phases.early).toHaveLength(MOST_BOUGHT_PER_PHASE);
  });

  it('leaves out a match whose items are not known, and the values of other families', () => {
    const other = new Map<string, number | null>([
      ['kills', 7],
      [itemBoughtAtKey(1), null],
    ]);

    const result = itemsByPhase([other, match({ 2: 100 })]);

    expect(result.matches).toBe(1);
    expect(result.phases.early).toEqual([{ itemId: 2, matches: 1, share: 1 }]);
  });

  it('has empty phases when no match has known items', () => {
    expect(itemsByPhase([])).toEqual({ matches: 0, phases: { early: [], mid: [], late: [] } });
  });
});

describe('itemBoughtAtIdOf', () => {
  it('reads the item of a purchase key, and nothing of another key', () => {
    expect(itemBoughtAtIdOf(itemBoughtAtKey(1_234))).toBe(1_234);
    expect(itemBoughtAtIdOf('kills')).toBeNull();
    expect(itemBoughtAtIdOf('item_bought_at.')).toBeNull();
    expect(itemBoughtAtIdOf('item_bought_at.x')).toBeNull();
  });
});
