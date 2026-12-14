/**
 * Tests of the service of the Builds page: which builds it keeps, how the page is cached for a day,
 * and what it shows when a refresh fails.
 *
 * The API and the item catalogue are small fakes, so that each test says exactly what deadlock-api
 * answers; the cache is the real one, on a test database.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { MemoryLogger } from '../adapters/dev/memory-logger.adapter';
import type { CatalogueItem } from '../core/deadlock-api/assets.schema';
import type { HeroBuild } from '../core/deadlock-api/hero-build.schema';
import type { HeroBuildStatsRow } from '../core/deadlock-api/hero-build-stats.schema';
import type { ItemPurchases } from '../core/deadlock-api/item-stats.schema';
import type { AccountId } from '../core/domain/account';
import { AppError } from '../core/errors/app-error';
import type { Language } from '../core/settings/language';
import type { AccountSource } from '../ports/account-source.port';
import { createTestDatabase, testAccountId } from '../test/test-data';
import { ApiCacheRepository } from './api-cache.repository';
import { BuildsPageService, type BuildsApi } from './builds-page.service';
import type { AnalyticsFetch } from './deadlock-api.service';

const START = Date.UTC(2026, 11, 8, 15, 0, 0);
const DAY = 24 * 60 * 60_000;

/**
 * A shop item of the catalogue of the tests.
 *
 * @param id - Its id.
 * @param cost - Its soul cost.
 * @returns The entry.
 */
function shopItem(id: number, cost: number): CatalogueItem {
  return {
    id,
    className: `upgrade_${String(id)}`,
    name: `Item ${String(id)}`,
    kind: 'upgrade',
    slot: 'spirit',
    tier: 1,
    imageUrl: null,
    cost,
    isActive: false,
    isImbue: false,
    componentClassNames: [],
  };
}

/** The catalogue of the tests: three shop items. */
const ITEMS = [shopItem(1, 800), shopItem(2, 1600), shopItem(3, 6400)];

/**
 * A build of the tests, with every item of the catalogue in one category.
 *
 * @param buildId - Its id.
 * @returns The build.
 */
function build(buildId: number): HeroBuild {
  return {
    buildId,
    name: `Build ${String(buildId)}`,
    description: null,
    version: 1,
    lastUpdatedUnixS: null,
    categories: [
      {
        name: 'Core',
        description: null,
        optional: false,
        mods: ITEMS.map((item) => ({ itemId: item.id, note: null, imbueTargetId: null })),
      },
    ],
  };
}

/**
 * Wrap a value as a fetched answer of a community request.
 *
 * @param value - The value.
 * @returns The answer.
 */
function fetched<T>(value: T): AnalyticsFetch<T> {
  return { kind: 'fetched', value };
}

/**
 * The service on a fake API, whose answers and calls the test reads and changes.
 *
 * @returns The service, the fake API state, the clock and the account link.
 */
function setUp() {
  const clock = { now: START };
  const link: { accountId: AccountId | null } = { accountId: testAccountId(1000001) };
  const accountSource: AccountSource = {
    currentAccountId: () => Promise.resolve(link.accountId),
  };
  const state = {
    stats: [] as HeroBuildStatsRow[],
    /** The builds deadlock-api still holds; any other id answers `null`. */
    builds: new Map<number, HeroBuild>(),
    purchases: [
      { itemId: 1, matches: 500 },
      { itemId: 2, matches: 100 },
    ] as ItemPurchases[],
    heroMatches: 1000,
    popularAnswer: null as AnalyticsFetch<readonly ItemPurchases[]> | null,
    /** Every call made, by method. */
    calls: [] as string[],
  };
  const api: BuildsApi = {
    fetchHeroBuildStats: () => {
      state.calls.push('stats');
      return Promise.resolve(fetched(state.stats));
    },
    fetchHeroBuild: (_heroId, buildId) => {
      state.calls.push(`build:${String(buildId)}`);
      return Promise.resolve(state.builds.get(buildId) ?? null);
    },
    fetchHeroSample: () => {
      state.calls.push('sample');
      return Promise.resolve(fetched(state.heroMatches));
    },
    fetchPopularItems: () => {
      state.calls.push('popular');
      return Promise.resolve(state.popularAnswer ?? fetched(state.purchases));
    },
  };
  const assets = {
    getItemTooltips: (language: Language) => {
      state.calls.push(`cards:${language}`);
      return Promise.resolve(new Map([[1, { itemId: 1, sections: [] }]]));
    },
    itemDataStatus: (language: Language) => {
      state.calls.push(`status:${language}`);
      return Promise.resolve({ latestVersion: 6900, outdated: true });
    },
    getItemCatalogue: () =>
      Promise.resolve({
        byId: new Map(ITEMS.map((item) => [item.id, item])),
        byClassName: new Map(ITEMS.map((item) => [item.className, item])),
      }),
  };
  const database = createTestDatabase();
  const builds = new BuildsPageService({
    accountSource,
    api,
    assets,
    cache: new ApiCacheRepository(database),
    logger: new MemoryLogger(),
    now: () => clock.now,
  });
  return { builds, state, clock, link, assets };
}

