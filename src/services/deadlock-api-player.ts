/**
 * The requests about the player and their matches: the match history, the Steam profile and the
 * detail of a match.
 *
 * Each has its own budget, kept here: the history budget in the database (it survives a restart, see
 * `PlayerRequests.#admitHistoryRequest`), the profile budgets and the match detail budget in memory,
 * the match details also limited to {@link METADATA_MAX_CONCURRENCY} requests in flight. None of these
 * requests leaves an account id in the logs nor in an error: the endpoints are named by their
 * template.
 *
 * @packageDocumentation
 */
import type { ApiOutcome } from '../core/deadlock-api/api-response';
import {
  AUTOMATIC_HISTORY_RATE_LIMIT,
  HISTORY_RATE_LIMIT,
  METADATA_MAX_CONCURRENCY,
  METADATA_RATE_LIMIT,
  PROFILE_RATE_LIMIT,
  PROFILE_REFRESH_RATE_LIMIT,
} from '../core/deadlock-api/budgets';
import {
  matchHistoryRequest,
  matchMetadataRequest,
  steamProfileRequest,
  type ApiRequest,
} from '../core/deadlock-api/endpoints';
import { parseMatchHistory } from '../core/deadlock-api/match-history.schema';
import { parseSteamProfiles, type SteamProfile } from '../core/deadlock-api/steam-profile.schema';
import type { AccountId } from '../core/domain/account';
import type { MatchId, MatchSummary } from '../core/domain/match';
import { checkRateLimit } from '../core/rate-limit/sliding-window';
import type { HttpResponse } from '../ports/http-client.port';
import type { Logger } from '../ports/logger.port';
import type { DeadlockApiTransport } from './deadlock-api-transport';
import type { SyncStateRepository } from './sync-state.repository';

/** Options of {@link PlayerRequests.fetchMatchHistory}. */
export interface HistoryFetchOptions {
  /**
   * The request is not made by the user (startup, schedule): it may only use the automatic part of
   * the budget.
   */
  readonly automatic: boolean;
}

/** Result of {@link PlayerRequests.fetchMatchHistory}. */
export type HistoryFetch =
  /** The history was downloaded; `fromSteam` tells whether deadlock-api refreshed it from Steam. */
  | {
      readonly kind: 'fetched';
      readonly matches: readonly MatchSummary[];
      readonly fromSteam: boolean;
    }
  /** Not requested: the politeness budget allows the next request at `nextAllowedAt` (Unix ms). */
  | { readonly kind: 'budget_exhausted'; readonly nextAllowedAt: number }
  /** Not requested, or refused: deadlock-api asked to pause until `until` (Unix ms). */
  | { readonly kind: 'paused'; readonly until: number };

/** Result of {@link PlayerRequests.fetchMatchMetadata}. */
export type MetadataFetch =
  /**
   * The detail was downloaded. `json` is the parsed payload, not validated yet; `body` is the text
   * it was parsed from, kept so that a payload that fails validation can be quarantined as it came.
   */
  | { readonly kind: 'fetched'; readonly json: unknown; readonly body: string }
  /** A success that cannot be used: `issue` says why (`not_json`), `body` is the text received. */
  | { readonly kind: 'invalid'; readonly body: string; readonly issue: string }
  /** deadlock-api does not hold this match (HTTP 404). */
  | { readonly kind: 'not_found' }
  /** Not requested, or refused: deadlock-api asked to pause until `until` (Unix ms). */
  | { readonly kind: 'paused'; readonly until: number };

/** Options of {@link PlayerRequests.fetchSteamProfile}. */
export interface SteamProfileFetchOptions {
  /**
   * Ask deadlock-api to read the profile from Steam again instead of answering from its cache. That
   * path is strictly limited (see `PROFILE_REFRESH_RATE_LIMIT`), so it is only worth asking for when
   * the cache knows nothing of the player.
   */
  readonly refresh: boolean;
}

/** Result of {@link PlayerRequests.fetchSteamProfile}. */
export type SteamProfileFetch =
  /**
   * deadlock-api answered. `profile` is `null` when it knows nothing of the player (it answers an
   * empty list for an unknown player, never a 404): "fetched, no profile".
   */
  | { readonly kind: 'fetched'; readonly profile: SteamProfile | null }
  /** Not requested, or refused: deadlock-api asked to pause until `until` (Unix ms). */
  | { readonly kind: 'paused'; readonly until: number }
  /** Not requested: the politeness budget allows the next request at `nextAllowedAt` (Unix ms). */
  | { readonly kind: 'budget_exhausted'; readonly nextAllowedAt: number };

