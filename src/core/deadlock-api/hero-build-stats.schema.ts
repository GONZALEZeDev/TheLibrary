/**
 * Validation of deadlock-api's build statistics of a hero (`GET /v1/analytics/hero-build-stats`).
 *
 * The answer is a JSON array with one row per build: how many matches the build was played in, how
 * many it won and lost, and how many distinct players chose it. The build of a match is the one the
 * player had selected when the match started. The app reads the build, its matches and its wins:
 * from them the Builds tab ranks the most played builds.
 *
 * This module is lenient on purpose: a row it cannot read is skipped, and the others stay usable.
 * Only a body that is not even a list is an error.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import { AppError } from '../errors/app-error';
import { describeFirstIssue } from '../errors/first-issue';

/** The matches of one build of a hero. */
export interface HeroBuildStatsRow {
  /** The build, as deadlock-api numbers it (unique for a hero only). */
  readonly buildId: number;
  /** How many matches the build was selected in at the start. */
  readonly matches: number;
  /** How many of those matches were won. */
  readonly wins: number;
}

/**
 * One row of the answer (only the fields the app uses). The object is loose: the other counters of
 * the row (losses, players, bucket, performance totals) are none of the app's business.
 */
const heroBuildStatsRowSchema = z.looseObject({
  hero_build_id: z.int().nonnegative(),
  matches: z.int().nonnegative(),
  wins: z.int().nonnegative(),
});

/** The body of the answer: a list of anything, each row being validated on its own. */
const heroBuildStatsBodySchema = z.array(z.unknown());

/**
 * Read the matches and wins of every build out of deadlock-api's build statistics.
 *
 * @param body - The parsed JSON body of the response.
 * @returns The readable rows, one per build (the rows of a repeated build are added together),
 *   sorted by matches with the most played first, ties by build id so that the order is stable.
 *   The list is empty when the answer has no readable row.
 * @throws AppError of kind `invalid_payload` when the body is not an array (the context `issue` is
 *   `<path>: <code>` of the first problem, never a value of the payload).
 */
export function parseHeroBuildStats(body: unknown): readonly HeroBuildStatsRow[] {
  const elements = heroBuildStatsBodySchema.safeParse(body);
  if (!elements.success) {
    throw new AppError('invalid_payload', 'The build statistics are invalid', {
      context: { issue: describeFirstIssue(elements.error) },
    });
  }
  // Matches and wins by build, added up across the rows that repeat a build.
  const totals = new Map<number, { matches: number; wins: number }>();
  for (const element of elements.data) {
    const row = heroBuildStatsRowSchema.safeParse(element);
    // A row that does not fit the schema is skipped: one odd row must not hide the others.
    if (!row.success) {
      continue;
    }
    const { hero_build_id: buildId, matches, wins } = row.data;
    const total = totals.get(buildId) ?? { matches: 0, wins: 0 };
    totals.set(buildId, { matches: total.matches + matches, wins: total.wins + wins });
  }
  return [...totals]
    .map(([buildId, { matches, wins }]) => ({ buildId, matches, wins }))
    .toSorted((first, second) => second.matches - first.matches || first.buildId - second.buildId);
}
