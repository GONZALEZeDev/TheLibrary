/**
 * The game assets: the item catalogue (names, kinds, slots, tiers, images, costs and tags of every
 * ability, weapon and shop item) and the rank catalogue (names and badges of the tiers), with which
 * the match page names and shows damage sources, builds and ranks, and the Builds tab its items.
 *
 * Each catalogue is kept by the rules of `cached-catalogue.ts`, like the hero catalogue:
 * downloaded at most once a week, reduced to the few fields the app shows, the last one downloaded
 * used when it cannot be refreshed, nothing downloaded until an account is linked (except the item
 * catalogue, which the Builds tab needs before), and one run shared by the callers that overlap. This module says what is kept of each catalogue and how the
 * app looks into it.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import {
  ASSET_IMAGE_ORIGIN,
  ITEM_KINDS,
  ITEM_SLOTS,
  MAX_ITEM_TIER,
  MIN_ITEM_TIER,
  type CatalogueItem,
  type CatalogueRank,
} from '../core/deadlock-api/assets.schema';
import { apiLanguage } from '../core/deadlock-api/endpoints';
import { itemTooltipSchema, type ItemTooltip } from '../core/deadlock-api/item-tooltip.schema';
import type { MapLayout } from '../core/deadlock-api/map.schema';
import { AppError } from '../core/errors/app-error';
import { GAME_DATA_BUILD, handKeptDataStatus } from '../core/game-data/game-build';
import type { Language } from '../core/settings/language';
import type { AccountSource } from '../ports/account-source.port';
import type { Logger } from '../ports/logger.port';
import type { ApiCacheRepository } from './api-cache.repository';
import {
  cachedCatalogue,
  cachedGameVersion,
  cachedImageUrlSchema,
  type CachedCatalogueDependencies,
} from './cached-catalogue';
import type { DeadlockApiService } from './deadlock-api.service';

/** Scope of the log lines of this service. */
const LOG_SCOPE = 'assets';

/**
 * Schema of the cached item catalogue: never empty, as the download refuses an empty one.
 *
 * It checks the shape of the entries {@link CatalogueItem} describes (every key is required, the
 * ones that may be absent being `null`) and that the images are on the asset bucket, nothing more:
 * whether an entry is a game item is the download's business. An entry that does not fit makes the
 * whole entry of the cache count as absent, so the catalogue is downloaded again rather than
 * half-read. The annotation makes the compiler check that what the schema gives is a list of
 * catalogue items.
 *
 * The kinds, the slots and the bounds of the tier are the very ones the parser reads, not copies of
 * them: a kind the parser learns to read can never make the cache unreadable.
 */
const cachedItemsSchema: z.ZodType<CatalogueItem[]> = z
  .array(
    z.object({
      id: z.int().positive(),
      className: z.string().min(1),
      name: z.string().min(1).nullable(),
      kind: z.enum(ITEM_KINDS),
      slot: z.enum(ITEM_SLOTS).nullable(),
      tier: z.int().min(MIN_ITEM_TIER).max(MAX_ITEM_TIER).nullable(),
      imageUrl: cachedImageUrlSchema,
      // Required like the rest: a catalogue kept by an older version of the app, without them, counts
      // as nothing cached and is downloaded again once.
      cost: z.int().nonnegative().nullable(),
      isActive: z.boolean(),
      isImbue: z.boolean(),
      componentClassNames: z.array(z.string()),
    }),
  )
  .min(1);

/**
 * Schema of the item catalogue earlier versions of the app kept, before it was tied to the game
 * version: a bare list, of today's entries or of the older ones without the cost, the ACTIVE and
 * IMBUE tags and the components (which then read as none). The catalogue it gives is never fresh: it
 * is downloaded again as soon as possible, and only served meanwhile when the download fails (an
 * offline first launch after the update), so that the match pages keep their item names and
 * pictures.
 */
