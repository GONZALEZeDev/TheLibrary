/**
 * Units of time and the UTC day. deadlock-api answers a request that is the same all day from its
 * cache, so the periods of the app start at a UTC midnight, and what is kept for a day is kept until
 * the next one.
 *
 * @packageDocumentation
 */

/** Seconds in a minute. */
export const SECONDS_PER_MINUTE = 60;

/** Milliseconds in a day. */
export const DAY_MS = 86_400_000;

/**
 * The UTC midnight a moment follows.
 *
 * @param nowMs - The moment, in Unix milliseconds.
 * @returns The start of its UTC day, in Unix milliseconds; the moment itself at midnight.
 */
export function startOfUtcDay(nowMs: number): number {
  return Math.floor(nowMs / DAY_MS) * DAY_MS;
}

/**
 * The start of a period that covers the last days.
 *
 * @param nowMs - The current time, in Unix milliseconds.
 * @param days - How many days the period goes back.
 * @returns The UTC midnight that many days before the current UTC day, in Unix seconds.
 */
export function periodStartS(nowMs: number, days: number): number {
  return (startOfUtcDay(nowMs) - days * DAY_MS) / 1000;
}
