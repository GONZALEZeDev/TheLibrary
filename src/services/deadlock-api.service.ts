/**
 * Requests to deadlock-api, with every rule of a polite client: User-Agent, timeout, size limit,
 * politeness budgets, and the pauses deadlock-api asks for.
 *
 * The service sends a request only when it fits its budget and no pause is running; it then
 * interprets the response (`core/deadlock-api/api-response.ts`) and validates the data
 * (`core/deadlock-api/*.schema.ts`), so callers only ever see validated domain objects or an
 * `AppError`.
 *
 * This class is the one entry point the rest of the app uses. The work is split by family of
 * requests, each with its own budget, over one shared transport:
 * - `deadlock-api-transport.ts`: the sending, the reading of the responses and the pause
 *   deadlock-api asks for (HTTP 429 or 503), shared by every family and kept in the database;
 * - `deadlock-api-assets.ts`: the static game data (catalogues, the hero page, the builds);
 * - `deadlock-api-community.ts`: the community data (cohorts, purchases, builds statistics, rank);
 * - `deadlock-api-player.ts`: the match history, the Steam profile and the match details.
 * The types of the results are declared with their family and exported here too, with the service
 * that returns them.
 *
 * Errors are not logged here: the caller decides (the synchronisation logs each failure once).
 * Only a debug line per request and the pauses are logged, never with an account id nor a body.
 *
 * @packageDocumentation
 */
import type { HeroAverage, ItemRates } from '../core/analysis/purchases/purchase-reference';
import type { ItemPurchasesAgainst } from '../core/counters/counter-stats';
import type { CatalogueItem, CatalogueRank } from '../core/deadlock-api/assets.schema';
import { userAgent, type ApiLanguage, type CohortQuery } from '../core/deadlock-api/endpoints';
import type { HeroBuild } from '../core/deadlock-api/hero-build.schema';
import type { HeroBuildStatsRow } from '../core/deadlock-api/hero-build-stats.schema';
import type { HeroDetail } from '../core/deadlock-api/hero-detail.schema';
import type { AbilityDetail, WeaponDetail } from '../core/deadlock-api/item-detail.schema';
import type {
  ItemImbues,
  ItemPurchases,
  ItemStatsRow,
} from '../core/deadlock-api/item-stats.schema';
import type { ItemTooltip } from '../core/deadlock-api/item-tooltip.schema';
import type { MapLayout } from '../core/deadlock-api/map.schema';
import type { MetricBenchmark } from '../core/deadlock-api/metric-benchmark.schema';
import type { CurvePoint } from '../core/deadlock-api/performance-curve.schema';
import type { AccountId } from '../core/domain/account';
import type { HeroAsset, HeroId } from '../core/domain/hero';
import type { MatchId } from '../core/domain/match';
import type { HttpClient } from '../ports/http-client.port';
import type { Logger } from '../ports/logger.port';
import { AssetRequests } from './deadlock-api-assets';
import { CommunityRequests, type AnalyticsFetch } from './deadlock-api-community';
import {
  PlayerRequests,
  type HistoryFetch,
  type HistoryFetchOptions,
  type MetadataFetch,
  type SteamProfileFetch,
  type SteamProfileFetchOptions,
} from './deadlock-api-player';
import { DeadlockApiTransport, sleepWithTimer } from './deadlock-api-transport';
import type { SyncStateRepository } from './sync-state.repository';

// The results and options of the service's methods, declared with their family of requests: the
// callers of the service import them from here, with the service.
export { MAX_ASSET_BUDGET_WAITS } from './deadlock-api-assets';
export type { AnalyticsFetch } from './deadlock-api-community';
export type {
  HistoryFetch,
  HistoryFetchOptions,
  MetadataFetch,
  SteamProfileFetch,
  SteamProfileFetchOptions,
} from './deadlock-api-player';

/** Options of {@link DeadlockApiService}. */
export interface DeadlockApiServiceOptions {
  /** Version of the app, sent in the User-Agent. */
  readonly appVersion: string;
  /** Current time (Unix ms); `Date.now` by default. */
  readonly now?: () => number;
  /**
   * Wait for a delay in milliseconds, when a request has to wait for the next slot of its budget. A
   * timer by default; tests give a fake one that moves their clock forward.
   */
  readonly sleep?: (ms: number) => Promise<void>;
}

/**
 * Sends the requests of the app to deadlock-api. Each method hands the request to its family (see
 * the header of this module), which says how it is budgeted and what it answers.
 */