/**
 * A counting semaphore: at most `capacity` holders at a time, the other callers wait their turn in
 * the order they arrived.
 */
class Semaphore {
  readonly #capacity: number;
  /** Number of slots held, including the ones handed over to a waiting caller. */
  #held = 0;
  readonly #waiting: (() => void)[] = [];

  /**
   * @param capacity - Number of slots.
   */
  constructor(capacity: number) {
    this.#capacity = capacity;
  }

  /**
   * Take a slot. The caller must {@link Semaphore.release} it, whatever happens next.
   *
   * @returns A promise settled once the caller holds a slot.
   */
  acquire(): Promise<void> {
    // A free slot is taken before this method returns: two callers cannot take the last one.
    if (this.#held < this.#capacity) {
      this.#held += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.#waiting.push(resolve);
    });
  }

  /** Give back a slot: the caller waiting the longest, if any, takes it over. */
  release(): void {
    const next = this.#waiting.shift();
    if (next === undefined) {
      this.#held -= 1;
    } else {
      // The slot goes straight to the waiting caller, so `#held` stays the same and a caller that
      // arrives right now cannot jump the queue.
      next();
    }
  }
}

/** The requests about the player and their matches, each under its own budget. */
export class PlayerRequests {
  readonly #transport: DeadlockApiTransport;
  readonly #syncState: SyncStateRepository;
  readonly #logger: Logger;
  /** Times of the recent match detail requests: per second too, so kept in memory as well. */
  #metadataRequests: readonly number[] = [];
  /** Times of the recent Steam profile requests, refreshes included: per minute, kept in memory. */
  #profileRequests: readonly number[] = [];
  /**
   * Times of the recent Steam profile requests sent with `refresh=true`. They are also in
   * `#profileRequests`: a refresh is a profile request too.
   */
  #profileRefreshes: readonly number[] = [];
  /** The slots of the match detail requests in flight. */
  readonly #metadataSlots = new Semaphore(METADATA_MAX_CONCURRENCY);
  /** Settles when the last check of the history budget is done (see `#oneAtATime`). */
  #lastHistoryCheck: Promise<unknown> = Promise.resolve();

  /**
   * @param transport - Sends the requests and keeps the pause.
   * @param syncState - Keeps the history budget across restarts.
   * @param logger - Structured logger.
   */
  constructor(transport: DeadlockApiTransport, syncState: SyncStateRepository, logger: Logger) {
    this.#transport = transport;
    this.#syncState = syncState;
    this.#logger = logger;
  }

