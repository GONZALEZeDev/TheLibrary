/**
 * Tests of the readers of the purchase review's references: the purchase rates of the items, in
 * every match and against each enemy hero, and the averages of each hero.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { AppError } from '../errors/app-error';
import { parseCounterRates, parseHeroAverages, parseItemRates } from './purchase-stats.schema';

/**
 * One row of `item-stats`, as deadlock-api answers it.
 *
 * @param itemId - The item.
 * @param matches - In how many matches it was bought.
 * @param overrides - Fields to change.
 * @returns The raw row.
 */
function itemRow(itemId: number, matches: number, overrides: Record<string, unknown> = {}) {
  return {
    item_id: itemId,
    bucket: 0,
    wins: Math.round(matches / 2),
    losses: matches - Math.round(matches / 2),
    matches,
    players: Math.round(matches / 3),
    avg_buy_time_s: 1_159.7,
    avg_sell_time_s: 1_831.9,
    sold: 12,
    ...overrides,
  };
}

describe('parseItemRates', () => {
  it('reads each item as a share of the matches, the most bought item holding them all', () => {
    const rates = parseItemRates([itemRow(1, 24_000), itemRow(2, 13_920, { avg_buy_time_s: 990 })]);

    // The most bought item (Mystic Expansion, bought in every Paige match) stands for the matches.
    expect(rates.matches).toBe(24_000);
    expect(rates.items.get(2)).toEqual({ itemId: 2, rate: 0.58, avgBuyS: 990, matches: 13_920 });
    expect(rates.items.get(1)?.rate).toBe(1);
  });

  it('skips the rows it cannot read, one by one', () => {
    const rates = parseItemRates([
      itemRow(1, 100),
      { item_id: 'x' },
      itemRow(3, 50, { avg_buy_time_s: null }),
    ]);

    expect([...rates.items.keys()]).toEqual([1]);
  });

  it('reads an empty answer as no matches', () => {
    expect(parseItemRates([])).toEqual({ matches: 0, items: new Map() });
  });

  it('refuses a body that is not a list', () => {
    expect(() => parseItemRates({ rows: [] })).toThrow(AppError);
  });
});

describe('parseCounterRates', () => {
  it('groups the rows by enemy hero, each with its own matches, and keeps the items bought often', () => {
    const rates = parseCounterRates(
      [
        itemRow(1, 4_500, { bucket: 3 }),
        itemRow(2, 3_645, { bucket: 3 }),
        itemRow(3, 270, { bucket: 3 }),
        itemRow(1, 2_000, { bucket: 66 }),
        itemRow(4, 1_120, { bucket: 66 }),
      ],
      0.2,
    );

    expect([...rates.keys()]).toEqual([3, 66]);
    expect(rates.get(3)?.matches).toBe(4_500);
    expect(rates.get(3)?.items.get(2)?.rate).toBeCloseTo(0.81);
    // 6 % against Vindicta: under the floor, not kept.
    expect(rates.get(3)?.items.has(3)).toBe(false);
    expect(rates.get(66)?.items.get(4)?.rate).toBeCloseTo(0.56);
  });
});

describe('parseHeroAverages', () => {
  it("divides each hero's totals by his matches and skips the heroes without one", () => {
    const averages = parseHeroAverages([
      {
        hero_id: 3,
        matches: 1_000,
        wins: 520,
        losses: 480,
        total_kills: 7_000,
        total_deaths: 5_000,
        total_assists: 8_000,
        total_player_damage: 22_000_000,
        total_player_damage_taken: 18_000_000,
        total_net_worth: 30_000_000,
      },
      {
        hero_id: 6,
        matches: 0,
        total_kills: 0,
        total_deaths: 0,
        total_assists: 0,
        total_player_damage: 0,
        total_player_damage_taken: 0,
      },
      { hero_id: 'odd' },
    ]);

    expect([...averages.keys()]).toEqual([3]);
    expect(averages.get(3)).toEqual({
      heroId: 3,
      matches: 1_000,
      kills: 7,
      deaths: 5,
      assists: 8,
      playerDamage: 22_000,
      damageTaken: 18_000,
    });
  });
});
