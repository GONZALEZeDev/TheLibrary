/**
 * Tests of the game asset service: the item and rank catalogues, their indexes, the cache
 * freshness, the offline fallback, and the guard that keeps the app silent while no account is
 * linked.
 *
 * @packageDocumentation
 */
import { describe, expect, it, vi } from 'vitest';
import {
  createFixtureApi,
  FixtureHttpClient,
  jsonResponse,
  type FixtureHandler,
} from '../adapters/dev/fixture-http-client.adapter';
import {
  FIXTURE_EXPRESS_SHOT_ID,
  FIXTURE_ITEM_CATALOGUE,
  FIXTURE_PAIGE_ABILITY_IDS,
  FIXTURE_RANK_CATALOGUE,
} from '../adapters/dev/fixtures/assets.fixture';
import { MemoryLogger } from '../adapters/dev/memory-logger.adapter';
import {
  ASSET_IMAGE_ORIGIN,
  ITEM_KINDS,
  ITEM_SLOTS,
  MAX_ITEM_TIER,
  MIN_ITEM_TIER,
  parseItemCatalogue,
  parseRankCatalogue,
  type CatalogueItem,
} from '../core/deadlock-api/assets.schema';
import {
  clientVersionsRequest,
  itemsRequest,
  mapRequest,
  ranksRequest,
} from '../core/deadlock-api/endpoints';
import type { AccountId } from '../core/domain/account';
import { RANK_TIER_NAMES } from '../core/domain/rank';
import { AppError } from '../core/errors/app-error';
import { GAME_DATA_BUILD } from '../core/game-data/game-build';
import type { AccountSource } from '../ports/account-source.port';
import type { HttpRequest } from '../ports/http-client.port';
import { createTestDatabase, testAccountId } from '../test/test-data';
import { ApiCacheRepository } from './api-cache.repository';
import { DeadlockApiService } from './deadlock-api.service';
import { GameAssetService } from './game-asset.service';
import { SyncStateRepository } from './sync-state.repository';

const START = Date.UTC(2026, 9, 14, 12, 0, 0);
const DAY = 24 * 60 * 60_000;

/** The latest game version of the fixture API: the item catalogue is downloaded for it. */
const LATEST_VERSION = 6899;
const ACCOUNT_ID = testAccountId(1000001);

/**
 * Build the service on a shared database, with a controllable clock, handler and linked account.
 * An account is linked unless a test unlinks it.
 *
 * Unless told otherwise, the latest game version of the fixture API is already kept, read at the
 * start of the test: it stays fresh for an hour, so the item catalogue makes no request of its own
 * to read it, and the rules every catalogue shares are tested on the same requests for all of them.
 *
 * @param options - Whether the latest game version is kept at the start (`true` by default).
 * @param options.keepGameVersion - `false` for a test about reading the game version itself.
 * @returns The service, its HTTP client, logger and API service, the cache it keeps the catalogues
 *   in, the clock, a way to change the handler, and the linked account: set `link.accountId` to
 *   `null` to unlink it, or `link.failure` to make the link unreadable.
 */
async function setUp({ keepGameVersion = true }: { readonly keepGameVersion?: boolean } = {}) {
  const clock = { now: START };
  const answer: { handler: FixtureHandler } = { handler: createFixtureApi({ now: START }) };
  const link: { accountId: AccountId | null; failure: AppError | null } = {
    accountId: ACCOUNT_ID,
    failure: null,
  };
  const accountSource: AccountSource = {
    currentAccountId: () =>
      link.failure === null ? Promise.resolve(link.accountId) : Promise.reject(link.failure),
  };
  const http = new FixtureHttpClient((request) => answer.handler(request));
  const logger = new MemoryLogger();
  const database = createTestDatabase();
  const now = () => clock.now;
  const api = new DeadlockApiService(http, new SyncStateRepository(database, logger, now), logger, {
    appVersion: '0.1.0',
    now,
    // The clock does not move while the service waits for the asset budget: a budget spent in a
    // test stays spent, and the waits end at once.
    sleep: () => Promise.resolve(),
  });
  const cache = new ApiCacheRepository(database);
  const assets = new GameAssetService({ accountSource, api, cache, logger, now });
  if (keepGameVersion) {
    await cache.put('game-version', {
      payloadJson: JSON.stringify([LATEST_VERSION]),
      fetchedAt: START,
      expiresAt: START + 7 * DAY,
    });
  }
  return { assets, api, http, logger, cache, clock, answer, link };
}

/**
 * The requests of a test but the reads of the latest game version, which the item catalogue makes
 * before its own: the rules every catalogue shares are about the catalogue requests.
 *
 * @param requests - The requests the fixture API received.
 * @returns The others, in order.
 */
function catalogueRequests(requests: readonly HttpRequest[]): readonly HttpRequest[] {
  return requests.filter((request) => request.url !== clientVersionsRequest().url);
}

