/**
 * The deadlock-api endpoints the app calls, and the rules every request follows.
 *
 * deadlock-api (https://api.deadlock-api.com, documented by its OpenAPI document at
 * `/openapi.json`) is the only data source of the app: Valve publishes no match data API for
 * Deadlock. Each installation calls it from the user's own IP address, without any key.
 *
 * @packageDocumentation
 */
import type { AccountId } from '../domain/account';
import type { HeroId } from '../domain/hero';
import type { MatchId } from '../domain/match';
import type { Language } from '../settings/language';

/**
 * Base URL of deadlock-api. The desktop app may reach no other host: its HTTP permission
 * (`src-tauri/capabilities/default.json`) only allows this one.
 */
export const DEADLOCK_API_BASE_URL = 'https://api.deadlock-api.com';

/** Public home of the project, advertised in the User-Agent of every request. */
const REPOSITORY_URL = 'https://github.com/GONZALEZeDev/TheLibrary';

/**
 * Every request is abandoned after this delay, in milliseconds, but the community statistics (see
 * {@link requestTimeoutMs}).
 */
export const REQUEST_TIMEOUT_MS = 15_000;

/**
 * How long the community statistics are waited for, in milliseconds. deadlock-api computes them when
 * they are asked for, over a month of matches: the matchups of a tier took 5 to 13 seconds on
 * 2026-12-28. Its gateway gives up after 20 seconds with a 504, so waiting past that is of no use.
 */
export const ANALYTICS_TIMEOUT_MS = 25_000;

/**
 * Largest response body accepted, in bytes, counted once decompressed. The largest payload the app
 * downloads is the item catalogue (`itemsRequest`, about 6.5 MB on 2026-10-21, some 65 % of the
 * limit; a match detail is about 1 MB); anything bigger is malformed or hostile. Past the limit the
 * download of the item catalogue would fail for good, so the API canary watches its share.
 */
export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

/**
 * Groups of endpoints sharing a politeness budget: `history` is the match history (its Steam
 * refresh is strictly rate-limited by deadlock-api), `assets` the static game data, `metadata` the
 * detail of one match, `profile` the Steam profile of a player (name and avatar), `analytics` the
 * community statistics of a hero (all of them share one limit per IP on deadlock-api's side), `rank`
 * the rank of a player (a separate, far stricter limit).
 */
export type RequestFamily = 'history' | 'assets' | 'metadata' | 'profile' | 'analytics' | 'rank';

/**
 * How long to wait for the answer of a request.
 *
 * @param family - The family of the request.
 * @returns The delay after which the request is abandoned, in milliseconds.
 */
export function requestTimeoutMs(family: RequestFamily): number {
  return family === 'analytics' ? ANALYTICS_TIMEOUT_MS : REQUEST_TIMEOUT_MS;
}

/** A request to deadlock-api. */
export interface ApiRequest {
  /** Full URL to request. It may contain an account id: it is never logged. */
  readonly url: string;
  /**
   * Path template of the endpoint, logged instead of the URL, e.g.
   * `/v1/players/{account_id}/match-history`: the logs never contain an account id.
   */
  readonly endpoint: string;
  /** Budget the request counts against. */
  readonly family: RequestFamily;
}

/**
 * The match history of a player: every match deadlock-api knows of, all heroes, in one response
 * (the endpoint is not paginated).
 *
 * The `force_refetch` parameter is never sent: it makes deadlock-api walk Steam's pages, which is
 * limited to 1 request per hour and per IP.
 *
 * @param accountId - The player.
 * @returns The request.
 */
export function matchHistoryRequest(accountId: AccountId): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/players/${String(accountId)}/match-history`,
    endpoint: '/v1/players/{account_id}/match-history',
    family: 'history',
  };
}

/**
 * The hero catalogue, in English (owner's choice: hero names are never translated).
 *
 * `only_active=true` leaves out most heroes that cannot be played; the parser filters the few that
 * remain (see `heroes.schema.ts`).
 *
 * @returns The request.
 */
export function heroesRequest(): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/assets/heroes?language=english&only_active=true`,
    endpoint: '/v1/assets/heroes',
    family: 'assets',
  };
}

/** A language of the asset endpoints, as deadlock-api names it in the `language` parameter. */
export type ApiLanguage = 'english' | 'french';

