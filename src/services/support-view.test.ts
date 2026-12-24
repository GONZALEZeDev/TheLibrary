/**
 * Tests of the view of the support block: the support figures of a match, phase by phase, compared
 * with the curve of the tier above.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { durationWindowOf } from '../core/analysis/cohort';
import type { CurvePoint } from '../core/deadlock-api/performance-curve.schema';
import type { CohortRead } from './benchmark.service';
import { buildSupportBlock } from './support-view';

/** A 30-minute match: three phases, every one compared whole (window 30–35 min). */
const DURATION_S = 1_800;

/** The tier above the player's, as the cohort of the tests. */
const TIER_ABOVE = { kind: 'tier', tier: 8 } as const;

/**
 * A curve whose counters all grow by the given amounts per minute, with no spread at the start.
 *
 * @param perMinute - The growth per minute of the damage to heroes and of the healing + barrier.
 * @returns Points every 180 s up to 900 s, then every 300 s up to 1 800 s.
 */
function linearCurve(perMinute: { damage: number; given: number }): CurvePoint[] {
  const times = [180, 360, 540, 720, 900, 1_200, 1_500, 1_800];
  return times.map((timeS) => {
    const minutes = timeS / 60;
    const counters = {
      net_worth: 1_000 * minutes,
      player_damage: perMinute.damage * minutes,
      boss_damage: 100 * minutes,
      kills: 0.1 * minutes,
      deaths: 0.1 * minutes,
      given_total: perMinute.given * minutes,
    };
    return {
      timeS,
      avg: counters,
      // A spread that grows with the time, as a cumulative counter's does.
      std: Object.fromEntries(
        Object.entries(counters).map(([stat, value]) => [stat, value * 0.3]),
      ) as typeof counters,
    };
  });
}

/**
 * What the cache holds for the tier above.
 *
 * @param curve - Its curve.
 * @returns The read of the cache.
 */
function cached(curve: readonly CurvePoint[]): CohortRead {
  const cohort = { rank: TIER_ABOVE, window: durationWindowOf(DURATION_S) };
  return {
    kind: 'cached',
    stale: false,
    data: {
      wanted: cohort,
      used: cohort,
      sampleMatches: 4_000,
      benchmark: new Map([
        ['teammate_healing', [100, 400, 700, 1_300, 2_200, 3_400, 4_900, 6_000, 8_700]],
        ['teammate_barriering', [600, 1_400, 2_000, 3_300, 5_200, 7_100, 8_900, 10_000, 12_200]],
      ]),
      curve,
      fetchedAt: 1_765_000_000_000,
    },
  };
}

/** The values the projection stored for the match: the rates over each phase, and the totals. */
const VALUES = new Map<string, number | null>([
  ['support.hero_damage.early', 2_000],
  ['support.hero_damage.mid', 9_000],
  ['support.hero_damage.late', 6_000],
  ['hero_damage_per_min_early.community_window', 200],
  ['hero_damage_per_min_mid.community_window', 600],
  ['hero_damage_per_min_late.community_window', 1_200],
  ['support.given_total.early', 1_500],
  ['support.given_total.mid', 4_500],
  ['support.given_total.late', 2_200],
  ['support.given_total.early.community_window', 150],
  ['support.given_total.mid.community_window', 300],
  ['support.given_total.late.community_window', 440],
  ['support.ally_healing.early', 200],
  ['support.ally_barrier.early', 350],
  ['support.self_healing.early', 0],
  ['support.self_barrier.early', 950],
  ['support.lane_opponent_damage.early', 1_650],
  ['support.heal_prevented', 640],
  ['teammate_healing', 2_200],
  ['teammate_barriering', 9_000],
]);

