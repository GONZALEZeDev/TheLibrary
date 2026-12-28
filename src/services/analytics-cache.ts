/**
 * The rules every service of the community data keeps its entries by: the comparison of the match
 * analysis (`BenchmarkService`), the item statistics of the review (`ItemBenchmarkService`) and the
 * purchase references (`PurchaseBenchmarkService`).
 *
 * Each service knows what it downloads and how it is stored; this module holds what they share, so
 * that a rule changes in one place:
 * - the age at which an entry is stale ({@link isStale}: a day, or dated in the future) and the
 *   period every community request asks for ({@link communityPeriodStartS});
 * - one refresh at a time per cache key, whatever fails turned into `unavailable` with a warning
 *   ({@link AnalyticsCache.once});
 * - an entry that cannot be read reported once, until it is written again ({@link AnalyticsCache.read});
 * - nothing stored once the account that asked is no longer the linked one: the erasure of an
 *   account's data must not be followed by a write ({@link AnalyticsCache.store});
 * - the purge of the entries more than a week old ({@link AnalyticsCache.purge}).
 *
 * The lines written here hold the kind of an error and, when it has one, the template of its
 * endpoint, the kind of a skipped download, the path and code of the first problem of an unreadable
 * entry (`issue`), and, for a purge that failed, the log context of its error. None carries an
 * account id or a value of the data.
 *
 * @packageDocumentation
 */
import type { z } from 'zod';
import type { AccountId } from '../core/domain/account';
import { errorLogContext, toAppError, type AppError } from '../core/errors/app-error';
import { describeFirstIssue } from '../core/errors/first-issue';
import { periodStartS } from '../core/time/durations';
import type { AccountSource } from '../ports/account-source.port';
import type { LogContext, Logger } from '../ports/logger.port';
import type { ApiCacheRepository } from './api-cache.repository';

/** How long the community data is kept before it is downloaded again: a day, in ms. */
export const COHORT_MAX_AGE_MS = 24 * 60 * 60_000;

/**
 * How long an entry of the analytics is kept in the database, from its download: a week, in ms.
 * Entries are replaced when they are refreshed, but one that is never asked for again (a window of a
 * match long gone) would otherwise stay for good.
 */
export const ANALYTICS_PURGE_AGE_MS = 7 * 24 * 60 * 60_000;

/**
 * The start of the cache keys of every entry of the analytics: what the purge deletes from. Every
 * service of the community data keeps its entries under it, so that the same purge covers them.
 */
export const ANALYTICS_KEY_PREFIX = 'analytics.';

/** Scope of the log lines of the community data, shared by its services. */
export const COMMUNITY_LOG_SCOPE = 'community';

/** How many days the community is made of. */
const COMMUNITY_PERIOD_DAYS = 30;

/**
 * What a refresh of community data did: `fresh` when the cached entry is less than a day old,
 * `updated` when new data was downloaded and stored, `unavailable` when it could not be (the cached
 * entry, if any, stays as it was).
 */
export type CohortRefresh = 'fresh' | 'updated' | 'unavailable';

/**
 * Tell whether community data is too old to be trusted without a new download.
 *
 * Data dated in the future is: the clock moved backwards since, so its age cannot be told, and it
 * would otherwise stay fresh until the clock caught up.
 *
 * @param fetchedAt - When the data was downloaded (Unix ms).
 * @param now - The current time (Unix ms).
 * @returns `true` when the data is a day old or more (a day exactly is old), or dated in the future.
 */
export function isStale(fetchedAt: number, now: number): boolean {
  const age = now - fetchedAt;
  return age < 0 || age >= COHORT_MAX_AGE_MS;
}

/**
 * The start of the period the community is made of: 30 days before today's UTC midnight.
 *
 * deadlock-api rounds the date down to the hour, and a UTC midnight keeps the requests of a day the
 * same, so that the answers can be reused until the next day. Every community request of the app
 * asks for this period, so that they all describe the same matches.
 *
 * @param now - The current time (Unix ms).
 * @returns The start of the period (Unix s).
 */
