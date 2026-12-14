/**
 * The references of the purchase review: what the Paige players of a rank tier buy, in every match
 * and against each enemy hero, what each hero usually does at that tier, and what the players who
 * built around a given item buy. Downloaded over the last 30 days for every match length, and kept
 * for a day.
 *
 * Two kinds of entries, both in the database (`api_cache`, as JSON) under the `analytics.` prefix,
 * so the purge of the community data covers them:
 * - the **reference** of a rank (`analytics.purchases.<rank>`): the hero statistics of the cohort,
 *   which give both its size (the matches of Paige) and the averages of every hero, with the same
 *   choice of cohort as the analysis (a tier with fewer than {@link MIN_COHORT_MATCHES} matches
 *   falls back to every rank); then two requests — the purchase rates of every item, and the rates
 *   against each enemy hero (only the items bought in one match in five against a hero are kept,
 *   the counters need no rarer one). Three requests in all, four after a fallback;
 * - the **style** of a signature item on a rank (`analytics.purchase-style.<rank>.<item>`): the
 *   purchase rates among the players who bought that item, cut from the same cohort as the
 *   reference, so it can only be downloaded once the reference is.
 *
 * Like the other community data, the references only make the review richer: no method throws, a
 * download that fails leaves the entry as it was and answers `unavailable`, a run per key at a time
 * (a call that comes while another runs for the same key shares its answer), and nothing is stored
 * once the account that asked for it is no longer the linked one. The lines written here hold kinds,
 * counts and codes, never an account id or a value of the data.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import {
  ANY_LENGTH_WINDOW,
  cohortRankKey,
  type Cohort,
  type CohortRank,
} from '../core/analysis/cohort';
import type {
  HeroAverage,
  ItemRate,
  ItemRates,
  PurchaseReference,
} from '../core/analysis/purchases/purchase-reference';
import { MIN_COHORT_MATCHES } from '../core/analysis/insights/thresholds';
import { COUNTER_MIN_RATE } from '../core/analysis/purchases/purchase-rules';
import type { AccountId } from '../core/domain/account';
import { toAppError } from '../core/errors/app-error';
import { describeFirstIssue } from '../core/errors/first-issue';
import type { AccountSource } from '../ports/account-source.port';
import type { Logger } from '../ports/logger.port';
import type { ApiCacheRepository } from './api-cache.repository';
import {
  ANALYTICS_KEY_PREFIX,
  COHORT_MAX_AGE_MS,
  cohortQuery,
  cohortRankSchema,
  COMMUNITY_LOG_SCOPE,
  communityPeriodStartS,
  isStale,
  unavailableContext,
  type CohortRefresh,
} from './benchmark.service';
import type { AnalyticsFetch, DeadlockApiService } from './deadlock-api.service';

/** The start of the cache keys of the reference of a rank. */
const REFERENCE_KEY_PREFIX = `${ANALYTICS_KEY_PREFIX}purchases.`;

/** The start of the cache keys of the style of a signature on a rank. */
const STYLE_KEY_PREFIX = `${ANALYTICS_KEY_PREFIX}purchase-style.`;

/** The message of a download that could not be made. */
const UNAVAILABLE = 'Purchase references unavailable';

/** What {@link PurchaseBenchmarkService.read} found for a rank. */
export type PurchaseReferenceRead =
  /** The reference, of the rank `rank` (the asked one, or every rank after a fallback). */
  | {
      readonly kind: 'ready';
      readonly reference: PurchaseReference;
      readonly rank: CohortRank;
      readonly fetchedAt: number;
      readonly stale: boolean;
    }
  /** Nothing is cached for the rank, or what is cached cannot be read. */
  | { readonly kind: 'missing' }
  /** The cache says that not even every rank holds enough matches to compare with. */
  | { readonly kind: 'no_cohort' };

/** What {@link PurchaseBenchmarkService.readStyle} found. */
export type StyleRatesRead =
  { readonly kind: 'ready'; readonly rates: ItemRates } | { readonly kind: 'missing' };

