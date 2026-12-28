/**
 * Tests of the range helper.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { clamp } from './clamp';

describe('clamp', () => {
  it('keeps a number of the range and moves the others to the nearer end', () => {
    expect([-1, 0, 0.4, 1, 7].map((value) => clamp(value, 0, 1))).toEqual([0, 0, 0.4, 1, 1]);
  });

  it('gives the lowest value of an empty range, and leaves what is not a number', () => {
    expect(clamp(5, 8, 2)).toBe(8);
    expect(clamp(Number.NaN, 0, 1)).toBeNaN();
  });
});
