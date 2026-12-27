/**
 * Tests of the references of the purchase review: their download (the size of the cohort, then the
 * purchase rates, the counters and the hero averages), their cache of one day, and the style
 * reference of a build's signature.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { jsonResponse } from '../adapters/dev/fixture-http-client.adapter';
import type { FixtureHandler } from '../adapters/dev/fixture-http-client.adapter';
import type { CohortRank } from '../core/analysis/cohort';
import { MIN_COHORT_MATCHES } from '../core/analysis/insights/thresholds';
import { PAIGE_HERO_ID } from '../core/domain/hero';
import {
  failingAt,
  HERO_STATS_PATH,
  overriding,
  requestedPaths,
  setUpCommunity,
  type CommunityOptions,
} from '../test/community-test-kit';
import { testAccountId } from '../test/test-data';
import { PurchaseBenchmarkService } from './purchase-benchmark.service';

/** The time of the tests. */
const START = Date.UTC(2026, 11, 14, 15, 30, 0);
const DAY = 24 * 60 * 60_000;
const ACCOUNT_ID = testAccountId(1_000_001);
const OTHER_ACCOUNT_ID = testAccountId(2_000_001);

/** The tier above of the tests. */
const TIER_8: CohortRank = { kind: 'tier', tier: 8 };

/** Paths. */
const ITEM_STATS_PATH = '/v1/analytics/item-stats';
const MATCHUPS_PATH = '/v1/analytics/hero-counter-stats';

/** Items and heroes. */
const MYSTIC_EXPANSION = 11;
const KNOCKDOWN = 12;
const HEALBANE = 13;
const EXPRESS_SHOT = 14;
const VINDICTA = 3;
const VICTOR = 66;

/**
 * An `item-stats` row.
 *
 * @param itemId - The item.
 * @param matches - In how many matches it was bought.
 * @param bucket - The enemy hero, for the counter rows.
 * @returns The raw row.
 */
function row(itemId: number, matches: number, bucket = 0) {
  return { item_id: itemId, bucket, matches, wins: 0, losses: 0, avg_buy_time_s: 900 };
}

/**
 * What deadlock-api answers to the purchase review's requests: the matchups, the item rates (of every match, or
 * of the players who bought Express Shot, `styleMatches` matches), the counters against Vindicta and
 * Victor, and the hero statistics (which also size the cohort).
 *
 * @param styleMatches - How many matches the Express Shot players hold.
 * @returns The handler.
 */
function purchaseApi(styleMatches = 4_456): FixtureHandler {
  const items: FixtureHandler = (request) => {
    const query = new URL(request.url).searchParams;
    if (query.get('bucket') === 'enemy_hero') {
      return jsonResponse([
        row(MYSTIC_EXPANSION, 4_500, VINDICTA),
        row(KNOCKDOWN, 3_645, VINDICTA),
        row(HEALBANE, 300, VINDICTA),
        row(MYSTIC_EXPANSION, 2_000, VICTOR),
        row(HEALBANE, 1_120, VICTOR),
      ]);
    }
    if (query.get('include_item_ids') === String(EXPRESS_SHOT)) {
      return jsonResponse([
        row(EXPRESS_SHOT, styleMatches),
        row(HEALBANE, Math.round(styleMatches * 0.6)),
      ]);
    }
    return jsonResponse([
      row(MYSTIC_EXPANSION, 24_000),
      row(KNOCKDOWN, 13_920),
      row(HEALBANE, 10_320),
    ]);
  };
  const heroes: FixtureHandler = () =>
    jsonResponse([
      {
        hero_id: PAIGE_HERO_ID,
        matches: 24_000,
        total_kills: 72_000,
        total_deaths: 96_000,
        total_assists: 300_000,
        total_player_damage: 432_000_000,
        total_player_damage_taken: 360_000_000,
      },
      {
        hero_id: VINDICTA,
        matches: 10_000,
        total_kills: 70_000,
        total_deaths: 50_000,
        total_assists: 60_000,
        total_player_damage: 220_000_000,
        total_player_damage_taken: 150_000_000,
      },
    ]);
  // More matches against Vindicta than her most bought item was in: the rates are shares of these.
  const matchups: FixtureHandler = () =>
    jsonResponse([
      { hero_id: PAIGE_HERO_ID, enemy_hero_id: VINDICTA, matches_played: 5_000 },
      { hero_id: PAIGE_HERO_ID, enemy_hero_id: VICTOR, matches_played: 2_000 },
    ]);
  return overriding(
    ITEM_STATS_PATH,
    items,
    overriding(MATCHUPS_PATH, matchups, overriding(HERO_STATS_PATH, heroes)),
  );
}

/**
 * The service under test, on the community test kit.
 *
 * @param options - The handler of deadlock-api, the failures of the cache.
 * @returns The service and its environment.
 */
function setUp(options: CommunityOptions = {}) {
  const community = setUpCommunity(START, ACCOUNT_ID, { handler: purchaseApi(), ...options });
  const { api, cache, accountSource, logger, now } = community;
  const service = new PurchaseBenchmarkService({ api, cache, accountSource, logger, now });
  return { ...community, service };
}

