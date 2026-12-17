/**
 * Requests to deadlock-api, with every rule of a polite client: User-Agent, timeout, size limit,
 * politeness budgets, and the pauses deadlock-api asks for.
 *
 * The service sends a request only when it fits its budget and no pause is running; it then
 * interprets the response (`core/deadlock-api/api-response.ts`) and validates the data
 * (`core/deadlock-api/*.schema.ts`), so callers only ever see validated domain objects or an
 * `AppError`.
 *
 * The pause deadlock-api asks for (HTTP 429 or 503) is shared by every kind of request and kept in
 * the database, so it survives a restart. Several requests can be in flight at once, so two
 * answers may ask for a pause at the same time: the saved pause always ends at the latest of the
 * ones asked for, and the writes are made one after the other (see `DeadlockApiService.#savePause`).
 *
 * Errors are not logged here: the caller decides (the synchronisation logs each failure once).
 * Only a debug line per request and the pauses are logged, never with an account id nor a body.
 *
 * @packageDocumentation
 */
import { interpretResponse, type ApiOutcome } from '../core/deadlock-api/api-response';
import type { HeroAverage, ItemRates } from '../core/analysis/purchases/purchase-reference';
import {
  parseCounterRates,
  parseHeroAverages,
  parseItemRates,
} from '../core/deadlock-api/purchase-stats.schema';
import {
  parseItemCatalogue,
  parseRankCatalogue,
  type CatalogueItem,
  type CatalogueSkips,
  type CatalogueRank,
} from '../core/deadlock-api/assets.schema';
import {
  ANALYTICS_RATE_LIMIT,
  ASSETS_RATE_LIMIT,
  AUTOMATIC_HISTORY_RATE_LIMIT,
  HISTORY_RATE_LIMIT,
  METADATA_MAX_CONCURRENCY,
  METADATA_RATE_LIMIT,
  PROFILE_RATE_LIMIT,
  PROFILE_REFRESH_RATE_LIMIT,
  RANK_RATE_LIMIT,
} from '../core/deadlock-api/budgets';
import {
  clientVersionsRequest,
  heroBuildRequest,
  heroBuildStatsRequest,
  heroDetailRequest,
  heroesRequest,
  heroSampleRequest,
  itemDetailRequest,
  itemsRequest,
  itemStatsRequest,
  itemRatesRequest,
  counterItemStatsRequest,
  heroAveragesRequest,
  mapRequest,
  matchHistoryRequest,
  matchMetadataRequest,
  MAX_RESPONSE_BYTES,
  metricBenchmarkRequest,
  performanceCurveRequest,
  playerRankRequest,
  popularItemsRequest,
  ranksRequest,
  redactAccountIds,
  REQUEST_TIMEOUT_MS,
  steamProfileRequest,
  buildAuthorsRequest,
  userAgent,
  type ApiLanguage,
  type ApiRequest,
  type CohortQuery,
} from '../core/deadlock-api/endpoints';
import { parseLatestClientVersion } from '../core/deadlock-api/client-versions.schema';
import { parseHeroBuild, type HeroBuild } from '../core/deadlock-api/hero-build.schema';
import {
  parseHeroBuildStats,
  type HeroBuildStatsRow,
} from '../core/deadlock-api/hero-build-stats.schema';
import { parseHeroSample } from '../core/deadlock-api/hero-sample.schema';
import { parseHeroDetail, type HeroDetail } from '../core/deadlock-api/hero-detail.schema';
import { parseHeroAssets } from '../core/deadlock-api/heroes.schema';
import {
  parseAbilityDetail,
  parseWeaponDetail,
  type AbilityDetail,
  type WeaponDetail,
} from '../core/deadlock-api/item-detail.schema';
import {
  parseItemPurchases,
  parseItemStats,
  type ItemPurchases,
  type ItemStatsRow,
} from '../core/deadlock-api/item-stats.schema';
import { parseItemTooltips, type ItemTooltip } from '../core/deadlock-api/item-tooltip.schema';
import { parseMapLayout, type MapLayout } from '../core/deadlock-api/map.schema';
import { parseMatchHistory } from '../core/deadlock-api/match-history.schema';
import {
  parseMetricBenchmark,
  type MetricBenchmark,
} from '../core/deadlock-api/metric-benchmark.schema';
import {
  parsePerformanceCurve,
  type CurvePoint,
} from '../core/deadlock-api/performance-curve.schema';
import { parsePlayerRank } from '../core/deadlock-api/player-rank.schema';
import {
  parsePersonaNames,
  parseSteamProfiles,
  type SteamProfile,
} from '../core/deadlock-api/steam-profile.schema';
import type { AccountId } from '../core/domain/account';
import type { HeroAsset, HeroId } from '../core/domain/hero';
import type { MatchId, MatchSummary } from '../core/domain/match';
import { AppError, errorLogContext, toAppError } from '../core/errors/app-error';
import { checkRateLimit } from '../core/rate-limit/sliding-window';
import type { HttpClient, HttpResponse } from '../ports/http-client.port';
import type { Logger } from '../ports/logger.port';
import type { SyncStateRepository } from './sync-state.repository';

/**
 * How many times an asset request waits for the asset budget before it is refused: the hero page
 * needs up to ten entries, two a second, and the match page reads up to four catalogues at once (the
 * heroes, the items, the ranks and the map, behind its loading gate).
 */
export const MAX_ASSET_BUDGET_WAITS = 10;

/** Options of {@link DeadlockApiService}. */
export interface DeadlockApiServiceOptions {
  /** Version of the app, sent in the User-Agent. */
  readonly appVersion: string;
  /** Current time (Unix ms); `Date.now` by default. */
  readonly now?: () => number;
  /**
   * Wait for a delay in milliseconds, when a match detail request has to wait for the next slot of
   * its budget. A timer by default; tests give a fake one that moves their clock forward.
   */
  readonly sleep?: (ms: number) => Promise<void>;
}

/** Options of {@link DeadlockApiService.fetchMatchHistory}. */
export interface HistoryFetchOptions {
  /**
   * The request is not made by the user (startup, schedule): it may only use the automatic part of
   * the budget.
   */
  readonly automatic: boolean;
}