/** What the service needs. */
export interface PurchaseBenchmarkServiceDependencies {
  /** Downloads the references, within the budgets of deadlock-api. */
  readonly api: DeadlockApiService;
  /** Where the references are kept. */
  readonly cache: ApiCacheRepository;
  /** The linked account: data downloaded for an account that is no longer linked is not stored. */
  readonly accountSource: AccountSource;
  /** Structured logger. */
  readonly logger: Logger;
  /** Current time (Unix ms); `Date.now` by default. */
  readonly now?: () => number;
}

/** A stored item rate: the item, its rate, its average buy second and its matches. */
const rateSchema = z.tuple([
  z.int().positive(),
  z.number().min(0).max(1),
  z.number().nonnegative(),
  z.int().nonnegative(),
]);

/** Stored item rates: the matches, then the rates. */
const ratesSchema = z.tuple([z.int().nonnegative(), z.array(rateSchema)]);

/** A stored hero average: the hero, his matches, kills, deaths, assists, damage dealt and taken. */
const averageSchema = z.tuple([
  z.int().positive(),
  z.int().positive(),
  z.number().nonnegative(),
  z.number().nonnegative(),
  z.number().nonnegative(),
  z.number().nonnegative(),
  z.number().nonnegative(),
]);

/** The stored reference of a rank: `used` is `null` when no cohort held enough matches. */
const storedReferenceSchema = z.object({
  used: cohortRankSchema.nullable(),
  baseline: ratesSchema,
  againstHero: z.array(z.tuple([z.int().positive(), ratesSchema])),
  heroAverages: z.array(averageSchema),
});

/** The stored style of a signature: the rank of the reference it was cut from, and the rates. */
const storedStyleSchema = z.object({ rates: ratesSchema });

/** The reference as downloaded: `null` for a rank without a cohort. */
type DownloadedReference = {
  readonly used: CohortRank;
  readonly reference: PurchaseReference;
} | null;

/**
 * Turn rates into their stored form.
 *
 * @param rates - The rates.
 * @returns The JSON-ready tuple.
 */
function encodeRates(rates: ItemRates): z.infer<typeof ratesSchema> {
  return [
    rates.matches,
    [...rates.items.values()].map(
      (rate) => [rate.itemId, rate.rate, rate.avgBuyS, rate.matches] as const,
    ),
  ] as z.infer<typeof ratesSchema>;
}

/**
 * Turn stored rates back into rates.
 *
 * @param stored - The stored tuple.
 * @returns The rates.
 */
function decodeRates(stored: z.infer<typeof ratesSchema>): ItemRates {
  const [matches, rows] = stored;
  return {
    matches,
    items: new Map(
      rows.map(([itemId, rate, avgBuyS, itemMatches]): [number, ItemRate] => [
        itemId,
        { itemId, rate, avgBuyS, matches: itemMatches },
      ]),
    ),
  };
}

/**
 * The cache key of the reference of a rank.
 *
 * @param rank - The rank asked for.
 * @returns The key.
 */
function referenceKey(rank: CohortRank): string {
  return `${REFERENCE_KEY_PREFIX}${cohortRankKey(rank)}`;
}

/**
 * The cache key of the style of a signature on a rank.
 *
 * @param rank - The rank asked for (the reference's, not the one it fell back to).
 * @param itemId - The signature item.
 * @returns The key.
 */
function styleKey(rank: CohortRank, itemId: number): string {
  return `${STYLE_KEY_PREFIX}${cohortRankKey(rank)}.${String(itemId)}`;
}

/** Downloads, caches and reads the references of the purchase review. */
export class PurchaseBenchmarkService {
  readonly #api: DeadlockApiService;
  readonly #cache: ApiCacheRepository;
  readonly #accountSource: AccountSource;
  readonly #logger: Logger;
  readonly #now: () => number;
  /** The refreshes running, by cache key: a second call for the same key shares the first's answer. */
  readonly #refreshing = new Map<string, Promise<CohortRefresh>>();
  /** The keys whose unreadable entry was already told, so that it is told once. */
  readonly #reportedKeys = new Set<string>();

