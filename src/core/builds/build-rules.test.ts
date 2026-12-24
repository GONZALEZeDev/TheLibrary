/**
 * Tests of the rules of the Builds tab: the period, the popular items and their grid, the items a
 * build ends a match with, and the titles of its categories.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import type { CatalogueItem, ItemSlot } from '../deadlock-api/assets.schema';
import type { HeroBuildCategory } from '../deadlock-api/hero-build.schema';
import {
  ENDGAME_INVENTORY_SIZE,
  buildsPeriodStart,
  categoryTitle,
  endgameInventory,
  popularImbueShares,
  popularItemGrid,
  popularPickRates,
} from './build-rules';

/**
 * A shop item of the tests.
 *
 * @param id - Its id.
 * @param cost - Its soul cost.
 * @param fields - Fields to change.
 * @returns The catalogue entry.
 */
function shopItem(
  id: number,
  cost: number | null,
  fields: Partial<CatalogueItem> = {},
): CatalogueItem {
  return {
    id,
    className: `upgrade_${String(id)}`,
    name: `Item ${String(id)}`,
    kind: 'upgrade',
    slot: 'spirit',
    tier: 1,
    imageUrl: null,
    cost,
    isActive: false,
    isImbue: false,
    componentClassNames: [],
    ...fields,
  };
}

/**
 * Index items by id, as the item catalogue does.
 *
 * @param items - The items.
 * @returns The map.
 */
function byId(items: readonly CatalogueItem[]): ReadonlyMap<number, CatalogueItem> {
  return new Map(items.map((item) => [item.id, item]));
}

/**
 * A category of the tests.
 *
 * @param itemIds - Its items, in order.
 * @param optional - Whether it is optional.
 * @returns The category.
 */
function category(itemIds: readonly number[], optional = false): HeroBuildCategory {
  return {
    name: 'Category',
    description: null,
    optional,
    mods: itemIds.map((itemId) => ({ itemId, note: null, imbueTargetId: null })),
  };
}

describe('buildsPeriodStart', () => {
  it('starts at the UTC midnight seven days before the current day', () => {
    expect(buildsPeriodStart(Date.UTC(2026, 11, 8, 15))).toBe(Date.UTC(2026, 11, 1) / 1000);
  });
});

describe('popularPickRates', () => {
  it('keeps the items bought in at least 30 % of the matches, the most bought first', () => {
    expect(
      popularPickRates(
        [
          { itemId: 1, matches: 300 },
          { itemId: 2, matches: 299 },
          { itemId: 3, matches: 800 },
        ],
        1000,
      ),
    ).toEqual([
      { itemId: 3, pickRate: 0.8 },
      { itemId: 1, pickRate: 0.3 },
    ]);
  });

  it('caps a pick rate at 100 %, as the two counts come from two answers', () => {
    expect(popularPickRates([{ itemId: 1, matches: 1030 }], 1000)).toEqual([
      { itemId: 1, pickRate: 1 },
    ]);
  });

  it('keeps nothing when the hero has no match', () => {
    expect(popularPickRates([{ itemId: 1, matches: 5 }], 0)).toEqual([]);
  });
});

describe('popularImbueShares', () => {
  const popular = [
    { itemId: 2, pickRate: 0.9 },
    { itemId: 1, pickRate: 0.5 },
  ];

  it('gives the share of each ability among the imbues of the item, the most common first', () => {
    expect(
      popularImbueShares(
        [
          { itemId: 1, abilityId: 7, matches: 25 },
          { itemId: 1, abilityId: 8, matches: 75 },
          { itemId: 2, abilityId: 7, matches: 10 },
        ],
        popular,
      ),
    ).toEqual([
      { itemId: 2, abilityId: 7, share: 1 },
      { itemId: 1, abilityId: 8, share: 0.75 },
      { itemId: 1, abilityId: 7, share: 0.25 },
    ]);
  });

  it('leaves out a rare imbue, an item that is not popular and an item never imbued', () => {
    expect(
      popularImbueShares(
        [
          { itemId: 1, abilityId: 7, matches: 96 },
          { itemId: 1, abilityId: 8, matches: 4 },
          { itemId: 2, abilityId: 7, matches: 0 },
          { itemId: 3, abilityId: 7, matches: 50 },
        ],
        popular,
      ),
    ).toEqual([{ itemId: 1, abilityId: 7, share: 0.96 }]);
  });
});

