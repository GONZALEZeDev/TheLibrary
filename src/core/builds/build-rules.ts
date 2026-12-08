/**
 * The rules of the Builds tab: which period it covers, which items are popular and how they are laid
 * out, which items a build ends a match with, and how the title of a category reads.
 *
 * Every function here is pure: it takes what deadlock-api gave (already validated) and the item
 * catalogue, and computes what the tab shows. Nothing is fetched or kept here.
 *
 * @packageDocumentation
 */
import type { CatalogueItem, ItemSlot } from '../deadlock-api/assets.schema';
import type { HeroBuildCategory } from '../deadlock-api/hero-build.schema';
import type { ItemPurchases } from '../deadlock-api/item-stats.schema';

/** How many days of matches the tab looks at: the builds and items popular right now. */
export const BUILDS_PERIOD_DAYS = 7;

/** The share of the hero's matches an item must be bought in to count as popular: 30 %. */
export const POPULAR_ITEM_MIN_PICK_RATE = 0.3;

/** How many items the summary of a collapsed build shows at most: a full late-game inventory. */
export const ENDGAME_INVENTORY_SIZE = 12;

/** One day, in milliseconds. */
const DAY_MS = 86_400_000;

/** One day, in seconds. */
const DAY_S = 86_400;

/**
 * The start of the period the tab covers.
 *
 * It is a UTC midnight, so that every request of a day carries the same timestamp: deadlock-api can
 * answer them from its cache, and the page kept for the day stays consistent.
 *
 * @param nowMs - The current time, in Unix milliseconds.
 * @returns The UTC midnight {@link BUILDS_PERIOD_DAYS} days before the current UTC day, in Unix
 *   seconds.
 */
export function buildsPeriodStart(nowMs: number): number {
  return Math.floor(nowMs / DAY_MS) * DAY_S - BUILDS_PERIOD_DAYS * DAY_S;
}

/** How popular one item is among the matches of the hero. */
export interface ItemPickRate {
  /** The item, by its id in the item catalogue. */
  readonly itemId: number;
  /** The share of the hero's matches the item was bought in, from 0 to 1. */
  readonly pickRate: number;
}

/**
 * The popular items: those bought in at least {@link POPULAR_ITEM_MIN_PICK_RATE} of the matches.
 *
 * @param purchases - The matches each item was bought in.
 * @param heroMatches - The matches of the hero in the same period.
 * @returns The popular items with their pick rates (at most 1), the most bought first (ties by item
 *   id, so that the order is stable). Empty when the hero has no match.
 */
export function popularPickRates(
  purchases: readonly ItemPurchases[],
  heroMatches: number,
): readonly ItemPickRate[] {
  if (heroMatches <= 0) {
    return [];
  }
  return (
    purchases
      // The two counts come from two answers of deadlock-api (the purchases have no filter on the
      // length of the match, the matches of the hero do), so a very common item may come out a little
      // above every match: it is capped at 100 %.
      .map(({ itemId, matches }) => ({ itemId, pickRate: Math.min(1, matches / heroMatches) }))
      .filter(({ pickRate }) => pickRate >= POPULAR_ITEM_MIN_PICK_RATE)
      .toSorted((first, second) => second.pickRate - first.pickRate || first.itemId - second.itemId)
  );
}

/**
 * The items a build ideally ends a match with: the summary of a collapsed build.
 *
 * Only the categories the author did not mark as optional count. An item that another kept item is
 * built from is left out, since buying the bigger one consumes it. The rest is sorted by cost, the
 * most expensive first, and cut to {@link ENDGAME_INVENTORY_SIZE}.
 *
 * @param categories - The categories of the build, in order.
 * @param itemsById - The item catalogue, by id.
 * @returns The items, most expensive first (ties keep the order of the build). An item the
 *   catalogue does not know, or that is not a shop item, is left out.
 */
export function endgameInventory(
  categories: readonly HeroBuildCategory[],
  itemsById: ReadonlyMap<number, CatalogueItem>,
): readonly CatalogueItem[] {
  // The shop items of the required categories, in the order of the build, each once.
  const candidates = new Map<number, CatalogueItem>();
  for (const category of categories) {
    if (category.optional) {
      continue;
    }
    for (const mod of category.mods) {
      const item = itemsById.get(mod.itemId);
      if (item?.kind === 'upgrade' && !candidates.has(item.id)) {
        candidates.set(item.id, item);
      }
    }
  }
  // The class names that a kept item is built from: those items end up consumed.
  const consumed = new Set([...candidates.values()].flatMap((item) => item.componentClassNames));
  return [...candidates.values()]
    .filter((item) => !consumed.has(item.className))
    .toSorted((first, second) => (second.cost ?? 0) - (first.cost ?? 0))
    .slice(0, ENDGAME_INVENTORY_SIZE);
}