/**
 * The language of the asset endpoints that matches a UI language.
 *
 * @param language - A language the UI is displayed in.
 * @returns Its name in the `language` parameter of deadlock-api.
 */
export function apiLanguage(language: Language): ApiLanguage {
  return language === 'fr' ? 'french' : 'english';
}

/**
 * One hero, in depth: its keywords, colours, pictures, base stats, gains per level and loadout,
 * with the texts in the given language. The hero page reads it; the hero catalogue keeps a few
 * fields of every hero instead (see {@link heroesRequest}).
 *
 * @param heroId - The hero.
 * @param language - The language of the texts (the keywords, among others).
 * @returns The request. Its endpoint is a template: the log never holds the id.
 */
export function heroDetailRequest(heroId: HeroId, language: ApiLanguage): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/assets/heroes/${String(heroId)}?language=${language}`,
    endpoint: '/v1/assets/heroes/{hero_id}',
    family: 'assets',
  };
}

/**
 * One item (an ability, a weapon or a shop item) by its class name, with its full tooltip in the
 * given language: a few kilobytes instead of the whole catalogue (see {@link itemsRequest}).
 *
 * @param className - The class name of the item, e.g. `ability_bookworm_dragonfire`. It is escaped:
 *   the class names come from a download, and none may change the path of the request.
 * @param language - The language of the texts (descriptions, labels).
 * @returns The request.
 */
export function itemDetailRequest(className: string, language: ApiLanguage): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/assets/items/${encodeURIComponent(className)}?language=${language}`,
    endpoint: '/v1/assets/items/{class_name}',
    family: 'assets',
  };
}

/** What {@link itemsRequest} may be asked for. */
export interface ItemsRequestOptions {
  /** The language of the texts (names, labels, descriptions); English by default. */
  readonly language?: ApiLanguage;
  /**
   * The game version the catalogue is asked for, as `/v1/assets/client-versions` lists it; the
   * latest version deadlock-api knows when left out or `null`.
   */
  readonly clientVersion?: number | null;
}

/**
 * The item catalogue: every ability, weapon and shop item of the game, which names and illustrates
 * the damage sources and the final build of a match, and gives the cards of the Builds tab.
 *
 * The answer is large (about 6.5 MB, 0.5 MB compressed on the wire) because it carries the full
 * tooltips; the parsers reduce it to the few fields the app keeps (see `assets.schema.ts` and
 * `item-tooltip.schema.ts`). The endpoint has no filter that would shrink it. Asked for a game
 * version, it gives the items of that patch: the app keeps the version with the catalogue, and
 * downloads the catalogue again when a new version comes out.
 *
 * @param options - The language and the game version; English and the latest version by default.
 * @returns The request.
 */
export function itemsRequest(options: ItemsRequestOptions = {}): ApiRequest {
  const { language = 'english', clientVersion = null } = options;
  const version = clientVersion === null ? '' : `&client_version=${String(clientVersion)}`;
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/assets/items?language=${language}${version}`,
    endpoint: '/v1/assets/items',
    family: 'assets',
  };
}

/**
 * The game versions deadlock-api holds the game data of, oldest first: the last one is the current
 * patch. The answer is small (about 4.5 KB) and deadlock-api caches it for an hour; comparing its
 * last version with the one a catalogue was downloaded for tells whether a game update came out
 * since.
 *
 * @returns The request.
 */
export function clientVersionsRequest(): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/assets/client-versions`,
    endpoint: '/v1/assets/client-versions',
    family: 'assets',
  };
}

/**
 * The rank catalogue, in English: the twelve tiers (Obscurus to Eternus) with their names and
 * badges.
 *
 * @returns The request.
 */
export function ranksRequest(): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/assets/ranks?language=english`,
    endpoint: '/v1/assets/ranks',
    family: 'assets',
  };
}

/**
 * The map of the game: the minimap picture, the world radius, the objective positions and the zip
 * lines. It is the same for every match and has no language parameter.
 *
 * @returns The request.
 */
export function mapRequest(): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/assets/map`,
    endpoint: '/v1/assets/map',
    family: 'assets',
  };
}

