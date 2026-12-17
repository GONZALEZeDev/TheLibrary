/**
 * The number formatters that several screens of the interface share: counts, shares written as
 * percentages, and numbers with a few decimals, in the language of the interface.
 *
 * Building an `Intl.NumberFormat` is slow (far slower than using one), and a page such as the Builds
 * tab writes hundreds of numbers (the souls and the pick rate of every item tile), so each formatter
 * is built once per language and options, then kept.
 *
 * @packageDocumentation
 */

/** The formatters already built, by language and options. */
const FORMATS = new Map<string, Intl.NumberFormat>();

/**
 * Get the formatter of a language and options, building it on the first ask.
 *
 * @param language - The language of the interface.
 * @param options - The options of the formatter.
 * @returns The formatter, built once for this language and these options.
 */
function numberFormat(language: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${language}|${JSON.stringify(options)}`;
  let format = FORMATS.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(language, options);
    FORMATS.set(key, format);
  }
  return format;
}

/**
 * Write a number the default way of the language, grouping its thousands, e.g. `12,400`.
 *
 * @param value - The number.
 * @param language - The language of the interface.
 * @returns The text.
 */
export function formatNumber(value: number, language: string): string {
  return numberFormat(language, {}).format(value);
}

/**
 * Write a number with at most a few decimals, the trailing zeros left out, e.g. `1.5`.
 *
 * @param value - The number.
 * @param language - The language of the interface.
 * @param maximumFractionDigits - The most decimals written.
 * @returns The text.
 */
export function formatDecimal(
  value: number,
  language: string,
  maximumFractionDigits: number,
): string {
  return numberFormat(language, { maximumFractionDigits }).format(value);
}

/**
 * Write a share as a percentage, e.g. `0.42` as `42%` (`42 %` in French).
 *
 * @param share - The share, from 0 to 1.
 * @param language - The language of the interface.
 * @param maximumFractionDigits - The most decimals of the percentage; none by default.
 * @returns The text.
 */
export function formatPercent(share: number, language: string, maximumFractionDigits = 0): string {
  return numberFormat(language, { style: 'percent', maximumFractionDigits }).format(share);
}
