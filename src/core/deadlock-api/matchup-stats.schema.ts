/**
 * Validation of the answers the counter pages read from deadlock-api:
 * - `GET /v1/analytics/hero-counter-stats`: one row per hero and enemy hero, with the matches they
 *   met in ({@link parseMatchesAgainst});
 * - `GET /v1/analytics/item-stats` with `bucket=enemy_hero`: one row per item and enemy hero, with the
 *   matches the item was bought in ({@link parsePurchasesAgainst}).
 *
 * This module is lenient on purpose: a row it cannot read is skipped, and the others stay usable.
 * Only a body that is not even a list is an error.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import type { ItemPurchasesAgainst } from '../counters/counter-stats';
import type { HeroId } from '../domain/hero';
import { readRows } from './list-body';

/** One row of the matchups (only the fields the app uses). */
const matchupRowSchema = z.looseObject({
  hero_id: z.int().positive(),
  enemy_hero_id: z.int().positive(),
  matches_played: z.int().nonnegative(),
});

/** One row of the purchases: the bucket is the enemy hero. */
const purchaseRowSchema = z.looseObject({
  item_id: z.int().positive(),
  bucket: z.int().positive(),
  matches: z.int().nonnegative(),
});

/**
 * Read how many matches a hero played against each other hero.
 *
 * @param body - The parsed JSON body of `hero-counter-stats`.
 * @param heroId - The hero: the answer holds the rows of every one.
 * @returns The matches, by enemy hero id.
 * @throws AppError of kind `invalid_payload` when the body is not a list.
 */
export function parseMatchesAgainst(body: unknown, heroId: HeroId): ReadonlyMap<number, number> {
  return new Map(
    readRows(body, matchupRowSchema, 'The matchups are invalid')
      .filter((row) => row.hero_id === heroId)
      .map((row) => [row.enemy_hero_id, row.matches_played]),
  );
}

/**
 * Read how many matches each item was bought in against each enemy hero.
 *
 * @param body - The parsed JSON body of `item-stats` with `bucket=enemy_hero`.
 * @returns The readable rows, in the order of the answer.
 * @throws AppError of kind `invalid_payload` when the body is not a list.
 */
export function parsePurchasesAgainst(body: unknown): readonly ItemPurchasesAgainst[] {
  return readRows(body, purchaseRowSchema, 'The purchases by enemy hero are invalid').map(
    (row) => ({
      enemyHeroId: row.bucket,
      itemId: row.item_id,
      matches: row.matches,
    }),
  );
}
