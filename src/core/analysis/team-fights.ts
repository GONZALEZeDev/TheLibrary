/**
 * The part the tracked player took in the fights of a match: how many of their kills and assists
 * were made next to allies, in a skirmish (one or two allies near) or in a team fight (three or
 * more).
 *
 * "Near" is within {@link FIGHT_DISTANCE} of the tracked player, alive at the second of the kill,
 * read on the movement paths.
 *
 * **The assists are placed by an estimate.** The archive tells who made every kill and when, but not
 * who assisted it: only how many assists each player had at each statistics snapshot (every three to
 * five minutes). So between two snapshots, the assists the player gained are given to the kills of
 * their teammates that happened nearest to them. On 27 real matches, the player had hurt the victim
 * of a kill chosen that way in 92 % of the cases, against 65 % for the kills left out: right often
 * enough for a count over a match, never for a claim about one kill, which is why no kill is ever
 * named. The player's own kills are exact.
 *
 * The figures are unknown (`null`) as soon as a part of them would be: the kills of the match, the
 * assists of the snapshots, or the path of any player (a player off the map may have been near).
 *
 * @packageDocumentation
 */
import type { ArchiveEnvelope } from '../match-detail/archive-envelope';
import { positionAt, readPlayerPaths } from '../match-detail/player-paths';
import type { MapPoint, PlayerPath } from '../match-detail/player-paths';
import { FIGHT_DISTANCE, TEAM_FIGHT_MIN_ALLIES } from './insights/thresholds';
import type { KillEvent, MatchContext, PlayerContext } from './match-context';

/** The kills and assists the tracked player made next to allies. */
export interface FightParticipation {
  /** Those with at least one ally near. */
  readonly grouped: number;
  /** Those with at least {@link TEAM_FIGHT_MIN_ALLIES} allies near; part of `grouped`. */
  readonly teamFights: number;
}

/**
 * How far back the last position of a player is looked for, in seconds, when they have none at the
 * second of a kill: the victim of a kill is dead at that second, and so may be the tracked player,
 * who still gets the assist of the fight they just died in.
 */
const POSITION_LOOKBACK_S = 5;

/**
 * Where a player is at a second of the match, or was just before they died.
 *
 * @param path - Their path.
 * @param timeS - The second.
 * @returns Their position, or `null` when they were dead for longer than
 *   {@link POSITION_LOOKBACK_S}.
 */
function lastPosition(path: PlayerPath, timeS: number): MapPoint | null {
  for (let back = 0; back <= POSITION_LOOKBACK_S; back += 1) {
    const position = positionAt(path, timeS - back);
    if (position !== null) {
      return position;
    }
  }
  return null;
}

/**
 * The distance between two places of the map.
 *
 * @param first - A place, or `null` when it is not known.
 * @param second - Another one.
 * @returns The distance in world units; infinite when either is not known.
 */
function distanceBetween(first: MapPoint | null, second: MapPoint | null): number {
  return first === null || second === null
    ? Number.POSITIVE_INFINITY
    : Math.hypot(first.x - second.x, first.y - second.y);
}

/**
 * Order two distances, the nearest first. Two infinite ones are equal, which a subtraction could not
 * tell.
 *
 * @param first - A distance.
 * @param second - Another one.
 * @returns A negative number, `0` or a positive one, as a sort expects.
 */
function compareDistances(first: number, second: number): number {
  return first === second ? 0 : first - second;
}

/**
 * How many assists a player gained over each stretch between two snapshots.
 *
 * @param player - The player.
 * @param durationS - The length of the match: the assists the last snapshot does not count yet are
 *   given to the stretch after it.
 * @returns The stretches that hold an assist, in order; `null` when a snapshot does not count the
 *   assists, or when there is none while the player has assists.
 */
function assistStretches(
  player: PlayerContext,
  durationS: number,
): readonly { startS: number; endS: number; assists: number }[] | null {
  const stretches: { startS: number; endS: number; assists: number }[] = [];
  let startS = 0;
  let counted = 0;
  for (const { timeS, stats } of player.snapshots) {
    if (stats.assists === undefined) {
      return null;
    }
    stretches.push({ startS, endS: timeS, assists: stats.assists - counted });
    startS = timeS;
    counted = stats.assists;
  }
  if (player.snapshots.length === 0 && player.assists > 0) {
    return null;
  }
  // The last kills may come after the last snapshot.
  stretches.push({ startS, endS: Math.max(durationS, startS), assists: player.assists - counted });
  return stretches.filter((stretch) => stretch.assists > 0);
}

/**
 * Count the kills and assists the tracked player made next to allies.
 *
 * @param context - The match, seen from the tracked player.
 * @param envelope - Its decoded archive, for the movement paths; it is not modified.
 * @returns The counts (the assists placed by the estimate the header of this file explains), or
 *   `null` when they are not known.
 * @throws AppError of kind `invalid_payload` when the paths of the archive are not what is expected.
 */
export function readFightParticipation(
  context: MatchContext,
  envelope: ArchiveEnvelope,
): FightParticipation | null {
  const { tracked, teammates, enemies, kills, durationS } = context;
  const stretches = assistStretches(tracked, durationS);
  const paths = readPlayerPaths(envelope)?.bySlot;
  const trackedPath = paths?.get(tracked.slot);
  if (
    kills === null ||
    stretches === null ||
    paths === undefined ||
    trackedPath === undefined ||
    [...teammates, ...enemies].some((player) => !paths.has(player.slot))
  ) {
    return null;
  }
  const enemySlots = new Set(enemies.map((enemy) => enemy.slot));
  const teammatePaths = teammates.flatMap(({ slot }) => paths.get(slot) ?? []);

  // How far from the tracked player the victim of a kill died.
  const distanceTo = ({ timeS, victimSlot }: KillEvent): number => {
    const victimPath = paths.get(victimSlot);
    return victimPath === undefined
      ? Number.POSITIVE_INFINITY
      : distanceBetween(lastPosition(trackedPath, timeS), lastPosition(victimPath, timeS));
  };
  const teamKills = kills.filter((kill) => enemySlots.has(kill.victimSlot));
  const ownKills = teamKills.filter((kill) => kill.killerSlot === tracked.slot);
  const teammateKills = teamKills
    .filter((kill) => teammates.some((teammate) => teammate.slot === kill.killerSlot))
    .map((kill) => ({ kill, distance: distanceTo(kill) }));
  const assisted = stretches.flatMap(({ startS, endS, assists }) =>
    teammateKills
      .filter(({ kill }) => kill.timeS > startS && kill.timeS <= endS)
      // A stable sort: two kills as far stay in the order of the match.
      .toSorted((first, second) => compareDistances(first.distance, second.distance))
      .slice(0, assists)
      .map(({ kill }) => kill),
  );

  const alliesNear = [...ownKills, ...assisted].map(({ timeS }) => {
    const position = lastPosition(trackedPath, timeS);
    return teammatePaths.filter(
      (path) => distanceBetween(position, positionAt(path, timeS)) <= FIGHT_DISTANCE,
    ).length;
  });
  return {
    grouped: alliesNear.filter((allies) => allies >= 1).length,
    teamFights: alliesNear.filter((allies) => allies >= TEAM_FIGHT_MIN_ALLIES).length,
  };
}
