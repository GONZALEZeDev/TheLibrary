/**
 * Tests of the reading of the game versions deadlock-api knows (`GET /v1/assets/client-versions`).
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { parseLatestClientVersion } from './client-versions.schema';

describe('parseLatestClientVersion', () => {
  it('reads the latest version, the highest of the list', () => {
    expect(parseLatestClientVersion([5044, 6899, 6897])).toBe(6899);
  });

  it('skips what is not a whole positive number', () => {
    expect(parseLatestClientVersion([6895, 'next', -1, 7000.5, 6899])).toBe(6899);
  });

  it('throws invalid_payload when the body is not a list, or holds no version', () => {
    for (const body of [{ versions: [] }, [], ['x']]) {
      expect(() => parseLatestClientVersion(body)).toThrow(
        expect.objectContaining({
          kind: 'invalid_payload',
          message: 'The game versions are invalid',
        }),
      );
    }
  });
});
