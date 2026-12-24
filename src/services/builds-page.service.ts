/**
 * The Builds page: Paige's most played builds and her popular items, as deadlock-api reports them
 * for the last days.
 *
 * The page is kept by the rules of `cached-catalogue.ts`: one cache entry, downloaded as a whole,
 * and the last one downloaded used when it cannot be refreshed. It is refreshed once a UTC day, at
 * the first read of the day: the period it covers starts at a UTC midnight, so a page of the same
 * day would be the same page. It does not wait for a linked account (it shows the game, not a
 * player), and nothing is downloaded in a launch where the tab is not opened.
 *
 * A refresh downloads, in order:
 * 1. the community statistics: the build statistics of Paige (to rank her builds by matches
 *    played), her matches and the matches each item was bought in (which give the popular items);
 * 2. the builds themselves, one by one from the most played, skipping those deadlock-api no longer
 *    holds, until five are found or ten were tried;
 * 3. the details, at the same time: the persona names of the authors (one request) and the abilities
 *    the popular items are imbued into (one request). The page is useful without them: when one of
 *    these requests fails or is refused, the page is kept without what it gives (a warning is
 *    logged).
 *
 * The statistics come first because they are the requests that may be refused (their budget is
 * shared with the review): a refused one then fails the refresh before any build is looked up, and
 * the asset budget, shared with the match pages, is not spent for nothing.
 *
 * Any other request that fails or is refused fails the whole refresh, and the page kept is served: a page
 * is never half-refreshed. The cache holds ids and numbers only; the names, costs, images and tags
 * of the items come from the item catalogue when the page is read, so a catalogue refreshed after a
 * patch renames them without downloading the builds again.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import {
  buildsPeriodStart,
  endgameInventory,
  popularImbueShares,
  popularItemGrid,
  popularPickRates,
  type ItemImbueShare,
  type ItemPickRate,
  type PopularItemRow,
} from '../core/builds/build-rules';
import type { CatalogueItem } from '../core/deadlock-api/assets.schema';
import { heroBuildSchema, type HeroBuild } from '../core/deadlock-api/hero-build.schema';
import type { ItemTooltip } from '../core/deadlock-api/item-tooltip.schema';
import { PAIGE_HERO_ID } from '../core/domain/hero';
import { AppError, errorLogContext, toAppError } from '../core/errors/app-error';
import type { Language } from '../core/settings/language';
import type { AccountSource } from '../ports/account-source.port';
import type { Logger } from '../ports/logger.port';
import type { ApiCacheRepository } from './api-cache.repository';
import { cachedCatalogue, type CacheTimes } from './cached-catalogue';
import type { AnalyticsFetch, DeadlockApiService } from './deadlock-api.service';
import type { GameAssetService, ItemDataStatus } from './game-asset.service';

/** How many builds the page shows at most. */
export const MAX_BUILDS = 5;

/**
 * How many builds a refresh looks up at most. Some of the most played builds may have been deleted
 * or hidden since: the next ones take their place, but a refresh never reads more than this.
 */
export const MAX_BUILD_LOOKUPS = 10;

/**
 * The longest match of the sample of the hero, in seconds: the API's own ceiling. The sample counts
 * every match of the period, whatever its length.
 */
const ANY_MATCH_LENGTH_S = 7000;

/** One day, in milliseconds. */
const DAY_MS = 86_400_000;

/** A build with how much it was played in the period. */
export interface RankedBuild extends HeroBuild {
  /** How many matches the build was selected in at the start. */
  readonly matches: number;
  /** How many of those matches were won. */
  readonly wins: number;
  /** The Steam persona name of the author, or `null` when it is not known. */
  readonly authorName: string | null;
}

/** What a refresh downloads and the cache keeps: ids and numbers only. */
export interface BuildsPageData {
  /** Start of the period the page covers, in Unix seconds (a UTC midnight). */
  readonly periodStartUnixS: number;
  /** The matches of Paige in the period. */
  readonly heroMatches: number;
  /** The popular items with their pick rates, the most bought first. */
  readonly popular: readonly ItemPickRate[];
  /** The abilities the popular items are imbued into; empty when they are not known. */
  readonly imbues: readonly ItemImbueShare[];
  /** The most played builds, the most played first. */
  readonly builds: readonly RankedBuild[];
}

