/**
 * The rules every catalogue of deadlock-api is kept by: the heroes, the items and the ranks.
 *
 * A catalogue changes with game patches only, so it is downloaded at most once a week and kept in
 * the database, unless its source decides otherwise (`CatalogueSource.isFresh`: the Paige page is
 * downloaded again at each launch of the app). When it cannot be refreshed (offline, deadlock-api
 * unavailable or asked to pause, asset budget spent), the last catalogue downloaded is used, however
 * old.
 *
 * Until an account is linked, a catalogue is only read from the cache, whatever its age: the app
 * downloads nothing for a player who has not linked one. The reader enforces it itself, so no
 * caller can break it by forgetting to check the account first. A catalogue that depends on no
 * account (see `CatalogueSource.requiresAccount`) is downloaded whether one is linked or not.
 *
 * Callers that ask for the same catalogue at the same moment share one run, so that it is
 * downloaded once: the asset budget of deadlock-api is two requests a second for all the catalogues
 * together.
 *
 * The lines written here hold the name of the catalogue and the log context of an error (its kind,
 * cause and stack). None carries an account id or a value of a catalogue.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import { ASSET_IMAGE_ORIGIN } from '../core/deadlock-api/assets.schema';
import { errorLogContext, toAppError } from '../core/errors/app-error';
import type { AccountSource } from '../ports/account-source.port';
import type { Logger } from '../ports/logger.port';
import type { ApiCacheRepository, CacheEntry } from './api-cache.repository';

/** Time after which a cached catalogue is refreshed: one week. */
const CACHE_TTL_MS = 7 * 24 * 60 * 60_000;

/** When a cached catalogue was downloaded, and when the week of its freshness ends (Unix ms). */
export interface CacheTimes {
  readonly fetchedAt: number;
  readonly expiresAt: number;
}

/**
 * The rule of freshness of the catalogues that set none: fresh until its week ends.
 *
 * @param cached - When the cached catalogue was downloaded and when its week ends.
 * @param now - The current time.
 * @returns Whether the cached catalogue is served without a download.
 */
function freshForAWeek(cached: CacheTimes, now: number): boolean {
  return cached.expiresAt > now;
}

/**
 * Schema of the image link of a cached entry: a link on the asset bucket, or none.
 *
 * The cache is written from a download that was already validated, but the links are checked again
 * against the bucket: the release Content Security Policy only lets the app load images from there,
 * so nothing a catalogue gives may point anywhere else, whatever the cache holds.
 */
export const cachedImageUrlSchema = z.string().startsWith(ASSET_IMAGE_ORIGIN).nullable();

/** What a catalogue reader needs, shared by all the catalogues of a service. */
export interface CachedCatalogueDependencies {
  /** The linked account: without one, nothing is downloaded. */
  readonly accountSource: AccountSource;
  /** Keeps the catalogues between sessions. */
  readonly cache: ApiCacheRepository;
  /** Structured logger. */
  readonly logger: Logger;
  /** Current time (Unix ms). */
  readonly now: () => number;
}

