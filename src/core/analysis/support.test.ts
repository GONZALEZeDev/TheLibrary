/**
 * Tests of the support figures of a match: the damage, healing and barrier of the tracked player in
 * each phase, and the values projected from them.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { testMatchContext, testPlayer, testSnapshot } from '../../test/analysis-context';
import type { MatrixFacts } from './purchases/matrix-facts';
import {
  CHARGE_HEALING_KEY,
  GROUPED_TAKEDOWNS_KEY,
  projectSupportValues,
  RALLYING_CHARGE_CLASS,
  SUPPORT_STATS,
  supportBreakdown,
  TAKEDOWNS_KEY,
  TEAM_FIGHT_TAKEDOWNS_KEY,
  TEAM_KILLS_KEY,
} from './support';

/** The slot of the only lane opponent of the tests. */
const LANE_OPPONENT = 7;

/**
 * Matrix facts in which the tracked player dealt the given damage to their lane opponent by 600 s.
 *
 * @param damageBy600 - The damage to the lane opponent at 600 s.
 * @returns The facts.
 */
function matrixWith(damageBy600: number): MatrixFacts {
  return {
    damageTakenFrom: new Map(),
    trackedDamageByKind: { bullet: 0, ability: 0, melee: 0 },
    healPreventedOn: new Map(),
    healingBySource: new Map(),
    damageDealtTo: (slot, timeS) => (slot === LANE_OPPONENT && timeS === 600 ? damageBy600 : null),
  };
}

/** A tracked player with support counters on the snapshot grid of a real match. */
const SUPPORT_PLAYER = testPlayer({
  lane: 4,
  snapshots: [
    testSnapshot(540, {
      player_damage: 1_800,
      teammate_healing: 180,
      self_healing: 0,
      player_healing: 180,
      teammate_barriering: 300,
      player_barriering: 900,
      heal_prevented: 0,
    }),
    testSnapshot(720, {
      player_damage: 2_400,
      teammate_healing: 240,
      self_healing: 60,
      player_healing: 300,
      teammate_barriering: 420,
      player_barriering: 1_200,
      heal_prevented: 0,
    }),
    testSnapshot(1_500, {
      player_damage: 8_000,
      teammate_healing: 900,
      self_healing: 300,
      player_healing: 1_200,
      teammate_barriering: 1_500,
      player_barriering: 3_000,
      heal_prevented: 400,
    }),
    testSnapshot(1_800, {
      player_damage: 10_000,
      teammate_healing: 1_500,
      self_healing: 400,
      player_healing: 1_900,
      teammate_barriering: 2_400,
      player_barriering: 4_500,
      heal_prevented: 640,
    }),
  ],
});

/** A 30-minute match seen from {@link SUPPORT_PLAYER}, with one lane opponent. */
const MATCH = testMatchContext({
  durationS: 1_800,
  tracked: SUPPORT_PLAYER,
  laneOpponents: [testPlayer({ slot: LANE_OPPONENT, team: 1, lane: 4 })],
});

describe('supportBreakdown', () => {
  it('reads the 600 s edge between the 540 and 720 snapshots', () => {
    const early = supportBreakdown(MATCH, null).phases[0];

    // teammate_healing: 180 + (240 − 180) × 60 / 180 = 200.
    expect(early?.cells.ally_healing.value).toBeCloseTo(200);
    // player_damage: 1 800 + 600 × 60 / 180 = 2 000.
    expect(early?.cells.hero_damage.value).toBeCloseTo(2_000);
  });

  it('splits the barrier into allies and self', () => {
    const late = supportBreakdown(MATCH, null).phases[2];

    // From 1 500 to 1 800 s: barrier given 4 500 − 3 000, of which allies 2 400 − 1 500.
    expect(late?.cells.ally_barrier.value).toBe(900);
    expect(late?.cells.self_barrier.value).toBe(600);
    expect(late?.cells.self_healing.value).toBe(100);
    // Healing + barrier given: (1 900 − 1 200) + (4 500 − 3 000).
    expect(late?.cells.given_total.value).toBe(2_200);
  });

  it('gives the damage to the lane opponents in the early phase only', () => {
    const breakdown = supportBreakdown(MATCH, matrixWith(1_650));

    expect(breakdown.phases[0]?.cells.lane_opponent_damage.value).toBe(1_650);
    expect(breakdown.phases[1]?.cells.lane_opponent_damage.value).toBeNull();
    // Without the matrix, unknown rather than 0.
    expect(supportBreakdown(MATCH, null).phases[0]?.cells.lane_opponent_damage.value).toBeNull();
  });

  it('has only the phases a short match reached', () => {
    const short = supportBreakdown({ ...MATCH, durationS: 540 }, null);

    expect(short.phases.map((phase) => phase.span.phase)).toEqual(['early']);
  });

  it('reads the healing prevented over the whole match', () => {
    expect(supportBreakdown(MATCH, null).healPrevented).toBe(640);
  });

  it('lists every stat in the order of the block', () => {
    expect(SUPPORT_STATS).toEqual([
      'hero_damage',
      'lane_opponent_damage',
      'given_total',
      'ally_healing',
      'ally_barrier',
      'self_healing',
      'self_barrier',
    ]);
  });
});