export function communityPeriodStartS(now: number): number {
  return periodStartS(now, COMMUNITY_PERIOD_DAYS);
}

/**
 * What to log about an error that stopped a download: its kind and, when it carries one, the
 * template of its endpoint. Not its message nor its cause, which an error of the network can fill
 * with the URL it failed on.
 *
 * @param error - The error.
 * @returns The context of the line.
 */
export function unavailableContext(error: AppError): LogContext {
  const { endpoint } = error.context;
  return typeof endpoint === 'string' ? { kind: error.kind, endpoint } : { kind: error.kind };
}

/** What a cached entry read back to: its value, or the first problem that makes it unreadable. */
export type DecodedEntry<Value> =
  | { readonly kind: 'decoded'; readonly value: Value }
  | { readonly kind: 'unreadable'; readonly issue: string };

/**
 * Read the JSON of an entry back, checking all of it.
 *
 * @param payloadJson - The JSON that was stored.
 * @param schema - The schema of the stored JSON.
 * @returns The value, or `unreadable` with the path and the code of the first problem (never a
 *   value of the JSON).
 */
export function decodeStoredJson<Value>(
  payloadJson: string,
  schema: z.ZodType<Value>,
): DecodedEntry<Value> {
  let payload: unknown;
  try {
    payload = JSON.parse(payloadJson);
  } catch {
    return { kind: 'unreadable', issue: 'not_json' };
  }
  const parsed = schema.safeParse(payload);
  return parsed.success
    ? { kind: 'decoded', value: parsed.data }
    : { kind: 'unreadable', issue: describeFirstIssue(parsed.error) };
}

/** A cached entry read back, with the time of its download. */
export interface CachedValue<Value> {
  readonly value: Value;
  /** When the entry was downloaded (Unix ms). */
  readonly fetchedAt: number;
}

/** The messages of the log lines of one service, which tell its data apart from the others'. */
export interface AnalyticsCacheMessages {
  /** A refresh that could not be done (a pause, a spent budget, or a failure). */
  readonly unavailable: string;
  /** A cached entry that cannot be read. */
  readonly unreadable: string;
  /** A download not stored because the linked account changed meanwhile. */
  readonly notStored: string;
}

/** What {@link AnalyticsCache} needs. */
export interface AnalyticsCacheDependencies {
  /** Keeps the entries between sessions. */
  readonly cache: ApiCacheRepository;
  /** The linked account: nothing is stored once it is not the one that asked. */
  readonly accountSource: AccountSource;
  /** Structured logger. */
  readonly logger: Logger;
  /** Current time (Unix ms). */
  readonly now: () => number;
  /** The messages of the service's log lines. */
  readonly messages: AnalyticsCacheMessages;
}

/** The entries of one service of the community data, under the rules of this module. */
export class AnalyticsCache {
  readonly #cache: ApiCacheRepository;
  readonly #accountSource: AccountSource;
  readonly #logger: Logger;
  readonly #messages: AnalyticsCacheMessages;
  /** Current time (Unix ms). */
  readonly now: () => number;
  /**
   * The keys of the entries already reported as unreadable. An entry that cannot be read stays so
   * until it is replaced, and the pages read it each time they open: it is reported once, not at
   * every read. A key leaves the set when its entry is written again.
   */
  readonly #reportedKeys = new Set<string>();
  /**
   * The refreshes that are running, by cache key. A call for a key that is being refreshed gets the
   * running promise, and the run leaves the map when it is over, however it ends.
   */
  readonly #refreshing = new Map<string, Promise<CohortRefresh>>();

  /**
   * @param dependencies - See {@link AnalyticsCacheDependencies}.
   */
  constructor(dependencies: AnalyticsCacheDependencies) {
    this.#cache = dependencies.cache;
    this.#accountSource = dependencies.accountSource;
    this.#logger = dependencies.logger;
    this.#messages = dependencies.messages;
    this.now = dependencies.now;
  }

