/**
 * Tests of the reading of an answer that must be a list.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { readRows } from './list-body';

describe('readRows', () => {
  it('keeps the rows that fit, in order, and skips the others one by one', () => {
    expect(readRows([3, 'x', null, 1], z.int(), 'The rows are invalid')).toEqual([3, 1]);
    expect(readRows([], z.int(), 'The rows are invalid')).toEqual([]);
  });

  it('refuses a body that is not a list, without quoting it', () => {
    expect(() => readRows({ secret: 1 }, z.int(), 'The rows are invalid')).toThrow(
      expect.objectContaining({
        kind: 'invalid_payload',
        message: 'The rows are invalid',
        context: { issue: '(root): invalid_type' },
      }) as Error,
    );
  });
});