/** One build as the page shows it. */
export interface BuildView {
  /** Its place among the builds shown, from 1 (the most played). */
  readonly rank: number;
  readonly build: RankedBuild;
  /** The items it ideally ends a match with, the most expensive first. */
  readonly endgame: readonly CatalogueItem[];
}

/** What the Builds page shows. */
export interface BuildsPageView extends ItemDataView {
  /** Start of the period the page covers, in Unix seconds. */
  readonly periodStartUnixS: number;
  /** The matches of Paige in the period. */
  readonly heroMatches: number;
  /** The popular items, by soul cost and slot. */
  readonly popularRows: readonly PopularItemRow[];
  /** The builds, the most played first. */
  readonly builds: readonly BuildView[];
}

/** What an item tile needs to show its card on hover (see {@link BuildsPageService.getItemData}). */
export interface ItemDataView {
  /** The item catalogue, by id: the detail of a build names its items and imbue targets with it. */
  readonly itemsById: ReadonlyMap<number, CatalogueItem>;
  /** The item catalogue, by class name: a card names the items its item is built from with it. */
  readonly itemsByClassName: ReadonlyMap<string, CatalogueItem>;
  /** The cards of the shop items in the language of the UI, by item id: shown on hover. */
  readonly tooltipsById: ReadonlyMap<number, ItemTooltip>;
}

/** The requests of deadlock-api the page needs. */
export type BuildsApi = Pick<
  DeadlockApiService,
  | 'fetchHeroBuildStats'
  | 'fetchHeroBuild'
  | 'fetchHeroSample'
  | 'fetchPopularItems'
  | 'fetchBuildAuthorNames'
  | 'fetchItemImbues'
>;

/** What {@link BuildsPageService} needs. */
export interface BuildsPageServiceDependencies {
  /** The linked account: the page does not wait for one, but the cache rules read it. */
  readonly accountSource: AccountSource;
  /** Downloads the statistics and the builds, within the budgets of deadlock-api. */
  readonly api: BuildsApi;
  /** Names, prices and illustrates the items, gives their cards and tells a game update. */
  readonly assets: Pick<
    GameAssetService,
    'getItemCatalogue' | 'getItemTooltips' | 'itemDataStatus'
  >;
  /** Keeps the page between sessions. */
  readonly cache: ApiCacheRepository;
  /** Structured logger. */
  readonly logger: Logger;
  /** Current time (Unix ms); `Date.now` by default. */
  readonly now?: () => number;
}

/**
 * Schema of the cached page: exactly one page (the cache keeps lists). A cached entry of another
 * shape counts as nothing cached, and the page is downloaded again.
 */
const cachedPageSchema: z.ZodType<BuildsPageData[]> = z
  .array(
    z.object({
      periodStartUnixS: z.int(),
      heroMatches: z.int().nonnegative(),
      popular: z.array(z.object({ itemId: z.int().positive(), pickRate: z.number().min(0) })),
      imbues: z.array(
        z.object({
          itemId: z.int().positive(),
          abilityId: z.int().positive(),
          share: z.number().min(0).max(1),
        }),
      ),
      // A build as the parser makes it, plus how much it was played and the name of its author.
      builds: z.array(
        heroBuildSchema.and(
          z.object({
            matches: z.int().nonnegative(),
            wins: z.int().nonnegative(),
            authorName: z.string().nullable(),
          }),
        ),
      ),
    }),
  )
  .length(1);

/**
 * Complete a page kept by an earlier version of the app with what that version did not know: no
 * author and no ability order for its builds, no imbue for its popular items. What the page holds is
 * kept, and anything that is not such a page is returned as it is, for the schema to refuse.
 *
 * @param payload - The kept payload.
 * @returns The payload, completed.
 */
function completeLegacyPage(payload: unknown): unknown {
  if (!Array.isArray(payload)) {
    return payload;
  }
  return payload.map((page: unknown) => {
    if (typeof page !== 'object' || page === null || !('builds' in page)) {
      return page;
    }
    const { builds } = page;
    return {
      imbues: [],
      ...page,
      builds: Array.isArray(builds)
        ? builds.map((build: unknown) =>
            typeof build === 'object' && build !== null
              ? { authorAccountId: null, authorName: null, abilityOrder: [], ...build }
              : build,
          )
        : builds,
    };
  });
}

