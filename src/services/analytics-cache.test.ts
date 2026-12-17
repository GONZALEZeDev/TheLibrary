/**
 * Tests of the rules every service of the community data keeps its entries by (`AnalyticsCache`):
 * one refresh at a time per key, failures turned into `unavailable`, unreadable entries reported
 * once, and nothing stored once the account changed. The services themselves are tested with what
 * they download, in their own test files.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { MemoryLogger } from '../adapters/dev/memory-logger.adapter';
import type { AccountId } from '../core/domain/account';
import { AppError } from '../core/errors/app-error';
import { createTestDatabase, testAccountId } from '../test/test-data';
import { AnalyticsCache, COHORT_MAX_AGE_MS, isStale, type DecodedEntry } from './analytics-cache';
import { ApiCacheRepository } from './api-cache.repository';

const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);
const ACCOUNT = testAccountId(1000001);
const KEY = 'analytics.test.1';

/**
 * A cache of the tests, with the account it reports as linked.
 *
 * @returns The cache, its repository, its logger and the linked account (which a test may change).
 */
function setUp() {
  const repository = new ApiCacheRepository(createTestDatabase());
  const logger = new MemoryLogger();
  const linked: { current: AccountId | null } = { current: ACCOUNT };
  const analytics = new AnalyticsCache({
    cache: repository,
    accountSource: { currentAccountId: () => Promise.resolve(linked.current) },
    logger,
    now: () => NOW,
    messages: { unavailable: 'Unavailable', unreadable: 'Unreadable', notStored: 'Not stored' },
  });
  return { analytics, repository, logger, linked };
}

/**
 * Read the JSON of a test entry: a number.
 *
 * @param payloadJson - The stored JSON.
 * @returns The number, or `unreadable`.
 */
function decodeNumber(payloadJson: string): DecodedEntry<number> {
  const value: unknown = JSON.parse(payloadJson);
  return typeof value === 'number'
    ? { kind: 'decoded', value }
    : { kind: 'unreadable', issue: 'not_a_number' };
}

describe('AnalyticsCache', () => {
  it('runs one refresh at a time per key, the calls that overlap sharing its answer', async () => {
    const { analytics } = setUp();
    let runs = 0;
    const run = async () => {
      runs += 1;
      await Promise.resolve();
      return 'updated' as const;
    };

    const answers = await Promise.all([analytics.once(KEY, run), analytics.once(KEY, run)]);

    expect(runs).toBe(1);
    expect(answers).toEqual(['updated', 'updated']);
  });

  it('turns a failed refresh into unavailable, with a warning that tells its kind', async () => {
    const { analytics, logger } = setUp();

    const answer = await analytics.once(KEY, () =>
      Promise.reject(new AppError('network', 'Offline')),
    );

    expect(answer).toBe('unavailable');
    expect(logger.entries).toEqual([
      { level: 'warn', scope: 'community', message: 'Unavailable', context: { kind: 'network' } },
    ]);
  });

  it('stores an entry for a day and reads it back with its time', async () => {
    const { analytics, repository } = setUp();

    await expect(analytics.store(ACCOUNT, KEY, '42', NOW)).resolves.toBe(true);

    await expect(analytics.read(KEY, decodeNumber)).resolves.toEqual({ value: 42, fetchedAt: NOW });
    await expect(repository.get(KEY)).resolves.toMatchObject({
      expiresAt: NOW + COHORT_MAX_AGE_MS,
    });
  });

  it('stores nothing once the linked account changed', async () => {
    const { analytics, linked, logger } = setUp();
    linked.current = testAccountId(2000001);

    await expect(analytics.store(ACCOUNT, KEY, '42', NOW)).resolves.toBe(false);

    await expect(analytics.read(KEY, decodeNumber)).resolves.toBeNull();
    expect(logger.entries.map((entry) => entry.message)).toEqual(['Not stored']);
  });

  it('reports an unreadable entry once, until it is written again', async () => {
    const { analytics, logger } = setUp();
    await analytics.store(ACCOUNT, KEY, '"forty-two"', NOW);

    await expect(analytics.read(KEY, decodeNumber)).resolves.toBeNull();
    await expect(analytics.read(KEY, decodeNumber)).resolves.toBeNull();
    await analytics.store(ACCOUNT, KEY, '"still not"', NOW);
    await analytics.read(KEY, decodeNumber);

    expect(logger.entries.filter((entry) => entry.message === 'Unreadable')).toHaveLength(2);
  });

  it('counts a day-old entry, or one dated in the future, as stale', () => {
    expect(isStale(NOW - COHORT_MAX_AGE_MS + 1, NOW)).toBe(false);
    expect(isStale(NOW - COHORT_MAX_AGE_MS, NOW)).toBe(true);
    expect(isStale(NOW + 1, NOW)).toBe(true);
  });
});
