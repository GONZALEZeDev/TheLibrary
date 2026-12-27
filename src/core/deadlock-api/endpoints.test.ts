/**
 * Tests of the deadlock-api endpoint descriptors and request rules.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { testAccountId, testMatchId } from '../../test/test-data';
import { ANY_LENGTH_WINDOW } from '../analysis/cohort';
import { parseAccountId } from '../domain/account';
import { PAIGE_HERO_ID } from '../domain/hero';
import {
  apiLanguage,
  clientVersionsRequest,
  heroBuildRequest,
  heroBuildStatsRequest,
  heroMatchupsRequest,
  itemImbuesRequest,
  heroDetailRequest,
  heroSampleRequest,
  heroesRequest,
  itemDetailRequest,
  itemStatsRequest,
  counterItemStatsRequest,
  itemRatesRequest,
  heroAveragesRequest,
  itemsRequest,
  matchHistoryRequest,
  mapRequest,
  matchMetadataRequest,
  metricBenchmarkRequest,
  performanceCurveRequest,
  playerRankRequest,
  opponentItemsRequest,
  popularItemsRequest,
  ranksRequest,
  redactAccountIds,
  steamProfileRequest,
  userAgent,
  type CohortQuery,
} from './endpoints';

/** An account id for the tests. */
const ACCOUNT_ID = parseAccountId(123456789) ?? expect.unreachable();

/**
 * A community cohort query: Paige, since a UTC midnight, matches of 25 to 30 minutes, without a
 * badge range (all ranks).
 */
const ALL_RANKS_COHORT: CohortQuery = {
  heroId: PAIGE_HERO_ID,
  sinceUnixS: 1_789_862_400,
  minDurationS: 1500,
  maxDurationS: 1799,
  badge: null,
};

/** The same cohort restricted to tier 4 (Sentinel): badges 41 to 46. */
const TIER_4_COHORT: CohortQuery = { ...ALL_RANKS_COHORT, badge: { min: 41, max: 46 } };

/** The parameters every cohort URL shares after its hero and curve parameters. */
const WINDOW_PARAMS = 'min_unix_timestamp=1789862400&min_duration_s=1500&max_duration_s=1799';

/** The badge parameters appended to a cohort URL of the tier 4. */
const TIER_4_PARAMS = '&min_average_badge=41&max_average_badge=46';

describe('matchHistoryRequest', () => {
  it('requests the full history without forcing a Steam refresh', () => {
    const request = matchHistoryRequest(ACCOUNT_ID);

    expect(request.url).toBe('https://api.deadlock-api.com/v1/players/123456789/match-history');
    expect(request.url).not.toContain('force_refetch');
    expect(request.family).toBe('history');
  });

  it('describes itself by a template that contains no account id', () => {
    expect(matchHistoryRequest(ACCOUNT_ID).endpoint).toBe('/v1/players/{account_id}/match-history');
  });
});

describe('heroesRequest', () => {
  it('requests the active heroes in English', () => {
    const request = heroesRequest();

    expect(request.url).toBe(
      'https://api.deadlock-api.com/v1/assets/heroes?language=english&only_active=true',
    );
    expect(request.endpoint).toBe('/v1/assets/heroes');
    expect(request.family).toBe('assets');
  });
});

describe('mapRequest', () => {
  it('requests the map layout without a language parameter', () => {
    const request = mapRequest();

    expect(request.url).toBe('https://api.deadlock-api.com/v1/assets/map');
    expect(request.endpoint).toBe('/v1/assets/map');
    expect(request.family).toBe('assets');
  });
});

describe('apiLanguage', () => {
  it('names the UI languages the way deadlock-api does', () => {
    expect(apiLanguage('en')).toBe('english');
    expect(apiLanguage('fr')).toBe('french');
  });
});

