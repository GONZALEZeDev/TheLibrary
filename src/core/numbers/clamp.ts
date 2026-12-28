/**
 * Keeping a number inside a range.
 *
 * @packageDocumentation
 */

/**
 * Keep a number inside a range.
 *
 * @param value - The number.
 * @param min - The lowest value allowed. It wins when the range is empty (`min` above `max`).
 * @param max - The highest value allowed.
 * @returns The number, moved to the nearer end when it is outside the range; `NaN` stays `NaN`.
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}