/**
 * The detail of one match (players, items, damage and healing over time): the full payload the
 * app archives.
 *
 * `disable_steam=true` is always sent. Without it, a match deadlock-api does not hold makes the API
 * ask Steam for it, and that fallback is budgeted at 3 requests per hour and per IP: once the
 * budget is spent, the API answers 503 "Steam is busy" with a `Retry-After` of about 30 minutes
 * (1807 s observed on a single such call). With the parameter, the API never asks Steam: a match it
 * does not hold is answered with a plain 404, and the Steam budget of the user's IP stays untouched.
 * The detail queue relies on that 404 (`not_found` in `api-response.ts`): it takes it for a match
 * the API may not have collected yet, counts it as a failed attempt and tries the match again
 * later, giving up at the sixth.
 *
 * @param matchId - The match.
 * @returns The request.
 */
export function matchMetadataRequest(matchId: MatchId): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/matches/${String(matchId)}/metadata?disable_steam=true`,
    endpoint: '/v1/matches/{match_id}/metadata',
    family: 'metadata',
  };
}

/**
 * The Steam profile of one player (persona name and avatar), as deadlock-api knows it.
 *
 * The endpoint takes a list of account ids, but the app only ever asks for the one account it is
 * signed in with. An unknown player is not an error: deadlock-api answers `200` with an empty list
 * `[]`, never a 404, so the caller must treat an empty list as "no profile" rather than as a failure.
 *
 * With `refresh`, the API fetches the profile from Steam again instead of answering from its cache.
 * That path is strictly limited by deadlock-api (3 requests a minute and 15 an hour per IP), so the
 * app budgets it far below the limit (see `PROFILE_REFRESH_RATE_LIMIT`).
 *
 * @param accountId - The player.
 * @param refresh - Whether to ask deadlock-api to read the profile from Steam again.
 * @returns The request.
 */
export function steamProfileRequest(accountId: AccountId, refresh: boolean): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/players/steam?account_ids=${String(accountId)}${refresh ? '&refresh=true' : ''}`,
    endpoint: '/v1/players/steam',
    family: 'profile',
  };
}

/**
 * The community a match is compared with: the matches of one hero, over a recent period, within a
 * match-duration window and, for a ranked comparison, within a rank tier.
 *
 * It holds nothing about the player: a community request carries a hero, a date, a duration window
 * and a badge range, never an account id nor a match id.
 */
export interface CohortQuery {
  /** Hero whose players form the community (Paige for every comparison of the app). */
  readonly heroId: HeroId;
  /**
   * Start of the period, in Unix seconds: only the matches played since then count. deadlock-api
   * floors it to the hour, so the caller passes a UTC midnight: the URL then stays the same all day
   * and the answer can be reused until the next one.
   */
  readonly sinceUnixS: number;
  /** Shortest match of the community, in seconds (inclusive). */
  readonly minDurationS: number;
  /**
   * Longest match of the community, in seconds (inclusive). With {@link CohortQuery.minDurationS} it
   * bounds a window of a few minutes, because most metrics are per-match totals that grow with the
   * length of the match: a 25-minute match is never compared with a 45-minute one.
   */
  readonly maxDurationS: number;
  /**
   * Range of the match average badge (inclusive), e.g. `{ min: 41, max: 46 }` for tier 4, or `null`
   * for every rank. The average badge only exists for ranked matches, so a range keeps ranked
   * matches only, and a `null` range also admits the matches without a badge.
   */
  readonly badge: { readonly min: number; readonly max: number } | null;
}

/**
 * A match length no match reaches, in seconds: a longest duration from it on excludes no match.
 * It is the upper bound of the analysis's longest duration window and of its window of every length.
 */
const NO_MATCH_LASTS_S = 7_000;

/**
 * Whether a community only holds matches of some lengths.
 *
 * @param query - The community.
 * @returns `false` when neither bound of its duration window excludes a match.
 */
export function boundsDuration(query: CohortQuery): boolean {
  return query.minDurationS > 0 || query.maxDurationS < NO_MATCH_LASTS_S;
}

/**
 * The query parameters every community request shares once its own ones are written: the period,
 * the duration window and, when the cohort has one, the badge range. They always come in this order
 * so that two requests of the same cohort produce the same URL.
 *
 * A bound of the duration window that excludes no match (a shortest duration of 0, a longest one
 * from {@link NO_MATCH_LASTS_S}) is left out: the answer is the same, and deadlock-api answers a
 * request without duration bounds in seconds, while any bound makes it compute the answer anew
 * (20 s and more for `hero-stats`, which its gateway then cuts with a 504).
 *
 * @param query - The community.
 * @returns The parameters, without a leading `?` or `&`.
 */
