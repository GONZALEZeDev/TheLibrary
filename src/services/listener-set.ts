/**
 * The listeners of a service: who is told when what it shows changes. Several services have some, in
 * the shape `useSyncExternalStore` expects, and all of them follow the same rule: a listener that
 * fails is logged and skipped, so that it neither breaks the work that was just done nor keeps the
 * others uninformed.
 *
 * @packageDocumentation
 */
import { errorLogContext, toAppError } from '../core/errors/app-error';
import type { Logger } from '../ports/logger.port';

/** The listeners of one service. */
export class ListenerSet {
  readonly #listeners = new Set<() => void>();
  readonly #logger: Logger;
  readonly #scope: string;
  readonly #failure: string;

  /**
   * @param logger - Where the failure of a listener is logged.
   * @param scope - The scope of the line: the one of the service.
   * @param failure - The line (`A listener of the synchronisation failed`).
   */
  constructor(logger: Logger, scope: string, failure: string) {
    this.#logger = logger;
    this.#scope = scope;
    this.#failure = failure;
  }

  /**
   * Add a listener.
   *
   * @param listener - Called at each change.
   * @returns A function that removes the listener.
   */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Tell every listener that something changed. It never throws. */
  notify(): void {
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch (error) {
        this.#logger.log('warn', this.#scope, this.#failure, errorLogContext(toAppError(error)));
      }
    }
  }
}
