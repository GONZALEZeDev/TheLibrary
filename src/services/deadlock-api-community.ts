/**
 * The requests for the community data of deadlock-api: the benchmark, the performance curve and the
 * size of a cohort, the purchase rates and hero averages of the purchase review, the item statistics,
 * the build statistics and popular items of the Builds tab, and the rank of a player.
 *
 * A refusal is a result, not an error ({@link AnalyticsFetch}): the pause comes first, then the
 * budget of the family of the request, {@link ANALYTICS_RATE_LIMIT} or {@link RANK_RATE_LIMIT} for a
 * rank (see `CommunityRequests.#fetchCommunityData`).
 *
 * @packageDocumentation
 */
import type { HeroAverage, ItemRates } from '../core/analysis/purchases/purchase-reference';
import { ANALYTICS_RATE_LIMIT, RANK_RATE_LIMIT } from '../core/deadlock-api/budgets';
import {
  boundsDuration,
  counterItemStatsRequest,
  heroAveragesRequest,
  heroBuildStatsRequest,
  heroMatchupsRequest,
  heroSampleRequest,
  itemImbuesRequest,
  itemRatesRequest,
  itemStatsRequest,
  metricBenchmarkRequest,
  opponentItemsRequest,
  performanceCurveRequest,
  playerRankRequest,
  popularItemsRequest,
  type ApiRequest,
  type CohortQuery,
} from '../core/deadlock-api/endpoints';
import {
  parseHeroBuildStats,
  type HeroBuildStatsRow,
} from '../core/deadlock-api/hero-build-stats.schema';
import { parseHeroSample } from '../core/deadlock-api/hero-sample.schema';
import {
  parseItemImbues,
  parseItemPurchases,
  parseItemStats,
  type ItemImbues,
  type ItemPurchases,
  type ItemStatsRow,
} from '../core/deadlock-api/item-stats.schema';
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
  parseCounterRates,
  parseHeroAverages,
  parseItemRates,
  parseStyleRates,
} from '../core/deadlock-api/purchase-stats.schema';
import type { AccountId } from '../core/domain/account';
import type { HeroId } from '../core/domain/hero';
import { AppError } from '../core/errors/app-error';
import { checkRateLimit } from '../core/rate-limit/sliding-window';
import type { ItemPurchasesAgainst } from '../core/counters/counter-stats';
import {
  parseMatchesAgainst,
  parsePurchasesAgainst,
} from '../core/deadlock-api/matchup-stats.schema';
import type { DeadlockApiTransport } from './deadlock-api-transport';

/**
 * Result of the requests for community data ({@link CommunityRequests.fetchMetricBenchmark},
 * {@link CommunityRequests.fetchPerformanceCurve}, {@link CommunityRequests.fetchHeroSample},
 * {@link CommunityRequests.fetchItemStats}, {@link CommunityRequests.fetchHeroBuildStats},
 * {@link CommunityRequests.fetchPopularItems}, {@link CommunityRequests.fetchItemImbues}
 * and {@link CommunityRequests.fetchPlayerRank}).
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

/**
 * The value of a community request, for a caller that has no use for a request that was not sent.
 *
 * @param answer - What the request gave.
 * @param message - What was not downloaded, for the error.
 * @returns The value.
 * @throws AppError of kind `rate_limited` when deadlock-api asked to pause or the budget is spent.
 */
export function fetchedValue<T>(answer: AnalyticsFetch<T>, message: string): T {
  if (answer.kind !== 'fetched') {
    throw new AppError('rate_limited', message, { context: { reason: answer.kind } });
  }
  return answer.value;
}

/** Why a request for community data is not sent: the budget of its window is spent. */
type CommunityBudgetRefusal = Extract<AnalyticsFetch<never>, { kind: 'budget_exhausted' }>;

/** The requests for community data, under the analytics and rank budgets. */
export class CommunityRequests {
  readonly #transport: DeadlockApiTransport;
  /**
   * Times of the recent analytics requests (benchmark, curve, hero statistics and item statistics
   * share one window): per minute, kept in memory.
   */
  #analyticsRequests: readonly number[] = [];
  /** Times of the recent player rank requests: per hour, kept in memory. */
  #rankRequests: readonly number[] = [];