const olderCachedItemsSchema: z.ZodType<CatalogueItem[]> = z
  .array(
    z
      .object({
        id: z.int().positive(),
        className: z.string().min(1),
        name: z.string().min(1).nullable(),
        kind: z.enum(ITEM_KINDS),
        slot: z.enum(ITEM_SLOTS).nullable(),
        tier: z.int().min(MIN_ITEM_TIER).max(MAX_ITEM_TIER).nullable(),
        imageUrl: cachedImageUrlSchema,
      })
      .transform((item) => ({
        ...item,
        cost: null,
        isActive: false,
        isImbue: false,
        componentClassNames: [],
      })),
  )
  .min(1);

/** Schema of the item catalogue kept before it was tied to the game version (see above). */
const legacyCachedItemsSchema: z.ZodType<CatalogueItem[]> = z.union([
  cachedItemsSchema,
  olderCachedItemsSchema,
]);

/** Schema of the cached item cards: never empty, as a catalogue always has shop items. */
const cachedItemTooltipsSchema: z.ZodType<ItemTooltip[]> = z.array(itemTooltipSchema).min(1);

/** Schema of the cached latest game version: exactly one, the version itself. */
const cachedGameVersionSchema = z.array(z.int().positive()).length(1);

/**
 * How long the latest game version read from deadlock-api is trusted: an hour, as long as
 * deadlock-api caches it itself. Reading it costs one small request (about 4.5 KB), made only when a
 * catalogue tied to the game version is read.
 */
const GAME_VERSION_TTL_MS = 60 * 60_000;

/** The cache key of the English item catalogue. */
const ITEMS_CACHE_KEY = 'items.english';

/**
 * The cache key of the item cards of a language.
 *
 * @param language - The UI language.
 * @returns The key.
 */
function itemTooltipsCacheKey(language: Language): string {
  return `item-tooltips.${apiLanguage(language)}`;
}

/** Whether the item data the app keeps matches the latest game version. */
export interface ItemDataStatus {
  /** The latest game version deadlock-api knows, or `null` when it cannot be read. */
  readonly latestVersion: number | null;
  /**
   * Whether item data kept for an earlier game version will be downloaded again: a game update
   * came out since. `false` on a first download, or when the latest version cannot be read.
   */
  readonly outdated: boolean;
}

/** Schema of the cached rank catalogue: never empty either (see {@link cachedItemsSchema}). */
const cachedRanksSchema: z.ZodType<CatalogueRank[]> = z
  .array(
    z.object({
      tier: z.int().nonnegative(),
      name: z.string().min(1),
      imageUrl: cachedImageUrlSchema,
    }),
  )
  .min(1);

/**
 * Schema of the cached map layout: exactly one entry, the layout itself (the cache keeps lists, so
 * the single layout is wrapped in one). The picture link must be on the asset bucket and is never
 * `null`: a map without its picture is not worth keeping. The annotation makes the compiler check
 * that what the schema gives is a list of layouts.
 */
const cachedMapSchema: z.ZodType<MapLayout[]> = z
  .array(
    z.object({
      radius: z.number().positive(),
      imageUrl: z.string().startsWith(ASSET_IMAGE_ORIGIN),
      objectivePositions: z.record(z.string(), z.object({ left: z.number(), top: z.number() })),
      lanes: z.array(
        z.object({
          color: z.string(),
          points: z.array(z.object({ left: z.number(), top: z.number() })),
        }),
      ),
    }),
  )
  .length(1);

/**
 * The item catalogue, indexed the two ways the app looks an item up.
 *
 * Both indexes hold the very same entries. Ids and class names are unique in the game data; should
 * two entries repeat one, the later entry of the catalogue wins that key.
 */
export interface ItemCatalogue {
  /** Items by numeric id: the `item_id` of a match's items and the `ability_id` of a stat. */
  readonly byId: ReadonlyMap<number, CatalogueItem>;
  /** Items by class name: the `source_name` of a damage row and the keys of a hero's loadout. */
  readonly byClassName: ReadonlyMap<string, CatalogueItem>;
}

