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
import { AppError } from '../errors/app-error';
import { describeFirstIssue } from '../errors/first-issue';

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

/** The body of an answer: a list of anything, each row being validated on its own. */
const bodySchema = z.array(z.unknown());

/**
 * Read the rows of an answer that must be a list.
 *
 * @param body - The parsed JSON body.
 * @param schema - The schema of one row.
 * @param what - What the answer is, for the error.
 * @returns The rows that fit the schema.
 * @throws AppError of kind `invalid_payload` when the body is not a list (the context `issue` is
 *   `<path>: <code>` of the first problem, never a value of the payload).
 */
function readRows<Row>(body: unknown, schema: z.ZodType<Row>, what: string): Row[] {
  const elements = bodySchema.safeParse(body);
  if (!elements.success) {
    throw new AppError('invalid_payload', `The ${what} are invalid`, {
      context: { issue: describeFirstIssue(elements.error) },
    });
  }
  return elements.data.flatMap((element) => {
    const row = schema.safeParse(element);
    return row.success ? [row.data] : [];
  });
}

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
    readRows(body, matchupRowSchema, 'matchups')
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
  return readRows(body, purchaseRowSchema, 'purchases by enemy hero').map((row) => ({
    enemyHeroId: row.bucket,
    itemId: row.item_id,
    matches: row.matches,
  }));
}
