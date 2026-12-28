/**
 * Tests of the UTC day.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { periodStartS, startOfUtcDay } from './durations';

const MIDNIGHT = Date.UTC(2026, 11, 28);

describe('startOfUtcDay', () => {
  it('gives the midnight of the day, midnight included', () => {
    expect(startOfUtcDay(MIDNIGHT)).toBe(MIDNIGHT);
    expect(startOfUtcDay(MIDNIGHT + 86_399_999)).toBe(MIDNIGHT);
  });
});

describe('periodStartS', () => {
  it('goes back whole days from the midnight, in seconds', () => {
    expect(periodStartS(MIDNIGHT + 5_000_123, 7)).toBe(Date.UTC(2026, 11, 21) / 1000);
  });
});