  /**
   * @param dependencies - See {@link PurchaseBenchmarkServiceDependencies}.
   */
  constructor(dependencies: PurchaseBenchmarkServiceDependencies) {
    this.#api = dependencies.api;
    this.#cache = dependencies.cache;
    this.#accountSource = dependencies.accountSource;
    this.#logger = dependencies.logger;
    this.#now = dependencies.now ?? Date.now;
  }

  /**
   * Read the reference of a rank from the cache, however old.
   *
   * @param rank - The rank asked for.
   * @returns What the cache holds.
   */
  async read(rank: CohortRank): Promise<PurchaseReferenceRead> {
    const entry = await this.#readReference(rank);
    if (entry === null) {
      return { kind: 'missing' };
    }
    if (entry.data === null) {
      return { kind: 'no_cohort' };
    }
    return {
      kind: 'ready',
      reference: entry.data.reference,
      rank: entry.data.used,
      fetchedAt: entry.fetchedAt,
      stale: isStale(entry.fetchedAt, this.#now()),
    };
  }

  /**
   * Read the style of a signature on a rank from the cache, however old.
   *
   * @param rank - The rank asked for.
   * @param itemId - The signature item.
   * @returns The rates of the players who bought it, or `missing`.
   */
  async readStyle(rank: CohortRank, itemId: number): Promise<StyleRatesRead> {
    const entry = await this.#readEntry(styleKey(rank, itemId), storedStyleSchema);
    return entry === null
      ? { kind: 'missing' }
      : { kind: 'ready', rates: decodeRates(entry.value.rates) };
  }

  /**
   * Download the reference of a rank when the cache has none less than a day old.
   *
   * @param accountId - The account that asks: nothing is stored once it is no longer linked.
   * @param rank - The rank asked for.
   * @returns `fresh`, `updated` or `unavailable`; never throws.
   */
  refresh(accountId: AccountId, rank: CohortRank): Promise<CohortRefresh> {
    return this.#once(referenceKey(rank), () => this.#refreshReference(accountId, rank));
  }

  /**
   * Download the style of a signature on a rank when the cache has none less than a day old. It is
   * cut from the cohort the reference of the rank used, so the reference must be cached first.
   *
   * @param accountId - The account that asks.
   * @param rank - The rank asked for.
   * @param itemId - The signature item.
   * @returns `fresh`, `updated` or `unavailable` (also without a cached reference); never throws.
   */
  refreshStyle(accountId: AccountId, rank: CohortRank, itemId: number): Promise<CohortRefresh> {
    return this.#once(styleKey(rank, itemId), () => this.#refreshStyle(accountId, rank, itemId));
  }

  /**
   * Run a refresh once per key at a time, and turn any error into `unavailable`.
   *
   * @param key - The cache key the refresh writes.
   * @param run - The refresh.
   * @returns Its answer, shared with the calls that come while it runs.
   */
  #once(key: string, run: () => Promise<CohortRefresh>): Promise<CohortRefresh> {
    const running = this.#refreshing.get(key);
    if (running !== undefined) {
      return running;
    }
    const started = run()
      .catch((error: unknown) => {
        this.#logger.log(
          'warn',
          COMMUNITY_LOG_SCOPE,
          UNAVAILABLE,
          unavailableContext(toAppError(error)),
        );
        return 'unavailable' as const;
      })
      .finally(() => {
        this.#refreshing.delete(key);
      });
    this.#refreshing.set(key, started);
    return started;
  }

  async #refreshReference(accountId: AccountId, rank: CohortRank): Promise<CohortRefresh> {
    const now = this.#now();
    const cached = await this.#readReference(rank);
    if (cached !== null && !isStale(cached.fetchedAt, now)) {
      return 'fresh';
    }
    const download = await this.#downloadReference(rank, communityPeriodStartS(now));
    if (download.kind !== 'fetched') {
      // Paused or out of budget: expected, tried again at the next opening.
      this.#logger.log('debug', COMMUNITY_LOG_SCOPE, UNAVAILABLE, { kind: download.kind });
      return 'unavailable';
    }
    const data = download.value;
    const payload = {
      used: data?.used ?? null,
      baseline: data === null ? [0, []] : encodeRates(data.reference.baseline),
      againstHero:
        data === null
          ? []
          : [...data.reference.againstHero].map(([heroId, rates]) => [heroId, encodeRates(rates)]),
      heroAverages:
        data === null
          ? []
          : [...data.reference.heroAverages.values()].map((average) => [
              average.heroId,
              average.matches,
              average.kills,
              average.deaths,
              average.assists,
              average.playerDamage,
              average.damageTaken,
            ]),
    };
    return this.#store(accountId, referenceKey(rank), payload, now, {
      items: data?.reference.baseline.items.size ?? 0,
      heroes: data?.reference.againstHero.size ?? 0,
      cohort: data !== null,
    });
  }

  async #refreshStyle(
    accountId: AccountId,
    rank: CohortRank,
    itemId: number,
  ): Promise<CohortRefresh> {
    const now = this.#now();
    const key = styleKey(rank, itemId);
    const cached = await this.#readEntry(key, storedStyleSchema);
    if (cached !== null && !isStale(cached.fetchedAt, now)) {
      return 'fresh';
    }
    const reference = await this.#readReference(rank);
    // No reference, or no cohort at all: there is nothing to cut the style from.
    if (reference?.data == null) {
      return 'unavailable';
    }
    const cohort: Cohort = { rank: reference.data.used, window: ANY_LENGTH_WINDOW };
    const download = await this.#api.fetchItemRates(
      cohortQuery(cohort, communityPeriodStartS(now)),
      itemId,
    );
    if (download.kind !== 'fetched') {
      this.#logger.log('debug', COMMUNITY_LOG_SCOPE, UNAVAILABLE, { kind: download.kind });
      return 'unavailable';
    }
    return this.#store(accountId, key, { rates: encodeRates(download.value) }, now, {
      items: download.value.items.size,
      matches: download.value.matches,
    });
  }

  /**
   * Store a downloaded entry, unless the account changed meanwhile.
   *
   * @param accountId - The account that asked.
   * @param key - The cache key.
   * @param payload - The JSON-ready entry.
   * @param now - When the download started (Unix ms): the time of the entry.
   * @param counts - What the download brought, for the log line.
   * @returns `updated`, or `unavailable` when the account changed.
   */
  async #store(
    accountId: AccountId,
    key: string,
    payload: unknown,
    now: number,
    counts: Readonly<Record<string, number | boolean>>,
  ): Promise<CohortRefresh> {
    // The downloads took time: the erasure of an account's data must not be followed by a write.
    if ((await this.#accountSource.currentAccountId()) !== accountId) {
      this.#logger.log(
        'debug',
        COMMUNITY_LOG_SCOPE,
        'Purchase references not stored, the account changed',
      );
      return 'unavailable';
    }
    await this.#cache.put(key, {
      payloadJson: JSON.stringify(payload),
      fetchedAt: now,
      expiresAt: now + COHORT_MAX_AGE_MS,
    });
    this.#reportedKeys.delete(key);
    this.#logger.log('info', COMMUNITY_LOG_SCOPE, 'Purchase references downloaded', counts);
    return 'updated';
  }

  /**
   * Choose the cohort of a reference from the hero statistics, which also hold the averages of
   * every hero: the same rule as the analysis's choice of cohort, without asking for the hero
   * statistics a second time.
   *
   * @param rank - The rank asked for.
   * @param sinceUnixS - The start of the period.
   * @returns The cohort used and its hero averages; `null` when not even every rank holds enough
   *   matches of Paige; or why it was not downloaded.
   */
  async #chooseCohort(
    rank: CohortRank,
    sinceUnixS: number,
  ): Promise<
    AnalyticsFetch<{
      readonly used: Cohort;
      readonly heroAverages: ReadonlyMap<number, HeroAverage>;
    } | null>
  > {
    const wanted: Cohort = { rank, window: ANY_LENGTH_WINDOW };
    const candidates =
      rank.kind === 'all'
        ? [wanted]
        : [wanted, { rank: { kind: 'all' as const }, window: wanted.window }];
    for (const cohort of candidates) {
      const query = cohortQuery(cohort, sinceUnixS);
      const averages = await this.#api.fetchHeroAverages(query);
      if (averages.kind !== 'fetched') {
        return averages;
      }
      // The matches of Paige size the cohort, as for the analysis.
      if ((averages.value.get(query.heroId)?.matches ?? 0) >= MIN_COHORT_MATCHES) {
        return { kind: 'fetched', value: { used: cohort, heroAverages: averages.value } };
      }
    }
    return { kind: 'fetched', value: null };
  }

  async #downloadReference(
    rank: CohortRank,
    sinceUnixS: number,
  ): Promise<AnalyticsFetch<DownloadedReference>> {
    const choice = await this.#chooseCohort(rank, sinceUnixS);
    if (choice.kind !== 'fetched') {
      return choice;
    }
    if (choice.value === null) {
      return { kind: 'fetched', value: null };
    }
    const { used, heroAverages } = choice.value;
    const query = cohortQuery(used, sinceUnixS);
    // One after the other: the analytics budget is shared, and a failure stops the rest.
    const baseline = await this.#api.fetchItemRates(query, null);
    if (baseline.kind !== 'fetched') {
      return baseline;
    }
    const againstHero = await this.#api.fetchCounterRates(query, COUNTER_MIN_RATE);
    if (againstHero.kind !== 'fetched') {
      return againstHero;
    }
    return {
      kind: 'fetched',
      value: {
        used: used.rank,
        reference: {
          baseline: baseline.value,
          againstHero: againstHero.value,
          heroAverages,
        },
      },
    };
  }

  /**
   * Read the reference of a rank from the cache.
   *
   * @param rank - The rank asked for.
   * @returns The entry and its time, its data `null` for a rank without a cohort; `null` when there
   *   is no readable entry.
   */
  async #readReference(
    rank: CohortRank,
  ): Promise<{ readonly data: DownloadedReference; readonly fetchedAt: number } | null> {
    const entry = await this.#readEntry(referenceKey(rank), storedReferenceSchema);
    if (entry === null) {
      return null;
    }
    const { used, baseline, againstHero, heroAverages } = entry.value;
    return {
      fetchedAt: entry.fetchedAt,
      data:
        used === null
          ? null
          : {
              used,
              reference: {
                baseline: decodeRates(baseline),
                againstHero: new Map(
                  againstHero.map(([heroId, rates]) => [heroId, decodeRates(rates)]),
                ),
                heroAverages: new Map(
                  heroAverages.map(
                    ([heroId, matches, kills, deaths, assists, playerDamage, damageTaken]): [
                      number,
                      HeroAverage,
                    ] => [
                      heroId,
                      { heroId, matches, kills, deaths, assists, playerDamage, damageTaken },
                    ],
                  ),
                ),
              },
            },
    };
  }

  /**
   * Read and validate a cache entry.
   *
   * @param key - The cache key.
   * @param schema - The schema of the stored JSON.
   * @returns The value and the time of the entry, or `null` when there is none or it cannot be read
   *   (told once per key).
   */
  async #readEntry<Value>(
    key: string,
    schema: z.ZodType<Value>,
  ): Promise<{ readonly value: Value; readonly fetchedAt: number } | null> {
    const entry = await this.#cache.get(key);
    if (entry === null) {
      return null;
    }
    let issue: string;
    try {
      const parsed = schema.safeParse(JSON.parse(entry.payloadJson));
      if (parsed.success) {
        return { value: parsed.data, fetchedAt: entry.fetchedAt };
      }
      issue = describeFirstIssue(parsed.error);
    } catch {
      issue = 'not_json';
    }
    if (!this.#reportedKeys.has(key)) {
      this.#reportedKeys.add(key);
      this.#logger.log('warn', COMMUNITY_LOG_SCOPE, 'Cached purchase references are unreadable', {
        issue,
      });
    }
    return null;
  }
}
