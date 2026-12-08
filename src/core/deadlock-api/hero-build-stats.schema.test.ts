/**
 * Tests of the reading of deadlock-api's build statistics of a hero
 * (`GET /v1/analytics/hero-build-stats`).
 *
 * Every payload here is synthetic: it has the shape of a real answer (a row per build, with
 * counters the app does not read) but none of its data.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { AppError } from '../errors/app-error';
import { parseHeroBuildStats } from './hero-build-stats.schema';

/**
 * One row of the answer in the exact shape of the API (counters the app ignores included).
 *
 * @param buildId - The build of the row.
 * @param matches - The matches played with it.
 * @param wins - The matches won with it.
 * @returns The raw row.
 */
function rawRow(buildId: number, matches: number, wins: number): Record<string, unknown> {
  return {
    hero_id: 67,
    hero_build_id: buildId,
    bucket: 0,
    wins,
    losses: matches - wins,
    matches,
    players: Math.floor(matches / 2),
  };
}

describe('parseHeroBuildStats', () => {
  it('reads the build, its matches and its wins', () => {
    expect(parseHeroBuildStats([rawRow(923614, 26738, 15631)])).toEqual([
      { buildId: 923614, matches: 26738, wins: 15631 },
    ]);
  });

  it('sorts the builds by matches, the most played first, ties by build id', () => {
    const rows = parseHeroBuildStats([
      rawRow(30, 100, 50),
      rawRow(20, 500, 250),
      rawRow(10, 100, 40),
    ]);

    expect(rows.map((row) => row.buildId)).toEqual([20, 10, 30]);
  });

  it('skips a row it cannot read and keeps the others', () => {
    // A count that is not a number makes the row unreadable.
    const unreadable = { ...rawRow(11, 10, 5), matches: 'ten' };

    expect(parseHeroBuildStats([unreadable, rawRow(12, 20, 10)])).toEqual([
      { buildId: 12, matches: 20, wins: 10 },
    ]);
  });

  it('adds up the rows of a repeated build', () => {
    expect(parseHeroBuildStats([rawRow(7, 10, 4), rawRow(7, 5, 3)])).toEqual([
      { buildId: 7, matches: 15, wins: 7 },
    ]);
  });

  it('throws invalid_payload when the body is not a list', () => {
    expect(() => parseHeroBuildStats({ rows: [] })).toThrow(AppError);
    expect(() => parseHeroBuildStats({ rows: [] })).toThrow(
      expect.objectContaining({
        kind: 'invalid_payload',
        message: 'The build statistics are invalid',
        context: { issue: '(root): invalid_type' },
      }),
    );
  });
});