describe('endgameInventory', () => {
  it('keeps the items of the categories that are not optional, once each', () => {
    const items = [shopItem(1, 800), shopItem(2, 1600), shopItem(3, 6400)];

    const inventory = endgameInventory(
      [category([1, 2]), category([3], true), category([2])],
      byId(items),
    );

    expect(inventory.map((item) => item.id)).toEqual([2, 1]);
  });

  it('drops an item another kept item is built from', () => {
    const extender = shopItem(1, 1600, { className: 'upgrade_duration_extender' });
    const superior = shopItem(2, 3200, { componentClassNames: ['upgrade_duration_extender'] });

    expect(endgameInventory([category([1, 2])], byId([extender, superior]))).toEqual([superior]);
  });

  it('sorts by cost, the most expensive first, ties in the order of the build', () => {
    const items = [shopItem(1, 800), shopItem(2, 3200), shopItem(3, 800), shopItem(4, 6400)];

    const inventory = endgameInventory([category([1, 2, 3, 4])], byId(items));

    expect(inventory.map((item) => item.id)).toEqual([4, 2, 1, 3]);
  });

  it(`keeps at most ${String(ENDGAME_INVENTORY_SIZE)} items`, () => {
    const items = Array.from({ length: 13 }, (_, index) => shopItem(index + 1, 800 + index));

    const inventory = endgameInventory([category(items.map((item) => item.id))], byId(items));

    expect(inventory).toHaveLength(12);
    // The cheapest is the one cut.
    expect(inventory.map((item) => item.id)).not.toContain(1);
  });

  it('skips an item the catalogue does not know, and anything that is not a shop item', () => {
    const ability: CatalogueItem = { ...shopItem(2, null), kind: 'ability', slot: null };

    const inventory = endgameInventory([category([1, 2, 99])], byId([shopItem(1, 800), ability]));

    expect(inventory.map((item) => item.id)).toEqual([1]);
  });
});

describe('popularItemGrid', () => {
  it('puts each item in the row of its cost and the column of its slot', () => {
    const items = [
      shopItem(1, 800, { slot: 'weapon' }),
      shopItem(2, 1600, { slot: 'spirit' }),
      shopItem(3, 1600, { slot: 'spirit' }),
      shopItem(4, 800, { slot: 'vitality' }),
    ];

    const rows = popularItemGrid(
      [
        { itemId: 2, pickRate: 0.4 },
        { itemId: 3, pickRate: 0.6 },
        { itemId: 1, pickRate: 0.5 },
        { itemId: 4, pickRate: 0.35 },
      ],
      byId(items),
    );

    const ids = (cells: Readonly<Record<ItemSlot, readonly { item: CatalogueItem }[]>>) => ({
      weapon: cells.weapon.map((entry) => entry.item.id),
      spirit: cells.spirit.map((entry) => entry.item.id),
      vitality: cells.vitality.map((entry) => entry.item.id),
    });
    expect(rows.map((row) => row.cost)).toEqual([800, 1600]);
    expect(rows.map((row) => ids(row.cells))).toEqual([
      { weapon: [1], spirit: [], vitality: [4] },
      { weapon: [], spirit: [3, 2], vitality: [] },
    ]);
    expect(rows[1]?.cells.spirit[0]?.pickRate).toBe(0.6);
  });

  it('names the abilities an item is imbued into, leaving out one the catalogue lacks', () => {
    const items = [shopItem(1, 800), shopItem(7, null, { kind: 'ability', slot: null })];

    const rows = popularItemGrid([{ itemId: 1, pickRate: 0.5 }], byId(items), [
      { itemId: 1, abilityId: 7, share: 0.8 },
      { itemId: 1, abilityId: 8, share: 0.2 },
      { itemId: 2, abilityId: 7, share: 1 },
    ]);

    expect(rows[0]?.cells.spirit[0]?.imbues).toEqual([{ ability: items[1], share: 0.8 }]);
  });

  it('skips an item without a slot or a cost, or unknown to the catalogue', () => {
    const items = [shopItem(1, null), shopItem(2, 800, { slot: null }), shopItem(3, 800)];

    const rows = popularItemGrid(
      [1, 2, 3, 4].map((itemId) => ({ itemId, pickRate: 0.5 })),
      byId(items),
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]?.cells.spirit.map((entry) => entry.item.id)).toEqual([3]);
  });
});

describe('categoryTitle', () => {
  it.each([
    ['#Citadel_HeroBuilds_Early', 'early'],
    ['#Citadel_HeroBuilds_EarlyGame', 'early'],
    ['#Citadel_HeroBuilds_Mid', 'mid'],
    ['#Citadel_HeroBuilds_MidGame', 'mid'],
    ['#Citadel_HeroBuilds_Late', 'late'],
    ['#Citadel_HeroBuilds_LateGame', 'late'],
  ] as const)('reads %s as a game phase', (name, phase) => {
    expect(categoryTitle(name)).toEqual({ kind: 'phase', phase });
  });

  it('turns an unknown game token into readable text', () => {
    expect(categoryTitle('#Citadel_HeroBuilds_Lane_Phase')).toEqual({
      kind: 'text',
      text: 'Lane Phase',
    });
  });

  it('keeps a title the author wrote as it is', () => {
    expect(categoryTitle('Mid Game')).toEqual({ kind: 'text', text: 'Mid Game' });
  });
});