function cohortFilters(query: CohortQuery): string {
  const bounds = [
    query.minDurationS > 0 ? `&min_duration_s=${String(query.minDurationS)}` : '',
    query.maxDurationS < NO_MATCH_LASTS_S ? `&max_duration_s=${String(query.maxDurationS)}` : '',
  ].join('');
  const period = `min_unix_timestamp=${String(query.sinceUnixS)}${bounds}`;
  const { badge } = query;
  return badge === null
    ? period
    : `${period}&min_average_badge=${String(badge.min)}&max_average_badge=${String(badge.max)}`;
}

/**
 * The distribution of every per-player metric (its percentile points) among the players of a hero in
 * a community: the reference a metric of a match is placed on.
 *
 * `hero_ids` restricts the statistics to the hero. `game_mode=normal` matches what the app archives
 * (the normal mode only), so a match is never compared with another kind of game. The period, the
 * duration window and the badge range come from the community (see {@link CohortQuery}).
 *
 * All the analytics endpoints share one limit of 200 requests per minute and per IP on
 * deadlock-api's side, which `ANALYTICS_RATE_LIMIT` stays far below.
 *
 * @param query - The community.
 * @returns The request.
 */
export function metricBenchmarkRequest(query: CohortQuery): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/player-stats/metrics?hero_ids=${String(query.heroId)}&game_mode=normal&${cohortFilters(query)}`,
    endpoint: '/v1/analytics/player-stats/metrics',
    family: 'analytics',
  };
}

/**
 * The performance curves (how a stat grows over the match) of the players of a hero in a community:
 * the reference of the metrics that are read at a moment of the match.
 *
 * `resolution=0` asks for absolute game times instead of percentage buckets of the match: the
 * points come at 180, 360, 540, 720 and 900 seconds, then every 300 seconds. A point then means the
 * same moment whatever the length of the match, whereas a percentage bucket stands for a different
 * moment in a 25-minute and in a 45-minute match. The other parameters are those of
 * {@link metricBenchmarkRequest}.
 *
 * @param query - The community.
 * @returns The request.
 */
export function performanceCurveRequest(query: CohortQuery): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/player-performance-curve?hero_ids=${String(query.heroId)}&game_mode=normal&resolution=0&${cohortFilters(query)}`,
    endpoint: '/v1/analytics/player-performance-curve',
    family: 'analytics',
  };
}

/**
 * The statistics of every hero in a duration window and a badge range: the sample the comparison
 * rests on, i.e. how many matches the community of the hero holds. It is not asked for a community
 * that only holds matches of some lengths ({@link boundsDuration}): deadlock-api no longer answers
 * that one in time.
 *
 * This endpoint has no hero filter and answers one row per hero, so `hero_ids` is not sent and the
 * builder ignores `query.heroId`: the parser keeps the row of the hero it needs. The other
 * parameters are those of {@link metricBenchmarkRequest}.
 *
 * @param query - The community; its hero is not sent.
 * @returns The request.
 */
export function heroSampleRequest(query: CohortQuery): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/hero-stats?game_mode=normal&${cohortFilters(query)}`,
    endpoint: '/v1/analytics/hero-stats',
    family: 'analytics',
  };
}

/**
 * The purchases of every shop item by minute of the game, among the players of a hero in a
 * community: how many bought each item in each minute, which tells when a rank tier buys an item.
 *
 * `bucket=game_time_min` splits the answer by the minute of the purchase (bucket 14 is 14:00 to
 * 14:59). `min_matches=1` keeps every group: without it the API leaves out each (item, minute) pair
 * with fewer than 20 purchases, which erases the early and late tails of the distribution of a
 * rarely bought item. The other parameters are those of {@link metricBenchmarkRequest}; the caller
 * puts the bounds of the duration window it wants in the query (the review passes every length).
 *
 * @param query - The community.
 * @returns The request.
 */
export function itemStatsRequest(query: CohortQuery): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/item-stats?hero_ids=${String(query.heroId)}&game_mode=normal&bucket=game_time_min&min_matches=1&${cohortFilters(query)}`,
    endpoint: '/v1/analytics/item-stats',
    family: 'analytics',
  };
}

