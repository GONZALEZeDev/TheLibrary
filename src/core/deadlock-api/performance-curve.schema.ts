/**
 * Validation of deadlock-api's performance curve (`GET /v1/analytics/player-performance-curve`).
 *
 * The answer is a JSON array with one point per time of the match. Each point gives, for about
 * thirty counters, the average and the standard deviation over the players of the cohort at that
 * time. The averages are cumulative since the start of the match (souls, kills, damage… so far), and
 * the points are 180, 360, 540, 720 and 900 seconds into the match, then every 300 seconds, as far
 * as the longest match of the cohort: a late point only averages the players whose match lasted
 * that long, and the answer does not say how many they are.
 *
 * The app reads five counters that every point must hold: the four its phase analysis compares
 * (souls, damage to heroes, damage to objectives, kills) and the deaths. It also reads the healing
 * and the barrier players gave, which the support block compares as one counter (`given_total`):
 * a point that lacks them keeps the five others, so that the phase analysis never loses its curve
 * over them. This module is lenient on purpose: a point that lacks one of the five, or holds a value
 * that is not a measure, is left out, and the others stay usable. Only a body that is not even a
 * list is an error.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import type { CurveStat } from '../analysis/metric';
import { AppError } from '../errors/app-error';
import { describeFirstIssue } from '../errors/first-issue';

/** The counter of the curve a point may lack: the healing + barrier given. */
type OptionalCurveStat = 'given_total';

/** The counters of a point: the five every point holds, and the healing + barrier when it has them. */
export type CurveCounters = Readonly<Record<Exclude<CurveStat, OptionalCurveStat>, number>> &
  Readonly<Partial<Record<OptionalCurveStat, number | undefined>>>;

/** One point of the community curve: what the cohort had, on average, at one time of the match. */
export interface CurvePoint {
  /** The time of the point, in seconds since the start of the match. */
  readonly timeS: number;
  /** The average of each counter, cumulated since the start of the match. */
  readonly avg: CurveCounters;
  /** The standard deviation of each counter across the players of the cohort (0 or more). */
  readonly std: CurveCounters;
}

/**
 * One point of the answer (only the fields the app uses). The object is loose: the many other
 * counters of the point are none of the app's business and are not read.
 *
 * `z.number()` only accepts finite numbers, and a deviation cannot be negative.
 */
const curvePointRowSchema = z.looseObject({
  game_time: z.int().nonnegative(),
  net_worth_avg: z.number(),
  net_worth_std: z.number().nonnegative(),
  player_damage_avg: z.number(),
  player_damage_std: z.number().nonnegative(),
  boss_damage_avg: z.number(),
  boss_damage_std: z.number().nonnegative(),
  kills_avg: z.number(),
  kills_std: z.number().nonnegative(),
  deaths_avg: z.number(),
  deaths_std: z.number().nonnegative(),
  // Optional: a point without them keeps the five counters above.
  player_healing_avg: z.number().optional(),
  player_healing_std: z.number().nonnegative().optional(),
  player_barriering_avg: z.number().optional(),
  player_barriering_std: z.number().nonnegative().optional(),
});

/** One validated point of the answer. */
type CurvePointRow = z.infer<typeof curvePointRowSchema>;

/** The body of the answer: a list of anything, each point being validated on its own. */
const curveBodySchema = z.array(z.unknown());

/**
 * Map a validated point of the answer to the point the app keeps.
 *
 * @param row - A validated point.
 * @returns The point.
 */
function toCurvePoint(row: CurvePointRow): CurvePoint {
  const given = givenTotalOf(row);
  return {
    timeS: row.game_time,
    avg: {
      net_worth: row.net_worth_avg,
      player_damage: row.player_damage_avg,
      boss_damage: row.boss_damage_avg,
      kills: row.kills_avg,
      deaths: row.deaths_avg,
      ...(given === null ? {} : { given_total: given.avg }),
    },
    std: {
      net_worth: row.net_worth_std,
      player_damage: row.player_damage_std,
      boss_damage: row.boss_damage_std,
      kills: row.kills_std,
      deaths: row.deaths_std,
      ...(given === null ? {} : { given_total: given.std }),
    },
  };
}

/**
 * The healing + barrier given of a point: the sum of the two averages, and the two deviations
 * combined as `√(σ_healing² + σ_barrier²)`. That reads the two counters as independent, which is an
 * approximation: a player who heals a lot often gives a lot of barrier too, so the true deviation
 * is somewhat larger, and a placement on it somewhat too sharp.
 *
 * @param row - A validated point.
 * @returns The average and deviation, or `null` when the point lacks any of the four fields.
 */
function givenTotalOf(row: CurvePointRow): { avg: number; std: number } | null {
  const {
    player_healing_avg: healingAvg,
    player_healing_std: healingStd,
    player_barriering_avg: barrierAvg,
    player_barriering_std: barrierStd,
  } = row;
  if (
    healingAvg === undefined ||
    healingStd === undefined ||
    barrierAvg === undefined ||
    barrierStd === undefined
  ) {
    return null;
  }
  return { avg: healingAvg + barrierAvg, std: Math.hypot(healingStd, barrierStd) };
}

/**
 * Read the community curve of a cohort out of deadlock-api's answer.
 *
 * @param body - The parsed JSON body of the response.
 * @returns The readable points, sorted by time. When two readable points share a time the first one
 *   of the answer is kept, so that a time never has two values. The curve is empty when the cohort
 *   has no readable point.
 * @throws AppError of kind `invalid_payload` when the body is not an array (the context `issue` is
 *   `<path>: <code>` of the first problem, never a value of the payload).
 */
export function parsePerformanceCurve(body: unknown): readonly CurvePoint[] {
  const elements = curveBodySchema.safeParse(body);
  if (!elements.success) {
    throw new AppError('invalid_payload', 'The performance curve is invalid', {
      context: { issue: describeFirstIssue(elements.error) },
    });
  }
  const pointsByTime = new Map<number, CurvePoint>();
  for (const element of elements.data) {
    const row = curvePointRowSchema.safeParse(element);
    // A point that does not fit the schema is skipped, never reported: one odd point must not hide
    // the others, and the same goes for a repeated time (the first reading stays).
    if (row.success && !pointsByTime.has(row.data.game_time)) {
      pointsByTime.set(row.data.game_time, toCurvePoint(row.data));
    }
  }
  return [...pointsByTime.values()].toSorted((first, second) => first.timeS - second.timeS);
}