export class DeadlockApiService {
  readonly #assets: AssetRequests;
  readonly #community: CommunityRequests;
  readonly #player: PlayerRequests;

  /**
   * @param http - Sends the requests.
   * @param syncState - Keeps the history budget and the pauses across restarts.
   * @param logger - Structured logger.
   * @param options - See {@link DeadlockApiServiceOptions}.
   */
  constructor(
    http: HttpClient,
    syncState: SyncStateRepository,
    logger: Logger,
    options: DeadlockApiServiceOptions,
  ) {
    const transport = new DeadlockApiTransport(http, syncState, logger, {
      userAgent: userAgent(options.appVersion),
      now: options.now ?? Date.now,
      sleep: options.sleep ?? sleepWithTimer,
    });
    this.#assets = new AssetRequests(transport, logger);
    this.#community = new CommunityRequests(transport);
    this.#player = new PlayerRequests(transport, syncState, logger);
  }

  // --- The player and their matches (see `PlayerRequests`) ------------------------------------

  /**
   * Download and validate the match history of a player: see `PlayerRequests.fetchMatchHistory`.
   *
   * @param accountId - The player.
   * @param options - See {@link HistoryFetchOptions}.
   * @returns The history, or why it was not downloaded.
   */
  fetchMatchHistory(accountId: AccountId, options: HistoryFetchOptions): Promise<HistoryFetch> {
    return this.#player.fetchMatchHistory(accountId, options);
  }

  /**
   * Download and validate the Steam profile of a player: see `PlayerRequests.fetchSteamProfile`.
   *
   * @param accountId - The player.
   * @param options - See {@link SteamProfileFetchOptions}.
   * @returns The profile, or why it was not downloaded.
   */
  fetchSteamProfile(
    accountId: AccountId,
    options: SteamProfileFetchOptions,
  ): Promise<SteamProfileFetch> {
    return this.#player.fetchSteamProfile(accountId, options);
  }

  /**
   * Download the detail of a match: see `PlayerRequests.fetchMatchMetadata`.
   *
   * @param matchId - The match.
   * @returns The payload with its text, or why there is none.
   */
  fetchMatchMetadata(matchId: MatchId): Promise<MetadataFetch> {
    return this.#player.fetchMatchMetadata(matchId);
  }

  // --- Static game data (see `AssetRequests`) ------------------------------------------------

  /**
   * Download and validate the hero catalogue: see `AssetRequests.fetchHeroes`.
   *
   * @returns The playable heroes.
   */
  fetchHeroes(): Promise<HeroAsset[]> {
    return this.#assets.fetchHeroes();
  }

  /**
   * Download and validate the item catalogue: see `AssetRequests.fetchItemCatalogue`.
   *
   * @param clientVersion - The game version; the latest one when `null` (the default).
   * @returns The readable entries.
   */
  fetchItemCatalogue(clientVersion: number | null = null): Promise<CatalogueItem[]> {
    return this.#assets.fetchItemCatalogue(clientVersion);
  }

  /**
   * Download and validate the cards of the shop items: see `AssetRequests.fetchItemTooltips`.
   *
   * @param language - The language of the texts.
   * @param clientVersion - The game version; the latest one when `null`.
   * @returns The card of each readable shop item.
   */
  fetchItemTooltips(language: ApiLanguage, clientVersion: number | null): Promise<ItemTooltip[]> {
    return this.#assets.fetchItemTooltips(language, clientVersion);
  }

  /**
   * Download the latest game version: see `AssetRequests.fetchLatestClientVersion`.
   *
   * @returns The latest version.
   */
  fetchLatestClientVersion(): Promise<number> {
    return this.#assets.fetchLatestClientVersion();
  }

  /**
   * Download and validate the rank catalogue: see `AssetRequests.fetchRankCatalogue`.
   *
   * @returns The readable tiers, sorted by tier.
   */
  fetchRankCatalogue(): Promise<CatalogueRank[]> {
    return this.#assets.fetchRankCatalogue();
  }

  /**
   * Download and validate the map: see `AssetRequests.fetchMapLayout`.
   *
   * @returns The map layout.
   */
  fetchMapLayout(): Promise<MapLayout> {
    return this.#assets.fetchMapLayout();
  }

  /**
   * Download and validate one hero entry: see `AssetRequests.fetchHeroDetail`.
   *
   * @param heroId - The hero.
   * @param language - The language of the texts.
   * @returns The hero.
   */
  fetchHeroDetail(heroId: HeroId, language: ApiLanguage): Promise<HeroDetail> {
    return this.#assets.fetchHeroDetail(heroId, language);
  }

