/**
 * Tests of the listeners of a service.
 *
 * @packageDocumentation
 */
import { describe, expect, it, vi } from 'vitest';
import { MemoryLogger } from '../adapters/dev/memory-logger.adapter';
import { ListenerSet } from './listener-set';

describe('ListenerSet', () => {
  it('tells every listener until it is removed', () => {
    const listeners = new ListenerSet(new MemoryLogger(), 'sync', 'A listener failed');
    const [first, second] = [vi.fn(), vi.fn()];
    const removeFirst = listeners.subscribe(first);
    listeners.subscribe(second);

    listeners.notify();
    removeFirst();
    listeners.notify();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('logs a listener that fails and still tells the others', () => {
    const logger = new MemoryLogger();
    const listeners = new ListenerSet(logger, 'sync', 'A listener failed');
    const other = vi.fn();
    listeners.subscribe(() => {
      throw new Error('broken view');
    });
    listeners.subscribe(other);

    listeners.notify();

    expect(other).toHaveBeenCalledTimes(1);
    expect(logger.entries).toMatchObject([
      { level: 'warn', scope: 'sync', message: 'A listener failed' },
    ]);
  });
});