/**
 * The lines above debug level the catalogue itself wrote: a test of the shared rules leaves out
 * those of the latest game version, which the item catalogue reads first and which say the same
 * failure again.
 *
 * @param logger - The logger of the test.
 * @returns The lines, in order.
 */
function catalogueLines(logger: MemoryLogger) {
  // The line about the hand-kept game data (the fixture game is at a later build) is no line of a
  // catalogue: it has its own test.
  return logger.entries.filter(
    (entry) =>
      entry.level !== 'debug' &&
      !entry.message.includes('game version') &&
      entry.scope !== 'game-data',
  );
}

/** The shop fields of a cached catalogue item that has no cost, no flag and no component. */
const SHOP_FIELDS_NONE = { cost: null, isActive: false, isImbue: false, componentClassNames: [] };

/** A catalogue of the service, as the tests that both catalogues obey describe it. */
interface CatalogueCase {
  /** What the catalogue is called in the log lines: `item` or `rank`. */
  readonly name: 'item' | 'rank';
  /** Cache key of the catalogue (the service's own, which is not exported). */
  readonly cacheKey: string;
  /** The request that downloads it. */
  readonly url: string;
  /** Read the catalogue. */
  readonly read: (assets: GameAssetService) => Promise<unknown>;
  /** What the service gives when it has nothing to give. */
  readonly empty: unknown;
  /** The list the cache holds: the catalogue of the fixtures, reduced to what the app keeps. */
  readonly reduced: () => unknown;
  /** Cached payloads that are not a catalogue this service wrote. */
  readonly unreadable: readonly string[];
  /**
   * Whether the catalogue waits for a linked account before it is downloaded. The item catalogue
   * does not: the Builds tab names items before any account is linked.
   */
  readonly waitsForAccount: boolean;
  /**
   * How the cache keeps a list of entries: the item catalogue keeps it with the game version it was
   * downloaded for, the rank catalogue as it is.
   */
  readonly cachedPayload: (entries: unknown) => unknown;
}

const CATALOGUES: readonly CatalogueCase[] = [
  {
    name: 'item',
    cacheKey: 'items.english',
    url: itemsRequest({ clientVersion: LATEST_VERSION }).url,
    read: (assets) => assets.getItemCatalogue(),
    empty: { byId: new Map(), byClassName: new Map() },
    reduced: () => parseItemCatalogue(FIXTURE_ITEM_CATALOGUE),
    waitsForAccount: false,
    cachedPayload: (entries) => ({ gameVersion: LATEST_VERSION, entries }),
    unreadable: [
      // Not JSON at all.
      'not json',
      // An empty catalogue: the download refuses it, so it never was written by this service.
      '[]',
      // Not a list.
      '{"id":1}',
      // An entry without the image link.
      JSON.stringify([
        {
          id: 1,
          className: 'ability_a',
          name: 'A',
          kind: 'ability',
          slot: null,
          tier: null,
          ...SHOP_FIELDS_NONE,
        },
      ]),
      // An image link outside the asset bucket, the only host the app may load images from.
      JSON.stringify([
        {
          id: 1,
          className: 'ability_a',
          name: 'A',
          kind: 'ability',
          slot: null,
          tier: null,
          imageUrl: 'https://images.example.net/a.webp',
          ...SHOP_FIELDS_NONE,
        },
      ]),
      // A tier above the highest the game data has.
      JSON.stringify([
        {
          id: 1,
          className: 'upgrade_a',
          name: 'A',
          kind: 'upgrade',
          slot: 'spirit',
          tier: MAX_ITEM_TIER + 1,
          imageUrl: null,
          ...SHOP_FIELDS_NONE,
        },
      ]),
      // An entry of a kind the game data does not have, among entries that fit.
      JSON.stringify([
        {
          id: 1,
          className: 'ability_a',
          name: 'A',
          kind: 'ability',
          slot: null,
          tier: null,
          imageUrl: null,
          ...SHOP_FIELDS_NONE,
        },
        {
          id: 2,
          className: 'hero_b',
          name: 'B',
          kind: 'hero',
          slot: null,
          tier: null,
          imageUrl: null,
          ...SHOP_FIELDS_NONE,
        },
      ]),
    ],
  },
  {
    name: 'rank',
    cacheKey: 'ranks.english',
    url: ranksRequest().url,
    read: (assets) => assets.getRankCatalogue(),
    empty: new Map(),
    reduced: () => parseRankCatalogue(FIXTURE_RANK_CATALOGUE),
    waitsForAccount: true,
    cachedPayload: (entries) => entries,
    unreadable: [
      'not json',
      '[]',
      '{"tier":1}',
      // A tier without the badge link.
      JSON.stringify([{ tier: 1, name: 'Initiate' }]),
      // A badge outside the asset bucket.
      JSON.stringify([
        { tier: 1, name: 'Initiate', imageUrl: 'https://images.example.net/1.webp' },
      ]),
      // A tier the game does not have.
      JSON.stringify([{ tier: -1, name: 'Nowhere', imageUrl: null }]),
    ],
  },
];

