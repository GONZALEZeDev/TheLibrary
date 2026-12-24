/**
 * Tests of the part the tracked player takes in the fights: which kills their assists are given to,
 * and who counts as near.
 *
 * Every payload here is synthetic. Each player stands at one place for the whole match; the
 * resolution and the bounds of the paths are the same power of two, so that a distance is exact.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { testMatchContext, testPlayer, testSnapshot } from '../../test/analysis-context';
import { testAccountId } from '../../test/test-data';
import { parseMatchMetadata } from '../deadlock-api/match-metadata.schema';
import { PAIGE_HERO_ID } from '../domain/hero';
import { createArchiveEnvelope } from '../match-detail/archive-envelope';
import type { ArchiveEnvelope } from '../match-detail/archive-envelope';
import type { MatchContext } from './match-context';
import { FIGHT_DISTANCE } from './insights/thresholds';
import { readFightParticipation } from './team-fights';

/** How long the match lasts, in seconds. */
const DURATION_S = 600;

/** The resolution of a path's coordinates, and the width of its bounds. */
const RESOLUTION = 16_384;

/** The slot of the tracked player; their team is slots 1 to 6. */
const TRACKED = 1;

/** Where the tracked player stands: away from the corner a dead sample decodes to. */
const HOME = 2_000;

/** Where a player stands when a test does not place them. */
const FAR = 15_000;

/** The slots of the match. */
const SLOTS = Array.from({ length: 12 }, (_, index) => index + 1);

/** Where the players stand, as a distance east of the tracked player, by slot. */
type Distances = Readonly<Record<number, number>>;

/**
 * An archive in which every player stands still.
 *
 * @param distances - How far from the tracked player some of them stand; the others are far.
 * @param options - The slots that have a path (all by default), and the seconds from which the
 *   tracked player is dead to the end.
 * @returns The envelope.
 */
function archive(
  distances: Distances,
  options: { readonly pathSlots?: readonly number[]; readonly trackedDiesAtS?: number } = {},
): ArchiveEnvelope {
  const { pathSlots = SLOTS, trackedDiesAtS = Number.POSITIVE_INFINITY } = options;
  const seconds = Array.from({ length: DURATION_S + 1 }, (_, index) => index);
  const payload = parseMatchMetadata({
    match_info: {
      match_id: 100_000_001,
      start_time: 1_760_000_000,
      duration_s: DURATION_S,
      game_mode: 1,
      match_mode: 4,
      players: SLOTS.map((slot) => ({
        account_id: 2_000_000 + slot,
        player_slot: slot,
        team: slot <= 6 ? 0 : 1,
        hero_id: slot === TRACKED ? PAIGE_HERO_ID : 100 + slot,
        deaths: 0,
      })),
      match_paths: {
        version: 1,
        interval_s: 1,
        x_resolution: RESOLUTION,
        y_resolution: RESOLUTION,
        paths: pathSlots.map((slot) => {
          const distance = slot === TRACKED ? 0 : distances[slot];
          const x = distance === undefined ? FAR : HOME + distance;
          const dead = (second: number) => slot === TRACKED && second >= trackedDiesAtS;
          return {
            player_slot: slot,
            x_min: 0,
            x_max: RESOLUTION,
            y_min: 0,
            y_max: RESOLUTION,
            x_pos: seconds.map((second) => (dead(second) ? 0 : x)),
            y_pos: seconds.map((second) => (dead(second) ? 0 : HOME)),
            health: seconds.map((second) => (dead(second) ? 0 : 100)),
            combat_type: seconds.map(() => 0),
          };
        }),
      },
    },
  });
  return createArchiveEnvelope(payload, testAccountId(2_000_000 + TRACKED), 1_760_000_123_456);
}

/**
 * The context of the match: two teams of six, the kills given.
 *
 * @param kills - The kills, as `[time, killer slot, victim slot]`.
 * @param assistsAt - The assists of the tracked player at some snapshots, as `[time, assists]`; the
 *   last one is their total.
 * @returns The context.
 */
