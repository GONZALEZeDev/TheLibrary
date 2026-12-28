/**
 * The transport of every request to deadlock-api: the User-Agent, the timeout and the size limit of
 * each request, the reading of the response (`core/deadlock-api/api-response.ts`), and the pause
 * deadlock-api asks for.
 *
 * The pause (HTTP 429 or 503) is shared by every kind of request and kept in the database, so it
 * survives a restart. Several requests can be in flight at once, so two answers may ask for a pause
 * at the same time: the saved pause always ends at the latest of the ones asked for, and the writes
 * are made one after the other (see `DeadlockApiTransport.#savePause`).
 *
 * The budgets of each family of requests are not kept here but by the requests of that family
 * (`deadlock-api-assets.ts`, `deadlock-api-community.ts`, `deadlock-api-player.ts`), which all send
 * through one transport. Only a debug line per request and the pauses are logged, never with an
 * account id nor a body.
 *
 * @packageDocumentation
 */
import { interpretResponse, type ApiOutcome } from '../core/deadlock-api/api-response';
import {
  MAX_RESPONSE_BYTES,
  redactAccountIds,
  type ApiRequest,
  requestTimeoutMs,
} from '../core/deadlock-api/endpoints';
import { AppError, errorLogContext, toAppError } from '../core/errors/app-error';
import type { HttpClient, HttpResponse } from '../ports/http-client.port';
import type { Logger } from '../ports/logger.port';
import type { SyncStateRepository } from './sync-state.repository';

/** What {@link DeadlockApiTransport} needs besides the HTTP client and the logger. */
export interface DeadlockApiTransportOptions {
  /** The User-Agent of every request (see `userAgent` in `core/deadlock-api/endpoints.ts`). */
  readonly userAgent: string;
  /** Current time (Unix ms). */
  readonly now: () => number;
  /** Waits for a delay in milliseconds, when a request has to wait for its budget. */
  readonly sleep: (ms: number) => Promise<void>;
}

/** A response, and what it means. */
export interface Exchange {
  readonly response: HttpResponse;
  /** The outcome of the response; the end of a pause is the one that was saved. */
  readonly outcome: ApiOutcome;
}

/**
 * Wait with a timer.
 *
 * @param ms - The delay, in milliseconds.
 * @returns A promise settled after the delay: the default of `DeadlockApiServiceOptions.sleep`.
 */