  /**
   * Download and validate one ability entry: see `AssetRequests.fetchAbilityDetail`.
   *
   * @param className - The class name of the ability.
   * @param language - The language of the texts.
   * @returns The ability.
   */
  fetchAbilityDetail(className: string, language: ApiLanguage): Promise<AbilityDetail> {
    return this.#assets.fetchAbilityDetail(className, language);
  }

  /**
   * Download and validate one weapon entry: see `AssetRequests.fetchWeaponDetail`.
   *
   * @param className - The class name of the weapon.
   * @returns The weapon.
   */
  fetchWeaponDetail(className: string): Promise<WeaponDetail> {
    return this.#assets.fetchWeaponDetail(className);
  }

  /**
   * Download and validate the latest version of one build: see `AssetRequests.fetchHeroBuild`.
   *
   * @param heroId - The hero the build is for.
   * @param buildId - The build.
   * @returns The build, or `null` when deadlock-api holds none for that hero.
   */
  fetchHeroBuild(heroId: HeroId, buildId: number): Promise<HeroBuild | null> {
    return this.#assets.fetchHeroBuild(heroId, buildId);
  }

  /**
   * Download the persona names of the authors of some builds: see
   * `AssetRequests.fetchBuildAuthorNames`.
   *
   * @param accountIds - The authors, at least one.
   * @returns The persona name of each author deadlock-api knows by name.
   */
  fetchBuildAuthorNames(accountIds: readonly number[]): Promise<ReadonlyMap<number, string>> {
    return this.#assets.fetchBuildAuthorNames(accountIds);
  }

  // --- Community data (see `CommunityRequests`) ----------------------------------------------

  /**
   * Download and validate the benchmark of a cohort: see `CommunityRequests.fetchMetricBenchmark`.
   *
   * @param query - The community.
   * @returns The percentiles of each metric, or why they were not downloaded.
   */
  fetchMetricBenchmark(query: CohortQuery): Promise<AnalyticsFetch<MetricBenchmark>> {
    return this.#community.fetchMetricBenchmark(query);
  }

  /**
   * Download and validate the performance curve of a cohort: see
   * `CommunityRequests.fetchPerformanceCurve`.
   *
   * @param query - The community.
   * @returns The points of the curve, or why they were not downloaded.
   */
  fetchPerformanceCurve(query: CohortQuery): Promise<AnalyticsFetch<readonly CurvePoint[]>> {
    return this.#community.fetchPerformanceCurve(query);
  }

  /**
   * Download and validate the size of a cohort: see `CommunityRequests.fetchHeroSample`.
   *
   * @param query - The community.
   * @returns The number of matches of the hero, or why it was not downloaded.
   */
  fetchHeroSample(query: CohortQuery): Promise<AnalyticsFetch<number>> {
    return this.#community.fetchHeroSample(query);
  }

  /**
   * Download and validate the purchase rates of a cohort: see `CommunityRequests.fetchItemRates`.
   *
   * @param query - The community.
   * @param matches - How many matches the community holds.
   * @returns The rates, or why they were not downloaded.
   */
  fetchItemRates(query: CohortQuery, matches: number): Promise<AnalyticsFetch<ItemRates>> {
    return this.#community.fetchItemRates(query, matches);
  }

  /**
   * Download and validate the purchase rates among the players who bought an item: see
   * `CommunityRequests.fetchStyleRates`.
   *
   * @param query - The community.
   * @param itemId - The item those players bought.
   * @returns The rates, or why they were not downloaded.
   */
  fetchStyleRates(query: CohortQuery, itemId: number): Promise<AnalyticsFetch<ItemRates>> {
    return this.#community.fetchStyleRates(query, itemId);
  }

  /**
   * Download and validate the purchase rates against each enemy hero: see
   * `CommunityRequests.fetchCounterRates`.
   *
   * @param query - The community.
   * @param matchesAgainst - How many matches the community played against each hero, by hero id.
   * @param minRate - The lowest rate kept against a hero.
   * @returns The rates against each hero, or why they were not downloaded.
   */
  fetchCounterRates(
    query: CohortQuery,
    matchesAgainst: ReadonlyMap<number, number>,
    minRate: number,
  ): Promise<AnalyticsFetch<ReadonlyMap<number, ItemRates>>> {
    return this.#community.fetchCounterRates(query, matchesAgainst, minRate);
  }