/**
 * Request the purchases of each item by the players of a cohort, in the matches against each enemy
 * hero: one row per item and per enemy hero (`bucket=enemy_hero`), which tells what Paige players buy
 * against a hero. The purchase review asks it once per rank, for every match length.
 *
 * @param query - The cohort: the hero, the period, the window and the badge range.
 * @returns The request (analytics budget).
 */
export function counterItemStatsRequest(query: CohortQuery): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/item-stats?hero_ids=${String(query.heroId)}&game_mode=normal&bucket=enemy_hero&${cohortFilters(query)}`,
    endpoint: '/v1/analytics/item-stats',
    family: 'analytics',
  };
}

/**
 * Request the purchases of each item by the players of a cohort, one row per item, optionally only
 * among the players who bought a given item (the "players who built like you" of the purchase
 * review, whose build has that item as its signature).
 *
 * @param query - The cohort: the hero, the period, the window and the badge range.
 * @param includeItemId - Only the matches in which this item was bought, or `null` for all of them.
 * @returns The request (analytics budget).
 */
export function itemRatesRequest(query: CohortQuery, includeItemId: number | null): ApiRequest {
  const include = includeItemId === null ? '' : `include_item_ids=${String(includeItemId)}&`;
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/item-stats?hero_ids=${String(query.heroId)}&game_mode=normal&${include}${cohortFilters(query)}`,
    endpoint: '/v1/analytics/item-stats',
    family: 'analytics',
  };
}

/**
 * How many matches each hero played against each other hero in a cohort's period and ranks: one row
 * per pair of heroes.
 *
 * `same_lane_filter=false` matters: deadlock-api otherwise counts the opponents of the same lane
 * only, about a third of the matches two heroes meet in.
 *
 * @param query - The cohort: the period, the window and the badge range (the hero is not sent: the
 *   endpoint has no such filter).
 * @returns The request (analytics budget).
 */
export function heroMatchupsRequest(query: CohortQuery): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/hero-counter-stats?game_mode=normal&same_lane_filter=false&${cohortFilters(query)}`,
    endpoint: '/v1/analytics/hero-counter-stats',
    family: 'analytics',
  };
}

/**
 * The purchases of the opponents of a hero in a cohort: one row per item, with the players who
 * bought it in a match against the hero.
 *
 * @param query - The cohort: the hero faced, the period, the window and the badge range.
 * @returns The request (analytics budget).
 */
export function opponentItemsRequest(query: CohortQuery): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/item-stats?enemy_hero_ids=${String(query.heroId)}&game_mode=normal&${cohortFilters(query)}`,
    endpoint: '/v1/analytics/item-stats',
    family: 'analytics',
  };
}

/**
 * Request the statistics of every hero of a cohort (`hero-stats`): their totals of kills, deaths,
 * assists, damage dealt and taken, which the purchase review turns into what each hero usually does
 * at a rank. It is the endpoint of {@link heroSampleRequest}; the name is apart so that each reader
 * keeps its own request.
 *
 * @param query - The cohort: the period, the window and the badge range (the hero is not sent).
 * @returns The request (analytics budget).
 */
export function heroAveragesRequest(query: CohortQuery): ApiRequest {
  return heroSampleRequest(query);
}

/**
 * The statistics of the builds of a hero since a moment: for each build, how many matches it was
 * played in and how many it won. This is how the Builds tab knows which builds are the most played.
 *
 * The build of a match is the one the player had selected when the match started, and deadlock-api
 * only knows it for the matches whose replay it analysed: a build is counted as chosen, whether the
 * player followed it or not. The endpoint has no game mode parameter (its default is ranked and
 * unranked matches).
 *
 * @param heroId - The hero.
 * @param sinceUnixS - Start of the period, in Unix seconds. The caller passes a UTC midnight, so
 *   that the URL stays the same all day and deadlock-api can answer from its cache.
 * @returns The request.
 */
export function heroBuildStatsRequest(heroId: HeroId, sinceUnixS: number): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/hero-build-stats?hero_ids=${String(heroId)}&min_unix_timestamp=${String(sinceUnixS)}`,
    endpoint: '/v1/analytics/hero-build-stats',
    family: 'analytics',
  };
}

/**
 * The Steam profiles of the authors of some builds, read for their persona names: one request for
 * all of them (`account_ids` takes a comma-separated list).
 *
 * These are other players' accounts, shown in the game beside their builds. Like the build itself,
 * the request counts against the asset budget (it reads what deadlock-api keeps, never Steam: no
 * `refresh`), not against the budget of the player's own profile.
 *
 * @param accountIds - The authors, at least one.
 * @returns The request.
 */
export function buildAuthorsRequest(accountIds: readonly number[]): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/players/steam?account_ids=${accountIds.map(String).join(',')}`,
    endpoint: '/v1/players/steam',
    family: 'assets',
  };
}