export function sleepWithTimer(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Sends the requests to deadlock-api and keeps the pause it asks for. */
export class DeadlockApiTransport {
  readonly #http: HttpClient;
  readonly #syncState: SyncStateRepository;
  readonly #logger: Logger;
  readonly #userAgent: string;
  /** Current time (Unix ms), shared with the requests that send through this transport. */
  readonly now: () => number;
  /** Waits for a delay in milliseconds, shared with the requests that wait for their budget. */
  readonly sleep: (ms: number) => Promise<void>;
  /** Settles when the last write of a pause is done (see `#savePause`); never rejects. */
  #lastPauseWrite: Promise<void> = Promise.resolve();

  /**
   * @param http - Sends the requests.
   * @param syncState - Keeps the pause across restarts.
   * @param logger - Structured logger.
   * @param options - See {@link DeadlockApiTransportOptions}.
   */
  constructor(
    http: HttpClient,
    syncState: SyncStateRepository,
    logger: Logger,
    options: DeadlockApiTransportOptions,
  ) {
    this.#http = http;
    this.#syncState = syncState;
    this.#logger = logger;
    this.#userAgent = options.userAgent;
    this.now = options.now;
    this.sleep = options.sleep;
  }

  /**
   * The end of the pause deadlock-api asked for, if it is still running.
   *
   * @param now - Current time (Unix ms).
   * @returns The end of the pause (Unix ms), or `null` when no pause is running.
   */
  async activePause(now: number): Promise<number | null> {
    // A pause that is being saved counts: a call that starts right after an answer asked for a
    // pause must see it, not the database as it was before the write.
    await this.#lastPauseWrite;
    const pausedUntil = await this.#syncState.getPausedUntil();
    return pausedUntil !== null && pausedUntil > now ? pausedUntil : null;
  }

  /**
   * Save the pause an answer asked for, keeping the latest end.
   *
   * Requests overlap, so two answers can ask for a pause at the same time. The saved end is then
   * the later of the end already saved and the new one, and the reads and writes of the database
   * are made one after the other: two answers that read the saved end together would otherwise
   * each write their own, and the last write would win even if it ends sooner.
   *
   * @param until - The end of the pause the answer asked for (Unix ms).
   * @returns The end of the pause now saved (Unix ms): `until`, or a later end saved before.
   * @throws AppError of kind `storage` when the database fails.
   */
  #savePause(until: number): Promise<number> {
    const saved = this.#lastPauseWrite.then(async () => {
      const current = await this.#syncState.getPausedUntil();
      // A saved pause that is over ends before any new one, so it never wins.
      const latest = current === null ? until : Math.max(current, until);
      if (latest !== current) {
        await this.#syncState.setPausedUntil(latest);
      }
      return latest;
    });
    // The next write waits for this one to end, however it ends: a failed write must not stop the
    // later ones (and `then(…, …)` leaves no rejection unhandled on this side of the chain).
    this.#lastPauseWrite = saved.then(
      () => undefined,
      () => undefined,
    );
    return saved;
  }

  /**
   * Send a request and interpret its response. A pause asked for by deadlock-api is saved before
   * it is returned.
   *
   * @param request - The request.
   * @returns Usable data, or a pause.
   * @throws AppError for a failed request, without any account id in its message or cause.
   */
  async send(request: ApiRequest): Promise<Exclude<ApiOutcome, { kind: 'failure' }>> {
    const { outcome } = await this.exchange(request);
    if (outcome.kind === 'failure') {
      throw outcome.error;
    }
    return outcome;
  }

  /**
   * Send a request and interpret its response, whatever it means: a failure of the API is an
   * outcome here, so that the caller can tell some of them from the others (a match that does not
   * exist is not an error of the app). A pause asked for by deadlock-api is saved before it is
   * returned, and the outcome carries the end that was saved.
   *
   * @param request - The request.
   * @returns The response, with what it means. Its body is never logged.
   * @throws AppError when the transport fails, without any account id in its message or cause.
   */
  async exchange(request: ApiRequest): Promise<Exchange> {
    const startedAt = this.now();
    let response;
    try {
      response = await this.#http.get({
        url: request.url,
        headers: { 'User-Agent': this.#userAgent, Accept: 'application/json' },
        timeoutMs: requestTimeoutMs(request.family),
        maxBodyBytes: MAX_RESPONSE_BYTES,
      });
    } catch (error) {
      throw withoutAccountIds(toAppError(error), request);
    }
    this.#logger.log('debug', 'api', 'Request answered', {
      endpoint: request.endpoint,
      status: response.status,
      durationMs: this.now() - startedAt,
    });
    const outcome = interpretResponse(request, response, this.now());
    if (outcome.kind !== 'pause') {
      return { response, outcome };
    }
    // Another answer may have asked for a longer pause: the one saved is the one that is running.
    const until = await this.#savePause(outcome.until);
    this.#logger.log('warn', 'api', 'deadlock-api asked to pause the requests', {
      ...outcome.error.context,
      pausedUntil: new Date(until).toISOString(),
    });
    return { response, outcome: { ...outcome, until } };
  }
}

/**
 * Copy an error of the transport, removing the account ids its message or cause may quote (the
 * network layer reports the URL it failed on), and naming the endpoint by its template.
 *
 * @param error - The error of the HTTP client.
 * @param request - The request that failed.
 * @returns An error safe to log.
 */
function withoutAccountIds(error: AppError, request: ApiRequest): AppError {
  // `errorLogContext` describes the cause as text, whatever it is (an Error, a plugin's string…).
  const { cause } = errorLogContext(error);
  const causeText = typeof cause === 'string' ? redactAccountIds(cause) : undefined;
  return new AppError(error.kind, redactAccountIds(error.message), {
    context: { ...error.context, endpoint: request.endpoint },
    ...(causeText === undefined ? {} : { cause: causeText }),
  });
}