describe('heroDetailRequest and itemDetailRequest', () => {
  it('requests one hero in the given language', () => {
    expect(heroDetailRequest(PAIGE_HERO_ID, 'french')).toEqual({
      url: 'https://api.deadlock-api.com/v1/assets/heroes/67?language=french',
      endpoint: '/v1/assets/heroes/{hero_id}',
      family: 'assets',
    });
  });

  it('requests one item by its class name in the given language', () => {
    expect(itemDetailRequest('ability_bookworm_dragonfire', 'english')).toEqual({
      url: 'https://api.deadlock-api.com/v1/assets/items/ability_bookworm_dragonfire?language=english',
      endpoint: '/v1/assets/items/{class_name}',
      family: 'assets',
    });
  });

  it('escapes a class name that is not a plain identifier', () => {
    expect(itemDetailRequest('a/b?c', 'english').url).toBe(
      'https://api.deadlock-api.com/v1/assets/items/a%2Fb%3Fc?language=english',
    );
  });
});

describe('itemsRequest and ranksRequest', () => {
  it('builds the item and rank requests', () => {
    // The whole item list (abilities, weapons and shop items) and the rank tiers, both in English.
    expect(itemsRequest()).toEqual({
      url: 'https://api.deadlock-api.com/v1/assets/items?language=english',
      endpoint: '/v1/assets/items',
      family: 'assets',
    });
    expect(ranksRequest()).toEqual({
      url: 'https://api.deadlock-api.com/v1/assets/ranks?language=english',
      endpoint: '/v1/assets/ranks',
      family: 'assets',
    });
  });

  it('carry no identifier: the path is the logged template', () => {
    for (const request of [itemsRequest(), ranksRequest()]) {
      expect(new URL(request.url).pathname).toBe(request.endpoint);
    }
  });
});

describe('itemsRequest of a language and a game version', () => {
  it('asks for the items of a game version, in English by default', () => {
    expect(itemsRequest({ clientVersion: 6899 }).url).toBe(
      'https://api.deadlock-api.com/v1/assets/items?language=english&client_version=6899',
    );
  });

  it('asks for the items in another language, at the latest version when none is given', () => {
    expect(itemsRequest({ language: 'french' }).url).toBe(
      'https://api.deadlock-api.com/v1/assets/items?language=french',
    );
    expect(itemsRequest({ language: 'french', clientVersion: null }).url).toBe(
      'https://api.deadlock-api.com/v1/assets/items?language=french',
    );
  });
});

describe('clientVersionsRequest', () => {
  it('asks for the game versions deadlock-api knows', () => {
    expect(clientVersionsRequest()).toEqual({
      url: 'https://api.deadlock-api.com/v1/assets/client-versions',
      endpoint: '/v1/assets/client-versions',
      family: 'assets',
    });
  });
});

describe('matchMetadataRequest', () => {
  it('asks for a match detail without the Steam fallback', () => {
    const request = matchMetadataRequest(testMatchId(100000001));

    expect(request).toEqual({
      url: 'https://api.deadlock-api.com/v1/matches/100000001/metadata?disable_steam=true',
      endpoint: '/v1/matches/{match_id}/metadata',
      family: 'metadata',
    });
  });
});

describe('steamProfileRequest', () => {
  it('asks for the Steam profile of one account', () => {
    expect(steamProfileRequest(ACCOUNT_ID, false)).toEqual({
      url: 'https://api.deadlock-api.com/v1/players/steam?account_ids=123456789',
      endpoint: '/v1/players/steam',
      family: 'profile',
    });
    expect(steamProfileRequest(ACCOUNT_ID, true)).toEqual({
      url: 'https://api.deadlock-api.com/v1/players/steam?account_ids=123456789&refresh=true',
      endpoint: '/v1/players/steam',
      family: 'profile',
    });
  });

  it('never logs the account id of a profile request', () => {
    // The endpoint template is what the logs carry; the URL only reaches a log through an error
    // message, which goes through `redactAccountIds` first.
    for (const refresh of [false, true]) {
      const request = steamProfileRequest(ACCOUNT_ID, refresh);

      expect(request.endpoint).not.toContain(String(ACCOUNT_ID));
      expect(redactAccountIds(request.url)).not.toContain(String(ACCOUNT_ID));
    }
  });
});