/**
 * The latest version of one build of a hero: its name, description and item categories.
 *
 * The hero is mandatory: build ids are only unique for a hero, and the same id asked without it can
 * answer the build of another hero. The answer is a list, empty when the build was deleted or
 * hidden. deadlock-api serves it from its own database, so the request counts against the asset
 * budget like the other plain reads of game data.
 *
 * @param heroId - The hero the build is for.
 * @param buildId - The build.
 * @returns The request.
 */
export function heroBuildRequest(heroId: HeroId, buildId: number): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/builds?hero_id=${String(heroId)}&build_id=${String(buildId)}&only_latest=true`,
    endpoint: '/v1/builds',
    family: 'assets',
  };
}

/**
 * The purchases of every shop item by the players of a hero since a moment, all minutes of the match
 * together: for each item, the number of matches it was bought in. Divided by the matches of the
 * hero, it gives how popular the item is.
 *
 * Unlike {@link itemStatsRequest}, no bucket is sent: one row per item. `game_mode=normal` keeps the
 * normal mode only, like every other community request of the app.
 *
 * @param heroId - The hero.
 * @param sinceUnixS - Start of the period, in Unix seconds (a UTC midnight, see
 *   {@link heroBuildStatsRequest}).
 * @returns The request.
 */
export function popularItemsRequest(heroId: HeroId, sinceUnixS: number): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/item-stats?hero_ids=${String(heroId)}&game_mode=normal&min_unix_timestamp=${String(sinceUnixS)}`,
    endpoint: '/v1/analytics/item-stats',
    family: 'analytics',
  };
}

/**
 * The abilities the players of a hero imbued their items into since a moment: one row per item and
 * ability, with the matches it was done in. It tells the usual imbue of a popular item.
 *
 * @param heroId - The hero.
 * @param sinceUnixS - Start of the period, in Unix seconds (a UTC midnight, see
 *   {@link heroBuildStatsRequest}).
 * @returns The request.
 */
export function itemImbuesRequest(heroId: HeroId, sinceUnixS: number): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/analytics/item-stats?hero_ids=${String(heroId)}&bucket=imbued_ability&game_mode=normal&min_unix_timestamp=${String(sinceUnixS)}`,
    endpoint: '/v1/analytics/item-stats',
    family: 'analytics',
  };
}

/**
 * The rank of one player: the badge the player had at the end of the latest ranked match.
 *
 * It tells which tier to compare an unranked match with. deadlock-api limits this endpoint to 20
 * requests a minute and per IP, and the app needs one a day (see `RANK_RATE_LIMIT`).
 *
 * @param accountId - The player.
 * @returns The request.
 */
export function playerRankRequest(accountId: AccountId): ApiRequest {
  return {
    url: `${DEADLOCK_API_BASE_URL}/v1/players/${String(accountId)}/rank`,
    endpoint: '/v1/players/{account_id}/rank',
    family: 'rank',
  };
}

/**
 * The User-Agent sent with every request, so that deadlock-api's maintainers can identify the app
 * and reach its authors.
 *
 * @param appVersion - Version of the app, e.g. `0.1.0`.
 * @returns The header value, e.g. `TheLibrary/0.1.0 (+https://github.com/GONZALEZeDev/TheLibrary)`.
 */
export function userAgent(appVersion: string): string {
  return `TheLibrary/${appVersion} (+${REPOSITORY_URL})`;
}

/**
 * Remove the account ids from a text before it is logged.
 *
 * Errors of the network layer can quote the URL they failed on, and the URL of the match history
 * contains the player's account id. Every `/players/<digits>` path segment and every
 * `account_id(s)=<digits>` parameter is replaced with its template.
 *
 * @param text - Any text, typically an error message.
 * @returns The text without account ids.
 */
export function redactAccountIds(text: string): string {
  return text
    .replaceAll(/\/players\/\d+/g, '/players/{account_id}')
    .replaceAll(/(account_ids?=)[\d,]+/g, '$1{account_id}');
}
