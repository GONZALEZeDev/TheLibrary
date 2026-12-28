/**
 * Validation of deadlock-api's item statistics by minute of the game
 * (`GET /v1/analytics/item-stats` with `bucket=game_time_min`).
 *
 * The answer is a JSON array with one row per (item, minute) pair: how many times the players of
 * the cohort bought the item in that minute of the match (`bucket` 14 is 14:00 to 14:59), plus
 * counters the app does not use (wins, distinct buyers, mean buy and sell times, sales). A purchase
 * is counted once per purchase, not once per player or per match, and an item bought and sold is
 * still counted. The app reads the item, the minute and the number of purchases, and nothing else:
 * from them it places the minute a rank tier usually buys an item.
 *
 * This module is lenient on purpose: a row it cannot read is skipped, and the others stay usable.
 * Only a body that is not even a list is an error.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import { readRows } from './list-body';

/** What the error says when an answer of the endpoint is not a list. */
const INVALID_STATISTICS = 'The item statistics are invalid';

/** The purchases of one item in one minute of the game, among the players of a cohort. */
export interface ItemStatsRow {
  /** The item, as deadlock-api numbers it (the `id` of the item catalogue). */
  readonly itemId: number;
  /** The minute of the game the purchases were made in: 14 stands for 14:00 to 14:59. */
  readonly minute: number;
  /** How many times the item was bought in that minute (0 or more). */
  readonly purchases: number;
}

/**
 * One row of the answer (only the fields the app uses). The object is loose: the other counters of
 * the row (wins, losses, distinct buyers, buy and sell times, sales) are none of the app's business
 * and are not read.
 */
const itemStatsRowSchema = z.looseObject({
  item_id: z.int().positive(),
  bucket: z.int().nonnegative(),
  matches: z.int().nonnegative(),
});

/**
 * Read the purchases of every item by minute out of deadlock-api's item statistics.
 *
 * @param body - The parsed JSON body of the response.
 * @returns The readable rows, sorted by item and then by minute, one per (item, minute) pair: the
 *   purchases of rows that share a pair are added together, so that a pair never has two values.
 *   The list is empty when the answer has no readable row.
 * @throws AppError of kind `invalid_payload` when the body is not an array (the context `issue` is
 *   `<path>: <code>` of the first problem, never a value of the payload).
 */
export function parseItemStats(body: unknown): readonly ItemStatsRow[] {
  // Purchases by item, then by minute. A repeated (item, minute) pair is added up rather than kept
  // once.
  const purchasesByItem = new Map<number, Map<number, number>>();
  for (const row of readRows(body, itemStatsRowSchema, INVALID_STATISTICS)) {
    const { item_id: itemId, bucket: minute, matches: purchases } = row;
    const purchasesByMinute = purchasesByItem.get(itemId) ?? new Map<number, number>();
    purchasesByMinute.set(minute, (purchasesByMinute.get(minute) ?? 0) + purchases);
    purchasesByItem.set(itemId, purchasesByMinute);
  }
  return [...purchasesByItem]
    .toSorted(([first], [second]) => first - second)
    .flatMap(([itemId, purchasesByMinute]) =>
      [...purchasesByMinute]
        .toSorted(([first], [second]) => first - second)
        .map(([minute, purchases]) => ({ itemId, minute, purchases })),
    );
}

/** The matches in which one item was bought, among the players of a hero. */
export interface ItemPurchases {
  /** The item, as deadlock-api numbers it (the `id` of the item catalogue). */
  readonly itemId: number;
  /** How many matches the item was bought in (0 or more). */
  readonly matches: number;
}

/** One row of the answer without a bucket (only the fields the app uses). */
const itemPurchasesRowSchema = z.looseObject({
  item_id: z.int().positive(),
  matches: z.int().nonnegative(),
});

/**
 * Read the matches each item was bought in out of deadlock-api's item statistics asked without a
 * bucket (one row per item, all minutes of the match together).
 *
 * @param body - The parsed JSON body of the response.
 * @returns The readable rows, one per item (the rows of a repeated item are added together), sorted
 *   by item. The list is empty when the answer has no readable row.
 * @throws AppError of kind `invalid_payload` when the body is not an array, as
 *   {@link parseItemStats}.
 */
export function parseItemPurchases(body: unknown): readonly ItemPurchases[] {
  const matchesByItem = new Map<number, number>();
  for (const row of readRows(body, itemPurchasesRowSchema, INVALID_STATISTICS)) {
    matchesByItem.set(row.item_id, (matchesByItem.get(row.item_id) ?? 0) + row.matches);
  }
  return [...matchesByItem]
    .toSorted(([first], [second]) => first - second)
    .map(([itemId, matches]) => ({ itemId, matches }));
}

/** The matches one item was imbued into one ability in, among the players of a hero. */
export interface ItemImbues {
  /** The item, as deadlock-api numbers it (the `id` of the item catalogue). */
  readonly itemId: number;
  /** The ability it was imbued into, by its id in the item catalogue. */
  readonly abilityId: number;
  /** How many matches the item was bought in and imbued into that ability. */
  readonly matches: number;
}

/** One row of the answer by imbued ability: the bucket is the ability (`0` for none). */
const itemImbuesRowSchema = z.looseObject({
  item_id: z.int().positive(),
  bucket: z.int().positive(),
  matches: z.int().nonnegative(),
});

/**
 * Read the matches each item was imbued into each ability in out of deadlock-api's item statistics
 * asked with `bucket=imbued_ability` (one row per item and ability).
 *
 * @param body - The parsed JSON body of the response.
 * @returns The readable rows, in the order of the answer. A purchase imbued into nothing (bucket
 *   `0`) is no row; the list is empty when the answer has no readable row.
 * @throws AppError of kind `invalid_payload` when the body is not an array, as
 *   {@link parseItemStats}.
 */
export function parseItemImbues(body: unknown): readonly ItemImbues[] {
  return readRows(body, itemImbuesRowSchema, INVALID_STATISTICS).map((row) => ({
    itemId: row.item_id,
    abilityId: row.bucket,
    matches: row.matches,
  }));
}
