/**
 * Tests of the service of the counter pages: what it downloads, how long it keeps it, and what it
 * gives when a request or the hero catalogue fails.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { MemoryLogger } from '../adapters/dev/memory-logger.adapter';
import type { CohortQuery } from '../core/deadlock-api/endpoints';
import type { HeroAsset } from '../core/domain/hero';
import { AppError } from '../core/errors/app-error';
import { createTestDatabase } from '../test/test-data';
import { ApiCacheRepository } from './api-cache.repository';
import { CountersService, type CountersApi } from './counters.service';
import type { AnalyticsFetch } from './deadlock-api.service';

const START = Date.UTC(2026, 11, 27, 15, 0, 0);
const DAY = 24 * 60 * 60_000;

/**
 * Wrap a value as a fetched answer of a community request.
 *
 * @param value - The value.
 * @returns The answer.
 */
function fetched<T>(value: T): Promise<AnalyticsFetch<T>> {
  return Promise.resolve({ kind: 'fetched', value });
}

/**
 * The service on a fake API, whose answers and calls the test reads and changes. No account is
 * linked: the pages show the game.
 *
 * @returns The service, the state of the API, the clock and the logger.
 */
function setUp() {
  const clock = { now: START };
  const state = {
    heroMatches: 1_000,
    paused: false,
    queries: [] as CohortQuery[],
    calls: [] as string[],
    heroes: [] as HeroAsset[],
    heroesFail: false,
  };
  /** Note a call, and tell what it was asked. */
  const called = (name: string, query: CohortQuery) => {
    state.calls.push(name);
    state.queries.push(query);
  };
  const api: CountersApi = {
    fetchHeroSample: (query) => {
      called('sample', query);
      return fetched(state.heroMatches);
    },
    fetchMatchesAgainst: (query) => {
      called('matchups', query);
      return fetched(new Map([[3, 1_000]]));
    },
    fetchItemPurchases: (query) => {
      called('purchases', query);
      return fetched([{ itemId: 7, matches: 500 }]);
    },
    fetchPurchasesAgainst: (query) => {
      called('against', query);
      return fetched([{ enemyHeroId: 3, itemId: 7, matches: 700 }]);
    },
    fetchOpponentPurchases: (query) => {
      called('opponents', query);
      return state.paused
        ? Promise.resolve({ kind: 'paused', until: clock.now + 60_000 })
        : fetched([{ itemId: 9, matches: 600 }]);
    },
  };
  const logger = new MemoryLogger();
  const counters = new CountersService({
    accountSource: { currentAccountId: () => Promise.resolve(null) },
    api,
    heroes: {
      getHeroAssets: () =>
        state.heroesFail
          ? Promise.reject(new AppError('network', 'Offline'))
          : Promise.resolve(state.heroes),
    },
    cache: new ApiCacheRepository(createTestDatabase()),
    logger,
    now: () => clock.now,
  });
  return { counters, state, clock, logger };
}

/** What the service makes of the answers of {@link setUp}. */
const STATS = {
  heroes: [{ heroId: 3, counters: [{ itemId: 7, rate: 0.7, usualRate: 0.5 }] }],
  opponents: [{ itemId: 9, rate: 0.1 }],
};

describe('CountersService.getStats', () => {
  it('measures the counters and the opponents, from Oracle up over 30 days', async () => {
    const { counters, state } = setUp();

    await expect(counters.getStats()).resolves.toEqual(STATS);

    expect(state.calls).toEqual(['sample', 'matchups', 'purchases', 'against', 'opponents']);
    const [query] = state.queries;
    expect(query?.badge).toEqual({ min: 81, max: 116 });
    expect(query?.sinceUnixS).toBe(Date.UTC(2026, 10, 27) / 1_000);
    // Every request is about the same matches, or the rates would mean nothing.
    expect(state.queries.every((other) => JSON.stringify(other) === JSON.stringify(query))).toBe(
      true,
    );
  });

  it('downloads the figures once a week', async () => {
    const { counters, state, clock } = setUp();
    await counters.getStats();
    clock.now += 6 * DAY;
    await expect(counters.getStats()).resolves.toEqual(STATS);
    expect(state.calls).toHaveLength(5);

    clock.now += 2 * DAY;
    await counters.getStats();
    expect(state.calls).toHaveLength(10);
  });

  it('keeps the figures of before when a request is refused, and fails when there are none', async () => {
    const { counters, state, clock } = setUp();
    state.paused = true;
    await expect(counters.getStats()).rejects.toMatchObject({ kind: 'rate_limited' });

    state.paused = false;
    await counters.getStats();
    clock.now += 8 * DAY;
    state.paused = true;
    await expect(counters.getStats()).resolves.toEqual(STATS);
  });

  it('never keeps an answer without a match', async () => {
    const { counters, state } = setUp();
    state.heroMatches = 0;
    await expect(counters.getStats()).rejects.toMatchObject({ kind: 'invalid_payload' });

    state.heroMatches = 1_000;
    await expect(counters.getStats()).resolves.toEqual(STATS);
  });
});

describe('CountersService.getHeroes', () => {
  it('gives the hero catalogue, or none with a warning when it cannot be read', async () => {
    const { counters, state, logger } = setUp();
    state.heroes = [
      { id: 3, name: 'Vindicta', imageUrl: null, minimapImageUrl: null, loadout: null },
    ];
    await expect(counters.getHeroes()).resolves.toEqual(state.heroes);

    state.heroesFail = true;
    await expect(counters.getHeroes()).resolves.toEqual([]);
    expect(logger.entries.some((entry) => entry.level === 'warn')).toBe(true);
  });
});
