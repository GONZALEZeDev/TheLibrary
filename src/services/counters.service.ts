/**
 * The data of the two counter pages of the Paige tab: the heroes with the items good Paige players
 * buy more against each of them, and how often her opponents buy the items that counter her.
 *
 * Both pages are written by hand first (`core/counters`), so they never wait for this data: the
 * statistics only add figures, and a page without them is still a page. That is why they are read
 * apart from the heroes, and why their failure is an error the page tells in a line.
 *
 * The statistics are those of the last 30 days, from {@link COUNTER_MIN_TIER} up. They are kept by
 * the rules of `cached-catalogue.ts`: one cache entry, downloaded as a whole and at most once a week
 * (what is bought against a hero moves slowly, and the five requests weigh on deadlock-api), the last
 * one used when it cannot be refreshed. They do not wait for a linked account: they show the game.
 * The cache holds what the rules made of the answers (`core/counters/counter-stats`), a few
 * kilobytes for more than a megabyte downloaded.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import { ANY_LENGTH_WINDOW, badgeBounds } from '../core/analysis/cohort';
import {
  COUNTER_MIN_TIER,
  measuredHeroes,
  opponentRates,
  type MeasuredHero,
  type OpponentRate,
} from '../core/counters/counter-stats';
import type { CohortQuery } from '../core/deadlock-api/endpoints';
import { PAIGE_HERO_ID, type HeroAsset } from '../core/domain/hero';
import { MAX_BADGE } from '../core/domain/rank';
import { AppError, errorLogContext, toAppError } from '../core/errors/app-error';
import type { AccountSource } from '../ports/account-source.port';
import type { Logger } from '../ports/logger.port';
import { communityPeriodStartS } from './analytics-cache';
import type { ApiCacheRepository } from './api-cache.repository';
import { cachedCatalogue } from './cached-catalogue';
import type { AnalyticsFetch, DeadlockApiService } from './deadlock-api.service';
import type { HeroCatalogService } from './hero-catalog.service';

/** The figures of the two pages. */
export interface CounterStats {
  /** What good Paige players buy more against each hero. */
  readonly heroes: readonly MeasuredHero[];
  /** How often the opponents of Paige buy each item. */
  readonly opponents: readonly OpponentRate[];
}

/** The requests of deadlock-api the statistics need. */
export type CountersApi = Pick<
  DeadlockApiService,
  | 'fetchHeroSample'
  | 'fetchMatchesAgainst'
  | 'fetchItemPurchases'
  | 'fetchPurchasesAgainst'
  | 'fetchOpponentPurchases'
>;

/** What {@link CountersService} needs. */
export interface CountersServiceDependencies {
  /** The linked account: the statistics do not wait for one, but the cache rules read it. */
  readonly accountSource: AccountSource;
  /** Downloads the statistics, within the budgets of deadlock-api. */
  readonly api: CountersApi;
  /** Names and illustrates the heroes. */
  readonly heroes: Pick<HeroCatalogService, 'getHeroAssets'>;
  /** Keeps the statistics between sessions. */
  readonly cache: ApiCacheRepository;
  /** Structured logger. */
  readonly logger: Logger;
  /** Current time (Unix ms); `Date.now` by default. */
  readonly now?: () => number;
}

/** A share, from 0 to 1. */
const shareSchema = z.number().min(0).max(1);

/** Schema of the cached statistics: exactly one entry (the cache keeps lists). */
const cachedStatsSchema: z.ZodType<CounterStats[]> = z
  .array(
    z.object({
      heroes: z.array(
        z.object({
          heroId: z.int().positive(),
          counters: z.array(
            z.object({ itemId: z.int().positive(), rate: shareSchema, usualRate: shareSchema }),
          ),
        }),
      ),
      opponents: z.array(z.object({ itemId: z.int().positive(), rate: shareSchema })),
    }),
  )
  .length(1);

/**
 * The value of a community request, or the error that fails the refresh when it was not sent.
 *
 * @param answer - What the request gave.
 * @returns The value.
 * @throws AppError of kind `rate_limited` when deadlock-api asked to pause or the budget is spent.
 */
