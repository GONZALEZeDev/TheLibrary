/**
 * The items that help Paige against each hero, the measured ones first (`./counter-stats`), then the
 * ones advised by hand (`./hero-counters`): the rows of the counter page.
 *
 * {@link heroCounterItems} is the one place that answers "what counters this hero": the purchase
 * review of a match asks it too, so that a match never advises something else than the page.
 *
 * @packageDocumentation
 */
import type { CatalogueItem } from '../deadlock-api/assets.schema';
import { PAIGE_HERO_ID, type HeroAsset } from '../domain/hero';
import type { MeasuredHero } from './counter-stats';
import {
  COUNTER_ITEM_ROLES,
  counterRoleOf,
  HERO_COUNTERS,
  type CounterRole,
  type HeroCounterKey,
} from './hero-counters';

/** One item of a hero of the page. */
export interface CounterRowItem {
  readonly item: CatalogueItem;
  /** What it brings. */
  readonly role: CounterRole;
  /** How often it is bought against the hero and usually; `null` for an item advised by hand. */
  readonly measured: { readonly rate: number; readonly usualRate: number } | null;
}

/** One hero of the page. */
export interface CounterRow {
  readonly heroId: number;
  /** The English name. */
  readonly name: string;
  /** The portrait, or `null` when there is none. */
  readonly imageUrl: string | null;
  /** The key of the sentence on what the hero does; `null` for a hero nothing is written about. */
  readonly key: HeroCounterKey | null;
  /** The items, the measured ones first; an item never shows twice. */
  readonly items: readonly CounterRowItem[];
}

/** What {@link counterRows} reads. */
export interface CounterRowsInput {
  /** The hero catalogue; empty while there is none (no account linked yet, or offline). */
  readonly heroes: readonly HeroAsset[];
  /** What is measured about each hero; empty while it is not known. */
  readonly measured: readonly MeasuredHero[];
  /** The item catalogue, by id. */
  readonly itemsById: ReadonlyMap<number, CatalogueItem>;
  /** The item catalogue, by class name. */
  readonly itemsByClassName: ReadonlyMap<string, CatalogueItem>;
}

/** The heroes written by hand, by id. */
const WRITTEN_HEROES = new Map(HERO_COUNTERS.map((entry) => [entry.heroId as number, entry]));

/** What {@link heroCounterItems} reads. */
export type HeroCounterItemsInput = Omit<CounterRowsInput, 'heroes'>;

/**
 * The items that help Paige against a hero.
 *
 * @param heroId - The hero.
 * @param input - What is measured about the heroes, and the item catalogue.
 * @returns The items, the measured ones first, each once. An item the catalogue does not know is left
 *   out, and so is a measured item that does nothing to a hero (see `COUNTER_ITEM_ROLES`).
 */
export function heroCounterItems(
  heroId: number,
  input: HeroCounterItemsInput,
): readonly CounterRowItem[] {
  const { measured, itemsById, itemsByClassName } = input;
  const counters = measured.find((hero) => hero.heroId === heroId)?.counters ?? [];
  const measuredItems = counters.flatMap(({ itemId, rate, usualRate }): CounterRowItem[] => {
    const item = itemsById.get(itemId);
    const role = item === undefined ? null : counterRoleOf(item.className);
    return item === undefined || role === null
      ? []
      : [{ item, role, measured: { rate, usualRate } }];
  });
  const measuredIds = new Set(measuredItems.map(({ item }) => item.id));
  const advisedItems = (WRITTEN_HEROES.get(heroId)?.items ?? []).flatMap(
    (className): CounterRowItem[] => {
      const item = itemsByClassName.get(className);
      return item === undefined || measuredIds.has(item.id)
        ? []
        : [{ item, role: COUNTER_ITEM_ROLES[className], measured: null }];
    },
  );
  return [...measuredItems, ...advisedItems];
}

/**
 * Build the rows of the page.
 *
 * @param input - See {@link CounterRowsInput}.
 * @returns The heroes by name, Paige left out. With a hero catalogue, a hero is on the page when the
 *   catalogue holds it and something is known about it (a line written by hand, or matches played
 *   against it): a hero the game removed disappears, one it adds shows by itself. Without a
 *   catalogue, the heroes written by hand, without their portraits.
 */
export function counterRows(input: CounterRowsInput): readonly CounterRow[] {
  const { heroes, measured } = input;
  const measuredIds = new Set(measured.map((hero) => hero.heroId));
  const shown: readonly Pick<HeroAsset, 'id' | 'name' | 'imageUrl'>[] =
    heroes.length === 0
      ? HERO_COUNTERS.map(({ heroId, name }) => ({ id: heroId, name, imageUrl: null }))
      : heroes.filter(
          ({ id }) => id !== PAIGE_HERO_ID && (WRITTEN_HEROES.has(id) || measuredIds.has(id)),
        );
  return shown
    .map(({ id, name, imageUrl }): CounterRow => ({
      heroId: id,
      name,
      imageUrl,
      key: WRITTEN_HEROES.get(id)?.key ?? null,
      items: heroCounterItems(id, input),
    }))
    .toSorted((first, second) => first.name.localeCompare(second.name, 'en'));
}
