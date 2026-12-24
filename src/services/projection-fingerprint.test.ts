/**
 * The guard of `PROJECTION_VERSION`: the values the projection stores for a fixed set of archives
 * must not change while the version stays the same.
 *
 * Every projection is stored with the version that wrote it, and only a new version makes the app
 * project its archives again (see `PROJECTION_VERSION` in `core/analysis/registry.ts`). A change of
 * a metric, a damage-source value, a review value or a support figure that forgets to bump it leaves
 * every player with values the code no longer computes, silently. This test projects the matches
 * of the synthetic history and compares a fingerprint of everything stored with the one recorded
 * for the current version.
 *
 * When it fails:
 * - the projected values changed on purpose: bump `PROJECTION_VERSION` (and describe the new version
 *   in its comment), then record the version and the fingerprint the failure shows below;
 * - only the synthetic fixtures changed (`adapters/dev/fixtures`), not the computation: record the
 *   new fingerprint and keep the version.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { createFixtureApi } from '../adapters/dev/fixture-http-client.adapter';
import { PROJECTION_VERSION } from '../core/analysis/registry';
import { createTestServices, projectArchivedMatches } from '../test/create-test-services';
import { testMatchId } from '../test/test-data';
import { MetricsRepository } from './metrics.repository';

/** The current time of the synthetic history: fixed, so that the archives are always the same. */
const START = Date.UTC(2026, 9, 22, 12, 0, 0);

/** How many matches the synthetic history holds: enough for a dozen archived Paige matches. */
const HISTORY_SIZE = 40;

/**
 * The version and the fingerprint recorded for it. Update both together, as the header says.
 */
const RECORDED = { version: 6, fingerprint: 'd60ab021' };

/**
 * A 32-bit FNV-1a hash of a text, written in hexadecimal: short enough to read in a failure, and
 * enough to tell that something changed.
 *
 * @param text - The text.
 * @returns The hash.
 */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

describe('PROJECTION_VERSION', () => {
  it('is bumped whenever the projected values of the same archives change', async () => {
    const test = createTestServices({
      now: () => START,
      handler: createFixtureApi({ now: START, matchCount: HISTORY_SIZE }),
    });
    await test.services.sync.syncNow('startup');
    await projectArchivedMatches(test, { now: () => START });
    const accountId = test.accountId ?? expect.unreachable('the services link an account');
    const rows = await test.database.select(
      'SELECT match_id FROM match_projections WHERE account_id = $1 ORDER BY match_id',
      [accountId],
    );
    const metrics = new MetricsRepository(test.database);
    const stored: [number, [string, number | null][]][] = [];
    for (const row of rows) {
      const matchId = testMatchId((row as { match_id: number }).match_id);
      const values = await metrics.getValues(accountId, matchId);
      stored.push([matchId, [...values].sort(([left], [right]) => left.localeCompare(right))]);
    }

    // Enough matches to cover the metrics, or the guard would guard nothing.
    expect(stored.length).toBeGreaterThan(5);
    expect({ version: PROJECTION_VERSION, fingerprint: fnv1a(JSON.stringify(stored)) }).toEqual(
      RECORDED,
    );
  }, 30_000);
});