/**
 * Schema of a page kept by an earlier version of the app (see {@link completeLegacyPage}). The cache
 * rules serve such a page only while a new one cannot be downloaded, so what it lacks shows as soon
 * as the page is downloaded again.
 */
const legacyCachedPageSchema: z.ZodType<BuildsPageData[]> = z.preprocess(
  completeLegacyPage,
  cachedPageSchema,
);

/**
 * The value of a community request, or the error that fails the refresh when it was not sent.
 *
 * @param answer - What the request gave.
 * @param what - What was asked for, for the error message.
 * @returns The value.
 * @throws AppError of kind `rate_limited` when deadlock-api asked to pause or the budget is spent.
 */
function valueOf<T>(answer: AnalyticsFetch<T>, what: string): T {
  if (answer.kind !== 'fetched') {
    throw new AppError('rate_limited', `Builds page: ${what} was not downloaded`, {
      context: { reason: answer.kind },
    });
  }
  return answer.value;
}

/** Provides the Builds page. */
export class BuildsPageService {
  readonly #dependencies: Required<BuildsPageServiceDependencies>;

  /** Reads the page kept, or downloads it, sharing the run among the calls that overlap. */
  readonly #readPage: () => Promise<readonly BuildsPageData[]>;

  /**
   * @param dependencies - See {@link BuildsPageServiceDependencies}.
   */
  constructor(dependencies: BuildsPageServiceDependencies) {
    this.#dependencies = { now: Date.now, ...dependencies };
    const { accountSource, cache, logger, now } = this.#dependencies;
    this.#readPage = cachedCatalogue(
      { accountSource, cache, logger, now },
      {
        cacheKey: 'builds.paige.v1',
        label: 'Builds page',
        logScope: 'builds',
        schema: cachedPageSchema,
        legacySchema: legacyCachedPageSchema,
        download: async () => [await this.#download()],
        // The page shows the game, not a player: it does not wait for a linked account.
        requiresAccount: false,
        // Fresh while it was downloaded during the current UTC day.
        isFresh: (cached: CacheTimes, current: number) =>
          cached.fetchedAt >= Math.floor(current / DAY_MS) * DAY_MS,
      },
    );
  }

  /**
   * Whether a game update came out since the item data of a language was kept: the tab then tells
   * the player that it fetches the data of the new version while it loads.
   *
   * @param language - The UI language.
   * @returns The latest game version and whether the item data kept is of an earlier one.
   * @throws AppError of kind `storage` when the database fails.
   */
  getGameDataStatus(language: Language): Promise<ItemDataStatus> {
    return this.#dependencies.assets.itemDataStatus(language);
  }

  /**
   * The Builds page, with the cards of its items in the language of the UI.
   *
   * @param language - The UI language.
   * @returns The page: the one kept when it was downloaded today (UTC), downloaded otherwise, or the
   *   one kept when the download fails. `null` only if the cache rules ever gave no page without an
   *   error, which the tab treats as a failure.
   *   The cards of the items are left out (an empty map) when they can be neither read nor
   *   downloaded: the page still shows, its items without their details.
   * @throws AppError when no page is kept and none can be downloaded, or when the item catalogue can
   *   be neither read nor downloaded. Concurrent calls share one run.
   */
  async getBuildsPage(language: Language): Promise<BuildsPageView | null> {
    const [data] = await this.#readPage();
    if (data === undefined) {
      return null;
    }
    const itemData = await this.getItemData(language);
    const byId = itemData.itemsById;
    return {
      periodStartUnixS: data.periodStartUnixS,
      heroMatches: data.heroMatches,
      popularRows: popularItemGrid(data.popular, byId, data.imbues),
      builds: data.builds.map((build, index) => ({
        rank: index + 1,
        build,
        endgame: endgameInventory(build.categories, byId),
      })),
      ...itemData,
    };
  }