describe('metricBenchmarkRequest', () => {
  it('asks for the metric distribution of a hero over a duration window, all ranks', () => {
    expect(metricBenchmarkRequest(ALL_RANKS_COHORT)).toEqual({
      url: `https://api.deadlock-api.com/v1/analytics/player-stats/metrics?hero_ids=67&game_mode=normal&${WINDOW_PARAMS}`,
      endpoint: '/v1/analytics/player-stats/metrics',
      family: 'analytics',
    });
  });

  it('appends the badge range of a rank tier after the duration window', () => {
    expect(metricBenchmarkRequest(TIER_4_COHORT).url).toBe(
      `https://api.deadlock-api.com/v1/analytics/player-stats/metrics?hero_ids=67&game_mode=normal&${WINDOW_PARAMS}${TIER_4_PARAMS}`,
    );
  });
});

describe('performanceCurveRequest', () => {
  it('asks for the curves in absolute game times, all ranks', () => {
    expect(performanceCurveRequest(ALL_RANKS_COHORT)).toEqual({
      url: `https://api.deadlock-api.com/v1/analytics/player-performance-curve?hero_ids=67&game_mode=normal&resolution=0&${WINDOW_PARAMS}`,
      endpoint: '/v1/analytics/player-performance-curve',
      family: 'analytics',
    });
  });

  it('appends the badge range of a rank tier after the duration window', () => {
    expect(performanceCurveRequest(TIER_4_COHORT).url).toBe(
      `https://api.deadlock-api.com/v1/analytics/player-performance-curve?hero_ids=67&game_mode=normal&resolution=0&${WINDOW_PARAMS}${TIER_4_PARAMS}`,
    );
  });
});

describe('heroSampleRequest', () => {
  it('asks for the per-hero sample without any hero filter, all ranks', () => {
    const request = heroSampleRequest(ALL_RANKS_COHORT);

    expect(request).toEqual({
      url: `https://api.deadlock-api.com/v1/analytics/hero-stats?game_mode=normal&${WINDOW_PARAMS}`,
      endpoint: '/v1/analytics/hero-stats',
      family: 'analytics',
    });
    expect(request.url).not.toContain('hero_id');
  });

  it('appends the badge range of a rank tier after the duration window', () => {
    expect(heroSampleRequest(TIER_4_COHORT).url).toBe(
      `https://api.deadlock-api.com/v1/analytics/hero-stats?game_mode=normal&${WINDOW_PARAMS}${TIER_4_PARAMS}`,
    );
  });
});

describe('itemStatsRequest', () => {
  /** The cohort of the item statistics: every match length, whatever the caller's duration window. */
  const ANY_LENGTH_COHORT: CohortQuery = {
    ...ALL_RANKS_COHORT,
    minDurationS: ANY_LENGTH_WINDOW.minS,
    maxDurationS: ANY_LENGTH_WINDOW.maxS,
  };

  /**
   * The parameters of that cohort: the period alone. A duration bound that excludes no match is not
   * sent: with one, deadlock-api computes the answer anew (20 s and more, then a 504), without it
   * the answer is ready in seconds.
   */
  const ANY_LENGTH_PARAMS = 'min_unix_timestamp=1789862400';

  it('builds the item-stats request with the minute buckets', () => {
    // `bucket=game_time_min` splits every item by the minute it was bought; `min_matches=1` keeps
    // the minutes the API would drop by default (it hides every group of fewer than 20 purchases).
    expect(itemStatsRequest(ANY_LENGTH_COHORT)).toEqual({
      url: `https://api.deadlock-api.com/v1/analytics/item-stats?hero_ids=67&game_mode=normal&bucket=game_time_min&min_matches=1&${ANY_LENGTH_PARAMS}`,
      endpoint: '/v1/analytics/item-stats',
      family: 'analytics',
    });
  });

  it('appends the badge range of a rank tier after the duration window', () => {
    expect(itemStatsRequest({ ...ANY_LENGTH_COHORT, badge: { min: 41, max: 46 } }).url).toBe(
      `https://api.deadlock-api.com/v1/analytics/item-stats?hero_ids=67&game_mode=normal&bucket=game_time_min&min_matches=1&${ANY_LENGTH_PARAMS}${TIER_4_PARAMS}`,
    );
  });

  it('leaves out the bound of the shortest and of the longest window, which excludes no match', () => {
    expect(
      itemStatsRequest({ ...ALL_RANKS_COHORT, minDurationS: 0, maxDurationS: 1_199 }).url,
    ).toMatch(/&min_unix_timestamp=1789862400&max_duration_s=1199$/);
    expect(
      itemStatsRequest({ ...ALL_RANKS_COHORT, minDurationS: 2_700, maxDurationS: 7_000 }).url,
    ).toMatch(/&min_unix_timestamp=1789862400&min_duration_s=2700$/);
  });

  it('sends the duration window of the query', () => {
    // The builder has no window of its own: the caller decides (the review passes every length).
    expect(itemStatsRequest(ALL_RANKS_COHORT).url).toContain(`&${WINDOW_PARAMS}`);
  });
});