/** What differs between the catalogues: where each is kept, how it is called and downloaded. */
export interface CatalogueSource<Entry> {
  /** Cache key of the catalogue. The language is part of it, should other languages ever be kept. */
  readonly cacheKey: string;
  /** What the catalogue is called in the log lines, e.g. `item catalogue`. */
  readonly label: string;
  /** Scope of the log lines: the one of the service that owns the catalogue. */
  readonly logScope: string;
  /**
   * Validates the cached list. An entry that does not fit (written by an older version of the app,
   * say) makes the whole entry of the cache count as absent, so the catalogue is downloaded again
   * rather than half-read.
   */
  readonly schema: z.ZodType<Entry[]>;
  /**
   * Downloads the catalogue, already validated and reduced to what the cache keeps. A catalogue tied
   * to the game version (see {@link CatalogueSource.gameVersion}) is given the version to download,
   * or `null` when none could be read (the latest one is then downloaded); the others are given
   * `null` and ignore it.
   */
  readonly download: (gameVersion: number | null) => Promise<Entry[]>;
  /**
   * Whether the catalogue waits for a linked account before it is downloaded; `true` by default.
   * The catalogues that name what a player's matches show wait for one, like everything the app
   * downloads for an account. A page that shows the game itself (the Paige page) depends on no
   * account, and is downloaded whether one is linked or not.
   */
  readonly requiresAccount?: boolean;
  /**
   * Whether a cached catalogue is served as it is, without a download; by default until the week of
   * its freshness ends. A catalogue downloaded after the current time is never served as fresh,
   * whatever this says: the system clock moved backwards since.
   */
  readonly isFresh?: (cached: CacheTimes, now: number) => boolean;
  /**
   * The shape an older version of the app kept the catalogue in, read into today's entries (the
   * fields it lacks get their "none" values). A cached entry that only fits this shape is never
   * served as fresh, so it is downloaded again as soon as it can be; but it is served when the
   * download fails, so that an update of the app never leaves an offline player without the
   * catalogue it had. Left out, such an entry reads as absent.
   */
  readonly legacySchema?: z.ZodType<Entry[]>;
  /**
   * For a catalogue that changes with the game patches: gives the latest game version deadlock-api
   * knows, or `null` when it cannot be read (offline, say). The catalogue is then kept with the
   * version it was downloaded for, and is downloaded again as soon as the latest version differs,
   * whatever its other freshness rule says. When no version can be read, the other rule decides.
   * It must not throw.
   */
  readonly gameVersion?: () => Promise<number | null>;
}

/** The cached catalogue, with the times of its download and of the end of its freshness. */
interface CachedEntries<Entry> extends CacheTimes {
  readonly entries: Entry[];
  /** Whether it was read with the legacy schema: then it is never fresh. */
  readonly legacy: boolean;
  /** The game version it was downloaded for, for a catalogue tied to it; `null` when unknown. */
  readonly gameVersion: number | null;
}

/** How a catalogue tied to the game version is kept: its entries with the version. */
const versionedPayloadSchema = z.object({
  gameVersion: z.int().positive().nullable(),
  entries: z.unknown(),
});

/**
 * Make the reader of one catalogue.
 *
 * @param dependencies - The account, the cache, the logger and the clock.
 * @param source - The catalogue: where it is kept, how it is called and downloaded.
 * @returns A function that gives the catalogue: the cached one when fresh (see
 *   `CatalogueSource.isFresh`), the downloaded one otherwise (and cached), the stale cached one when
 *   the download fails. Without a linked account, nothing is downloaded (unless the catalogue does
 *   not require one): the cached one whatever its age, or an empty list. It throws AppError when the
 *   linked account cannot be read (an unreadable link is not "no account"), or when the download
 *   fails (a pause or a spent budget included) and nothing valid is cached. A call made
 *   while another one is running gets the answer of that run: the account, the cache and the
 *   download are read once, and a failed refresh is logged once. Once a run has settled, however it
 *   ended, the next call starts a new one.
 */
export function cachedCatalogue<Entry>(
  dependencies: CachedCatalogueDependencies,
  source: CatalogueSource<Entry>,
): () => Promise<readonly Entry[]> {
  // One memory per reader: the last cache row it parsed (see `ParsedRowMemory`).
  const memory: ParsedRowMemory<Entry> = { current: null };
  return shareRun(() => readCatalogue(dependencies, source, memory));
}

/**
 * The last cache row a catalogue reader parsed, with what it read from it.
 *
 * A catalogue is read from the cache on every call (the match page and the Builds tab ask for the
 * item catalogue many times), and parsing it (`JSON.parse`, then the schema) is the costly part: the
 * catalogues weigh up to about 1.4 MB. The row is still read each time, so that a row written or
 * deleted by anyone is seen at once; only the parsing is skipped when the row has not changed since
 * the last call (same download time and same text). The entries are read-only, so sharing them
 * between the calls is safe.
 */
