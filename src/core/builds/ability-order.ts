/**
 * The order the abilities of a hero are unlocked and upgraded in: one step per ability point.
 *
 * Two pages show one, laid out the same way ({@link abilityOrderRows}):
 * - the detail of a build, with the order its author wrote (`abilityOrder` of
 *   `../deadlock-api/hero-build.schema`), which says no time;
 * - the detail of a match, with the order the player took and when (`playedAbilityOrder` of
 *   `../match-detail/tracked-items`).
 *
 * Every function here is pure.
 *
 * @packageDocumentation
 */

/** One ability point spent in a match: which ability it went into, and when. */
export interface AbilityOrderStep {
  /** The ability, by its id in the item catalogue. */
  readonly abilityId: number;
  /** When the point was spent, in seconds since the start of the match. */
  readonly timeS: number;
}

/** One ability of an order laid out for the page: its points, by the step they were spent at. */
export interface AbilityOrderRow {
  /** The ability, by its id in the item catalogue. */
  readonly abilityId: number;
  /**
   * One entry per step of the order: `null` when the point went into another ability, `0` for the
   * unlock, then the upgrade it bought, from `1` to `3`.
   */
  readonly levels: readonly (number | null)[];
}

/**
 * Lay an order out as the game does: one row per ability, one column per step.
 *
 * @param order - The ability of each step, in order.
 * @returns The rows, in the order the abilities were first unlocked.
 */
export function abilityOrderRows(order: readonly number[]): readonly AbilityOrderRow[] {
  return [...new Set(order)].map((abilityId) => {
    let spent = 0;
    const levels = order.map((stepAbilityId) => {
      if (stepAbilityId !== abilityId) {
        return null;
      }
      const level = spent;
      spent += 1;
      return level;
    });
    return { abilityId, levels };
  });
}