function match(
  kills: readonly (readonly [number, number, number])[],
  assistsAt: readonly (readonly [number, number])[],
): MatchContext {
  return testMatchContext({
    durationS: DURATION_S,
    tracked: testPlayer({
      slot: TRACKED,
      assists: assistsAt.at(-1)?.[1] ?? 0,
      snapshots: assistsAt.map(([timeS, assists]) => testSnapshot(timeS, { assists })),
    }),
    teammates: [2, 3, 4, 5, 6].map((slot) => testPlayer({ slot, heroId: 100 + slot })),
    enemies: [7, 8, 9, 10, 11, 12].map((slot) => testPlayer({ slot, team: 1, heroId: 100 + slot })),
    kills: kills.map(([timeS, killerSlot, victimSlot]) => ({ timeS, killerSlot, victimSlot })),
  });
}

describe('readFightParticipation', () => {
  it("counts the player's own kills with an ally near, and those of a team fight", () => {
    const context = match([[100, TRACKED, 7]], [[600, 0]]);

    // An ally exactly at the distance is near; one unit further is not.
    expect(readFightParticipation(context, archive({ 2: FIGHT_DISTANCE }))).toEqual({
      grouped: 1,
      teamFights: 0,
    });
    expect(readFightParticipation(context, archive({ 2: FIGHT_DISTANCE + 1 }))).toEqual({
      grouped: 0,
      teamFights: 0,
    });
    // Three allies near make it a team fight; the enemies near do not count.
    expect(readFightParticipation(context, archive({ 2: 100, 3: 200, 7: 50 }))?.teamFights).toBe(0);
    expect(readFightParticipation(context, archive({ 2: 100, 3: 200, 4: 300 }))).toEqual({
      grouped: 1,
      teamFights: 1,
    });
  });

  it('gives the assists of a stretch to the kills of teammates nearest to the player', () => {
    // Two kills before 180 s for one assist, one kill after it for none.
    const context = match(
      [
        [60, 3, 8],
        [120, 2, 7],
        [300, 2, 7],
      ],
      [
        [180, 1],
        [600, 1],
      ],
    );

    // Slot 2 is near and killed slot 7 near the player: the assist is grouped, and counted once.
    expect(readFightParticipation(context, archive({ 2: 500, 7: 600 }))).toEqual({
      grouped: 1,
      teamFights: 0,
    });
  });

  it('counts neither the kills of the enemies nor more kills than there are assists', () => {
    const context = match(
      [
        [60, 9, 2],
        [61, 8, 3],
      ],
      [[600, 2]],
    );

    expect(readFightParticipation(context, archive({ 2: 100, 3: 100 }))).toEqual({
      grouped: 0,
      teamFights: 0,
    });
  });

  it('counts the assist of a fight the player just died in, but not one made long after', () => {
    const near: Distances = { 2: 100, 7: 100 };
    const fightAt = (timeS: number) => match([[timeS, 2, 7]], [[600, 1]]);

    expect(
      readFightParticipation(fightAt(103), archive(near, { trackedDiesAtS: 100 }))?.grouped,
    ).toBe(1);
    expect(
      readFightParticipation(fightAt(120), archive(near, { trackedDiesAtS: 100 }))?.grouped,
    ).toBe(0);
  });

  it('gives the assists the last snapshot does not count to the kills after it', () => {
    const context = match([[590, 2, 7]], [[500, 0]]);
    const late = { ...context, tracked: { ...context.tracked, assists: 1 } };

    expect(readFightParticipation(late, archive({ 2: 100, 7: 100 }))?.grouped).toBe(1);
  });

  it('is unknown without the kills, the assists of a snapshot or the path of a player', () => {
    const context = match([[100, TRACKED, 7]], [[600, 0]]);
    const near = archive({ 2: 100 });

    expect(readFightParticipation({ ...context, kills: null }, near)).toBeNull();
    const uncounted = { ...context.tracked, snapshots: [testSnapshot(600)] };
    expect(readFightParticipation({ ...context, tracked: uncounted }, near)).toBeNull();
    expect(
      readFightParticipation(context, archive({ 2: 100 }, { pathSlots: SLOTS.slice(0, 11) })),
    ).toBeNull();
  });
});
