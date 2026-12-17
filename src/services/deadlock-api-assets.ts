/**
 * The requests for the static game data of deadlock-api: the catalogues (heroes, items, item
 * cards, ranks, the latest game version, the map), the entries of the hero page, and the builds with
 * the names of their authors.
 *
 * They share one budget, {@link ASSETS_RATE_LIMIT} (see `AssetRequests.#admitAssetRequest`), and a
 * spent budget is waited for instead of refused. Their callers are caches, so a refusal is an error,
 * not a result (see `AssetRequests.#fetchAsset`).
 *
 * @packageDocumentation
 */
import {
  parseItemCatalogue,
  parseRankCatalogue,
  type CatalogueItem,
  type CatalogueSkips,
  type CatalogueRank,
} from '../core/deadlock-api/assets.schema';
import { ASSETS_RATE_LIMIT } from '../core/deadlock-api/budgets';
import { parseLatestClientVersion } from '../core/deadlock-api/client-versions.schema';
import {
  buildAuthorsRequest,
  clientVersionsRequest,
  heroBuildRequest,
  heroDetailRequest,
  heroesRequest,
  itemDetailRequest,
  itemsRequest,
  mapRequest,
  ranksRequest,
  type ApiLanguage,
  type ApiRequest,
} from '../core/deadlock-api/endpoints';
import { parseHeroBuild, type HeroBuild } from '../core/deadlock-api/hero-build.schema';
import { parseHeroDetail, type HeroDetail } from '../core/deadlock-api/hero-detail.schema';
import { parseHeroAssets } from '../core/deadlock-api/heroes.schema';
import {
  parseAbilityDetail,
  parseWeaponDetail,
  type AbilityDetail,
  type WeaponDetail,
} from '../core/deadlock-api/item-detail.schema';
import { parseItemTooltips, type ItemTooltip } from '../core/deadlock-api/item-tooltip.schema';
import { parseMapLayout, type MapLayout } from '../core/deadlock-api/map.schema';
import { parsePersonaNames } from '../core/deadlock-api/steam-profile.schema';
import type { HeroAsset, HeroId } from '../core/domain/hero';
import { AppError } from '../core/errors/app-error';
import { checkRateLimit } from '../core/rate-limit/sliding-window';
import type { Logger } from '../ports/logger.port';
import type { DeadlockApiTransport } from './deadlock-api-transport';

/**
 * How many times an asset request waits for the asset budget before it is refused: the hero page
 * needs up to ten entries, two a second, and the match page reads up to four catalogues at once (the
 * heroes, the items, the ranks and the map, behind its loading gate).
 */
export const MAX_ASSET_BUDGET_WAITS = 10;

/** The requests for the static game data, under the asset budget. */
export class AssetRequests {
  readonly #transport: DeadlockApiTransport;
  readonly #logger: Logger;
  /** Times of the recent asset requests: their budget is per second, memory is enough. */
  #assetRequests: readonly number[] = [];

  /**
   * @param transport - Sends the requests and keeps the pause.
   * @param logger - Structured logger.
   */
  constructor(transport: DeadlockApiTransport, logger: Logger) {
    this.#transport = transport;
    this.#logger = logger;
  }

  /**
   * Download and validate the hero catalogue.
   *
   * The request follows the rules of every asset request (see `#fetchAsset`).
   *
   * @returns The playable heroes, with their English names, small portraits and loadouts.
   * @throws AppError of kind `rate_limited` when deadlock-api asked to pause or the budget is
   *   still exhausted after the waits, or any kind of `PlayerRequests.fetchMatchHistory`.
   */
  fetchHeroes(): Promise<HeroAsset[]> {
    return this.#fetchAsset(heroesRequest(), parseHeroAssets);
  }

  /**
   * Download and validate the item catalogue: the abilities, weapons and shop items of the game,
   * reduced to what the app shows (see `parseItemCatalogue`).
   *
   * Same rules as {@link AssetRequests.fetchHeroes}, and the same budget: the heroes, the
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
   *   `PlayerRequests.fetchMatchHistory`.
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
   * It is the item catalogue again (see {@link AssetRequests.fetchItemCatalogue}), in the
   * language of the UI, reduced to the cards (see `parseItemTooltips`); same rules and budget.
   *
   * @param language - The language of the texts.
   * @param clientVersion - The game version to download the cards of; the latest one when `null`.
   * @returns The card of each readable shop item.
   * @throws AppError as {@link AssetRequests.fetchItemCatalogue}, except that a catalogue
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
   * @throws AppError as {@link AssetRequests.fetchItemCatalogue}, `invalid_payload` included
   *   when the answer holds no version.
   */
  fetchLatestClientVersion(): Promise<number> {
    return this.#fetchAsset(clientVersionsRequest(), parseLatestClientVersion);
  }

  /**
   * Download and validate the rank catalogue: the names and badges of the twelve tiers.
   *
   * Same rules as {@link AssetRequests.fetchItemCatalogue}.
   *
   * @returns The readable tiers, sorted by tier.
   * @throws AppError, as {@link AssetRequests.fetchItemCatalogue}.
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
   * Same rules as {@link AssetRequests.fetchItemCatalogue}: one request under the asset budget.
   *
   * @returns The map layout, its zip lines projected onto the picture.
   * @throws AppError, as {@link AssetRequests.fetchItemCatalogue}; `invalid_payload` too when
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
   * Same rules as {@link AssetRequests.fetchHeroDetail}.
   *
   * @param className - The class name of the ability.
   * @param language - The language of the texts.
   * @returns The ability.
   * @throws AppError, as {@link AssetRequests.fetchHeroDetail}.
   */
  fetchAbilityDetail(className: string, language: ApiLanguage): Promise<AbilityDetail> {
    return this.#fetchAsset(itemDetailRequest(className, language), parseAbilityDetail);
  }

  /**
   * Download and validate one weapon entry, in English, for the stat panels of the hero page.
   *
   * Same rules as {@link AssetRequests.fetchHeroDetail}.
   *
   * @param className - The class name of the weapon.
   * @returns The weapon.
   * @throws AppError, as {@link AssetRequests.fetchHeroDetail}.
   */
  fetchWeaponDetail(className: string): Promise<WeaponDetail> {
    return this.#fetchAsset(itemDetailRequest(className, 'english'), parseWeaponDetail);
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
    const outcome = await this.#transport.send(request);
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
      const pausedUntil = await this.#transport.activePause(this.#transport.now());
      if (pausedUntil !== null) {
        throw new AppError('rate_limited', 'deadlock-api asked to pause', {
          context: { pausedUntil },
        });
      }
      const now = this.#transport.now();
      const budget = checkRateLimit(this.#assetRequests, now, ASSETS_RATE_LIMIT);
      // Kept even when refused, like the times of the history requests (see `PlayerRequests.#admitHistoryRequest`).
      this.#assetRequests = budget.allowed ? [...budget.recent, now] : budget.recent;
      if (budget.allowed) {
        return;
      }
      if (wait === budgetWaits) {
        throw new AppError('rate_limited', 'The budget of asset requests is exhausted', {
          context: { nextAllowedAt: budget.nextAllowedAt },
        });
      }
      await this.#transport.sleep(Math.max(budget.nextAllowedAt - now, 0));
    }
  }
}
