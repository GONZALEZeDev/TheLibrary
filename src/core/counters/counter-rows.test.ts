/**
 * Tests of the rows of the counter page, and of the tables written by hand behind both pages.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import type { CatalogueItem } from '../deadlock-api/assets.schema';
import { PAIGE_HERO_ID, type HeroAsset } from '../domain/hero';
import { counterRows } from './counter-rows';
import { HERO_COUNTERS } from './hero-counters';
import { PAIGE_THREATS } from './paige-threats';

/** Vindicta and Abrams, two heroes with a line written by hand. */
const VINDICTA = 3;
const ABRAMS = 6;

/**
 * An item of the tests.
 *
 * @param id - Its id.
 * @param className - Its class name.
 * @returns The catalogue entry.
 */
function item(id: number, className: string): CatalogueItem {
  return {
    id,
    className,
    name: className,
    kind: 'upgrade',
    slot: 'spirit',
    tier: 1,
    imageUrl: null,
    cost: 800,
    isActive: false,
    isImbue: false,
    componentClassNames: [],
  };
}

/**
 * A hero of the catalogue.
 *
 * @param id - The id.
 * @param name - The name.
 * @returns The hero.
 */
function hero(id: number, name: string): HeroAsset {
  return { id, name, imageUrl: `portrait-${name}`, minimapImageUrl: null, loadout: null };
}

/** The items of the tests: Knockdown, Slowing Hex, Healbane, and one that counters nobody. */
const ITEMS = [
  item(1, 'upgrade_target_stun'),
  item(2, 'upgrade_containment'),
  item(3, 'upgrade_healbane'),
  item(4, 'upgrade_boundless_spirit'),
];

/** The item catalogue of the tests. */
const CATALOGUE = {
  itemsById: new Map(ITEMS.map((entry) => [entry.id, entry])),
  itemsByClassName: new Map(ITEMS.map((entry) => [entry.className, entry])),
};

describe('counterRows', () => {
  it('shows the measured items first, then the advised ones, each item once', () => {
    const [row] = counterRows({
      ...CATALOGUE,
      heroes: [hero(VINDICTA, 'Vindicta')],
      measured: [
        {
          heroId: VINDICTA,
          counters: [
            { itemId: 1, rate: 0.7, usualRate: 0.5 },
            // Boundless Spirit does nothing to a hero: no counter, however much it is bought.
            { itemId: 4, rate: 0.3, usualRate: 0.2 },
            { itemId: 3, rate: 0.3, usualRate: 0.2 },
            // Unknown to the catalogue.
            { itemId: 99, rate: 0.3, usualRate: 0.2 },
          ],
        },
      ],
    });

    expect(row).toMatchObject({ name: 'Vindicta', key: 'vindicta', imageUrl: 'portrait-Vindicta' });
    // Knockdown is advised by hand too: it shows once, with its figures.
    expect(row?.items.map((entry) => [entry.item.id, entry.role, entry.measured])).toEqual([
      [1, 'stun', { rate: 0.7, usualRate: 0.5 }],
      [3, 'anti_heal', { rate: 0.3, usualRate: 0.2 }],
      [2, 'ground', null],
    ]);
  });

  it('lists the heroes by name, without Paige nor a hero nothing is known about', () => {
    const rows = counterRows({
      ...CATALOGUE,
      heroes: [
        hero(VINDICTA, 'Vindicta'),
        hero(PAIGE_HERO_ID, 'Paige'),
        hero(ABRAMS, 'Abrams'),
        // New in the game: one has matches, the other none yet.
        hero(900, 'Newcomer'),
        hero(901, 'Unreleased'),
      ],
      measured: [{ heroId: 900, counters: [] }],
    });

    expect(rows.map((row) => row.name)).toEqual(['Abrams', 'Newcomer', 'Vindicta']);
    expect(rows[1]).toMatchObject({ key: null, items: [] });
  });

  it('shows the heroes written by hand while there is no hero catalogue', () => {
    const rows = counterRows({ ...CATALOGUE, heroes: [], measured: [] });

    expect(rows).toHaveLength(HERO_COUNTERS.length);
    expect(rows[0]).toMatchObject({ name: 'Abrams', imageUrl: null });
  });
});

describe('the tables written by hand', () => {
  it('hold each hero once, Paige left out, with two items advised', () => {
    const ids = HERO_COUNTERS.map((entry) => entry.heroId as number);
    expect(new Set(ids).size).toBe(HERO_COUNTERS.length);
    expect(new Set(HERO_COUNTERS.map((entry) => entry.key)).size).toBe(HERO_COUNTERS.length);
    expect(ids).not.toContain(PAIGE_HERO_ID);
    for (const { items } of HERO_COUNTERS) {
      expect(new Set(items).size).toBe(2);
    }
  });

  it('name each item that counters Paige in one family only', () => {
    const items = PAIGE_THREATS.flatMap((threat) => [...threat.items]);
    expect(new Set(items).size).toBe(items.length);
  });
});