  /**
   * Run the refresh of a key, unless one is running for it: then its answer is shared. Whatever the
   * refresh throws is turned into `unavailable`, with a warning that tells the kind of the problem.
   *
   * @param key - The cache key the refresh writes.
   * @param run - The refresh.
   * @returns A promise that never rejects.
   */
  once(key: string, run: () => Promise<CohortRefresh>): Promise<CohortRefresh> {
    const running = this.#refreshing.get(key);
    if (running !== undefined) {
      return running;
    }
    // The run is registered in the very turn it starts in, so that no call can slip in between.
    const started = run()
      .catch((error: unknown) => {
        this.#logger.log(
          'warn',
          COMMUNITY_LOG_SCOPE,
          this.#messages.unavailable,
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

  /**
   * Tell that a download was not sent because deadlock-api is paused or the budget is spent: both
   * are expected and tried again later, so it is a `debug` line, not a warning.
   *
   * @param kind - Why the download was not sent.
   * @returns `unavailable`, the answer of the refresh.
   */
  skipped(kind: string): 'unavailable' {
    this.#logger.log('debug', COMMUNITY_LOG_SCOPE, this.#messages.unavailable, { kind });
    return 'unavailable';
  }

  /**
   * Read a cached entry back.
   *
   * @param key - The cache key.
   * @param decode - Reads the stored JSON, checking all of it.
   * @returns The value and the time of its download, or `null` when nothing is cached or the entry
   *   cannot be read (reported once per key, with the path and the code of its first problem).
   * @throws AppError of kind `storage` when the database fails.
   */
  async read<Value>(
    key: string,
    decode: (payloadJson: string) => DecodedEntry<Value>,
  ): Promise<CachedValue<Value> | null> {
    const entry = await this.#cache.get(key);
    if (entry === null) {
      return null;
    }
    const decoded = decode(entry.payloadJson);
    if (decoded.kind === 'unreadable') {
      if (!this.#reportedKeys.has(key)) {
        this.#reportedKeys.add(key);
        this.#logger.log('warn', COMMUNITY_LOG_SCOPE, this.#messages.unreadable, {
          issue: decoded.issue,
        });
      }
      return null;
    }
    return { value: decoded.value, fetchedAt: entry.fetchedAt };
  }

  /**
   * Store a downloaded entry, unless the linked account changed while it was downloaded.
   *
   * @param accountId - The account that asked for it.
   * @param key - The cache key.
   * @param payloadJson - The entry, as the JSON that is stored.
   * @param fetchedAt - When the download started (Unix ms): the time of the entry.
   * @returns `true` once stored; `false` when the account changed (told by a `debug` line).
   * @throws AppError when the linked account cannot be read or the cache cannot be written.
   */
  async store(
    accountId: AccountId,
    key: string,
    payloadJson: string,
    fetchedAt: number,
  ): Promise<boolean> {
    // The downloads took time: the account may have been unlinked or switched meanwhile, and the
    // erasure of its data must not be followed by a write.
    if ((await this.#accountSource.currentAccountId()) !== accountId) {
      this.#logger.log('debug', COMMUNITY_LOG_SCOPE, this.#messages.notStored);
      return false;
    }
    await this.#cache.put(key, {
      payloadJson,
      fetchedAt,
      expiresAt: fetchedAt + COHORT_MAX_AGE_MS,
    });
    this.#reportedKeys.delete(key);
    return true;
  }

  /**
   * Delete the entries of the analytics, every service's, downloaded more than a week ago. A failure
   * is logged: the data just stored is good, and the purge is tried again at the next update.
   *
   * @param now - The current time (Unix ms).
   */
  async purge(now: number): Promise<void> {
    try {
      await this.#cache.deleteOlderThan(ANALYTICS_KEY_PREFIX, now - ANALYTICS_PURGE_AGE_MS);
    } catch (error) {
      this.#logger.log(
        'warn',
        COMMUNITY_LOG_SCOPE,
        'Could not purge the old community data',
        errorLogContext(toAppError(error)),
      );
    }
  }
}