describe('purchase review requests', () => {
  /** A cohort of every match length at tier 4, as the purchase review asks for. */
  const TIER_4_ANY_LENGTH: CohortQuery = {
    ...ALL_RANKS_COHORT,
    minDurationS: ANY_LENGTH_WINDOW.minS,
    maxDurationS: ANY_LENGTH_WINDOW.maxS,
    badge: { min: 41, max: 46 },
  };

  /** The parameters of that cohort. */
  const PARAMS = `min_unix_timestamp=1789862400${TIER_4_PARAMS}`;

  it('asks for the purchases of each item against each enemy hero', () => {
    expect(counterItemStatsRequest(TIER_4_ANY_LENGTH)).toEqual({
      url: `https://api.deadlock-api.com/v1/analytics/item-stats?hero_ids=67&game_mode=normal&bucket=enemy_hero&${PARAMS}`,
      endpoint: '/v1/analytics/item-stats',
      family: 'analytics',
    });
  });

  it('asks for the purchases of each item, and of the players who bought an item', () => {
    expect(itemRatesRequest(TIER_4_ANY_LENGTH, null).url).toBe(
      `https://api.deadlock-api.com/v1/analytics/item-stats?hero_ids=67&game_mode=normal&${PARAMS}`,
    );
    expect(itemRatesRequest(TIER_4_ANY_LENGTH, 690_458_959).url).toBe(
      `https://api.deadlock-api.com/v1/analytics/item-stats?hero_ids=67&game_mode=normal&include_item_ids=690458959&${PARAMS}`,
    );
  });

  it('asks for the statistics of every hero of the cohort', () => {
    expect(heroAveragesRequest(TIER_4_ANY_LENGTH)).toEqual({
      url: `https://api.deadlock-api.com/v1/analytics/hero-stats?game_mode=normal&${PARAMS}`,
      endpoint: '/v1/analytics/hero-stats',
      family: 'analytics',
    });
  });
});

describe('cohort requests', () => {
  it('carry a hero, a date, a duration window and a badge range, nothing else', () => {
    // Community requests are anonymous: no account id, no match id, no player data.
    const allowed = new Set([
      'hero_ids',
      'game_mode',
      'resolution',
      'bucket',
      'min_matches',
      'min_unix_timestamp',
      'min_duration_s',
      'max_duration_s',
      'min_average_badge',
      'max_average_badge',
    ]);

    for (const request of [
      metricBenchmarkRequest(TIER_4_COHORT),
      performanceCurveRequest(TIER_4_COHORT),
      heroSampleRequest(TIER_4_COHORT),
      itemStatsRequest(TIER_4_COHORT),
    ]) {
      const names = [...new URL(request.url).searchParams.keys()];

      expect(names.filter((name) => !allowed.has(name))).toEqual([]);
      // The path holds no identifier: it is its own logged template.
      expect(new URL(request.url).pathname).toBe(request.endpoint);
    }
  });
});

describe('playerRankRequest', () => {
  it('asks for the rank of one account', () => {
    expect(playerRankRequest(testAccountId(1000001))).toEqual({
      url: 'https://api.deadlock-api.com/v1/players/1000001/rank',
      endpoint: '/v1/players/{account_id}/rank',
      family: 'rank',
    });
  });

  it('never logs the account id of a rank request', () => {
    const accountId = testAccountId(1000001);
    const request = playerRankRequest(accountId);

    expect(request.endpoint).not.toContain(String(accountId));
    expect(redactAccountIds(request.url)).toBe(
      'https://api.deadlock-api.com/v1/players/{account_id}/rank',
    );
  });
});