  /**
   * @param transport - Sends the requests and keeps the pause.
   */
  constructor(transport: DeadlockApiTransport) {
    this.#transport = transport;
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
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @returns The points of the curve, sorted by time (none when the cohort holds no readable
   *   point), or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchPerformanceCurve(query: CohortQuery): Promise<AnalyticsFetch<readonly CurvePoint[]>> {
    return this.#fetchCommunityData(performanceCurveRequest(query), parsePerformanceCurve);
  }

  /**
   * Download and validate the size of a cohort: the number of matches the hero of the query was
   * played in, within the duration window and the badge range of the query.
   *
   * The statistics of every hero are downloaded (the endpoint has no hero filter) and the row of the
   * hero is kept. For a cohort of matches of some lengths, deadlock-api takes more than its 20
   * seconds to compute them (504, on 2026-12-28), so the matches the most bought item was in stand
   * for the size: it is answered in 2 seconds, and is a little low (that item is in 90 % of the
   * matches of Paige), which is on the safe side of the one use of that size, telling whether the
   * cohort is large enough to compare with.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @returns The number of matches of the hero (0 when the answer has none), or why it was not
   *   downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchHeroSample(query: CohortQuery): Promise<AnalyticsFetch<number>> {
    if (boundsDuration(query)) {
      return this.#fetchCommunityData(itemRatesRequest(query, null), (json) =>
        Math.max(0, ...parseItemPurchases(json).map(({ matches }) => matches)),
      );
    }
    return this.#fetchCommunityData(heroSampleRequest(query), (json) =>
      parseHeroSample(json, query.heroId),
    );
  }

  /**
   * Download and validate the purchase rates of the items of a cohort, one rate per item.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @param matches - How many matches the community holds (see `parseItemRates`).
   * @returns The rates, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchItemRates(query: CohortQuery, matches: number): Promise<AnalyticsFetch<ItemRates>> {
    return this.#fetchCommunityData(itemRatesRequest(query, null), (json) =>
      parseItemRates(json, matches),
    );
  }

  /**
   * Download and validate the purchase rates of the items in the matches where a given item was
   * bought: the purchase review's "players who built like you".
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @param itemId - The item those players bought.
   * @returns The rates, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchStyleRates(query: CohortQuery, itemId: number): Promise<AnalyticsFetch<ItemRates>> {
    return this.#fetchCommunityData(itemRatesRequest(query, itemId), (json) =>
      parseStyleRates(json, itemId),
    );
  }

  /**
   * Download and validate the purchase rates of the items of a cohort against each enemy hero.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @param matchesAgainst - How many matches the community played against each hero, by hero id (see
   *   {@link CommunityRequests.fetchMatchesAgainst}).
   * @param minRate - The lowest rate kept against a hero (see `parseCounterRates`).
   * @returns The rates against each hero, by hero id, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchCounterRates(
    query: CohortQuery,
    matchesAgainst: ReadonlyMap<number, number>,
    minRate: number,
  ): Promise<AnalyticsFetch<ReadonlyMap<number, ItemRates>>> {
    return this.#fetchCommunityData(counterItemStatsRequest(query), (json) =>
      parseCounterRates(json, matchesAgainst, minRate),
    );
  }

  /**
   * Download and validate what each hero does per match in a cohort (kills, deaths, assists, damage
   * dealt and taken), which the purchase review measures the enemies of a match against.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param query - The community: a period, a duration window and a badge range.
   * @returns The averages of each hero, by hero id, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchHeroAverages(query: CohortQuery): Promise<AnalyticsFetch<ReadonlyMap<number, HeroAverage>>> {
    return this.#fetchCommunityData(heroAveragesRequest(query), parseHeroAverages);
  }

  /**
   * Download and validate the item statistics of a cohort: how many times its players bought each
   * shop item in each minute of the match, which tells when a rank tier usually buys an item.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}. The window of match durations is
   * the caller's, as the query says (the review asks for every length of match).
   *
   * @param query - The community: a hero, a period, a duration window and a badge range.
   * @returns The purchases by item and minute, sorted by item then minute (none when the cohort
   *   holds no readable row), or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchItemStats(query: CohortQuery): Promise<AnalyticsFetch<readonly ItemStatsRow[]>> {
    return this.#fetchCommunityData(itemStatsRequest(query), parseItemStats);
  }

  /**
   * Download and validate the build statistics of a hero: how many matches each build was selected
   * in, and how many it won, since the start of the period.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param heroId - The hero.
   * @param sinceUnixS - Start of the period, in Unix seconds (a UTC midnight).
   * @returns The builds, the most played first, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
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
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param heroId - The hero.
   * @param sinceUnixS - Start of the period, in Unix seconds (a UTC midnight).
   * @returns The matches of each item, sorted by item, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchPopularItems(
    heroId: HeroId,
    sinceUnixS: number,
  ): Promise<AnalyticsFetch<readonly ItemPurchases[]>> {
    return this.#fetchCommunityData(popularItemsRequest(heroId, sinceUnixS), parseItemPurchases);
  }

  /**
   * Download and validate the abilities the players of a hero imbued their items into, since the
   * start of the period.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param heroId - The hero.
   * @param sinceUnixS - Start of the period, in Unix seconds (a UTC midnight).
   * @returns The matches of each item and ability, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchItemImbues(
    heroId: HeroId,
    sinceUnixS: number,
  ): Promise<AnalyticsFetch<readonly ItemImbues[]>> {
    return this.#fetchCommunityData(itemImbuesRequest(heroId, sinceUnixS), parseItemImbues);
  }

  /**
   * Download and validate how many matches the hero of a cohort played against each other hero.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param query - The community.
   * @returns The matches by enemy hero, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchMatchesAgainst(query: CohortQuery): Promise<AnalyticsFetch<ReadonlyMap<number, number>>> {
    return this.#fetchCommunityData(heroMatchupsRequest(query), (json) =>
      parseMatchesAgainst(json, query.heroId),
    );
  }

  /**
   * Download and validate the matches of a cohort each item was bought in.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param query - The community.
   * @returns The matches of each item, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchItemPurchases(query: CohortQuery): Promise<AnalyticsFetch<readonly ItemPurchases[]>> {
    return this.#fetchCommunityData(itemRatesRequest(query, null), parseItemPurchases);
  }

  /**
   * Download and validate the matches of a cohort each item was bought in, by enemy hero.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param query - The community.
   * @returns The matches of each item and enemy hero, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchPurchasesAgainst(
    query: CohortQuery,
  ): Promise<AnalyticsFetch<readonly ItemPurchasesAgainst[]>> {
    return this.#fetchCommunityData(counterItemStatsRequest(query), parsePurchasesAgainst);
  }

  /**
   * Download and validate what the opponents of the hero of a cohort bought.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}.
   *
   * @param query - The community.
   * @returns The players who bought each item, or why they were not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
   */
  fetchOpponentPurchases(query: CohortQuery): Promise<AnalyticsFetch<readonly ItemPurchases[]>> {
    return this.#fetchCommunityData(opponentItemsRequest(query), parseItemPurchases);
  }

  /**
   * Download and validate the rank badge of a player, if the budget and deadlock-api allow it.
   *
   * Same rules as {@link CommunityRequests.fetchMetricBenchmark}, with {@link RANK_RATE_LIMIT} in
   * place of the analytics budget. The request leaves no account id in the logs nor in an error: the
   * endpoint is named by its template, as for the match history.
   *
   * @param accountId - The player.
   * @returns The badge (0 when no rank is known), or why it was not downloaded.
   * @throws AppError, as {@link CommunityRequests.fetchMetricBenchmark}.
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
    const runningPause = await this.#transport.activePause(this.#transport.now());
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
    const outcome = await this.#transport.send(request);
    if (outcome.kind === 'pause') {
      return { kind: 'paused', until: outcome.until };
    }
    return { kind: 'fetched', value: parse(outcome.json) };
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
    const now = this.#transport.now();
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
    const now = this.#transport.now();
    const budget = checkRateLimit(this.#rankRequests, now, RANK_RATE_LIMIT);
    this.#rankRequests = budget.allowed ? [...budget.recent, now] : budget.recent;
    return budget.allowed
      ? null
      : { kind: 'budget_exhausted', nextAllowedAt: budget.nextAllowedAt };
  }
}