/**
 * Fill the fake API with builds of the given ids, ranked in that order.
 *
 * @param state - The fake API state.
 * @param ids - The builds, the most played first.
 * @param missing - The ids deadlock-api no longer holds.
 */
function rank(
  state: ReturnType<typeof setUp>['state'],
  ids: readonly number[],
  missing: readonly number[] = [],
) {
  state.stats = ids.map((buildId, index) => ({ buildId, matches: 1000 - index, wins: 500 }));
  for (const buildId of ids) {
    if (!missing.includes(buildId)) {
      state.builds.set(buildId, build(buildId));
    }
  }
}

describe('BuildsPageService.getBuildsPage', () => {
  it('ranks the builds in the order of the statistics, with their matches and wins', async () => {
    const { builds, state } = setUp();
    rank(state, [10, 20, 30]);

    const page = await builds.getBuildsPage('en');

    expect(page?.builds.map((view) => [view.rank, view.build.buildId, view.build.matches])).toEqual(
      [
        [1, 10, 1000],
        [2, 20, 999],
        [3, 30, 998],
      ],
    );
    expect(page?.builds[0]?.build.wins).toBe(500);
  });

  it('skips a build deadlock-api no longer holds and takes the next one', async () => {
    const { builds, state } = setUp();
    rank(state, [10, 20, 30], [20]);

    const page = await builds.getBuildsPage('en');

    expect(page?.builds.map((view) => view.build.buildId)).toEqual([10, 30]);
    expect(page?.builds.map((view) => view.rank)).toEqual([1, 2]);
  });

  it('stops looking once five builds are found', async () => {
    const { builds, state } = setUp();
    rank(state, [1, 2, 3, 4, 5, 6, 7]);

    const page = await builds.getBuildsPage('en');

    expect(page?.builds).toHaveLength(5);
    expect(state.calls.filter((call) => call.startsWith('build:'))).toHaveLength(5);
  });

  it('stops after ten lookups, even with fewer than five builds found', async () => {
    const { builds, state } = setUp();
    const ids = Array.from({ length: 12 }, (_, index) => index + 1);
    rank(state, ids, ids.slice(0, 9));

    const page = await builds.getBuildsPage('en');

    expect(state.calls.filter((call) => call.startsWith('build:'))).toHaveLength(10);
    expect(page?.builds.map((view) => view.build.buildId)).toEqual([10]);
  });

  it('lays out the popular items and the end-game items of each build', async () => {
    const { builds, state } = setUp();
    rank(state, [10]);

    const page = await builds.getBuildsPage('en');

    // Item 1 is bought in half of the matches, item 2 in a tenth: only item 1 is popular.
    expect(page?.heroMatches).toBe(1000);
    expect(page?.popularRows).toHaveLength(1);
    expect(
      page?.popularRows[0]?.cells.spirit.map((entry) => [entry.item.id, entry.pickRate]),
    ).toEqual([[1, 0.5]]);
    expect(page?.builds[0]?.endgame.map((item) => item.id)).toEqual([3, 2, 1]);
    expect(page?.itemsById.get(3)?.cost).toBe(6400);
    expect(page?.itemsByClassName.get('upgrade_3')?.id).toBe(3);
  });

  it('carries the item cards of the language of the UI', async () => {
    const { builds, state } = setUp();
    rank(state, [10]);

    const page = await builds.getBuildsPage('fr');

    expect(page?.tooltipsById.get(1)).toEqual({ itemId: 1, sections: [] });
    expect(state.calls).toContain('cards:fr');
  });

  it('shows the page without the item cards when they cannot be read', async () => {
    const { builds, state, assets } = setUp();
    rank(state, [10]);
    assets.getItemTooltips = () => Promise.reject(new AppError('network', 'Offline'));

    const page = await builds.getBuildsPage('fr');

    expect(page?.builds).toHaveLength(1);
    expect(page?.tooltipsById.size).toBe(0);
  });

  it('gives the item data alone, for the item cards of a match page', async () => {
    const { builds, state, assets } = setUp();

    const data = await builds.getItemData('fr');

    // Nothing of the page is downloaded: the catalogue and the cards only.
    expect(state.calls.filter((call) => call.startsWith('build'))).toEqual([]);
    expect(data.itemsById.get(3)?.cost).toBe(6400);
    expect(data.itemsByClassName.get('upgrade_3')?.id).toBe(3);
    expect(data.tooltipsById.get(1)).toEqual({ itemId: 1, sections: [] });
    // Without the cards, the items are still given.
    assets.getItemTooltips = () => Promise.reject(new AppError('network', 'Offline'));
    const withoutCards = await builds.getItemData('fr');
    expect(withoutCards.tooltipsById.size).toBe(0);
    expect(withoutCards.itemsById.size).toBeGreaterThan(0);
  });

  it('tells whether a game update came out since the item data was kept', async () => {
    const { builds, state } = setUp();

    await expect(builds.getGameDataStatus('fr')).resolves.toEqual({
      latestVersion: 6900,
      outdated: true,
    });
    expect(state.calls).toEqual(['status:fr']);
  });

  it('downloads the page once a day', async () => {
    const { builds, state, clock } = setUp();
    rank(state, [10]);
    // The requests of deadlock-api; the cards are read from the item data at each read.
    const apiCalls = () => state.calls.filter((call) => !call.startsWith('cards:'));
    await builds.getBuildsPage('en');
    const callsOfTheDay = apiCalls().length;

    // Later the same UTC day: the page kept is served.
    clock.now += 8 * 60 * 60_000;
    await builds.getBuildsPage('en');
    expect(apiCalls()).toHaveLength(callsOfTheDay);

    // The next UTC day: the page is downloaded again.
    clock.now += DAY;
    await builds.getBuildsPage('en');
    expect(apiCalls().length).toBeGreaterThan(callsOfTheDay);
  });

  it('keeps the page of yesterday when the refresh of today is refused', async () => {
    const { builds, state, clock } = setUp();
    rank(state, [10]);
    const yesterday = await builds.getBuildsPage('en');
    clock.now += DAY;
    state.popularAnswer = { kind: 'paused', until: clock.now + 60_000 };

    const today = await builds.getBuildsPage('en');

    expect(today?.builds).toEqual(yesterday?.builds);
  });

  it('asks every community statistic before any build, so a refused one costs no build lookup', async () => {
    const { builds, state } = setUp();
    rank(state, [10, 20]);
    state.popularAnswer = { kind: 'paused', until: START + 60_000 };

    await expect(builds.getBuildsPage('en')).rejects.toMatchObject({ kind: 'rate_limited' });

    expect(state.calls.filter((call) => call.startsWith('build:'))).toEqual([]);
  });

  it('fails when the first refresh is refused and nothing is kept', async () => {
    const { builds, state } = setUp();
    rank(state, [10]);
    state.popularAnswer = { kind: 'budget_exhausted', nextAllowedAt: START + 60_000 };

    await expect(builds.getBuildsPage('en')).rejects.toMatchObject({ kind: 'rate_limited' });
  });

  it('downloads the page while no account is linked: it shows the game, not a player', async () => {
    const { builds, state, link } = setUp();
    rank(state, [10]);
    link.accountId = null;

    const page = await builds.getBuildsPage('en');

    expect(page?.builds).toHaveLength(1);
  });
});