  /**
   * Download and validate the match history of a player, if the budget and deadlock-api allow it.
   *
   * @param accountId - The player.
   * @param options - See {@link HistoryFetchOptions}.
   * @returns The history, or why it was not downloaded.
   * @throws AppError of kind `timeout`, `network`, `forbidden`, `not_found`,
   *   `service_unavailable`, `invalid_payload`, `unexpected` or `storage`.
   */
  async fetchMatchHistory(
    accountId: AccountId,
    options: HistoryFetchOptions,
  ): Promise<HistoryFetch> {
    const refusal = await this.#oneAtATime(() => this.#admitHistoryRequest(options.automatic));
    if (refusal !== null) {
      return refusal;
    }
    const request = matchHistoryRequest(accountId);
    const outcome = await this.#transport.send(request);
    if (outcome.kind === 'pause') {
      return { kind: 'paused', until: outcome.until };
    }
    const history = parseMatchHistory(outcome.json, accountId);
    if (history.invalidRows > 0) {
      this.#logger.log('warn', 'api', 'Ignored invalid rows of the match history', {
        endpoint: request.endpoint,
        invalidRows: history.invalidRows,
        firstIssue: history.firstIssue,
      });
    }
    return { kind: 'fetched', matches: history.matches, fromSteam: outcome.fromSteam };
  }

  /**
   * Download and validate the Steam profile (persona name and avatar hash) of a player, if the
   * budgets and deadlock-api allow it.
   *
   * The pause comes first: while deadlock-api asked to wait, nothing is sent and nothing is counted.
   * Then {@link PROFILE_RATE_LIMIT} always applies, and {@link PROFILE_REFRESH_RATE_LIMIT} too when
   * `refresh` is set (see `#admitProfileRequest`).
   *
   * The request leaves no account id in the logs nor in an error: the endpoint is named by its
   * template, as for the match history.
   *
   * @param accountId - The player.
   * @param options - See {@link SteamProfileFetchOptions}.
   * @returns The profile (`null` for a player deadlock-api does not know), or why it was not
   *   downloaded.
   * @throws AppError of kind `timeout`, `network`, `forbidden`, `not_found`,
   *   `service_unavailable`, `invalid_payload`, `unexpected` or `storage`.
   */
  async fetchSteamProfile(
    accountId: AccountId,
    options: SteamProfileFetchOptions,
  ): Promise<SteamProfileFetch> {
    const runningPause = await this.#transport.activePause(this.#transport.now());
    if (runningPause !== null) {
      return { kind: 'paused', until: runningPause };
    }
    // Nothing is awaited between the pause check above, the budget check below and the sending, so
    // the request goes out under the pause just checked and under the budget just counted.
    const refusal = this.#admitProfileRequest(options.refresh);
    if (refusal !== null) {
      return refusal;
    }
    const outcome = await this.#transport.send(steamProfileRequest(accountId, options.refresh));
    if (outcome.kind === 'pause') {
      return { kind: 'paused', until: outcome.until };
    }
    return { kind: 'fetched', profile: parseSteamProfiles(outcome.json, accountId) };
  }

  /**
   * Download the detail of a match, if deadlock-api allows it.
   *
   * The call waits when the budget asks for it, instead of being refused: it queues for one of the
   * {@link METADATA_MAX_CONCURRENCY} requests allowed at the same time, then waits for a free
   * request slot of {@link METADATA_RATE_LIMIT}. A pause asked for by deadlock-api, on this request
   * or on any other, ends the wait with `paused`.
   *
   * The payload is returned as it came, not validated: the caller archives it and parses it.
   *
   * @param matchId - The match.
   * @returns The payload with its text, or why there is none.
   * @throws AppError of kind `timeout`, `network`, `forbidden`, `service_unavailable`,
   *   `invalid_payload` (a body over 10 MB), `unexpected` or `storage`.
   */
  async fetchMatchMetadata(matchId: MatchId): Promise<MetadataFetch> {
    // A call that would only learn about the pause after waiting for a slot answers at once.
    const runningPause = await this.#transport.activePause(this.#transport.now());
    if (runningPause !== null) {
      return { kind: 'paused', until: runningPause };
    }
    const request = matchMetadataRequest(matchId);
    // The place in flight comes first: the time counted in the rate window is then the time of the
    // sending, not the time the call joined the queue, so the window is never ahead of reality.
    await this.#metadataSlots.acquire();
    // From the moment the slot is taken, whatever happens next gives it back: a slot kept by a call
    // that failed would stop every later call for good.
    try {
      const pausedUntil = await this.#claimMetadataRequest(request);
      if (pausedUntil !== null) {
        return { kind: 'paused', until: pausedUntil };
      }
      const { response, outcome } = await this.#transport.exchange(request);
      return toMetadataFetch(response, outcome);
    } finally {
      this.#metadataSlots.release();
    }
  }

  /**
   * Wait for the right to send one match detail request, and count it.
   *
   * The budget is a sliding window (see `checkRateLimit`): at most {@link METADATA_RATE_LIMIT}
   * requests in any period of its length. When it is full, the call sleeps until the oldest
   * request of the window leaves it, then starts again from the pause check: the window may have
   * been filled again by another call, and a pause may have been saved while this one slept.
   *
   * @param request - The request to send, for the log.
   * @returns The end of the pause that stops the request, or `null` when the request was counted
   *   and may be sent now.
   */
  async #claimMetadataRequest(request: ApiRequest): Promise<number | null> {
    // Every round starts by the pause check, the first one and the ones after a sleep alike.
    for (;;) {
      const pausedUntil = await this.#transport.activePause(this.#transport.now());
      if (pausedUntil !== null) {
        return pausedUntil;
      }
      // Nothing is awaited between reading the window and writing the count back, so two calls
      // cannot both take its last request. The caller sends the request as soon as it returns,
      // without waiting for anything slow in between: the pause just checked is the one the
      // request is sent under.
      const now = this.#transport.now();
      const budget = checkRateLimit(this.#metadataRequests, now, METADATA_RATE_LIMIT);
      // Kept even when refused, to leave out the times that left the window.
      this.#metadataRequests = budget.allowed ? [...budget.recent, now] : budget.recent;
      if (budget.allowed) {
        return null;
      }
      const waitMs = budget.nextAllowedAt - now;
      this.#logger.log('debug', 'api', 'Waiting for the next request slot', {
        endpoint: request.endpoint,
        waitMs,
      });
      await this.#transport.sleep(waitMs);
    }
  }

  /**
   * Check the pause and the budget of the history requests, and count the request when it may be
   * sent. Counted before sending: a request that fails still reached deadlock-api.
   *
   * @param automatic - Whether an automatic synchronisation asks (see {@link HistoryFetchOptions}).
   * @returns Why the request may not be sent, or `null` when it was counted.
   */
  async #admitHistoryRequest(
    automatic: boolean,
  ): Promise<Exclude<HistoryFetch, { kind: 'fetched' }> | null> {
    const now = this.#transport.now();
    const pausedUntil = await this.#transport.activePause(now);
    if (pausedUntil !== null) {
      return { kind: 'paused', until: pausedUntil };
    }
    const budget = checkRateLimit(
      await this.#syncState.getHistoryRequests(),
      now,
      automatic ? AUTOMATIC_HISTORY_RATE_LIMIT : HISTORY_RATE_LIMIT,
    );
    // Saved even when refused: a time dated after `now` (the system clock moved backwards) is
    // saved as `now`, so it leaves the window within the hour instead of when the clock catches up.
    await this.#syncState.setHistoryRequests(
      budget.allowed ? [...budget.recent, now] : budget.recent,
    );
    return budget.allowed
      ? null
      : { kind: 'budget_exhausted', nextAllowedAt: budget.nextAllowedAt };
  }

  /**
   * Check the budgets of a Steam profile request, and count the request when it may be sent.
   *
   * {@link PROFILE_RATE_LIMIT} always applies; {@link PROFILE_REFRESH_RATE_LIMIT} applies too for a
   * refresh. Both are checked before either is written, so a request is counted in every window it
   * belongs to or in none: an admitted refresh is counted in both, a refused request in neither (a
   * refresh that only the refresh budget refuses must not use up one of the 10 requests of the
   * minute). The check and the count are synchronous, so two overlapping calls cannot both take the
   * last request of a window.
   *
   * @param refresh - Whether the request asks deadlock-api to read the profile from Steam again.
   * @returns Why the request may not be sent, or `null` when it was counted. When both budgets
   *   refuse, the request is allowed again once the later of the two allows it.
   */
  #admitProfileRequest(
    refresh: boolean,
  ): Extract<SteamProfileFetch, { kind: 'budget_exhausted' }> | null {
    const now = this.#transport.now();
    const requests = checkRateLimit(this.#profileRequests, now, PROFILE_RATE_LIMIT);
    const refreshes = refresh
      ? checkRateLimit(this.#profileRefreshes, now, PROFILE_REFRESH_RATE_LIMIT)
      : null;
    const allowed = requests.allowed && (refreshes === null || refreshes.allowed);
    // The times that left the windows are dropped even when the request is refused; the request
    // itself is only added to the windows when it is admitted.
    this.#profileRequests = allowed ? [...requests.recent, now] : requests.recent;
    if (refreshes !== null) {
      this.#profileRefreshes = allowed ? [...refreshes.recent, now] : refreshes.recent;
    }
    if (allowed) {
      return null;
    }
    // A window that allows the request answers `now`, so the later date is the one of the window(s)
    // that refuse.
    return {
      kind: 'budget_exhausted',
      nextAllowedAt: Math.max(requests.nextAllowedAt, refreshes?.nextAllowedAt ?? now),
    };
  }

  /**
   * Run the checks of the history budget one at a time: two overlapping calls would otherwise read
   * the same request times, both pass, and send one request more than the budget allows.
   *
   * @param check - The check, run once the previous one is done.
   * @returns The result of `check`.
   */
  #oneAtATime<T>(check: () => Promise<T>): Promise<T> {
    const result = this.#lastHistoryCheck.then(check);
    this.#lastHistoryCheck = result.catch(() => undefined);
    return result;
  }
}

/**
 * What a match detail response means for {@link PlayerRequests.fetchMatchMetadata}.
 *
 * `interpretResponse` reports a 404 as `not_found` and a success whose body is not JSON as
 * `invalid_payload` (no other response gets these kinds): the detail queue handles both without an
 * error, the first as an absent match, the second as a payload to quarantine.
 *
 * @param response - The response.
 * @param outcome - What `interpretResponse` made of it.
 * @returns The result of the download.
 * @throws AppError for any other failure of the API.
 */
function toMetadataFetch(response: HttpResponse, outcome: ApiOutcome): MetadataFetch {
  switch (outcome.kind) {
    case 'success':
      return { kind: 'fetched', json: outcome.json, body: response.body };
    case 'pause':
      return { kind: 'paused', until: outcome.until };
    case 'failure':
      if (outcome.error.kind === 'not_found') {
        return { kind: 'not_found' };
      }
      if (outcome.error.kind === 'invalid_payload') {
        return { kind: 'invalid', body: response.body, issue: 'not_json' };
      }
      throw outcome.error;
  }
}