/** Result of {@link DeadlockApiService.fetchMatchHistory}. */
export type HistoryFetch =
  /** The history was downloaded; `fromSteam` tells whether deadlock-api refreshed it from Steam. */
  | {
      readonly kind: 'fetched';
      readonly matches: readonly MatchSummary[];
      readonly fromSteam: boolean;
    }
  /** Not requested: the politeness budget allows the next request at `nextAllowedAt` (Unix ms). */
  | { readonly kind: 'budget_exhausted'; readonly nextAllowedAt: number }
  /** Not requested, or refused: deadlock-api asked to pause until `until` (Unix ms). */
  | { readonly kind: 'paused'; readonly until: number };

/** Result of {@link DeadlockApiService.fetchMatchMetadata}. */
export type MetadataFetch =
  /**
   * The detail was downloaded. `json` is the parsed payload, not validated yet; `body` is the text
   * it was parsed from, kept so that a payload that fails validation can be quarantined as it came.
   */
  | { readonly kind: 'fetched'; readonly json: unknown; readonly body: string }
  /** A success that cannot be used: `issue` says why (`not_json`), `body` is the text received. */
  | { readonly kind: 'invalid'; readonly body: string; readonly issue: string }
  /** deadlock-api does not hold this match (HTTP 404). */
  | { readonly kind: 'not_found' }
  /** Not requested, or refused: deadlock-api asked to pause until `until` (Unix ms). */
  | { readonly kind: 'paused'; readonly until: number };

/** Options of {@link DeadlockApiService.fetchSteamProfile}. */
export interface SteamProfileFetchOptions {
  /**
   * Ask deadlock-api to read the profile from Steam again instead of answering from its cache. That
   * path is strictly limited (see `PROFILE_REFRESH_RATE_LIMIT`), so it is only worth asking for when
   * the cache knows nothing of the player.
   */
  readonly refresh: boolean;
}

/** Result of {@link DeadlockApiService.fetchSteamProfile}. */
export type SteamProfileFetch =
  /**
   * deadlock-api answered. `profile` is `null` when it knows nothing of the player (it answers an
   * empty list for an unknown player, never a 404): "fetched, no profile".
   */
  | { readonly kind: 'fetched'; readonly profile: SteamProfile | null }
  /** Not requested, or refused: deadlock-api asked to pause until `until` (Unix ms). */
  | { readonly kind: 'paused'; readonly until: number }
  /** Not requested: the politeness budget allows the next request at `nextAllowedAt` (Unix ms). */
  | { readonly kind: 'budget_exhausted'; readonly nextAllowedAt: number };

/**
 * Result of the requests for community data ({@link DeadlockApiService.fetchMetricBenchmark},
 * {@link DeadlockApiService.fetchPerformanceCurve}, {@link DeadlockApiService.fetchHeroSample},
 * {@link DeadlockApiService.fetchItemStats}, {@link DeadlockApiService.fetchHeroBuildStats},
 * {@link DeadlockApiService.fetchPopularItems} and {@link DeadlockApiService.fetchPlayerRank}).
 *
 * @template T - What the request fetches, once validated.
 */
export type AnalyticsFetch<T> =
  /** deadlock-api answered: `value` is the validated data. */
  | { readonly kind: 'fetched'; readonly value: T }
  /** Not requested, or refused: deadlock-api asked to pause until `until` (Unix ms). */
  | { readonly kind: 'paused'; readonly until: number }
  /** Not requested: the politeness budget allows the next request at `nextAllowedAt` (Unix ms). */
  | { readonly kind: 'budget_exhausted'; readonly nextAllowedAt: number };

/** Why a request for community data is not sent: the budget of its window is spent. */
type CommunityBudgetRefusal = Extract<AnalyticsFetch<never>, { kind: 'budget_exhausted' }>;

/** A response, and what it means. */
interface Exchange {
  readonly response: HttpResponse;
  /** The outcome of the response; the end of a pause is the one that was saved. */
  readonly outcome: ApiOutcome;
}

/**
 * Wait with a timer.
 *
 * @param ms - The delay, in milliseconds.
 * @returns A promise settled after the delay: the default of {@link DeadlockApiServiceOptions.sleep}.
 */
function sleepWithTimer(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * A counting semaphore: at most `capacity` holders at a time, the other callers wait their turn in
 * the order they arrived.
 */
class Semaphore {
  readonly #capacity: number;
  /** Number of slots held, including the ones handed over to a waiting caller. */
  #held = 0;
  readonly #waiting: (() => void)[] = [];

  /**
   * @param capacity - Number of slots.
   */
  constructor(capacity: number) {
    this.#capacity = capacity;
  }

  /**
   * Take a slot. The caller must {@link Semaphore.release} it, whatever happens next.
   *
   * @returns A promise settled once the caller holds a slot.
   */
  acquire(): Promise<void> {
    // A free slot is taken before this method returns: two callers cannot take the last one.
    if (this.#held < this.#capacity) {
      this.#held += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.#waiting.push(resolve);
    });
  }

  /** Give back a slot: the caller waiting the longest, if any, takes it over. */
  release(): void {
    const next = this.#waiting.shift();
    if (next === undefined) {
      this.#held -= 1;
    } else {
      // The slot goes straight to the waiting caller, so `#held` stays the same and a caller that
      // arrives right now cannot jump the queue.
      next();
    }
  }
}