function valueOf<T>(answer: AnalyticsFetch<T>): T {
  if (answer.kind !== 'fetched') {
    throw new AppError('rate_limited', 'Counter statistics: a request was not sent', {
      context: { reason: answer.kind },
    });
  }
  return answer.value;
}

/** Provides the data of the counter pages. */
export class CountersService {
  readonly #dependencies: Required<CountersServiceDependencies>;

  /** Reads the statistics kept, or downloads them, sharing the run among the calls that overlap. */
  readonly #readStats: () => Promise<readonly CounterStats[]>;

  /**
   * @param dependencies - See {@link CountersServiceDependencies}.
   */
  constructor(dependencies: CountersServiceDependencies) {
    this.#dependencies = { now: Date.now, ...dependencies };
    const { accountSource, cache, logger, now } = this.#dependencies;
    this.#readStats = cachedCatalogue(
      { accountSource, cache, logger, now },
      {
        cacheKey: 'counters.paige.v1',
        label: 'counter statistics',
        logScope: 'counters',
        schema: cachedStatsSchema,
        download: async () => [await this.#download()],
        // The pages show the game, not a player: they do not wait for a linked account.
        requiresAccount: false,
      },
    );
  }

  /**
   * The hero catalogue, for the names and the portraits of the heroes.
   *
   * @returns The heroes; none when there is no catalogue (no account linked yet, or a failure, which
   *   is logged): the page then shows the heroes it knows by itself, without their portraits.
   */
  async getHeroes(): Promise<readonly HeroAsset[]> {
    try {
      return await this.#dependencies.heroes.getHeroAssets();
    } catch (error: unknown) {
      this.#dependencies.logger.log(
        'warn',
        'counters',
        'Could not read the hero catalogue, showing the heroes without their portraits',
        errorLogContext(toAppError(error)),
      );
      return [];
    }
  }

  /**
   * The figures of the two pages.
   *
   * @returns The statistics: the ones kept when they are less than a week old, downloaded otherwise,
   *   or the ones kept when the download fails. Concurrent calls share one run.
   * @throws AppError when none is kept and none can be downloaded.
   */
  async getStats(): Promise<CounterStats> {
    const [stats] = await this.#readStats();
    if (stats === undefined) {
      // The cache rules give one entry or throw; this only tells the compiler so.
      throw new AppError('unexpected', 'The counter statistics are empty');
    }
    return stats;
  }

  /**
   * Download the statistics.
   *
   * @returns The statistics.
   * @throws AppError when any request fails or is refused: figures of one kind without the others
   *   could not be compared.
   */
  async #download(): Promise<CounterStats> {
    const { api, now } = this.#dependencies;
    const query: CohortQuery = {
      heroId: PAIGE_HERO_ID,
      sinceUnixS: communityPeriodStartS(now()),
      minDurationS: ANY_LENGTH_WINDOW.minS,
      maxDurationS: ANY_LENGTH_WINDOW.maxS,
      badge: { min: badgeBounds(COUNTER_MIN_TIER).min, max: MAX_BADGE },
    };
    // One after the other: each one is heavy for deadlock-api, which answers a burst of them with
    // timeouts.
    const heroMatches = valueOf(await api.fetchHeroSample(query));
    if (heroMatches === 0) {
      // Nothing can be compared, and an empty answer must not be kept for a week.
      throw new AppError('invalid_payload', 'The counter statistics hold no match');
    }
    const matchesAgainst = valueOf(await api.fetchMatchesAgainst(query));
    const purchases = valueOf(await api.fetchItemPurchases(query));
    const against = valueOf(await api.fetchPurchasesAgainst(query));
    const opponentPurchases = valueOf(await api.fetchOpponentPurchases(query));
    return {
      heroes: measuredHeroes({ heroMatches, purchases, against, matchesAgainst }),
      opponents: opponentRates(opponentPurchases, heroMatches),
    };
  }
}