describe('buildSupportBlock', () => {
  it('compares the damage and the healing + barrier with the curve of the tier above', () => {
    const block = buildSupportBlock({
      values: VALUES,
      durationS: DURATION_S,
      previous: [],
      ratesWindow: durationWindowOf(DURATION_S),
      cohortRead: cached(linearCurve({ damage: 600, given: 300 })),
      comparedWith: 'tier_above',
    });

    const given = block.rows.find((row) => row.stat === 'given_total');
    const mid = given?.cells.find((cell) => cell.phase === 'mid');
    // 300 per minute against a cohort at 300 per minute: right on its average.
    expect(mid?.community).toMatchObject({ kind: 'curve', percentile: 50, label: 'around' });
    // The comparison is in totals of the phase: 15 minutes of mid game.
    expect(mid?.comparison).toEqual({ player: 4_500, community: 4_500 });
    const damage = block.rows.find((row) => row.stat === 'hero_damage');
    // 200 per minute in the early game against 600: well below.
    expect(damage?.cells[0]?.community).toMatchObject({ kind: 'curve', label: 'well_below' });
    expect(damage?.cells[0]?.value).toBe(2_000);
  });

  it("gives the tier above's figure over the whole phase when only a stretch of it is compared", () => {
    // A 33:42 match is in the 30–35 min window, whose matches all reach 30:00: the late phase is
    // compared from 25:00 to 30:00 only, but it lasted 8.7 minutes.
    const durationS = 2_022;
    const block = buildSupportBlock({
      values: VALUES,
      durationS,
      previous: [],
      ratesWindow: durationWindowOf(durationS),
      cohortRead: cached(linearCurve({ damage: 600, given: 300 })),
      comparedWith: 'tier_above',
    });

    const late = block.rows
      .find((row) => row.stat === 'given_total')
      ?.cells.find((cell) => cell.phase === 'late');
    // 300 per minute over the 8.7 minutes of the phase, like the player's total of the phase.
    expect(late?.comparison?.community).toBeCloseTo(300 * ((durationS - 1_500) / 60));
  });

  it('leaves the split rows and the lane-opponent damage uncompared', () => {
    const block = buildSupportBlock({
      values: VALUES,
      durationS: DURATION_S,
      previous: [],
      ratesWindow: durationWindowOf(DURATION_S),
      cohortRead: cached(linearCurve({ damage: 600, given: 300 })),
      comparedWith: 'tier_above',
    });

    for (const stat of ['ally_healing', 'ally_barrier', 'self_healing', 'self_barrier'] as const) {
      const row = block.rows.find((candidate) => candidate.stat === stat);
      expect(
        row?.cells.every((cell) => cell.community === null),
        stat,
      ).toBe(true);
    }
    const lane = block.rows.find((row) => row.stat === 'lane_opponent_damage');
    expect(lane?.cells.map((cell) => cell.value)).toEqual([1_650, null, null]);
    expect(block.healPrevented).toBe(640);
  });

  it('compares the healing and barrier given to allies over the match with the tier above', () => {
    const block = buildSupportBlock({
      values: VALUES,
      durationS: DURATION_S,
      previous: [],
      ratesWindow: durationWindowOf(DURATION_S),
      cohortRead: cached(linearCurve({ damage: 600, given: 300 })),
      comparedWith: 'tier_above',
    });

    expect(block.wholeMatch.map((row) => row.key)).toEqual([
      'teammate_healing',
      'teammate_barriering',
    ]);
    // 2 200 is the median of the healing table.
    expect(block.wholeMatch[0]?.community).toEqual({ kind: 'percentile', percentile: 50 });
    expect(block.wholeMatch[0]?.comparison).toEqual({ player: 2_200, community: 2_200 });
  });

  it('gives cells without community when the tier above is not cached', () => {
    const block = buildSupportBlock({
      values: VALUES,
      durationS: DURATION_S,
      previous: [],
      ratesWindow: durationWindowOf(DURATION_S),
      cohortRead: { kind: 'missing' },
      comparedWith: 'tier_above',
    });

    expect(block.community).toEqual({ kind: 'missing' });
    const given = block.rows.find((row) => row.stat === 'given_total');
    expect(given?.cells.every((cell) => cell.community?.kind === 'missing')).toBe(true);
    expect(given?.cells[1]?.value).toBe(4_500);
  });

  it('has no community for the healing + barrier when the curve lacks it', () => {
    const curve = linearCurve({ damage: 600, given: 300 }).map((point) => ({
      ...point,
      avg: { ...point.avg, given_total: undefined },
      std: { ...point.std, given_total: undefined },
    }));
    const block = buildSupportBlock({
      values: VALUES,
      durationS: DURATION_S,
      previous: [],
      ratesWindow: durationWindowOf(DURATION_S),
      cohortRead: cached(curve),
      comparedWith: 'tier_above',
    });

    const given = block.rows.find((row) => row.stat === 'given_total');
    expect(given?.cells.every((cell) => cell.community?.kind === 'missing')).toBe(true);
    // The damage is still compared.
    const damage = block.rows.find((row) => row.stat === 'hero_damage');
    expect(damage?.cells[1]?.community?.kind).toBe('curve');
  });
});