describe('userAgent', () => {
  it('names the app, its version and its repository', () => {
    expect(userAgent('0.1.0')).toBe(
      'TheLibrary/0.1.0 (+https://github.com/GONZALEZeDev/TheLibrary)',
    );
  });
});

describe('redactAccountIds', () => {
  it('replaces the account id of a player path', () => {
    expect(
      redactAccountIds(
        'error sending request for url (https://api.deadlock-api.com/v1/players/123456789/match-history)',
      ),
    ).toBe(
      'error sending request for url (https://api.deadlock-api.com/v1/players/{account_id}/match-history)',
    );
  });

  it('replaces account ids passed as query parameters', () => {
    expect(redactAccountIds('/v1/players/steam?account_ids=12,34&x=1')).toBe(
      '/v1/players/steam?account_ids={account_id}&x=1',
    );
    expect(redactAccountIds('?account_id=42')).toBe('?account_id={account_id}');
  });

  it('leaves other numbers alone', () => {
    expect(redactAccountIds('/v1/matches/123/metadata timed out after 15000 ms')).toBe(
      '/v1/matches/123/metadata timed out after 15000 ms',
    );
  });
});

describe('heroBuildStatsRequest', () => {
  it('asks for the build statistics of the hero since the start of the period', () => {
    expect(heroBuildStatsRequest(PAIGE_HERO_ID, 1796083200)).toEqual({
      url: 'https://api.deadlock-api.com/v1/analytics/hero-build-stats?hero_ids=67&min_unix_timestamp=1796083200',
      endpoint: '/v1/analytics/hero-build-stats',
      family: 'analytics',
    });
  });
});

describe('heroBuildRequest', () => {
  it('asks for the latest version of one build of the hero, the hero included', () => {
    expect(heroBuildRequest(PAIGE_HERO_ID, 923614)).toEqual({
      url: 'https://api.deadlock-api.com/v1/builds?hero_id=67&build_id=923614&only_latest=true',
      endpoint: '/v1/builds',
      family: 'assets',
    });
  });
});

describe('the requests of the counter pages', () => {
  const query = {
    heroId: PAIGE_HERO_ID,
    sinceUnixS: 1796083200,
    minDurationS: 0,
    maxDurationS: 7_000,
    badge: { min: 81, max: 116 },
  };

  it('asks for the matchups over every lane', () => {
    expect(heroMatchupsRequest(query)).toEqual({
      url: 'https://api.deadlock-api.com/v1/analytics/hero-counter-stats?game_mode=normal&same_lane_filter=false&min_unix_timestamp=1796083200&min_average_badge=81&max_average_badge=116',
      endpoint: '/v1/analytics/hero-counter-stats',
      family: 'analytics',
    });
  });

  it('asks for what the opponents of the hero buy', () => {
    expect(opponentItemsRequest(query)).toEqual({
      url: 'https://api.deadlock-api.com/v1/analytics/item-stats?enemy_hero_ids=67&game_mode=normal&min_unix_timestamp=1796083200&min_average_badge=81&max_average_badge=116',
      endpoint: '/v1/analytics/item-stats',
      family: 'analytics',
    });
  });
});

describe('itemImbuesRequest', () => {
  it('asks for the item statistics of the hero by imbued ability', () => {
    expect(itemImbuesRequest(PAIGE_HERO_ID, 1796083200)).toEqual({
      url: 'https://api.deadlock-api.com/v1/analytics/item-stats?hero_ids=67&bucket=imbued_ability&game_mode=normal&min_unix_timestamp=1796083200',
      endpoint: '/v1/analytics/item-stats',
      family: 'analytics',
    });
  });
});

describe('popularItemsRequest', () => {
  it('asks for the item statistics of the hero without any bucket', () => {
    const request = popularItemsRequest(PAIGE_HERO_ID, 1796083200);

    expect(request).toEqual({
      url: 'https://api.deadlock-api.com/v1/analytics/item-stats?hero_ids=67&game_mode=normal&min_unix_timestamp=1796083200',
      endpoint: '/v1/analytics/item-stats',
      family: 'analytics',
    });
    expect(request.url).not.toContain('bucket');
  });
});