/** Sends the requests of the app to deadlock-api. */
export class DeadlockApiService {
  readonly #http: HttpClient;
  readonly #syncState: SyncStateRepository;
  readonly #logger: Logger;
  readonly #userAgent: string;
  readonly #now: () => number;
  readonly #sleep: (ms: number) => Promise<void>;
  /** Times of the recent asset requests: their budget is per second, memory is enough. */
  #assetRequests: readonly number[] = [];
  /** Times of the recent match detail requests: per second too, so kept in memory as well. */
  #metadataRequests: readonly number[] = [];
  /** Times of the recent Steam profile requests, refreshes included: per minute, kept in memory. */
  #profileRequests: readonly number[] = [];
  /**
   * Times of the recent Steam profile requests sent with `refresh=true`. They are also in
   * `#profileRequests`: a refresh is a profile request too.
   */
  #profileRefreshes: readonly number[] = [];
  /**
   * Times of the recent analytics requests (benchmark, curve, hero statistics and item statistics
   * share one window): per minute, kept in memory.
   */
  #analyticsRequests: readonly number[] = [];
  /** Times of the recent player rank requests: per hour, kept in memory. */
  #rankRequests: readonly number[] = [];
  /** The slots of the match detail requests in flight. */
  readonly #metadataSlots = new Semaphore(METADATA_MAX_CONCURRENCY);
  /** Settles when the last check of the history budget is done (see `#oneAtATime`). */
  #lastHistoryCheck: Promise<unknown> = Promise.resolve();
  /** Settles when the last write of a pause is done (see `#savePause`); never rejects. */
  #lastPauseWrite: Promise<void> = Promise.resolve();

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
    this.#http = http;
    this.#syncState = syncState;
    this.#logger = logger;
    this.#userAgent = userAgent(options.appVersion);
    this.#now = options.now ?? Date.now;
    this.#sleep = options.sleep ?? sleepWithTimer;
  }

  /**
   * Download and validate the match history of a player, if the budget and deadlock-api allow it.
   *
   * @param accountId - The player.
   * @param options - See {@link HistoryFetchOptions}.
   * @returns The history, or why it was not downloaded.
   * @throws AppError of kind `timeout`, `network`, `forbidden`, `not_found`,
   *   `service_unavailable`, `invalid_payload`, `unexpected` or `storage`.
   */
  async fetchMatchHistory(
    accountId: AccountId,
    options: HistoryFetchOptions,
  ): Promise<HistoryFetch> {
    const refusal = await this.#oneAtATime(() => this.#admitHistoryRequest(options.automatic));
    if (refusal !== null) {
      return refusal;
    }
    const request = matchHistoryRequest(accountId);
    const outcome = await this.#send(request);
    if (outcome.kind === 'pause') {
      return { kind: 'paused', until: outcome.until };
    }
    const history = parseMatchHistory(outcome.json, accountId);
    if (history.invalidRows > 0) {
      this.#logger.log('warn', 'api', 'Ignored invalid rows of the match history', {
        endpoint: request.endpoint,
        invalidRows: history.invalidRows,
        firstIssue: history.firstIssue,
      });
    }
    return { kind: 'fetched', matches: history.matches, fromSteam: outcome.fromSteam };
  }

  /**
   * Download and validate the hero catalogue.
   *
   * The request follows the rules of every asset request (see `#fetchAsset`).
   *
   * @returns The playable heroes, with their English names, small portraits and loadouts.
   * @throws AppError of kind `rate_limited` when deadlock-api asked to pause or the budget is
   *   still exhausted after the waits, or any kind of {@link DeadlockApiService.fetchMatchHistory}.
   */
  fetchHeroes(): Promise<HeroAsset[]> {
    return this.#fetchAsset(heroesRequest(), parseHeroAssets);
  }

  /**
   * Download and validate the item catalogue: the abilities, weapons and shop items of the game,
   * reduced to what the app shows (see `parseItemCatalogue`).
   *
   * Same rules as {@link DeadlockApiService.fetchHeroes}, and the same budget: the heroes, the
   * items and the ranks together may send {@link ASSETS_RATE_LIMIT} requests. The response is
   * large (about 6.5 MB, 0.5 MB on the wire), so the caller keeps the reduced catalogue instead
   * of asking again.
   *
   * @param clientVersion - The game version to download the catalogue of; the latest one deadlock-api
   *   knows when `null` (the default).
   * @returns The readable entries.
   * @throws AppError of kind `rate_limited` when deadlock-api asked to pause or the budget is
   *   still exhausted after the waits, `invalid_payload` when the answer holds no readable entry (an empty catalogue is
   *   no catalogue: the caller treats it as a failed download), or any kind of
   *   {@link DeadlockApiService.fetchMatchHistory}.
   */
  fetchItemCatalogue(clientVersion: number | null = null): Promise<CatalogueItem[]> {
    return this.#fetchAsset(itemsRequest({ clientVersion }), (json) =>
      parseItemCatalogue(json, (skips) => {
        this.#logSkippedEntries('item', skips);
      }),
    );
  }

  /**
   * Download and validate the cards of the shop items (their sections, descriptions and values), in
   * a language: what the Builds tab shows on hover of an item.
   *
   * It is the item catalogue again (see {@link DeadlockApiService.fetchItemCatalogue}), in the
   * language of the UI, reduced to the cards (see `parseItemTooltips`); same rules and budget.
   *
   * @param language - The language of the texts.
   * @param clientVersion - The game version to download the cards of; the latest one when `null`.
   * @returns The card of each readable shop item.
   * @throws AppError as {@link DeadlockApiService.fetchItemCatalogue}, except that a catalogue
   *   without any shop item gives no card rather than an error.
   */
  fetchItemTooltips(language: ApiLanguage, clientVersion: number | null): Promise<ItemTooltip[]> {
    return this.#fetchAsset(itemsRequest({ language, clientVersion }), parseItemTooltips);
  }

  /**
   * Download the latest game version deadlock-api holds the game data of: a catalogue downloaded
   * for another version is out of date. The answer is small (about 4.5 KB); same rules and budget
   * as the other asset requests.
   *
   * @returns The latest version.
   * @throws AppError as {@link DeadlockApiService.fetchItemCatalogue}, `invalid_payload` included
   *   when the answer holds no version.
   */
  fetchLatestClientVersion(): Promise<number> {
    return this.#fetchAsset(clientVersionsRequest(), parseLatestClientVersion);
  }

  /**
   * Download and validate the rank catalogue: the names and badges of the twelve tiers.
   *
   * Same rules as {@link DeadlockApiService.fetchItemCatalogue}.
   *
   * @returns The readable tiers, sorted by tier.
   * @throws AppError, as {@link DeadlockApiService.fetchItemCatalogue}.
   */
  fetchRankCatalogue(): Promise<CatalogueRank[]> {
    return this.#fetchAsset(ranksRequest(), (json) =>
      parseRankCatalogue(json, (skips) => {
        this.#logSkippedEntries('rank', skips);
      }),
    );
  }

  /**
   * Download and validate the map: the minimap picture, the world radius, the objective positions
   * and the zip lines, for the match replay.
   *
   * Same rules as {@link DeadlockApiService.fetchItemCatalogue}: one request under the asset budget.
   *
   * @returns The map layout, its zip lines projected onto the picture.
   * @throws AppError, as {@link DeadlockApiService.fetchItemCatalogue}; `invalid_payload` too when
   *   the answer is not a readable map or the picture is not on the asset bucket.
   */
  fetchMapLayout(): Promise<MapLayout> {
    return this.#fetchAsset(mapRequest(), parseMapLayout);
  }

  /**
   * Download and validate one hero entry, for the hero page.
   *
   * The hero page downloads several entries in a row (the hero, its weapon, its four abilities, in
   * one or two languages), more than the asset budget lets through in a second: like every asset
   * request, these wait for the budget instead of being refused (see `#fetchAsset`).
   *
   * @param heroId - The hero.
   * @param language - The language of the texts.
   * @returns The hero.
   * @throws AppError of kind `rate_limited` when deadlock-api asked to pause, `invalid_payload` when
   *   the answer is not a hero with its loadout, or any kind of a failed request.
   */
  fetchHeroDetail(heroId: HeroId, language: ApiLanguage): Promise<HeroDetail> {
    return this.#fetchAsset(heroDetailRequest(heroId, language), parseHeroDetail);
  }

  /**
   * Download and validate one ability entry, with its full tooltip, for the hero page.
   *
   * Same rules as {@link DeadlockApiService.fetchHeroDetail}.
   *
   * @param className - The class name of the ability.
   * @param language - The language of the texts.
   * @returns The ability.
   * @throws AppError, as {@link DeadlockApiService.fetchHeroDetail}.
   */
  fetchAbilityDetail(className: string, language: ApiLanguage): Promise<AbilityDetail> {
    return this.#fetchAsset(itemDetailRequest(className, language), parseAbilityDetail);
  }

  /**
   * Download and validate one weapon entry, in English, for the stat panels of the hero page.
   *
   * Same rules as {@link DeadlockApiService.fetchHeroDetail}.
   *
   * @param className - The class name of the weapon.
   * @returns The weapon.
   * @throws AppError, as {@link DeadlockApiService.fetchHeroDetail}.
   */
  fetchWeaponDetail(className: string): Promise<WeaponDetail> {
    return this.#fetchAsset(itemDetailRequest(className, 'english'), parseWeaponDetail);
  }

  /**
   * Send a request for static game data and validate the answer: what every asset request shares.
   *
   * Unlike the community requests, a refusal is an error and not a result: the callers are caches,
   * which treat any failure as a download that did not happen and keep what they hold. The pause
   * comes first: while deadlock-api asked to wait, nothing is sent and nothing is counted, and the
   * app does not wait minutes for a page. Then {@link ASSETS_RATE_LIMIT} applies, one window for
   * every asset request: a spent budget is waited for, up to {@link MAX_ASSET_BUDGET_WAITS} times,
   * instead of refused (see `#admitAssetRequest`). A catalogue that holds nothing yet has nothing to
   * keep, and the pages ask for several at once (the match page reads its four behind its gate).
   *
   * @param request - The request.
   * @param parse - Validates the JSON of the answer.
   * @returns The validated data.
   * @throws AppError of kind `rate_limited` when deadlock-api asked to pause (also when it asks for
   *   it in this very answer) or the budget is still spent after the waits, any kind of a failed
   *   request, or the one `parse` throws for an answer it refuses.
   */
  async #fetchAsset<T>(request: ApiRequest, parse: (json: unknown) => T): Promise<T> {
    await this.#admitAssetRequest(MAX_ASSET_BUDGET_WAITS);
    const outcome = await this.#send(request);
    if (outcome.kind === 'pause') {
      throw outcome.error;
    }
    return parse(outcome.json);
  }

  /**
   * Tell the entries of a catalogue that could not be read, at the `info` level: some are skipped
   * on purpose (kinds of items the app does not show), and the catalogue is used all the same, but
   * a game patch that changes how many shows here. The line holds the counts and the first issue as
   * a field path and a code, never a value.
   *
   * @param catalogue - Which catalogue.
   * @param skips - The skipped entries.
   */
  #logSkippedEntries(catalogue: 'item' | 'rank', skips: CatalogueSkips): void {
    this.#logger.log('info', 'api', 'Skipped unreadable catalogue entries', {
      catalogue,
      entries: skips.entries,
      skipped: skips.skipped,
      firstIssue: skips.firstIssue,
    });
  }

  /**
   * Take a place in the asset budget, waiting for one when allowed to.
   *
   * The budget is looked at and the request recorded in the same turn, with no wait in between:
   * two requests that compete for the last place of the window cannot both take it, and the one
   * that loses waits (or is refused) instead of being sent. A pause asked by deadlock-api is looked
   * at again after each wait.
   *
   * @param budgetWaits - How many times a spent budget is waited for before the request is refused.
   * @throws AppError of kind `rate_limited` when deadlock-api asked to pause, or when the budget is
   *   still spent after the waits.
   */
  async #admitAssetRequest(budgetWaits: number): Promise<void> {
    for (let wait = 0; ; wait += 1) {
      const pausedUntil = await this.#activePause(this.#now());
      if (pausedUntil !== null) {
        throw new AppError('rate_limited', 'deadlock-api asked to pause', {
          context: { pausedUntil },
        });
      }
      const now = this.#now();
      const budget = checkRateLimit(this.#assetRequests, now, ASSETS_RATE_LIMIT);
      // Kept even when refused, like the times of the history requests (see #admitHistoryRequest).
      this.#assetRequests = budget.allowed ? [...budget.recent, now] : budget.recent;
      if (budget.allowed) {
        return;
      }
      if (wait === budgetWaits) {
        throw new AppError('rate_limited', 'The budget of asset requests is exhausted', {
          context: { nextAllowedAt: budget.nextAllowedAt },
        });
      }
      await this.#sleep(Math.max(budget.nextAllowedAt - now, 0));
    }
  }

  /**
   * Download and validate the Steam profile (persona name and avatar hash) of a player, if the
   * budgets and deadlock-api allow it.
   *
   * The pause comes first: while deadlock-api asked to wait, nothing is sent and nothing is counted.
   * Then {@link PROFILE_RATE_LIMIT} always applies, and {@link PROFILE_REFRESH_RATE_LIMIT} too when
   * `refresh` is set (see `#admitProfileRequest`).
   *
   * The request leaves no account id in the logs nor in an error: the endpoint is named by its
   * template, as for the match history.
   *
   * @param accountId - The player.
   * @param options - See {@link SteamProfileFetchOptions}.
   * @returns The profile (`null` for a player deadlock-api does not know), or why it was not
   *   downloaded.
   * @throws AppError of kind `timeout`, `network`, `forbidden`, `not_found`,
   *   `service_unavailable`, `invalid_payload`, `unexpected` or `storage`.
   */
  async fetchSteamProfile(
    accountId: AccountId,
    options: SteamProfileFetchOptions,
  ): Promise<SteamProfileFetch> {
    const runningPause = await this.#activePause(this.#now());
    if (runningPause !== null) {
      return { kind: 'paused', until: runningPause };
    }
    // Nothing is awaited between the pause check above, the budget check below and the sending, so
    // the request goes out under the pause just checked and under the budget just counted.
    const refusal = this.#admitProfileRequest(options.refresh);
    if (refusal !== null) {
      return refusal;
    }
    const outcome = await this.#send(steamProfileRequest(accountId, options.refresh));
    if (outcome.kind === 'pause') {
      return { kind: 'paused', until: outcome.until };
    }
    return { kind: 'fetched', profile: parseSteamProfiles(outcome.json, accountId) };
  }

  /**
   * Download and validate the community benchmark of a cohort: the percentiles of the metrics the
   * analysis compares a match with.
   *
   * The request follows the rules of every community request (see `#fetchCommunityData`): the pause
   * comes first, then the shared {@link ANALYTICS_RATE_LIMIT}.
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @returns The percentiles of each metric the answer holds, or why they were not downloaded.
   * @throws AppError of kind `timeout`, `network`, `forbidden`, `not_found`,
   *   `service_unavailable`, `invalid_payload`, `unexpected` or `storage`.
   */
  fetchMetricBenchmark(query: CohortQuery): Promise<AnalyticsFetch<MetricBenchmark>> {
    return this.#fetchCommunityData(metricBenchmarkRequest(query), parseMetricBenchmark);
  }

  /**
   * Download and validate the performance curve of a cohort: how the counters of the players grow
   * over the match, the reference of the metrics that are read at a moment of the match.
   *
   * Same rules as {@link DeadlockApiService.fetchMetricBenchmark}.
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @returns The points of the curve, sorted by time (none when the cohort holds no readable
   *   point), or why they were not downloaded.
   * @throws AppError, as {@link DeadlockApiService.fetchMetricBenchmark}.
   */
  fetchPerformanceCurve(query: CohortQuery): Promise<AnalyticsFetch<readonly CurvePoint[]>> {
    return this.#fetchCommunityData(performanceCurveRequest(query), parsePerformanceCurve);
  }

  /**
   * Download and validate the size of a cohort: the number of matches the hero of the query was
   * played in, within the duration window and the badge range of the query.
   *
   * The statistics of every hero are downloaded (the endpoint has no hero filter) and the row of the
   * hero is kept. Same rules as {@link DeadlockApiService.fetchMetricBenchmark}.
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @returns The number of matches of the hero (0 when the answer has no row for it), or why it was
   *   not downloaded.
   * @throws AppError, as {@link DeadlockApiService.fetchMetricBenchmark}.
   */
  fetchHeroSample(query: CohortQuery): Promise<AnalyticsFetch<number>> {
    return this.#fetchCommunityData(heroSampleRequest(query), (json) =>
      parseHeroSample(json, query.heroId),
    );
  }

  /**
   * Download and validate the purchase rates of the items of a cohort, one rate per item, in every
   * match or only in the matches where the given item was bought (the purchase review's "players who
   * built like you").
   *
   * Same rules as {@link DeadlockApiService.fetchMetricBenchmark}.
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @param includeItemId - Only the matches in which this item was bought, or `null` for all.
   * @returns The rates, or why they were not downloaded.
   * @throws AppError, as {@link DeadlockApiService.fetchMetricBenchmark}.
   */
  fetchItemRates(
    query: CohortQuery,
    includeItemId: number | null,
  ): Promise<AnalyticsFetch<ItemRates>> {
    return this.#fetchCommunityData(itemRatesRequest(query, includeItemId), parseItemRates);
  }

  /**
   * Download and validate the purchase rates of the items of a cohort against each enemy hero.
   *
   * Same rules as {@link DeadlockApiService.fetchMetricBenchmark}.
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @param minRate - The lowest rate kept against a hero (see `parseCounterRates`).
   * @returns The rates against each hero, by hero id, or why they were not downloaded.
   * @throws AppError, as {@link DeadlockApiService.fetchMetricBenchmark}.
   */
  fetchCounterRates(
    query: CohortQuery,
    minRate: number,
  ): Promise<AnalyticsFetch<ReadonlyMap<number, ItemRates>>> {
    return this.#fetchCommunityData(counterItemStatsRequest(query), (json) =>
      parseCounterRates(json, minRate),
    );
  }

  /**
   * Download and validate what each hero does per match in a cohort (kills, deaths, assists, damage
   * dealt and taken), which the purchase review measures the enemies of a match against.
   *
   * Same rules as {@link DeadlockApiService.fetchMetricBenchmark}.
   *
   * @param query - The community: a period, a duration window and a badge range.
   * @returns The averages of each hero, by hero id, or why they were not downloaded.
   * @throws AppError, as {@link DeadlockApiService.fetchMetricBenchmark}.
   */
  fetchHeroAverages(query: CohortQuery): Promise<AnalyticsFetch<ReadonlyMap<number, HeroAverage>>> {
    return this.#fetchCommunityData(heroAveragesRequest(query), parseHeroAverages);
  }

  /**
   * Download and validate the item statistics of a cohort: how many times its players bought each
   * shop item in each minute of the match, which tells when a rank tier usually buys an item.
   *
   * Same rules as {@link DeadlockApiService.fetchMetricBenchmark}. The window of match durations is
   * the caller's, as the query says (the review asks for every length of match).
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @returns The purchases by item and minute, sorted by item then minute (none when the cohort
   *   holds no readable row), or why they were not downloaded.
   * @throws AppError, as {@link DeadlockApiService.fetchMetricBenchmark}.
   */
  fetchItemStats(query: CohortQuery): Promise<AnalyticsFetch<readonly ItemStatsRow[]>> {
    return this.#fetchCommunityData(itemStatsRequest(query), parseItemStats);
  }

  /**
   * Download and validate the build statistics of a hero: how many matches each build was selected
   * in, and how many it won, since the start of the period.
   *
   * Same rules as {@link DeadlockApiService.fetchMetricBenchmark}.
   *
   * @param heroId - The hero.
   * @param sinceUnixS - Start of the period, in Unix seconds (a UTC midnight).
   * @returns The builds, the most played first, or why they were not downloaded.
   * @throws AppError, as {@link DeadlockApiService.fetchMetricBenchmark}.
   */
  fetchHeroBuildStats(
    heroId: HeroId,
    sinceUnixS: number,
  ): Promise<AnalyticsFetch<readonly HeroBuildStatsRow[]>> {
    return this.#fetchCommunityData(heroBuildStatsRequest(heroId, sinceUnixS), parseHeroBuildStats);
  }

  /**
   * Download and validate the matches each shop item was bought in by the players of a hero, since
   * the start of the period: what tells which items are popular.
   *
   * Same rules as {@link DeadlockApiService.fetchMetricBenchmark}.
   *
   * @param heroId - The hero.
   * @param sinceUnixS - Start of the period, in Unix seconds (a UTC midnight).
   * @returns The matches of each item, sorted by item, or why they were not downloaded.
   * @throws AppError, as {@link DeadlockApiService.fetchMetricBenchmark}.
   */
  fetchPopularItems(
    heroId: HeroId,
    sinceUnixS: number,
  ): Promise<AnalyticsFetch<readonly ItemPurchases[]>> {
    return this.#fetchCommunityData(popularItemsRequest(heroId, sinceUnixS), parseItemPurchases);
  }

  /**
   * Download and validate the latest version of one build of a hero.
   *
   * The request follows the rules of every asset request (see `#fetchAsset`): it waits for the
   * asset budget instead of being refused, as the Builds page reads several builds in a row.
   *
   * @param heroId - The hero the build is for.
   * @param buildId - The build.
   * @returns The build, or `null` when deadlock-api holds none for that hero (deleted or hidden).
   * @throws AppError, as `#fetchAsset`.
   */
  fetchHeroBuild(heroId: HeroId, buildId: number): Promise<HeroBuild | null> {
    return this.#fetchAsset(heroBuildRequest(heroId, buildId), (json) =>
      parseHeroBuild(json, heroId),
    );
  }

  /**
   * Download the persona names of the authors of some builds, in one request.
   *
   * The request follows the rules of every asset request (see `#fetchAsset`), like the builds it
   * names: it reads what deadlock-api keeps and never asks Steam again.
   *
   * @param accountIds - The authors, at least one.
   * @returns The persona name of each author deadlock-api knows by name.
   * @throws AppError, as `#fetchAsset`.
   */
  fetchBuildAuthorNames(accountIds: readonly number[]): Promise<ReadonlyMap<number, string>> {
    return this.#fetchAsset(buildAuthorsRequest(accountIds), parsePersonaNames);
  }

  /**
   * Download and validate the rank badge of a player, if the budget and deadlock-api allow it.
   *
   * Same rules as {@link DeadlockApiService.fetchMetricBenchmark}, with {@link RANK_RATE_LIMIT} in
   * place of the analytics budget. The request leaves no account id in the logs nor in an error: the
   * endpoint is named by its template, as for the match history.
   *
   * @param accountId - The player.
   * @returns The badge (0 when no rank is known), or why it was not downloaded.
   * @throws AppError, as {@link DeadlockApiService.fetchMetricBenchmark}.
   */
  fetchPlayerRank(accountId: AccountId): Promise<AnalyticsFetch<number>> {
    return this.#fetchCommunityData(playerRankRequest(accountId), parsePlayerRank);
  }

  /**
   * Send a request for community data and validate the answer: what the requests above share.
   *
   * The pause comes first: while deadlock-api asked to wait, nothing is sent and nothing is counted.
   * Then the budget of the family of the request applies (`#admitAnalyticsRequest`, or
   * `#admitRankRequest` for a rank).
   *
   * @param request - The request.
   * @param parse - Validates the JSON of the answer.
   * @returns The validated data, or why it was not downloaded.
   * @throws AppError for a failed request or an answer `parse` refuses, without any account id in its
   *   message or cause.
   */
  async #fetchCommunityData<T>(
    request: ApiRequest,
    parse: (json: unknown) => T,
  ): Promise<AnalyticsFetch<T>> {
    const runningPause = await this.#activePause(this.#now());
    if (runningPause !== null) {
      return { kind: 'paused', until: runningPause };
    }
    // Nothing is awaited between the pause check above, the budget check below and the sending, so
    // the request goes out under the pause just checked and under the budget just counted.
    const refusal =
      request.family === 'rank' ? this.#admitRankRequest() : this.#admitAnalyticsRequest();
    if (refusal !== null) {
      return refusal;
    }
    const outcome = await this.#send(request);
    if (outcome.kind === 'pause') {
      return { kind: 'paused', until: outcome.until };
    }
    return { kind: 'fetched', value: parse(outcome.json) };
  }

  /**
   * Download the detail of a match, if deadlock-api allows it.
   *
   * The call waits when the budget asks for it, instead of being refused: it queues for one of the
   * {@link METADATA_MAX_CONCURRENCY} requests allowed at the same time, then waits for a free
   * request slot of {@link METADATA_RATE_LIMIT}. A pause asked for by deadlock-api, on this request
   * or on any other, ends the wait with `paused`.
   *
   * The payload is returned as it came, not validated: the caller archives it and parses it.
   *
   * @param matchId - The match.
   * @returns The payload with its text, or why there is none.
   * @throws AppError of kind `timeout`, `network`, `forbidden`, `service_unavailable`,
   *   `invalid_payload` (a body over 10 MB), `unexpected` or `storage`.
   */
  async fetchMatchMetadata(matchId: MatchId): Promise<MetadataFetch> {
    // A call that would only learn about the pause after waiting for a slot answers at once.
    const runningPause = await this.#activePause(this.#now());
    if (runningPause !== null) {
      return { kind: 'paused', until: runningPause };
    }
    const request = matchMetadataRequest(matchId);
    // The place in flight comes first: the time counted in the rate window is then the time of the
    // sending, not the time the call joined the queue, so the window is never ahead of reality.
    await this.#metadataSlots.acquire();
    // From the moment the slot is taken, whatever happens next gives it back: a slot kept by a call
    // that failed would stop every later call for good.
    try {
      const pausedUntil = await this.#claimMetadataRequest(request);
      if (pausedUntil !== null) {
        return { kind: 'paused', until: pausedUntil };
      }
      const { response, outcome } = await this.#exchange(request);
      return toMetadataFetch(response, outcome);
    } finally {
      this.#metadataSlots.release();
    }
  }

  /**
   * Wait for the right to send one match detail request, and count it.
   *
   * The budget is a sliding window (see `checkRateLimit`): at most {@link METADATA_RATE_LIMIT}
   * requests in any period of its length. When it is full, the call sleeps until the oldest
   * request of the window leaves it, then starts again from the pause check: the window may have
   * been filled again by another call, and a pause may have been saved while this one slept.
   *
   * @param request - The request to send, for the log.
   * @returns The end of the pause that stops the request, or `null` when the request was counted
   *   and may be sent now.
   */
  async #claimMetadataRequest(request: ApiRequest): Promise<number | null> {
    // Every round starts by the pause check, the first one and the ones after a sleep alike.
    for (;;) {
      const pausedUntil = await this.#activePause(this.#now());
      if (pausedUntil !== null) {
        return pausedUntil;
      }
      // Nothing is awaited between reading the window and writing the count back, so two calls
      // cannot both take its last request. The caller sends the request as soon as it returns,
      // without waiting for anything slow in between: the pause just checked is the one the
      // request is sent under.
      const now = this.#now();
      const budget = checkRateLimit(this.#metadataRequests, now, METADATA_RATE_LIMIT);
      // Kept even when refused, to leave out the times that left the window.
      this.#metadataRequests = budget.allowed ? [...budget.recent, now] : budget.recent;
      if (budget.allowed) {
        return null;
      }
      const waitMs = budget.nextAllowedAt - now;
      this.#logger.log('debug', 'api', 'Waiting for the next request slot', {
        endpoint: request.endpoint,
        waitMs,
      });
      await this.#sleep(waitMs);
    }
  }

  /**
   * Check the pause and the budget of the history requests, and count the request when it may be
   * sent. Counted before sending: a request that fails still reached deadlock-api.
   *
   * @param automatic - Whether an automatic synchronisation asks (see {@link HistoryFetchOptions}).
   * @returns Why the request may not be sent, or `null` when it was counted.
   */
  async #admitHistoryRequest(
    automatic: boolean,
  ): Promise<Exclude<HistoryFetch, { kind: 'fetched' }> | null> {
    const now = this.#now();
    const pausedUntil = await this.#activePause(now);
    if (pausedUntil !== null) {
      return { kind: 'paused', until: pausedUntil };
    }
    const budget = checkRateLimit(
      await this.#syncState.getHistoryRequests(),
      now,
      automatic ? AUTOMATIC_HISTORY_RATE_LIMIT : HISTORY_RATE_LIMIT,
    );
    // Saved even when refused: a time dated after `now` (the system clock moved backwards) is
    // saved as `now`, so it leaves the window within the hour instead of when the clock catches up.
    await this.#syncState.setHistoryRequests(
      budget.allowed ? [...budget.recent, now] : budget.recent,
    );
    return budget.allowed
      ? null
      : { kind: 'budget_exhausted', nextAllowedAt: budget.nextAllowedAt };
  }

  /**
   * Check the budgets of a Steam profile request, and count the request when it may be sent.
   *
   * {@link PROFILE_RATE_LIMIT} always applies; {@link PROFILE_REFRESH_RATE_LIMIT} applies too for a
   * refresh. Both are checked before either is written, so a request is counted in every window it
   * belongs to or in none: an admitted refresh is counted in both, a refused request in neither (a
   * refresh that only the refresh budget refuses must not use up one of the 10 requests of the
   * minute). The check and the count are synchronous, so two overlapping calls cannot both take the
   * last request of a window.
   *
   * @param refresh - Whether the request asks deadlock-api to read the profile from Steam again.
   * @returns Why the request may not be sent, or `null` when it was counted. When both budgets
   *   refuse, the request is allowed again once the later of the two allows it.
   */
  #admitProfileRequest(
    refresh: boolean,
  ): Extract<SteamProfileFetch, { kind: 'budget_exhausted' }> | null {
    const now = this.#now();
    const requests = checkRateLimit(this.#profileRequests, now, PROFILE_RATE_LIMIT);
    const refreshes = refresh
      ? checkRateLimit(this.#profileRefreshes, now, PROFILE_REFRESH_RATE_LIMIT)
      : null;
    const allowed = requests.allowed && (refreshes === null || refreshes.allowed);
    // The times that left the windows are dropped even when the request is refused; the request
    // itself is only added to the windows when it is admitted.
    this.#profileRequests = allowed ? [...requests.recent, now] : requests.recent;
    if (refreshes !== null) {
      this.#profileRefreshes = allowed ? [...refreshes.recent, now] : refreshes.recent;
    }
    if (allowed) {
      return null;
    }
    // A window that allows the request answers `now`, so the later date is the one of the window(s)
    // that refuse.
    return {
      kind: 'budget_exhausted',
      nextAllowedAt: Math.max(requests.nextAllowedAt, refreshes?.nextAllowedAt ?? now),
    };
  }

  /**
   * Check the budget of the analytics requests, and count the request when it may be sent. The
   * benchmark, the curve, the hero statistics and the item statistics share this one window. The
   * check and the count are synchronous, so two overlapping calls cannot both take the last request
   * of the window.
   *
   * @returns Why the request may not be sent, or `null` when it was counted.
   */
  #admitAnalyticsRequest(): CommunityBudgetRefusal | null {
    const now = this.#now();
    const budget = checkRateLimit(this.#analyticsRequests, now, ANALYTICS_RATE_LIMIT);
    // The times that left the window are dropped even when the request is refused; the request
    // itself is only added when it is admitted (a refused request is not one that was sent).
    this.#analyticsRequests = budget.allowed ? [...budget.recent, now] : budget.recent;
    return budget.allowed
      ? null
      : { kind: 'budget_exhausted', nextAllowedAt: budget.nextAllowedAt };
  }

  /**
   * Check the budget of the player rank requests, and count the request when it may be sent, as
   * `#admitAnalyticsRequest` does for its own window.
   *
   * @returns Why the request may not be sent, or `null` when it was counted.
   */
  #admitRankRequest(): CommunityBudgetRefusal | null {
    const now = this.#now();
    const budget = checkRateLimit(this.#rankRequests, now, RANK_RATE_LIMIT);
    this.#rankRequests = budget.allowed ? [...budget.recent, now] : budget.recent;
    return budget.allowed
      ? null
      : { kind: 'budget_exhausted', nextAllowedAt: budget.nextAllowedAt };
  }

  /**
   * Run the checks of the history budget one at a time: two overlapping calls would otherwise read
   * the same request times, both pass, and send one request more than the budget allows.
   *
   * @param check - The check, run once the previous one is done.
   * @returns The result of `check`.
   */
  #oneAtATime<T>(check: () => Promise<T>): Promise<T> {
    const result = this.#lastHistoryCheck.then(check);
    this.#lastHistoryCheck = result.catch(() => undefined);
    return result;
  }

  /**
   * The end of the pause deadlock-api asked for, if it is still running.
   *
   * @param now - Current time (Unix ms).
   * @returns The end of the pause (Unix ms), or `null` when no pause is running.
   */
  async #activePause(now: number): Promise<number | null> {
    // A pause that is being saved counts: a call that starts right after an answer asked for a
    // pause must see it, not the database as it was before the write.
    await this.#lastPauseWrite;
    const pausedUntil = await this.#syncState.getPausedUntil();
    return pausedUntil !== null && pausedUntil > now ? pausedUntil : null;
  }

  /**
   * Save the pause an answer asked for, keeping the latest end.
   *
   * Requests overlap, so two answers can ask for a pause at the same time. The saved end is then
   * the later of the end already saved and the new one, and the reads and writes of the database
   * are made one after the other: two answers that read the saved end together would otherwise
   * each write their own, and the last write would win even if it ends sooner.
   *
   * @param until - The end of the pause the answer asked for (Unix ms).
   * @returns The end of the pause now saved (Unix ms): `until`, or a later end saved before.
   * @throws AppError of kind `storage` when the database fails.
   */
  #savePause(until: number): Promise<number> {
    const saved = this.#lastPauseWrite.then(async () => {
      const current = await this.#syncState.getPausedUntil();
      // A saved pause that is over ends before any new one, so it never wins.
      const latest = current === null ? until : Math.max(current, until);
      if (latest !== current) {
        await this.#syncState.setPausedUntil(latest);
      }
      return latest;
    });
    // The next write waits for this one to end, however it ends: a failed write must not stop the
    // later ones (and `then(…, …)` leaves no rejection unhandled on this side of the chain).
    this.#lastPauseWrite = saved.then(
      () => undefined,
      () => undefined,
    );
    return saved;
  }

  /**
   * Send a request and interpret its response. A pause asked for by deadlock-api is saved before
   * it is returned.
   *
   * @param request - The request.
   * @returns Usable data, or a pause.
   * @throws AppError for a failed request, without any account id in its message or cause.
   */
  async #send(request: ApiRequest): Promise<Exclude<ApiOutcome, { kind: 'failure' }>> {
    const { outcome } = await this.#exchange(request);
    if (outcome.kind === 'failure') {
      throw outcome.error;
    }
    return outcome;
  }

  /**
   * Send a request and interpret its response, whatever it means: a failure of the API is an
   * outcome here, so that the caller can tell some of them from the others (a match that does not
   * exist is not an error of the app). A pause asked for by deadlock-api is saved before it is
   * returned, and the outcome carries the end that was saved.
   *
   * @param request - The request.
   * @returns The response, with what it means. Its body is never logged.
   * @throws AppError when the transport fails, without any account id in its message or cause.
   */
  async #exchange(request: ApiRequest): Promise<Exchange> {
    const startedAt = this.#now();
    let response;
    try {
      response = await this.#http.get({
        url: request.url,
        headers: { 'User-Agent': this.#userAgent, Accept: 'application/json' },
        timeoutMs: REQUEST_TIMEOUT_MS,
        maxBodyBytes: MAX_RESPONSE_BYTES,
      });
    } catch (error) {
      throw withoutAccountIds(toAppError(error), request);
    }
    this.#logger.log('debug', 'api', 'Request answered', {
      endpoint: request.endpoint,
      status: response.status,
      durationMs: this.#now() - startedAt,
    });
    const outcome = interpretResponse(request, response, this.#now());
    if (outcome.kind !== 'pause') {
      return { response, outcome };
    }
    // Another answer may have asked for a longer pause: the one saved is the one that is running.
    const until = await this.#savePause(outcome.until);
    this.#logger.log('warn', 'api', 'deadlock-api asked to pause the requests', {
      ...outcome.error.context,
      pausedUntil: new Date(until).toISOString(),
    });
    return { response, outcome: { ...outcome, until } };
  }
}

