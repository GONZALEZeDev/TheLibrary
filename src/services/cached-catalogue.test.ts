/**
 * Tests of the game version rule of the cached catalogues: a catalogue tied to the game version is
 * downloaded for the latest version, kept with it, and downloaded again as soon as a new version
 * comes out, even within its week; when no version can be read, or the download fails, the catalogue
 * kept is served.
 *
 * The other rules of the catalogues (the week, the account, the shared runs) are tested through the
 * services that use them.
 *
 * @packageDocumentation
 */
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { MemoryLogger } from '../adapters/dev/memory-logger.adapter';
import { AppError } from '../core/errors/app-error';
import type { AccountSource } from '../ports/account-source.port';
import { createTestDatabase } from '../test/test-data';
import { ApiCacheRepository } from './api-cache.repository';
import { cachedCatalogue, cachedGameVersion } from './cached-catalogue';

const START = Date.UTC(2026, 11, 8, 15, 0, 0);
const DAY = 24 * 60 * 60_000;
const CACHE_KEY = 'test.catalogue';

/**
 * A catalogue of numbers tied to the game version, whose latest version and download the test
 * controls.
 *
 * @returns The reader, the cache, the clock, the logger and the state of the fake API.
 */
function setUp() {
  const clock = { now: START };
  const cache = new ApiCacheRepository(createTestDatabase());
  const logger = new MemoryLogger();
  const accountSource: AccountSource = { currentAccountId: () => Promise.resolve(null) };
  const api = {
    /** The latest version the API reports, or `null` when it cannot be read. */
    latest: 6899 as number | null,
    /** The versions each download was made for. */
    downloads: [] as (number | null)[],
    /** Whether the downloads fail. */
    failing: false,
  };
  const read = cachedCatalogue(
    { accountSource, cache, logger, now: () => clock.now },
    {
      cacheKey: CACHE_KEY,
      label: 'test catalogue',
      logScope: 'test',
      schema: z.array(z.number()).min(1),
      legacySchema: z.array(z.number()).min(1),
      requiresAccount: false,
      gameVersion: () => Promise.resolve(api.latest),
      download: (version) => {
        api.downloads.push(version);
        return api.failing
          ? Promise.reject(new AppError('network', 'Offline'))
          : Promise.resolve([version ?? 0]);
      },
    },
  );
  return { read, cache, clock, logger, api };
}

describe('cachedCatalogue with a game version', () => {
  it('downloads the catalogue of the latest version and keeps the version with it', async () => {
    const { read, cache, api } = setUp();

    await expect(read()).resolves.toEqual([6899]);
    await expect(read()).resolves.toEqual([6899]);

    expect(api.downloads).toEqual([6899]);
    await expect(cachedGameVersion(cache, CACHE_KEY)).resolves.toBe(6899);
  });

  it('downloads it again as soon as a new version comes out, even within its week', async () => {
    const { read, clock, api } = setUp();
    await read();
    clock.now += DAY;
    api.latest = 6900;

    await expect(read()).resolves.toEqual([6900]);

    expect(api.downloads).toEqual([6899, 6900]);
  });

  it('serves the catalogue kept while no version can be read, within its week', async () => {
    const { read, clock, api } = setUp();
    await read();
    clock.now += DAY;
    api.latest = null;

    await expect(read()).resolves.toEqual([6899]);

    expect(api.downloads).toEqual([6899]);
  });

  it('serves the catalogue of the old version when the new one cannot be downloaded', async () => {
    const { read, api, logger } = setUp();
    await read();
    api.latest = 6900;
    api.failing = true;

    await expect(read()).resolves.toEqual([6899]);

    expect(logger.entries.map((entry) => entry.level)).toContain('warn');
  });

  it('downloads again a catalogue kept before versions were, and serves it offline meanwhile', async () => {
    const { read, cache, api } = setUp();
    // A catalogue of an earlier version of the app: the list alone, without its version.
    await cache.put(CACHE_KEY, { payloadJson: '[42]', fetchedAt: START, expiresAt: START + DAY });
    api.failing = true;
    await expect(read()).resolves.toEqual([42]);
    await expect(cachedGameVersion(cache, CACHE_KEY)).resolves.toBeUndefined();

    api.failing = false;
    await expect(read()).resolves.toEqual([6899]);
    expect(api.downloads).toEqual([6899, 6899]);
  });

  it('tells no version for a catalogue that is not kept', async () => {
    const { cache } = setUp();

    await expect(cachedGameVersion(cache, CACHE_KEY)).resolves.toBeUndefined();
  });
});

describe('cachedCatalogue: parsing of the cache row', () => {
  it('parses an unchanged row once, and gives back the same entries', async () => {
    const { read } = setUp();
    const downloaded = await read();
    const parse = vi.spyOn(JSON, 'parse');

    const first = await read();
    const second = await read();

    // The first read parses the row the download wrote; the second finds it unchanged.
    expect(parse).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(second).toEqual(downloaded);
    parse.mockRestore();
  });

  it('parses the row again once someone else wrote it', async () => {
    const { read, cache, clock } = setUp();
    await read();
    await read();
    // Another writer keeps another catalogue under the key, of the same version and later.
    await cache.put(CACHE_KEY, {
      payloadJson: JSON.stringify({ gameVersion: 6899, entries: [42] }),
      fetchedAt: clock.now + 1,
      expiresAt: clock.now + 7 * DAY,
    });
    clock.now += 2;

    await expect(read()).resolves.toEqual([42]);
  });
});
