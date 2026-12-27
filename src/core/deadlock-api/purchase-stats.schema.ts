/**
 * Validation of the answers the purchase review reads from deadlock-api:
 * - `GET /v1/analytics/item-stats` without a bucket: one row per item bought by the players of a
 *   cohort, with in how many matches and when on average ({@link parseItemRates});
 * - the same with `bucket=enemy_hero`: one row per item and per enemy hero, the bucket being the
 *   hero ({@link parseCounterRates});
 * - `GET /v1/analytics/hero-stats`: one row per hero with his totals over the cohort's matches
 *   ({@link parseHeroAverages}).
 *
 * The item rows say in how many matches an item was bought, but not how many matches the cohort
 * holds: the caller gives it, from the hero statistics and the matchups (`hero-counter-stats`). The
 * most bought item cannot stand for it: it was in every match of Paige once, and in 90 % of them on
 * 2026-12-27, which made every rate read a tenth too high.
 *
 * Like the other readers, a row that does not fit is skipped on its own, and only a body that is not
 * a list is an error, which never quotes the payload.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import type { HeroAverage, ItemRate, ItemRates } from '../analysis/purchases/purchase-reference';
import { AppError } from '../errors/app-error';
import { describeFirstIssue } from '../errors/first-issue';

/** One item row: the item, the bucket (the enemy hero when asked), the matches and the buy time. */
const itemRowSchema = z.looseObject({
  item_id: z.int().positive(),
  bucket: z.int().nonnegative().optional(),
  matches: z.int().nonnegative(),
  avg_buy_time_s: z.number().nonnegative(),
});

/** One row of the hero statistics: the hero, his matches and his totals over them. */
const heroRowSchema = z.looseObject({
  hero_id: z.int().positive(),
  matches: z.int().nonnegative(),
  total_kills: z.number().nonnegative(),
  total_deaths: z.number().nonnegative(),
  total_assists: z.number().nonnegative(),
  total_player_damage: z.number().nonnegative(),
  total_player_damage_taken: z.number().nonnegative(),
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
 * @throws AppError of kind `invalid_payload` when the body is not a list.
 */
function readRows<Row>(body: unknown, schema: z.ZodType<Row>, what: string): Row[] {
  const elements = bodySchema.safeParse(body);
  if (!elements.success) {
    throw new AppError('invalid_payload', `The ${what} are invalid`, {
      context: { issue: describeFirstIssue(elements.error) },
    });
  }
  const rows: Row[] = [];
  for (const element of elements.data) {
    const row = schema.safeParse(element);
    if (row.success) {
      rows.push(row.data);
    }
  }
  return rows;
}

/**
 * Turn item rows of one set of matches into rates.
 *
 * @param rows - The rows of the set.
 * @param matches - How many matches the set holds.
 * @param minRate - The lowest rate kept (0 keeps them all).
 * @returns The rates; at most 1, as the two counts come from two answers.
 */
function ratesOf(
  rows: readonly z.infer<typeof itemRowSchema>[],
  matches: number,
  minRate: number,
): ItemRates {
  const items = new Map<number, ItemRate>();
  for (const row of rows) {
    const rate = matches === 0 ? 0 : Math.min(1, row.matches / matches);
    if (rate >= minRate && !items.has(row.item_id)) {
      items.set(row.item_id, {
        itemId: row.item_id,
        rate,
        avgBuyS: row.avg_buy_time_s,
        matches: row.matches,
      });
    }
  }
  return { matches, items };
}

/**
 * Read the purchase rates of the items in a cohort's matches.
 *
 * @param body - The parsed JSON body of `item-stats` without a bucket.
 * @param matches - How many matches the cohort holds.
 * @returns The rates of the items.
 * @throws AppError of kind `invalid_payload` when the body is not a list.
 */
export function parseItemRates(body: unknown, matches: number): ItemRates {
  return ratesOf(readRows(body, itemRowSchema, 'item rates'), matches, 0);
}

/**
 * Read the purchase rates of the items among the players who all bought one given item.
 *
 * @param body - The parsed JSON body of `item-stats` with `include_item_ids`.
 * @param itemId - The item they all bought: its matches are all the matches of the answer.
 * @returns The rates; no matches and no item when the answer does not hold the item.
 * @throws AppError of kind `invalid_payload` when the body is not a list.
 */
export function parseStyleRates(body: unknown, itemId: number): ItemRates {
  const rows = readRows(body, itemRowSchema, 'item rates');
  const matches = rows.find((row) => row.item_id === itemId)?.matches ?? 0;
  return matches === 0 ? { matches, items: new Map() } : ratesOf(rows, matches, 0);
}

/**
 * Read the purchase rates of the items against each enemy hero.
 *
 * @param body - The parsed JSON body of `item-stats` with `bucket=enemy_hero`.
 * @param matchesAgainst - How many matches the cohort played against each hero, by hero id.
 * @param minRate - The lowest rate kept against a hero: the counters need no rarer item, and the
 *   answer is large (an item per hero per item).
 * @returns The rates against each hero, by hero id, each with its own matches; a hero whose matches
 *   are not known is left out.
 * @throws AppError of kind `invalid_payload` when the body is not a list.
 */
export function parseCounterRates(
  body: unknown,
  matchesAgainst: ReadonlyMap<number, number>,
  minRate: number,
): ReadonlyMap<number, ItemRates> {
  const byHero = new Map<number, z.infer<typeof itemRowSchema>[]>();
  for (const row of readRows(body, itemRowSchema, 'counter rates')) {
    // A row without a bucket is of no hero.
    if (row.bucket === undefined) {
      continue;
    }
    const rows = byHero.get(row.bucket) ?? [];
    rows.push(row);
    byHero.set(row.bucket, rows);
  }
  return new Map(
    [...byHero.entries()]
      .toSorted(([first], [second]) => first - second)
      .flatMap(([heroId, rows]) => {
        const matches = matchesAgainst.get(heroId) ?? 0;
        return matches === 0 ? [] : [[heroId, ratesOf(rows, matches, minRate)] as const];
      }),
  );
}

/**
 * Read what each hero does per match in a cohort.
 *
 * @param body - The parsed JSON body of `hero-stats`.
 * @returns The averages of each hero who played at least one match, by hero id.
 * @throws AppError of kind `invalid_payload` when the body is not a list.
 */
export function parseHeroAverages(body: unknown): ReadonlyMap<number, HeroAverage> {
  const averages = new Map<number, HeroAverage>();
  for (const row of readRows(body, heroRowSchema, 'hero statistics')) {
    if (row.matches <= 0 || averages.has(row.hero_id)) {
      continue;
    }
    averages.set(row.hero_id, {
      heroId: row.hero_id,
      matches: row.matches,
      kills: row.total_kills / row.matches,
      deaths: row.total_deaths / row.matches,
      assists: row.total_assists / row.matches,
      playerDamage: row.total_player_damage / row.matches,
      damageTaken: row.total_player_damage_taken / row.matches,
    });
  }
  return averages;
}