  /**
   * The item data an item tile needs to show its card on hover: the catalogue by id and by class
   * name, and the cards in the language of the UI. The Builds page carries it, and the match page
   * asks for it alone (its purchases and its final build show the same cards); nothing of the page
   * is downloaded.
   *
   * @param language - The language of the UI: the cards' texts come in it.
   * @returns The item data. The cards are left out (an empty map) when they can be neither read nor
   *   downloaded: the items then show without their details (a warning is logged).
   * @throws AppError when the item catalogue can be neither read nor downloaded.
   */
  async getItemData(language: Language): Promise<ItemDataView> {
    const { assets } = this.#dependencies;
    const [{ byId, byClassName }, tooltipsById] = await Promise.all([
      assets.getItemCatalogue(),
      // The cards are details: without them, the items still show.
      assets.getItemTooltips(language).catch((error: unknown) => {
        this.#dependencies.logger.log(
          'warn',
          'builds',
          'Could not read the item cards, showing the items without them',
          errorLogContext(toAppError(error)),
        );
        return new Map<number, ItemTooltip>();
      }),
    ]);
    return { itemsById: byId, itemsByClassName: byClassName, tooltipsById };
  }

  /**
   * Download the page.
   *
   * @returns The page.
   * @throws AppError when any request fails or is refused.
   */
  async #download(): Promise<BuildsPageData> {
    const { api, now } = this.#dependencies;
    const periodStartUnixS = buildsPeriodStart(now());
    // The community statistics first: one of them refused fails the refresh before any build is
    // looked up (see the module comment).
    const stats = valueOf(
      await api.fetchHeroBuildStats(PAIGE_HERO_ID, periodStartUnixS),
      'the build statistics',
    );
    const heroMatches = valueOf(
      await api.fetchHeroSample({
        heroId: PAIGE_HERO_ID,
        sinceUnixS: periodStartUnixS,
        minDurationS: 0,
        maxDurationS: ANY_MATCH_LENGTH_S,
        badge: null,
      }),
      'the matches of the hero',
    );
    const purchases = valueOf(
      await api.fetchPopularItems(PAIGE_HERO_ID, periodStartUnixS),
      'the item purchases',
    );
    const found: (HeroBuild & { readonly matches: number; readonly wins: number })[] = [];
    // The most played builds first; a build deadlock-api no longer holds is skipped.
    for (const row of stats.slice(0, MAX_BUILD_LOOKUPS)) {
      if (found.length === MAX_BUILDS) {
        break;
      }
      const build = await api.fetchHeroBuild(PAIGE_HERO_ID, row.buildId);
      if (build !== null) {
        found.push({ ...build, matches: row.matches, wins: row.wins });
      }
    }
    const popular = popularPickRates(purchases, heroMatches);
    // The details, at once: each one gives nothing when its request fails, and never rejects.
    const [authorNames, imbues] = await Promise.all([
      this.#authorNames(found),
      this.#detail('the imbued abilities', [], async () =>
        popularImbueShares(
          valueOf(
            await api.fetchItemImbues(PAIGE_HERO_ID, periodStartUnixS),
            'the imbued abilities',
          ),
          popular,
        ),
      ),
    ]);
    return {
      periodStartUnixS,
      heroMatches,
      popular,
      imbues,
      builds: found.map((build) => ({
        ...build,
        authorName:
          build.authorAccountId === null ? null : (authorNames.get(build.authorAccountId) ?? null),
      })),
    };
  }

  /**
   * Read a detail of the page: something it is kept without, rather than failed, when it cannot be
   * had (a warning is logged).
   *
   * @param what - What is read, for the log line.
   * @param fallback - What stands for the detail when it cannot be read.
   * @param read - Reads it.
   * @returns The detail, or `fallback`. It never rejects.
   */
  async #detail<T>(what: string, fallback: T, read: () => Promise<T>): Promise<T> {
    try {
      return await read();
    } catch (error: unknown) {
      this.#dependencies.logger.log(
        'warn',
        'builds',
        `Could not read ${what}, keeping the page without`,
        errorLogContext(toAppError(error)),
      );
      return fallback;
    }
  }

  /**
   * The persona names of the authors of the builds, in one request.
   *
   * @param builds - The builds of the page.
   * @returns The name of each author deadlock-api knows by name; none when no build names an author
   *   or when the request fails (see {@link BuildsPageService.#detail}).
   */
  async #authorNames(builds: readonly HeroBuild[]): Promise<ReadonlyMap<number, string>> {
    const authors = [...new Set(builds.flatMap((build) => build.authorAccountId ?? []))];
    if (authors.length === 0) {
      return new Map();
    }
    return this.#detail<ReadonlyMap<number, string>>(
      'the names of the authors of the builds',
      new Map(),
      () => this.#dependencies.api.fetchBuildAuthorNames(authors),
    );
  }
}