interface ParsedRowMemory<Entry> {
  current: {
    /** Download time of the parsed row. */
    readonly fetchedAt: number;
    /** Text of the parsed row: two rows of the same time with another text are not the same. */
    readonly payloadJson: string;
    /** What was read from it, `null` when it held nothing valid. */
    readonly read: CachedEntries<Entry> | null;
  } | null;
}

/**
 * Share the run of an operation among the calls that overlap.
 *
 * The match page asks for the same catalogue from several places at once (and the catalogues share
 * a budget of two requests a second), so a catalogue must not be downloaded once per caller.
 *
 * @param run - Starts the operation.
 * @returns A function that starts `run`, or, while a run is pending, gives the pending one: its
 *   callers get one answer, or all fail with one error. Once a run has settled, however it ended,
 *   the next call starts a new one.
 */
function shareRun<Result>(run: () => Promise<Result>): () => Promise<Result> {
  let pending: Promise<Result> | null = null;
  return () => {
    if (pending !== null) {
      return pending;
    }
    // The run is registered in the very turn it starts in, so that no call can slip in between.
    const current = run().finally(() => {
      pending = null;
    });
    pending = current;
    return current;
  };
}

/**
 * Serve a catalogue under the rules every catalogue follows (see {@link cachedCatalogue}).
 *
 * @param dependencies - The account, the cache, the logger and the clock.
 * @param source - The catalogue.
 * @param memory - The last cache row the reader parsed (see `ParsedRowMemory`).
 * @returns The catalogue.
 * @throws AppError when the linked account cannot be read, or when the download fails and nothing
 *   valid is cached.
 */
async function readCatalogue<Entry>(
  dependencies: CachedCatalogueDependencies,
  source: CatalogueSource<Entry>,
  memory: ParsedRowMemory<Entry>,
): Promise<readonly Entry[]> {
  const { accountSource, cache, logger } = dependencies;
  const cached = await readCache(cache, source, memory);
  if (source.requiresAccount !== false && (await accountSource.currentAccountId()) === null) {
    return cached?.entries ?? [];
  }
  const now = dependencies.now();
  // A catalogue downloaded after `now` means that the system clock moved backwards since: it would
  // stay fresh until the clock catches up, so it is downloaded again instead.
  const isFresh = source.isFresh ?? freshForAWeek;
  // The latest game version, for a catalogue tied to it: a catalogue of another version is out of
  // date, whatever its age. When no version can be read, the age alone decides.
  const latestVersion = source.gameVersion === undefined ? null : await source.gameVersion();
  const sameVersion = latestVersion === null || cached?.gameVersion === latestVersion;
  if (
    cached !== null &&
    !cached.legacy &&
    sameVersion &&
    cached.fetchedAt <= now &&
    isFresh(cached, now)
  ) {
    return cached.entries;
  }
  let entries: Entry[];
  try {
    entries = await source.download(latestVersion);
  } catch (error) {
    // Any failure is a download that did not happen: the offline app, a pause asked by
    // deadlock-api, a spent budget or an unreadable answer all leave the catalogue as it was.
    if (cached === null) {
      throw error;
    }
    logger.log(
      'warn',
      source.logScope,
      `Could not refresh the ${source.label}, using the cached one`,
      errorLogContext(toAppError(error)),
    );
    return cached.entries;
  }
  try {
    await cache.put(source.cacheKey, {
      // A catalogue tied to the game version is kept with the version it was downloaded for.
      payloadJson: JSON.stringify(
        source.gameVersion === undefined ? entries : { gameVersion: latestVersion, entries },
      ),
      fetchedAt: now,
      expiresAt: now + CACHE_TTL_MS,
    });
  } catch (error) {
    // The fresh catalogue is still good to show; it will simply be downloaded again next time.
    logger.log(
      'warn',
      source.logScope,
      `Could not cache the ${source.label}`,
      errorLogContext(toAppError(error)),
    );
  }
  return entries;
}