/** What {@link GameAssetService} needs. */
export interface GameAssetServiceDependencies {
  /** The linked account: without one, nothing is downloaded. */
  readonly accountSource: AccountSource;
  /** Downloads the catalogues, within the asset budget of deadlock-api. */
  readonly api: DeadlockApiService;
  /** Keeps the catalogues between sessions. */
  readonly cache: ApiCacheRepository;
  /** Structured logger. */
  readonly logger: Logger;
  /** Current time (Unix ms); `Date.now` by default. */
  readonly now?: () => number;
}

/**
 * Provides the item and rank catalogues.
 *
 * A call made while another one is running for the same catalogue gets the answer of that run: the
 * account, the cache and the download are read once, and a failed refresh is logged once. The item
 * and the rank catalogues are independent, each downloaded by its own request.
 */
export class GameAssetService {
  /** Reads the item catalogue, sharing the run among the calls that overlap. */
  readonly #readItems: () => Promise<readonly CatalogueItem[]>;
  /** Reads the rank catalogue, sharing the run among the calls that overlap. */
  readonly #readRanks: () => Promise<readonly CatalogueRank[]>;
  /** Reads the map layout (a list of exactly one), sharing the run among the calls that overlap. */
  readonly #readMap: () => Promise<readonly MapLayout[]>;
  /** Reads the latest game version (a list of exactly one), kept for an hour. */
  readonly #readGameVersion: () => Promise<readonly number[]>;
  /** The reader of the item cards of each language, made at its first use. */
  readonly #tooltipReaders = new Map<Language, () => Promise<readonly ItemTooltip[]>>();
  /** Whether the log was told that the hand-kept game data is out of date (once per session). */
  #handKeptDataReported = false;
  /** What every reader shares: the account, the cache, the logger and the clock. */
  readonly #shared: CachedCatalogueDependencies;
  /** Downloads the catalogues. */
  readonly #api: DeadlockApiService;
  /**
   * The indexes already built for a list of entries. A reader gives back the very same list while
   * its cache row does not change, so each list is indexed once instead of on every call; a list
   * that is no longer used is dropped with its index.
   */
  readonly #itemIndexes = new WeakMap<readonly CatalogueItem[], ItemCatalogue>();
  readonly #tooltipIndexes = new WeakMap<
    readonly ItemTooltip[],
    ReadonlyMap<number, ItemTooltip>
  >();
  readonly #rankIndexes = new WeakMap<
    readonly CatalogueRank[],
    ReadonlyMap<number, CatalogueRank>
  >();

