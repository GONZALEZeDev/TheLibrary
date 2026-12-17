/**
 * Tests of the shared number formatters: counts, decimals and percentages in English and French, and
 * the reuse of each formatter.
 *
 * French separates thousands and the percent sign with narrow no-break spaces, which the tests
 * compare after replacing every kind of space with a plain one.
 *
 * @packageDocumentation
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDecimal, formatNumber, formatPercent } from './number';

/**
 * Replace the no-break spaces `Intl` writes in French with plain spaces.
 *
 * @param text - A formatted number.
 * @returns The same text with plain spaces.
 */
function plain(text: string): string {
  return text.replace(/\s/gu, ' ');
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('number formatters', () => {
  it('groups the thousands of a count', () => {
    expect(formatNumber(26738, 'en')).toBe('26,738');
    expect(plain(formatNumber(26738, 'fr'))).toBe('26 738');
  });

  it('writes at most the decimals asked, without trailing zeros', () => {
    expect(formatDecimal(1.25, 'en', 1)).toBe('1.3');
    expect(formatDecimal(2, 'en', 2)).toBe('2');
    expect(formatDecimal(1.5, 'fr', 1)).toBe('1,5');
  });

  it('writes a share as a whole percentage by default', () => {
    expect(formatPercent(0.584, 'en')).toBe('58%');
    expect(plain(formatPercent(0.584, 'fr'))).toBe('58 %');
    expect(formatPercent(0.584, 'en', 1)).toBe('58.4%');
  });

  it('builds each formatter once per language and options', () => {
    const build = vi.spyOn(Intl, 'NumberFormat');
    formatPercent(0.1, 'de');
    formatPercent(0.2, 'de');
    formatPercent(0.3, 'de', 1);

    // Two option sets in one language: two formatters, however many numbers.
    expect(build).toHaveBeenCalledTimes(2);
  });
});