/** The columns of the popular items, in the order of the game's page. */
export const POPULAR_ITEM_COLUMNS = [
  'weapon',
  'spirit',
  'vitality',
] as const satisfies readonly ItemSlot[];

/** A popular item, with its catalogue entry. */
export interface PopularItem {
  readonly item: CatalogueItem;
  /** The share of the hero's matches the item was bought in, from 0 to 1. */
  readonly pickRate: number;
}

/** One row of the popular items: the items of one soul cost, by slot. */
export interface PopularItemRow {
  /** The soul cost shared by every item of the row. */
  readonly cost: number;
  /** The items of each slot, the most bought first. */
  readonly cells: Readonly<Record<ItemSlot, readonly PopularItem[]>>;
}

/**
 * Lay the popular items out like the game's own page: one column per slot, one row per soul cost.
 *
 * @param rates - The popular items with their pick rates.
 * @param itemsById - The item catalogue, by id.
 * @returns The rows, the cheapest first. Within a cell, the most bought item comes first. An item
 *   the catalogue does not know, or without a slot or a cost, is left out.
 */
export function popularItemGrid(
  rates: readonly ItemPickRate[],
  itemsById: ReadonlyMap<number, CatalogueItem>,
): readonly PopularItemRow[] {
  const byCost = new Map<number, Record<ItemSlot, PopularItem[]>>();
  for (const { itemId, pickRate } of rates) {
    const item = itemsById.get(itemId);
    if (item?.slot === null || item?.slot === undefined || item.cost === null) {
      continue;
    }
    const cells = byCost.get(item.cost) ?? { weapon: [], spirit: [], vitality: [] };
    cells[item.slot].push({ item, pickRate });
    byCost.set(item.cost, cells);
  }
  /**
   * Sort the items of a cell, the most bought first.
   *
   * @param cell - The items of a cell.
   * @returns The sorted copy.
   */
  const sorted = (cell: readonly PopularItem[]) =>
    cell.toSorted((first, second) => second.pickRate - first.pickRate);
  return [...byCost]
    .toSorted(([first], [second]) => first - second)
    .map(([cost, cells]) => ({
      cost,
      cells: {
        weapon: sorted(cells.weapon),
        spirit: sorted(cells.spirit),
        vitality: sorted(cells.vitality),
      },
    }));
}

/** A game phase, the meaning of the game's own category titles. */
export type GamePhase = 'early' | 'mid' | 'late';

/**
 * How the title of a category reads: a game phase the UI translates, or a text shown as it is.
 */
export type CategoryTitle =
  | { readonly kind: 'phase'; readonly phase: GamePhase }
  | { readonly kind: 'text'; readonly text: string };

/** The prefix of the game's own category titles, which the game translates for the player. */
const GAME_TOKEN_PREFIX = '#Citadel_HeroBuilds_';

/** The game tokens the app knows, by their part after the prefix, in lower case. */
const PHASE_TOKENS: Readonly<Record<string, GamePhase>> = {
  early: 'early',
  earlygame: 'early',
  mid: 'mid',
  midgame: 'mid',
  late: 'late',
  lategame: 'late',
};

/**
 * Read the title of a category.
 *
 * The game offers default titles, stored as tokens (`#Citadel_HeroBuilds_EarlyGame`) that it
 * translates itself; the app translates the ones it knows. An unknown token becomes readable text
 * (`#Citadel_HeroBuilds_Lane_Phase` reads `Lane Phase`). A title the author typed is kept as it is.
 *
 * @param name - The title, as the build gives it.
 * @returns The phase it stands for, or the text to show.
 */
export function categoryTitle(name: string): CategoryTitle {
  if (!name.startsWith('#')) {
    return { kind: 'text', text: name };
  }
  const token = name.startsWith(GAME_TOKEN_PREFIX)
    ? name.slice(GAME_TOKEN_PREFIX.length)
    : name.slice(1);
  const phase = PHASE_TOKENS[token.toLowerCase()];
  if (phase !== undefined) {
    return { kind: 'phase', phase };
  }
  return { kind: 'text', text: token.replaceAll('_', ' ').trim() };
}