describe('PurchaseBenchmarkService', () => {
  it('downloads the reference of a rank once and reads it back', async () => {
    const { service, http } = setUp();

    await expect(service.refresh(ACCOUNT_ID, TIER_8)).resolves.toBe('updated');
    const read = await service.read(TIER_8);

    // The hero statistics both size the cohort and give the hero averages: asked once.
    expect(requestedPaths(http)).toEqual([
      HERO_STATS_PATH,
      ITEM_STATS_PATH,
      MATCHUPS_PATH,
      ITEM_STATS_PATH,
    ]);
    if (read.kind !== 'ready') {
      return expect.unreachable('the reference is cached');
    }
    expect(read.rank).toEqual(TIER_8);
    expect(read.stale).toBe(false);
    expect(read.reference.baseline.items.get(KNOCKDOWN)?.rate).toBeCloseTo(0.58);
    // A share of the matches against her, not of the 4,500 her most bought item was in.
    expect(read.reference.againstHero.get(VINDICTA)?.items.get(KNOCKDOWN)?.rate).toBeCloseTo(0.729);
    // Against Victor, Healbane is bought in 56 % of the matches; against Vindicta (6 %) it is not kept.
    expect(read.reference.againstHero.get(VICTOR)?.items.get(HEALBANE)?.rate).toBeCloseTo(0.56);
    expect(read.reference.againstHero.get(VINDICTA)?.items.has(HEALBANE)).toBe(false);
    expect(read.reference.heroAverages.get(VINDICTA)?.kills).toBe(7);
    // A second refresh finds it fresh and asks for nothing.
    await expect(service.refresh(ACCOUNT_ID, TIER_8)).resolves.toBe('fresh');
    expect(http.requests).toHaveLength(4);
  });

  it('reads a stale reference while offline, and says it is stale', async () => {
    const { service, clock } = setUp();
    await service.refresh(ACCOUNT_ID, TIER_8);
    clock.now = START + DAY + 1;

    const read = await service.read(TIER_8);

    expect(read).toMatchObject({ kind: 'ready', stale: true });
  });

  it('answers unavailable and keeps nothing when a download fails', async () => {
    const { service } = setUp({ handler: failingAt(ITEM_STATS_PATH, purchaseApi()) });

    await expect(service.refresh(ACCOUNT_ID, TIER_8)).resolves.toBe('unavailable');
    await expect(service.read(TIER_8)).resolves.toEqual({ kind: 'missing' });
  });

  it('says when not even every rank holds enough matches', async () => {
    const small = overriding(
      HERO_STATS_PATH,
      () => jsonResponse([{ hero_id: PAIGE_HERO_ID, matches: MIN_COHORT_MATCHES - 1 }]),
      purchaseApi(),
    );
    const { service, http } = setUp({ handler: small });

    await expect(service.refresh(ACCOUNT_ID, TIER_8)).resolves.toBe('updated');

    await expect(service.read(TIER_8)).resolves.toEqual({ kind: 'no_cohort' });
    // The tier, then every rank: both too small, nothing else asked.
    expect(requestedPaths(http)).toEqual([HERO_STATS_PATH, HERO_STATS_PATH]);
  });

  it('falls back on every rank, with the hero averages of every rank', async () => {
    const full = purchaseApi();
    const tierTooSmall: FixtureHandler = (request) =>
      new URL(request.url).searchParams.has('min_average_badge')
        ? jsonResponse([{ hero_id: PAIGE_HERO_ID, matches: MIN_COHORT_MATCHES - 1 }])
        : full(request);
    const { service, http } = setUp({ handler: overriding(HERO_STATS_PATH, tierTooSmall, full) });

    await service.refresh(ACCOUNT_ID, TIER_8);
    const read = await service.read(TIER_8);

    // The tier, then every rank; the rates come from every rank, and so do the averages.
    expect(requestedPaths(http)).toEqual([
      HERO_STATS_PATH,
      HERO_STATS_PATH,
      ITEM_STATS_PATH,
      MATCHUPS_PATH,
      ITEM_STATS_PATH,
    ]);
    expect(read).toMatchObject({ kind: 'ready', rank: { kind: 'all' } });
    if (read.kind === 'ready') {
      expect(read.reference.heroAverages.get(VINDICTA)?.kills).toBe(7);
    }
  });

  it('stores nothing once the account was switched during the download', async () => {
    const { service, link } = setUp();
    const refreshing = service.refresh(ACCOUNT_ID, TIER_8);
    link.accountId = OTHER_ACCOUNT_ID;

    await expect(refreshing).resolves.toBe('unavailable');
    await expect(service.read(TIER_8)).resolves.toEqual({ kind: 'missing' });
  });

  it('shares one download between two refreshes of the same rank', async () => {
    const { service, http } = setUp();

    await Promise.all([service.refresh(ACCOUNT_ID, TIER_8), service.refresh(ACCOUNT_ID, TIER_8)]);

    expect(http.requests).toHaveLength(4);
  });

  it('downloads the rates of the players of a signature, on the rank the reference used', async () => {
    const { service, http } = setUp();
    await service.refresh(ACCOUNT_ID, TIER_8);

    await expect(service.refreshStyle(ACCOUNT_ID, TIER_8, EXPRESS_SHOT)).resolves.toBe('updated');
    const style = await service.readStyle(TIER_8, EXPRESS_SHOT);

    const last = http.requests.at(-1) ?? expect.unreachable('a style request');
    expect(new URL(last.url).searchParams.get('include_item_ids')).toBe(String(EXPRESS_SHOT));
    expect(new URL(last.url).searchParams.get('min_average_badge')).toBe('81');
    expect(style).toMatchObject({ kind: 'ready', rates: { matches: 4_456 } });
    if (style.kind === 'ready') {
      expect(style.rates.items.get(HEALBANE)?.rate).toBeCloseTo(0.6);
    }
  });

  it('cannot download a style before the reference it is cut from', async () => {
    const { service, http } = setUp();

    await expect(service.refreshStyle(ACCOUNT_ID, TIER_8, EXPRESS_SHOT)).resolves.toBe(
      'unavailable',
    );
    expect(http.requests).toHaveLength(0);
    await expect(service.readStyle(TIER_8, EXPRESS_SHOT)).resolves.toEqual({ kind: 'missing' });
  });
});