/**
 * What a match detail response means for {@link DeadlockApiService.fetchMatchMetadata}.
 *
 * `interpretResponse` reports a 404 as `not_found` and a success whose body is not JSON as
 * `invalid_payload` (no other response gets these kinds): the detail queue handles both without an
 * error, the first as an absent match, the second as a payload to quarantine.
 *
 * @param response - The response.
 * @param outcome - What `interpretResponse` made of it.
 * @returns The result of the download.
 * @throws AppError for any other failure of the API.
 */
function toMetadataFetch(response: HttpResponse, outcome: ApiOutcome): MetadataFetch {
  switch (outcome.kind) {
    case 'success':
      return { kind: 'fetched', json: outcome.json, body: response.body };
    case 'pause':
      return { kind: 'paused', until: outcome.until };
    case 'failure':
      if (outcome.error.kind === 'not_found') {
        return { kind: 'not_found' };
      }
      if (outcome.error.kind === 'invalid_payload') {
        return { kind: 'invalid', body: response.body, issue: 'not_json' };
      }
      throw outcome.error;
  }
}

/**
 * Copy an error of the transport, removing the account ids its message or cause may quote (the
 * network layer reports the URL it failed on), and naming the endpoint by its template.
 *
 * @param error - The error of the HTTP client.
 * @param request - The request that failed.
 * @returns An error safe to log.
 */
function withoutAccountIds(error: AppError, request: ApiRequest): AppError {
  // `errorLogContext` describes the cause as text, whatever it is (an Error, a plugin's string…).
  const { cause } = errorLogContext(error);
  const causeText = typeof cause === 'string' ? redactAccountIds(cause) : undefined;
  return new AppError(error.kind, redactAccountIds(error.message), {
    context: { ...error.context, endpoint: request.endpoint },
    ...(causeText === undefined ? {} : { cause: causeText }),
  });
}