describe('GameAssetService', () => {
  describe('item catalogue', () => {
    /**
     * The catalogue an older version of the app kept: one shop item, without the cost, the tags and
     * the components the app keeps today.
     */
    const OLD_CATALOGUE = JSON.stringify([
      {
        id: 7,
        className: 'upgrade_old',
        name: 'Old Item',
        kind: 'upgrade',
        slot: 'spirit',
        tier: 2,
        imageUrl: null,
      },
    ]);

    it('downloads again a catalogue an older version kept, even within its week', async () => {
      const { assets, http, cache } = await setUp();
      await cache.put('items.english', {
        payloadJson: OLD_CATALOGUE,
        fetchedAt: START - DAY,
        expiresAt: START + 6 * DAY,
      });

      const catalogue = await assets.getItemCatalogue();

      expect(catalogueRequests(http.requests).map((request) => request.url)).toEqual([
        itemsRequest({ clientVersion: LATEST_VERSION }).url,
      ]);
      expect(catalogue.byId.get(7)).toBeUndefined();
      expect(catalogue.byId.get(FIXTURE_EXPRESS_SHOT_ID)?.cost).toBe(3200);
    });

    it('still serves a catalogue an older version kept when it cannot be downloaded', async () => {
      const { assets, cache, answer } = await setUp();
      await cache.put('items.english', {
        payloadJson: OLD_CATALOGUE,
        fetchedAt: START - DAY,
        expiresAt: START + 6 * DAY,
      });
      answer.handler = () => jsonResponse({}, 500);

      const catalogue = await assets.getItemCatalogue();

      // The names and pictures of the matches stay; the fields it never kept read as none.
      expect(catalogue.byId.get(7)).toEqual({
        id: 7,
        className: 'upgrade_old',
        name: 'Old Item',
        kind: 'upgrade',
        slot: 'spirit',
        tier: 2,
        imageUrl: null,
        ...SHOP_FIELDS_NONE,
      });
    });

    it('downloads the item catalogue without a linked account', async () => {
      const { assets, http, link } = await setUp();
      link.accountId = null;

      const catalogue = await assets.getItemCatalogue();

      expect(catalogueRequests(http.requests).map((request) => request.url)).toEqual([
        itemsRequest({ clientVersion: LATEST_VERSION }).url,
      ]);
      expect(catalogue.byId.size).toBeGreaterThan(0);
    });

    it('downloads the item catalogue once and serves it from the cache', async () => {
      const { assets, http, clock } = await setUp();

      const downloaded = await assets.getItemCatalogue();
      clock.now += 6 * DAY;
      const cached = await assets.getItemCatalogue();

      expect(catalogueRequests(http.requests).map((request) => request.url)).toEqual([
        itemsRequest({ clientVersion: LATEST_VERSION }).url,
      ]);
      // The cached copy went through the cache and came back whole, an image link included.
      expect(cached).toEqual(downloaded);
      expect(cached.byId.get(FIXTURE_EXPRESS_SHOT_ID)).toEqual({
        id: FIXTURE_EXPRESS_SHOT_ID,
        className: 'upgrade_express_shot',
        name: 'Express Shot',
        kind: 'upgrade',
        slot: 'weapon',
        tier: 3,
        imageUrl: `${ASSET_IMAGE_ORIGIN}assets-api-res/images/items/weapon/express_shot.webp`,
        cost: 3200,
        isActive: false,
        isImbue: false,
        componentClassNames: [],
      });
    });

    it('indexes an unchanged catalogue once, and gives back the same indexes', async () => {
      const { assets } = await setUp();
      await assets.getItemCatalogue();

      const first = await assets.getItemCatalogue();
      const second = await assets.getItemCatalogue();

      // The cache row did not change between the two calls: neither it nor its indexes are rebuilt.
      expect(second.byId).toBe(first.byId);
      expect(second.byClassName).toBe(first.byClassName);
    });

    it('indexes items by id and class name', async () => {
      const { assets } = await setUp();
      const downloaded = await assets.getItemCatalogue();
      const cached = await assets.getItemCatalogue();

      // Whether it was downloaded or read back from the cache.
      for (const { byId, byClassName } of [downloaded, cached]) {
        expect(byId.size).toBe(FIXTURE_ITEM_CATALOGUE.length);
        expect(byClassName.size).toBe(FIXTURE_ITEM_CATALOGUE.length);
        // Both indexes hold the very same entries.
        for (const item of byId.values()) {
          expect(byClassName.get(item.className)).toBe(item);
        }
        // The `item_id` of a match's items reaches the class name of a damage row's `source_name`…
        expect(byId.get(FIXTURE_EXPRESS_SHOT_ID)?.className).toBe('upgrade_express_shot');
        expect(byClassName.get('upgrade_express_shot')?.id).toBe(FIXTURE_EXPRESS_SHOT_ID);
        // … and the ability ids of Paige's loadout reach her abilities.
        expect(FIXTURE_PAIGE_ABILITY_IDS.map((id) => byId.get(id)?.name)).toEqual([
          'Bookwyrm',
          'Plot Armor',
          'Captivating Read',
          'Rallying Charge',
        ]);
        // An entry without a name or an image stays in the catalogue: the caller names it itself.
        expect(byClassName.get('citadel_ability_sprint')).toMatchObject({
          kind: 'ability',
          name: null,
          imageUrl: null,
        });
        // An id or a class name the game data does not have is simply absent.
        expect(byId.get(1)).toBeUndefined();
        expect(byClassName.get('upgrade_unknown')).toBeUndefined();
      }
    });

    it('reads back from the cache every kind, slot and tier the parser reads', async () => {
      const { assets, http, cache } = await setUp();
      /** An entry with nothing but what it is given, so that each case below tests one field. */
      const entry = (
        id: number,
        className: string,
        fields: Partial<CatalogueItem>,
      ): CatalogueItem => ({
        id,
        className,
        name: null,
        kind: 'ability',
        slot: null,
        tier: null,
        imageUrl: null,
        ...SHOP_FIELDS_NONE,
        ...fields,
      });
      // The lists are the parser's own: a kind, a slot or a tier it learns to read is tried here, and
      // fails this test should the cache not follow.
      const tiers = Array.from(
        { length: MAX_ITEM_TIER - MIN_ITEM_TIER + 1 },
        (_, index) => MIN_ITEM_TIER + index,
      );
      const items = [
        ...ITEM_KINDS.map((kind, index) => entry(1 + index, `kind_${kind}`, { kind })),
        ...ITEM_SLOTS.map((slot, index) =>
          entry(100 + index, `slot_${slot}`, { kind: 'upgrade', slot }),
        ),
        ...tiers.map((tier) =>
          entry(200 + tier, `tier_${String(tier)}`, { kind: 'upgrade', tier }),
        ),
      ];
      await cache.put('items.english', {
        payloadJson: JSON.stringify({ gameVersion: LATEST_VERSION, entries: items }),
        fetchedAt: START,
        expiresAt: START + 7 * DAY,
      });

      const { byId } = await assets.getItemCatalogue();

      // Fresh and readable: served from the cache, nothing downloaded.
      expect(catalogueRequests(http.requests)).toHaveLength(0);
      expect([...byId.values()]).toEqual(items);
    });

    it('keeps the later entry when two share an id or a class name', async () => {
      const { assets, answer } = await setUp();
      answer.handler = () =>
        jsonResponse([
          { id: 7, class_name: 'ability_first', type: 'ability', name: 'First' },
          { id: 7, class_name: 'ability_second', type: 'ability', name: 'Second' },
          { id: 8, class_name: 'ability_second', type: 'ability', name: 'Third' },
        ]);

      const { byId, byClassName } = await assets.getItemCatalogue();

      expect(byId.get(7)?.name).toBe('Second');
      expect(byClassName.get('ability_first')?.name).toBe('First');
      expect(byClassName.get('ability_second')?.name).toBe('Third');
    });
  });

  describe('rank catalogue', () => {
    it('reads the rank images by tier', async () => {
      const { assets, http, clock } = await setUp();

      const downloaded = await assets.getRankCatalogue();
      clock.now += DAY;
      const cached = await assets.getRankCatalogue();

      expect(catalogueRequests(http.requests).map((request) => request.url)).toEqual([
        ranksRequest().url,
      ]);
      expect(cached).toEqual(downloaded);
      // Whether it was downloaded or read back from the cache.
      for (const ranks of [downloaded, cached]) {
        expect([...ranks.keys()]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
        expect(ranks.get(4)).toEqual({
          tier: 4,
          name: 'Sentinel',
          imageUrl: `${ASSET_IMAGE_ORIGIN}assets-api-res/images/ranks/rank04_lg.webp`,
        });
        for (const [tier, rank] of ranks) {
          expect(rank.tier).toBe(tier);
          expect(rank.name).toBe(RANK_TIER_NAMES[tier]);
          // The badge of every tier is on the asset bucket: the only host the app may load from.
          expect(rank.imageUrl?.startsWith(ASSET_IMAGE_ORIGIN)).toBe(true);
        }
        // A tier the game does not have is simply absent.
        expect(ranks.get(12)).toBeUndefined();
      }
    });
  });

  describe('map layout', () => {
    /** A map asset trimmed to what the app reads. */
    const mapBody = {
      radius: 10_752,
      images: {
        minimap: `${ASSET_IMAGE_ORIGIN}assets-api-res/images/maps/minimap_midtown_mid.png`,
      },
      objective_positions: { team0_core: { left_relative: 0.2905, top_relative: 0.92 } },
      zipline_paths: [
        {
          origin: [-1280, -10774, 1472],
          color: '#29b1cc',
          P0_points: [
            [0, 0, 0],
            [0, 1158, 288],
          ],
        },
      ],
    };

    /** Answers the map request, and fails any other. */
    const mapHandler: FixtureHandler = (request) =>
      request.url === mapRequest().url ? jsonResponse(mapBody) : jsonResponse({}, 404);

    it('getMapLayout downloads once, then serves the cache for a week', async () => {
      const { assets, http, clock, answer, cache } = await setUp();
      answer.handler = mapHandler;

      const downloaded = await assets.getMapLayout();
      clock.now += 6 * DAY;
      const cached = await assets.getMapLayout();

      expect(catalogueRequests(http.requests).map((request) => request.url)).toEqual([
        mapRequest().url,
      ]);
      expect(cached).toEqual(downloaded);
      expect(cached.radius).toBe(10_752);
      expect(cached.lanes).toHaveLength(1);
      // The cache holds exactly one entry: the layout, a plain object.
      const entry = await cache.get('map');
      expect(entry?.expiresAt).toBe(START + 7 * DAY);
      expect(JSON.parse(entry?.payloadJson ?? 'null')).toEqual([downloaded]);

      // The week ends: it is downloaded again.
      clock.now += DAY;
      await assets.getMapLayout();
      expect(catalogueRequests(http.requests)).toHaveLength(2);
    });

    it('getMapLayout falls back to the stale cache when the download fails', async () => {
      const { assets, logger, clock, answer } = await setUp();
      answer.handler = mapHandler;
      const downloaded = await assets.getMapLayout();
      clock.now += 30 * DAY;
      answer.handler = () => {
        throw new AppError('network', 'The request failed');
      };

      await expect(assets.getMapLayout()).resolves.toEqual(downloaded);

      expect(catalogueLines(logger)).toMatchObject([
        {
          level: 'warn',
          scope: 'assets',
          message: 'Could not refresh the map layout, using the cached one',
          context: { kind: 'network' },
        },
      ]);
    });

    it('getMapLayout fails when nothing is cached and the download fails', async () => {
      const { assets, answer } = await setUp();
      answer.handler = () => jsonResponse({}, 500);

      await expect(assets.getMapLayout()).rejects.toMatchObject({ kind: 'service_unavailable' });
    });

    it('getMapLayout ignores a cached layout whose picture is off the asset bucket', async () => {
      const { assets, cache, http, answer } = await setUp();
      answer.handler = mapHandler;
      await cache.put('map', {
        payloadJson: JSON.stringify([
          {
            radius: 1,
            imageUrl: 'https://images.example.net/map.png',
            objectivePositions: {},
            lanes: [],
          },
        ]),
        fetchedAt: START,
        expiresAt: START + 7 * DAY,
      });

      const layout = await assets.getMapLayout();

      // The unreadable entry counted as absent: the layout was downloaded.
      expect(catalogueRequests(http.requests)).toHaveLength(1);
      expect(layout.radius).toBe(10_752);
    });
  });

  describe.each(CATALOGUES)('$name catalogue rules', (catalogue) => {
    it('keeps the reduced list in the cache for a week', async () => {
      const { assets, cache } = await setUp();
      await catalogue.read(assets);

      const entry = await cache.get(catalogue.cacheKey);

      expect(entry).not.toBeNull();
      expect(entry?.fetchedAt).toBe(START);
      expect(entry?.expiresAt).toBe(START + 7 * DAY);
      expect(JSON.parse(entry?.payloadJson ?? 'null')).toEqual(
        catalogue.cachedPayload(catalogue.reduced()),
      );
    });

    it('downloads it again from the moment its week ends', async () => {
      const { assets, http, clock } = await setUp();
      await catalogue.read(assets);

      clock.now += 7 * DAY - 1;
      await catalogue.read(assets);
      expect(catalogueRequests(http.requests)).toHaveLength(1);

      clock.now += 1;
      await catalogue.read(assets);
      expect(catalogueRequests(http.requests)).toHaveLength(2);
      expect(
        catalogueRequests(http.requests).every((request) => request.url === catalogue.url),
      ).toBe(true);
    });

    it('downloads it again when the system clock moved backwards since it was cached', async () => {
      const { assets, http, clock, cache } = await setUp();
      await catalogue.read(assets);
      clock.now -= 60 * 60_000;
      // The game version is kept anew at that time, so that only the catalogue is out of order.
      await cache.put('game-version', {
        payloadJson: JSON.stringify([LATEST_VERSION]),
        fetchedAt: clock.now,
        expiresAt: clock.now + DAY,
      });

      await catalogue.read(assets);

      expect(catalogueRequests(http.requests)).toHaveLength(2);
    });

    it('serves a stale catalogue when the download fails', async () => {
      const { assets, logger, clock, answer } = await setUp();
      const downloaded = await catalogue.read(assets);
      clock.now += 30 * DAY;
      answer.handler = () => {
        throw new AppError('network', 'The request failed');
      };

      await expect(catalogue.read(assets)).resolves.toEqual(downloaded);

      // The only line above debug level: what went wrong, by kind only.
      expect(catalogueLines(logger)).toMatchObject([
        {
          level: 'warn',
          scope: 'assets',
          message: `Could not refresh the ${catalogue.name} catalogue, using the cached one`,
          context: { kind: 'network' },
        },
      ]);
    });

    it('serves a catalogue dated in the future when it cannot be downloaded again', async () => {
      const { assets, clock, answer } = await setUp();
      const downloaded = await catalogue.read(assets);
      clock.now -= 60 * 60_000;
      answer.handler = () => {
        throw new AppError('network', 'The request failed');
      };

      await expect(catalogue.read(assets)).resolves.toEqual(downloaded);
    });

    it('serves a stale catalogue when the budget of asset requests is exhausted', async () => {
      const { assets, api, http, logger, clock } = await setUp();
      const downloaded = await catalogue.read(assets);
      clock.now += 30 * DAY;
      // The two asset requests of the second are spent on the hero catalogue.
      await api.fetchHeroes();
      await api.fetchHeroes();

      await expect(catalogue.read(assets)).resolves.toEqual(downloaded);

      // Refused after its waits, before it was sent: the catalogue was asked for once, the heroes
      // twice.
      expect(catalogueRequests(http.requests)).toHaveLength(3);
      expect(catalogueLines(logger)).toMatchObject([
        { level: 'warn', scope: 'assets', context: { kind: 'rate_limited' } },
      ]);
    });

    it('fails when there is no catalogue at all', async () => {
      const { assets, answer } = await setUp();
      answer.handler = () => jsonResponse({}, 500);

      await expect(catalogue.read(assets)).rejects.toMatchObject({ kind: 'service_unavailable' });
    });

    it('fails when there is no catalogue and no budget left to download one', async () => {
      const { assets, api, http } = await setUp();
      await api.fetchHeroes();
      await api.fetchHeroes();

      await expect(catalogue.read(assets)).rejects.toMatchObject({ kind: 'rate_limited' });

      expect(catalogueRequests(http.requests)).toHaveLength(2);
    });

    it('fails on an empty download rather than caching it', async () => {
      const { assets, cache, answer } = await setUp();
      answer.handler = () => jsonResponse([]);

      await expect(catalogue.read(assets)).rejects.toMatchObject({ kind: 'invalid_payload' });

      await expect(cache.get(catalogue.cacheKey)).resolves.toBeNull();
    });

    it('still gives the catalogue it downloaded when it cannot be cached', async () => {
      const { assets, http, cache, logger } = await setUp();
      vi.spyOn(cache, 'put').mockRejectedValueOnce(
        new AppError('storage', 'Could not save the API cache'),
      );

      const downloaded = await catalogue.read(assets);

      expect(downloaded).not.toEqual(catalogue.empty);
      expect(catalogueLines(logger)).toMatchObject([
        {
          level: 'warn',
          scope: 'assets',
          message: `Could not cache the ${catalogue.name} catalogue`,
          context: { kind: 'storage' },
        },
      ]);
      // Nothing was kept, so it is downloaded again once, and cached this time.
      await expect(catalogue.read(assets)).resolves.toEqual(downloaded);
      await expect(catalogue.read(assets)).resolves.toEqual(downloaded);
      expect(catalogueRequests(http.requests)).toHaveLength(2);
    });

    it.each(catalogue.unreadable)(
      'reads an unreadable cached entry (%#) as nothing cached, quietly',
      async (payloadJson) => {
        const { assets, http, logger, cache } = await setUp();
        await cache.put(catalogue.cacheKey, {
          payloadJson,
          fetchedAt: START,
          expiresAt: START + 7 * DAY,
        });

        const downloaded = await catalogue.read(assets);

        // The entry is fresh, so it would have been served had it fit.
        expect(catalogueRequests(http.requests)).toHaveLength(1);
        expect(downloaded).not.toEqual(catalogue.empty);
        // It is no problem to report (the download itself only logs at debug level).
        expect(catalogueLines(logger)).toEqual([]);
        // It was replaced by one that fits.
        await expect(catalogue.read(assets)).resolves.toEqual(downloaded);
        expect(catalogueRequests(http.requests)).toHaveLength(1);
      },
    );

    it.runIf(catalogue.waitsForAccount)('contacts nobody without a linked account', async () => {
      const { assets, http, cache, link } = await setUp();
      link.accountId = null;

      await expect(catalogue.read(assets)).resolves.toEqual(catalogue.empty);

      expect(catalogueRequests(http.requests)).toHaveLength(0);
      await expect(cache.get(catalogue.cacheKey)).resolves.toBeNull();
    });

    it.runIf(catalogue.waitsForAccount)(
      'gives the cached catalogue without a linked account, whatever its age',
      async () => {
        const { assets, http, clock, link } = await setUp();
        const downloaded = await catalogue.read(assets);
        // Long past its week of freshness: with an account, it would be downloaded again.
        clock.now += 30 * DAY;
        link.accountId = null;

        await expect(catalogue.read(assets)).resolves.toEqual(downloaded);

        expect(catalogueRequests(http.requests)).toHaveLength(1);
      },
    );

    it.runIf(catalogue.waitsForAccount)(
      'downloads the catalogue once an account is linked',
      async () => {
        const { assets, http, link } = await setUp();
        link.accountId = null;
        // Without an account, nothing is downloaded: this call would fill the cache if it did.
        await expect(catalogue.read(assets)).resolves.toEqual(catalogue.empty);
        expect(catalogueRequests(http.requests)).toHaveLength(0);

        link.accountId = ACCOUNT_ID;
        const downloaded = await catalogue.read(assets);

        expect(catalogueRequests(http.requests)).toHaveLength(1);
        expect(downloaded).not.toEqual(catalogue.empty);
      },
    );

    it.runIf(catalogue.waitsForAccount)(
      'does not take an unreadable linked account for no account',
      async () => {
        const { assets, http, logger, link } = await setUp();
        await catalogue.read(assets);
        const logged = logger.entries.length;
        link.failure = new AppError('storage', 'The linked account is invalid');

        // Like any other failure of the catalogue, it is the caller's to handle.
        await expect(catalogue.read(assets)).rejects.toBe(link.failure);

        expect(catalogueRequests(http.requests)).toHaveLength(1);
        expect(logger.entries).toHaveLength(logged);
      },
    );

    describe('concurrent calls', () => {
      it('send one request and all get the catalogue', async () => {
        const { assets, http } = await setUp();

        const [first, second, third] = await Promise.all([
          catalogue.read(assets),
          catalogue.read(assets),
          catalogue.read(assets),
        ]);

        expect(catalogueRequests(http.requests)).toHaveLength(1);
        expect(first).not.toEqual(catalogue.empty);
        expect(second).toEqual(first);
        expect(third).toEqual(first);
        // The catalogue was cached once, by the one download: a later call is served from it.
        await expect(catalogue.read(assets)).resolves.toEqual(first);
        expect(catalogueRequests(http.requests)).toHaveLength(1);
      });

      it('all fail with the one failed download, and the next call tries again', async () => {
        const { assets, http, answer } = await setUp();
        answer.handler = () => jsonResponse({}, 500);

        const outcomes = await Promise.allSettled([catalogue.read(assets), catalogue.read(assets)]);

        expect(outcomes).toMatchObject([
          { status: 'rejected', reason: { kind: 'service_unavailable' } },
          { status: 'rejected', reason: { kind: 'service_unavailable' } },
        ]);
        // One download for both calls: a failure does not stay registered, so nothing is cached.
        const sent = catalogueRequests(http.requests).length;
        answer.handler = createFixtureApi({ now: START });
        const downloaded = await catalogue.read(assets);
        expect(downloaded).not.toEqual(catalogue.empty);
        expect(catalogueRequests(http.requests)).toHaveLength(sent + 1);
        // A second concurrent pair would have sent as many requests as the first did.
        expect(sent).toBe(1);
      });

      it('refresh a stale catalogue once, and say once that they could not', async () => {
        const { assets, http, logger, clock, answer } = await setUp();
        const downloaded = await catalogue.read(assets);
        clock.now += 30 * DAY;
        answer.handler = () => {
          throw new AppError('network', 'The request failed');
        };

        const results = await Promise.all([catalogue.read(assets), catalogue.read(assets)]);

        expect(results).toEqual([downloaded, downloaded]);
        expect(catalogueRequests(http.requests)).toHaveLength(2);
        expect(catalogueLines(logger).filter((entry) => entry.level === 'warn')).toHaveLength(1);
      });

      it('share nothing once the download is over', async () => {
        const { assets, http, clock } = await setUp();
        await Promise.all([catalogue.read(assets), catalogue.read(assets)]);
        clock.now += 7 * DAY;

        await Promise.all([catalogue.read(assets), catalogue.read(assets)]);

        // One download for each pair, the second a week after the first.
        expect(catalogueRequests(http.requests)).toHaveLength(2);
      });
    });
  });

  it('downloads the two catalogues side by side, each with its own request', async () => {
    const { assets, http } = await setUp();

    const [items, ranks] = await Promise.all([
      assets.getItemCatalogue(),
      assets.getRankCatalogue(),
    ]);

    expect(items.byId.size).toBeGreaterThan(0);
    expect(ranks.size).toBe(12);
    expect(
      catalogueRequests(http.requests)
        .map((request) => request.url)
        .toSorted(),
    ).toEqual([itemsRequest({ clientVersion: LATEST_VERSION }).url, ranksRequest().url].toSorted());
  });
});

describe('GameAssetService hand-kept game data', () => {
  /**
   * Keep a latest game version in the cache, in place of the fixture's, for the start of a test.
   *
   * @param cache - The cache of the service under test.
   * @param build - The latest game version to keep.
   */
  async function keepLatestBuild(cache: ApiCacheRepository, build: number) {
    await cache.put('game-version', {
      payloadJson: JSON.stringify([build]),
      fetchedAt: START,
      expiresAt: START + 7 * DAY,
    });
  }

  it('tells the log once per session that the game is at a later build than the hand-kept data', async () => {
    const { assets, cache, logger } = await setUp();
    // One build past the checked one, whatever the checked build is raised to.
    const laterBuild = GAME_DATA_BUILD + 1;
    await keepLatestBuild(cache, laterBuild);

    await assets.latestGameVersion();
    await assets.latestGameVersion();

    const lines = logger.entries.filter((entry) => entry.scope === 'game-data');
    expect(lines).toEqual([
      {
        level: 'warn',
        scope: 'game-data',
        message: 'The hand-kept game data was checked against an earlier game build',
        context: { checkedBuild: GAME_DATA_BUILD, latestBuild: laterBuild },
      },
    ]);
  });

  it('writes nothing in the log when the hand-kept data was checked against the latest build', async () => {
    const { assets, cache, logger } = await setUp();
    await keepLatestBuild(cache, GAME_DATA_BUILD);

    await assets.latestGameVersion();

    expect(logger.entries.filter((entry) => entry.scope === 'game-data')).toEqual([]);
  });
});

describe('GameAssetService game versions and item cards', () => {
  const HOUR = 60 * 60_000;

  /**
   * Make the fixture API report a new game version, every other answer unchanged.
   *
   * @param answer - The handler holder of the test.
   */
  function releaseVersion6900(answer: { handler: FixtureHandler }) {
    const previous = answer.handler;
    answer.handler = (request) =>
      request.url === clientVersionsRequest().url
        ? jsonResponse([6897, 6899, 6900])
        : previous(request);
  }

  it('downloads the item catalogue of the latest game version, and again after a game update', async () => {
    const { assets, http, clock, answer } = await setUp();
    await assets.getItemCatalogue();
    // The latest version is read again after an hour; the catalogue is still within its week.
    releaseVersion6900(answer);
    clock.now += 2 * HOUR;

    await assets.getItemCatalogue();

    const itemsUrls = http.requests
      .map((request) => request.url)
      .filter((url) => url.includes('/v1/assets/items?'));
    expect(itemsUrls).toEqual([
      itemsRequest({ clientVersion: 6899 }).url,
      itemsRequest({ clientVersion: 6900 }).url,
    ]);
  });

  it('reads the latest game version at most once an hour', async () => {
    const { assets, http, clock } = await setUp({ keepGameVersion: false });
    await assets.getItemCatalogue();
    clock.now += 30 * 60_000;
    await assets.getItemCatalogue();

    const versionReads = http.requests.filter(
      (request) => request.url === clientVersionsRequest().url,
    );
    expect(versionReads).toHaveLength(1);
  });

  it('gives the item cards in the language of the UI, by item', async () => {
    const { assets, http } = await setUp();

    const cards = await assets.getItemTooltips('fr');

    expect(cards.get(FIXTURE_EXPRESS_SHOT_ID)?.sections[1]?.stats[0]?.label).toBe('Durée');
    expect(http.requests.map((request) => request.url)).toContain(
      itemsRequest({ language: 'french', clientVersion: 6899 }).url,
    );
  });

  it('tells when a game update came out since the item data was kept', async () => {
    const { assets, clock, answer } = await setUp();
    await assets.getItemCatalogue();
    await assets.getItemTooltips('en');
    await expect(assets.itemDataStatus('en')).resolves.toEqual({
      latestVersion: 6899,
      outdated: false,
    });

    releaseVersion6900(answer);
    clock.now += 2 * HOUR;

    await expect(assets.itemDataStatus('en')).resolves.toEqual({
      latestVersion: 6900,
      outdated: true,
    });
  });

  it('tells no update on a first download, nor when the version cannot be read', async () => {
    const { assets } = await setUp();
    await expect(assets.itemDataStatus('fr')).resolves.toEqual({
      latestVersion: 6899,
      outdated: false,
    });

    const offline = await setUp({ keepGameVersion: false });
    offline.answer.handler = () => jsonResponse({}, 500);
    await expect(offline.assets.itemDataStatus('fr')).resolves.toEqual({
      latestVersion: null,
      outdated: false,
    });
  });
});
