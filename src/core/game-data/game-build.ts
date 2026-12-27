/**
 * The game build the hand-kept game data of the app was last checked against.
 *
 * Most of what the app knows of the game comes from deadlock-api and follows the patches by itself
 * (the items, the heroes, the ranks, the map). A few tables are written by hand instead, because no
 * API gives them, and a patch can make them wrong without anything failing:
 * - the fixed schedule of a match (`core/match-map/game-schedule.ts`);
 * - the objectives and icons of the map replay (`core/match-map/map-objectives.ts`,
 *   `core/match-map/game-icons.ts`);
 * - the resistance items of the review, named by class name (`core/analysis/review/resistance-items.ts`);
 * - the rules of the Builds tab and of the purchase review (`core/builds/build-rules.ts`,
 *   `core/analysis/purchases/*-rules.ts`);
 * - the advice of the counter pages, by hero and against Paige (`core/counters/hero-counters.ts`,
 *   `core/counters/paige-threats.ts`);
 * - the values the hero page adds to the game's own (`core/hero-page/ability-card.ts`).
 *
 * After checking these tables against a new patch, raise {@link GAME_DATA_BUILD} to the build of
 * that patch. Until then, {@link handKeptDataStatus} tells the app that the game moved on, and the
 * app writes it in its log once per session: a silent staleness becomes a visible one.
 *
 * @packageDocumentation
 */

/**
 * The client version (the game build, as deadlock-api numbers it) the hand-kept tables were last
 * checked against: December 2026.
 */
export const GAME_DATA_BUILD = 6899;

/** Whether the hand-kept tables were checked against the build the game is at. */
export type HandKeptDataStatus =
  /** Checked against the latest build, or a later one. */
  | 'current'
  /** The game is at a later build: the tables may be out of date. */
  | 'outdated'
  /** The latest build cannot be read (offline on a first launch, say). */
  | 'unknown';

/**
 * Compare the build of the hand-kept tables with the build the game is at.
 *
 * @param latestBuild - The latest client version deadlock-api knows, or `null` when unknown.
 * @returns See {@link HandKeptDataStatus}.
 */
export function handKeptDataStatus(latestBuild: number | null): HandKeptDataStatus {
  if (latestBuild === null) {
    return 'unknown';
  }
  return latestBuild > GAME_DATA_BUILD ? 'outdated' : 'current';
}