  /**
   * Download and validate the averages of each hero in a cohort: see
   * `CommunityRequests.fetchHeroAverages`.
   *
   * @param query - The community.
   * @returns The averages of each hero, or why they were not downloaded.
   */
  fetchHeroAverages(query: CohortQuery): Promise<AnalyticsFetch<ReadonlyMap<number, HeroAverage>>> {
    return this.#community.fetchHeroAverages(query);
  }

  /**
   * Download and validate the item statistics of a cohort: see `CommunityRequests.fetchItemStats`.
   *
   * @param query - The community.
   * @returns The purchases by item and minute, or why they were not downloaded.
   */
  fetchItemStats(query: CohortQuery): Promise<AnalyticsFetch<readonly ItemStatsRow[]>> {
    return this.#community.fetchItemStats(query);
  }

  /**
   * Download and validate the build statistics of a hero: see
   * `CommunityRequests.fetchHeroBuildStats`.
   *
   * @param heroId - The hero.
   * @param sinceUnixS - Start of the period, in Unix seconds.
   * @returns The builds, the most played first, or why they were not downloaded.
   */
  fetchHeroBuildStats(
    heroId: HeroId,
    sinceUnixS: number,
  ): Promise<AnalyticsFetch<readonly HeroBuildStatsRow[]>> {
    return this.#community.fetchHeroBuildStats(heroId, sinceUnixS);
  }

  /**
   * Download and validate the purchases of each shop item by the players of a hero: see
   * `CommunityRequests.fetchPopularItems`.
   *
   * @param heroId - The hero.
   * @param sinceUnixS - Start of the period, in Unix seconds.
   * @returns The matches of each item, or why they were not downloaded.
   */
  fetchPopularItems(
    heroId: HeroId,
    sinceUnixS: number,
  ): Promise<AnalyticsFetch<readonly ItemPurchases[]>> {
    return this.#community.fetchPopularItems(heroId, sinceUnixS);
  }

  /**
   * Download and validate the abilities the items of a hero are imbued into: see
   * `CommunityRequests.fetchItemImbues`.
   *
   * @param heroId - The hero.
   * @param sinceUnixS - Start of the period, in Unix seconds.
   * @returns The matches of each item and ability, or why they were not downloaded.
   */
  fetchItemImbues(
    heroId: HeroId,
    sinceUnixS: number,
  ): Promise<AnalyticsFetch<readonly ItemImbues[]>> {
    return this.#community.fetchItemImbues(heroId, sinceUnixS);
  }

  /**
   * Download and validate the matches of a hero against each other hero: see
   * `CommunityRequests.fetchMatchesAgainst`.
   *
   * @param query - The community.
   * @returns The matches by enemy hero, or why they were not downloaded.
   */
  fetchMatchesAgainst(query: CohortQuery): Promise<AnalyticsFetch<ReadonlyMap<number, number>>> {
    return this.#community.fetchMatchesAgainst(query);
  }

  /**
   * Download and validate the matches each item was bought in: see
   * `CommunityRequests.fetchItemPurchases`.
   *
   * @param query - The community.
   * @returns The matches of each item, or why they were not downloaded.
   */
  fetchItemPurchases(query: CohortQuery): Promise<AnalyticsFetch<readonly ItemPurchases[]>> {
    return this.#community.fetchItemPurchases(query);
  }

  /**
   * Download and validate the matches each item was bought in by enemy hero: see
   * `CommunityRequests.fetchPurchasesAgainst`.
   *
   * @param query - The community.
   * @returns The matches of each item and enemy hero, or why they were not downloaded.
   */
  fetchPurchasesAgainst(
    query: CohortQuery,
  ): Promise<AnalyticsFetch<readonly ItemPurchasesAgainst[]>> {
    return this.#community.fetchPurchasesAgainst(query);
  }

  /**
   * Download and validate what the opponents of a hero bought: see
   * `CommunityRequests.fetchOpponentPurchases`.
   *
   * @param query - The community.
   * @returns The players who bought each item, or why they were not downloaded.
   */
  fetchOpponentPurchases(query: CohortQuery): Promise<AnalyticsFetch<readonly ItemPurchases[]>> {
    return this.#community.fetchOpponentPurchases(query);
  }

  /**
   * Download and validate the rank badge of a player: see `CommunityRequests.fetchPlayerRank`.
   *
   * @param accountId - The player.
   * @returns The badge, or why it was not downloaded.
   */
  fetchPlayerRank(accountId: AccountId): Promise<AnalyticsFetch<number>> {
    return this.#community.fetchPlayerRank(accountId);
  }
}