/**
 * Read a cached catalogue.
 *
 * @param cache - Where the catalogues are kept.
 * @param source - The catalogue.
 * @param memory - The last cache row the reader parsed: an unchanged row is not parsed again.
 * @returns The entries and the times of their download and of the end of their freshness, or `null`
 *   when nothing valid is cached. An entry that is not JSON, or fits neither the schema nor the
 *   legacy schema, reads as absent, quietly, because it is no fault to report: the catalogue is
 *   downloaded again and replaces it. An entry that fits only the legacy schema is returned marked
 *   as such.
 * @throws AppError of kind `storage` when the database fails.
 */
async function readCache<Entry>(
  cache: ApiCacheRepository,
  source: CatalogueSource<Entry>,
  memory: ParsedRowMemory<Entry>,
): Promise<CachedEntries<Entry> | null> {
  const entry = await cache.get(source.cacheKey);
  if (entry === null) {
    return null;
  }
  // The row has not changed since it was last parsed: what was read from it still holds.
  const last = memory.current;
  if (last?.fetchedAt === entry.fetchedAt && last.payloadJson === entry.payloadJson) {
    return last.read;
  }
  const read = parseCacheRow(entry, source);
  memory.current = { fetchedAt: entry.fetchedAt, payloadJson: entry.payloadJson, read };
  return read;
}

/**
 * Parse a cache row of a catalogue (see {@link readCache} for what it returns).
 *
 * @param entry - The row: its text and its times.
 * @param source - The catalogue.
 * @returns The entries and their times, or `null` when the row holds nothing valid.
 */
function parseCacheRow<Entry>(
  entry: CacheEntry,
  source: CatalogueSource<Entry>,
): CachedEntries<Entry> | null {
  let payload: unknown;
  try {
    payload = JSON.parse(entry.payloadJson);
  } catch {
    return null;
  }
  const times = { fetchedAt: entry.fetchedAt, expiresAt: entry.expiresAt };
  // A catalogue tied to the game version is kept with it; a bare list is the legacy shape.
  const versioned =
    source.gameVersion === undefined ? null : versionedPayloadSchema.safeParse(payload);
  const gameVersion = versioned?.success === true ? versioned.data.gameVersion : null;
  const current = source.schema.safeParse(
    versioned === null ? payload : versioned.success ? versioned.data.entries : undefined,
  );
  if (current.success) {
    return { entries: current.data, ...times, legacy: false, gameVersion };
  }
  const legacyEntries = source.legacySchema?.safeParse(payload);
  return legacyEntries?.success === true
    ? { entries: legacyEntries.data, ...times, legacy: true, gameVersion: null }
    : null;
}

/**
 * The game version a catalogue tied to it was downloaded for, read from the cache without
 * downloading anything: what tells whether a game update came out since.
 *
 * @param cache - Where the catalogues are kept.
 * @param cacheKey - The cache key of the catalogue.
 * @returns The version; `null` when it was downloaded while no version could be read; `undefined`
 *   when nothing is kept under the key in the shape of a catalogue tied to the version (nothing at
 *   all, or a catalogue of an earlier version of the app).
 * @throws AppError of kind `storage` when the database fails.
 */
export async function cachedGameVersion(
  cache: ApiCacheRepository,
  cacheKey: string,
): Promise<number | null | undefined> {
  const entry = await cache.get(cacheKey);
  if (entry === null) {
    return undefined;
  }
  try {
    const payload = versionedPayloadSchema.safeParse(JSON.parse(entry.payloadJson));
    return payload.success ? payload.data.gameVersion : undefined;
  } catch {
    // Not JSON: nothing readable is kept.
    return undefined;
  }
}