describe('projectSupportValues', () => {
  it('projects the support keys and leaves the unknown values out', () => {
    const values = projectSupportValues(MATCH, null, null);

    expect(values.get('support.ally_barrier.late')).toBe(900);
    expect(values.get('support.heal_prevented')).toBe(640);
    // No matrix: the lane-opponent damage is unknown, so it is not written.
    expect(values.has('support.lane_opponent_damage.early')).toBe(false);
    // The lane-opponent damage has no mid or late value at all.
    expect(values.has('support.lane_opponent_damage.mid')).toBe(false);
  });

  it('projects the rate of healing + barrier over the community span of each phase', () => {
    const values = projectSupportValues(MATCH, null, null);

    // A 30-minute match is in the 30–35 min window, whose matches all reach 30:00: every phase is
    // compared whole, as a rate per minute (10 minutes of early game, 5 of late game).
    expect(values.get('support.given_total.early.community_window')).toBeCloseTo(
      (supportBreakdown(MATCH, null).phases[0]?.cells.given_total.value ?? 0) / 10,
    );
    expect(values.get('support.given_total.late.community_window')).toBeCloseTo(2_200 / 5);
    // A 24-minute match has no late phase, so no late community window either.
    const shorter = projectSupportValues({ ...MATCH, durationS: 1_440 }, null, null);
    expect(shorter.has('support.given_total.late.community_window')).toBe(false);
  });

  it('projects the healing of the ultimate to the allies, the player left out', () => {
    const match = testMatchContext({
      teammates: [testPlayer({ slot: 2 }), testPlayer({ slot: 3 })],
    });
    const healing = (rows: readonly (readonly [number, number])[]): MatrixFacts => ({
      ...matrixWith(0),
      healingBySource: new Map([[RALLYING_CHARGE_CLASS, new Map(rows)]]),
    });

    const healed = projectSupportValues(
      match,
      healing([
        [1, 900],
        [2, 400],
        [3, 250],
      ]),
      null,
    );
    expect(healed.get(CHARGE_HEALING_KEY)).toBe(650);
    // A matrix with no such row is a charge that healed nobody; no matrix, an unknown figure.
    expect(projectSupportValues(match, matrixWith(0), null).get(CHARGE_HEALING_KEY)).toBe(0);
    expect(projectSupportValues(match, null, null).has(CHARGE_HEALING_KEY)).toBe(false);
  });

  it('projects the part taken in the fights, and only the exact counts without it', () => {
    const match = testMatchContext({
      tracked: testPlayer({ kills: 3, assists: 12 }),
      teammates: [testPlayer({ slot: 2, kills: 9 }), testPlayer({ slot: 3, kills: 8 })],
    });

    const known = projectSupportValues(match, null, { grouped: 11, teamFights: 4 });
    expect(known.get(TAKEDOWNS_KEY)).toBe(15);
    expect(known.get(TEAM_KILLS_KEY)).toBe(20);
    expect(known.get(GROUPED_TAKEDOWNS_KEY)).toBe(11);
    expect(known.get(TEAM_FIGHT_TAKEDOWNS_KEY)).toBe(4);
    const unknown = projectSupportValues(match, null, null);
    expect(unknown.get(TAKEDOWNS_KEY)).toBe(15);
    expect(unknown.has(GROUPED_TAKEDOWNS_KEY)).toBe(false);
  });
});