  /**
   * @param dependencies - See {@link GameAssetServiceDependencies}.
   */
  constructor(dependencies: GameAssetServiceDependencies) {
    const { accountSource, api, cache, logger, now = Date.now } = dependencies;
    const shared = { accountSource, cache, logger, now };
    this.#shared = shared;
    this.#api = api;
    // One reader per catalogue, each with its own pending run: a run is typed by the entries of its
    // catalogue, which a single map of pending runs could not say.
    this.#readGameVersion = cachedCatalogue(shared, {
      cacheKey: 'game-version',
      label: 'game version',
      logScope: LOG_SCOPE,
      schema: cachedGameVersionSchema,
      download: async () => [await api.fetchLatestClientVersion()],
      // It is read for the item catalogue, which does not wait for an account either.
      requiresAccount: false,
      isFresh: (cached, current) => current - cached.fetchedAt < GAME_VERSION_TTL_MS,
    });
    this.#readItems = cachedCatalogue(shared, {
      cacheKey: ITEMS_CACHE_KEY,
      label: 'item catalogue',
      logScope: LOG_SCOPE,
      schema: cachedItemsSchema,
      legacySchema: legacyCachedItemsSchema,
      // The items change with the game patches: a new version makes the catalogue out of date.
      gameVersion: () => this.latestGameVersion(),
      download: (version) => api.fetchItemCatalogue(version),
      // The Builds tab shows the game, not a player, and names its items before any account is
      // linked. No other page asks for items without an account (there are no matches to show
      // without one), so this changes nothing elsewhere.
      requiresAccount: false,
    });
    this.#readRanks = cachedCatalogue(shared, {
      cacheKey: 'ranks.english',
      label: 'rank catalogue',
      logScope: LOG_SCOPE,
      schema: cachedRanksSchema,
      download: () => api.fetchRankCatalogue(),
    });
    this.#readMap = cachedCatalogue(shared, {
      cacheKey: 'map',
      label: 'map layout',
      logScope: LOG_SCOPE,
      schema: cachedMapSchema,
      // The cache keeps lists: the one layout travels as a list of one entry.
      download: async () => [await api.fetchMapLayout()],
    });
  }

  /**
   * The abilities, weapons and shop items of the game, with their English names, slots, tiers,
   * images, soul costs, ACTIVE and IMBUE flags and components.
   *
   * @returns The catalogue, indexed by id and by class name: cached when fresh, downloaded
   *   otherwise, or the stale cached one when it cannot be downloaded. Unlike the other
   *   catalogues, it does not wait for a linked account: the Builds tab needs it before one is.
   * @throws AppError when the catalogue can be neither read from the cache nor downloaded (any
   *   failure of the download, a pause or a spent budget included). Concurrent calls share one
   *   run, so they all get the same answer or fail with the same error.
   */
  async getItemCatalogue(): Promise<ItemCatalogue> {
    const items = await this.#readItems();
    return indexOnce(this.#itemIndexes, items, () => ({
      byId: new Map(items.map((item) => [item.id, item])),
      byClassName: new Map(items.map((item) => [item.className, item])),
    }));
  }

  /**
   * The latest game version deadlock-api knows: what tells the catalogues tied to it that a game
   * update came out. It is read at most once an hour.
   *
   * @returns The version, or `null` when it can be neither read from the cache nor downloaded
   *   (offline on a first launch, say): the catalogues then keep their own freshness rule.
   */
  async latestGameVersion(): Promise<number | null> {
    let latest: number | null;
    try {
      const [version] = await this.#readGameVersion();
      latest = version ?? null;
    } catch {
      // No version is not an error for the catalogues: they fall back on their age.
      latest = null;
    }
    this.#reportHandKeptData(latest);
    return latest;
  }

  /**
   * Write in the log, once per session, that the game is at a later build than the one the
   * hand-kept game data was checked against (see `core/game-data/game-build.ts`): the schedule of
   * the replay, the resistance items and the rules may then be out of date. Nothing is written
   * while the latest build is unknown, nor when the data is current.
   *
   * @param latest - The latest game build, or `null` when unknown.
   */
  #reportHandKeptData(latest: number | null): void {
    if (this.#handKeptDataReported || handKeptDataStatus(latest) !== 'outdated') {
      return;
    }
    this.#handKeptDataReported = true;
    // Its own scope: this is about the app's tables, not about a catalogue of the assets.
    this.#shared.logger.log(
      'warn',
      'game-data',
      'The hand-kept game data was checked against an earlier game build',
      { checkedBuild: GAME_DATA_BUILD, latestBuild: latest },
    );
  }

  /**
   * The cards of the shop items (their sections, descriptions and values) in a language: what the
   * Builds tab shows on hover of an item. The names of the items are not in them: the app shows the
   * English ones, from the item catalogue.
   *
   * Like the item catalogue, they are kept for the game version they were downloaded for, and
   * downloaded again after a game update (or after a week); they do not wait for a linked account.
   *
   * @param language - The UI language.
   * @returns The cards, by item id.
   * @throws AppError when the cards can be neither read from the cache nor downloaded.
   */
  async getItemTooltips(language: Language): Promise<ReadonlyMap<number, ItemTooltip>> {
    const cards = await this.#tooltipReaderOf(language)();
    return indexOnce(
      this.#tooltipIndexes,
      cards,
      () => new Map(cards.map((card) => [card.itemId, card])),
    );
  }

  /**
   * Whether a game update came out since the item data of a language was kept, read without
   * downloading anything but the latest game version: the Builds tab tells the player that it
   * fetches the data of the new version.
   *
   * @param language - The UI language.
   * @returns The latest version, and whether the item catalogue or the cards of the language kept
   *   are of an earlier one. Data never kept, or kept before it was tied to the game version, is not
   *   counted as outdated.
   * @throws AppError of kind `storage` when the database fails.
   */
  async itemDataStatus(language: Language): Promise<ItemDataStatus> {
    const latestVersion = await this.latestGameVersion();
    if (latestVersion === null) {
      return { latestVersion, outdated: false };
    }
    const { cache } = this.#shared;
    const kept = await Promise.all([
      cachedGameVersion(cache, ITEMS_CACHE_KEY),
      cachedGameVersion(cache, itemTooltipsCacheKey(language)),
    ]);
    return {
      latestVersion,
      outdated: kept.some((version) => version !== undefined && version !== latestVersion),
    };
  }

  /**
   * The reader of the item cards of a language, made at its first use.
   *
   * @param language - The UI language.
   * @returns The function that reads the cards, sharing its run among the calls that overlap.
   */
  #tooltipReaderOf(language: Language): () => Promise<readonly ItemTooltip[]> {
    const known = this.#tooltipReaders.get(language);
    if (known !== undefined) {
      return known;
    }
    const api = this.#api;
    const reader = cachedCatalogue(this.#shared, {
      cacheKey: itemTooltipsCacheKey(language),
      label: 'item cards',
      logScope: LOG_SCOPE,
      schema: cachedItemTooltipsSchema,
      requiresAccount: false,
      gameVersion: () => this.latestGameVersion(),
      download: (version) => api.fetchItemTooltips(apiLanguage(language), version),
    });
    this.#tooltipReaders.set(language, reader);
    return reader;
  }

  /**
   * The tiers of the ranking, with their English names and badge images.
   *
   * @returns The catalogue by tier (0, Obscurus, to 11, Eternus): cached when fresh, downloaded
   *   otherwise, or the stale cached one when it cannot be downloaded. Unlike the item catalogue, it
   *   waits for a linked account: without one, nothing is downloaded, and it is the cached
   *   catalogue whatever its age, or an empty one when nothing is cached. Should two entries repeat
   *   a tier, the later one wins.
   * @throws AppError when the catalogue can be neither read from the cache nor downloaded, or when
   *   the linked account cannot be read: an unreadable link is not "no account", and the caller
   *   handles it like any other failure of the catalogue.
   */
  async getRankCatalogue(): Promise<ReadonlyMap<number, CatalogueRank>> {
    const ranks = await this.#readRanks();
    return indexOnce(
      this.#rankIndexes,
      ranks,
      () => new Map(ranks.map((rank) => [rank.tier, rank])),
    );
  }

  /**
   * The map of the match replay: the minimap picture, the world radius, the objective positions and
   * the zip lines.
   *
   * @returns The layout, under the same rules as {@link GameAssetService.getItemCatalogue}, except
   *   that there is no empty answer: the map is needed to draw anything, so without a linked account
   *   and without a cached layout the call fails.
   * @throws AppError under the same conditions as {@link GameAssetService.getItemCatalogue}.
   */
  async getMapLayout(): Promise<MapLayout> {
    const [layout] = await this.#readMap();
    if (layout === undefined) {
      // Nothing cached and nothing downloaded (no linked account): the map cannot be drawn.
      throw new AppError('not_found', 'The map layout is not available');
    }
    return layout;
  }
}

/**
 * Give the index of a list of entries, building it at the first call for that list only.
 *
 * @param indexes - The indexes already built, by list.
 * @param list - The entries, as a catalogue reader gave them.
 * @param build - Builds the index of the list.
 * @returns The index of the list.
 */
function indexOnce<Entry, Index extends object>(
  indexes: WeakMap<readonly Entry[], Index>,
  list: readonly Entry[],
  build: () => Index,
): Index {
  const known = indexes.get(list);
  if (known !== undefined) {
    return known;
  }
  const index = build();
  indexes.set(list, index);
  return index;
}
