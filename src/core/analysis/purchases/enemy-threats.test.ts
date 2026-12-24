/**
 * Tests of the threats of a match: the enemies whose damage, kills, resistance or sustain stood out
 * against what their hero usually does.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { testMatchContext, testPlayer, testSnapshot } from '../../../test/analysis-context';
import type { KillEvent, PlayerContext } from '../match-context';
import { findThreats } from './enemy-threats';
import type { MatrixFacts } from './matrix-facts';
import type { HeroAverage } from './purchase-reference';

/** The tracked player's slot; enemies are 7 to 12. */
const TRACKED = 1;

/** Heroes of the tests. */
const VINDICTA = 3;
const ABRAMS = 6;
const VICTOR = 66;
const HAZE = 13;

/** A 35-minute match. */
const DURATION_S = 2_100;

/**
 * The averages of a hero at the reference rank.
 *
 * @param heroId - The hero.
 * @param overrides - What to change.
 * @returns The averages: 5 kills, 5 deaths, 8 assists, 15 000 damage, 15 000 taken per match.
 */
function average(heroId: number, overrides: Partial<HeroAverage> = {}): HeroAverage {
  return {
    heroId,
    matches: 2_000,
    kills: 5,
    deaths: 5,
    assists: 8,
    playerDamage: 15_000,
    damageTaken: 15_000,
    ...overrides,
  };
}

/** Every hero of the tests has the same averages. */
const AVERAGES = new Map([VINDICTA, ABRAMS, VICTOR, HAZE].map((id) => [id, average(id)]));

/**
 * An enemy with final counters at the end of the match and at 25:00.
 *
 * @param slot - His slot.
 * @param heroId - His hero.
 * @param counts - His kills, deaths and assists, and his counters.
 * @returns The enemy.
 */
function enemy(
  slot: number,
  heroId: number,
  counts: {
    kills: number;
    deaths: number;
    assists?: number;
    damage?: number;
    damageAt25?: number;
    taken?: number;
    sustain?: number;
  },
): PlayerContext {
  const damage = counts.damage ?? 10_000;
  return testPlayer({
    slot,
    team: 1,
    heroId,
    kills: counts.kills,
    deaths: counts.deaths,
    assists: counts.assists ?? 4,
    snapshots: [
      testSnapshot(1_500, { player_damage: counts.damageAt25 ?? damage / 2 }),
      testSnapshot(DURATION_S, {
        player_damage: damage,
        player_damage_taken: counts.taken ?? 10_000,
        damage_mitigated: 3_000,
        player_healing: counts.sustain ?? 500,
        player_barriering: 0,
      }),
    ],
  });
}

/**
 * A player of the tracked team with some healing + barrier given.
 *
 * @param slot - The slot.
 * @param sustain - Their healing + barrier given.
 * @returns The player.
 */
function ally(slot: number, sustain: number): PlayerContext {
  return testPlayer({
    slot,
    team: 0,
    snapshots: [testSnapshot(DURATION_S, { player_healing: sustain, player_barriering: 0 })],
  });
}

/**
 * Kills of a match, in time order.
 *
 * @param events - `[time, killer slot, victim slot]`.
 * @returns The kills.
 */
function kills(events: readonly (readonly [number, number, number])[]): KillEvent[] {
  return events.map(([timeS, killerSlot, victimSlot]) => ({ timeS, killerSlot, victimSlot }));
}

/** Five quiet enemies: under every threshold. */
const QUIET = [8, 9, 10, 11, 12].map((slot) => enemy(slot, HAZE, { kills: 2, deaths: 5 }));

describe('findThreats', () => {
  it('flags a carry with 1.5× the damage and the kills + assists per death of his hero', () => {
    // 14 200 damage for 1 death against 3 000 per death; 9 + 4 per death against 2.6.
    const vindicta = enemy(7, VINDICTA, { kills: 9, deaths: 1, damage: 14_200, taken: 3_500 });
    const context = testMatchContext({
      durationS: DURATION_S,
      tracked: testPlayer({ slot: TRACKED }),
      enemies: [vindicta, ...QUIET],
    });

    const [threat, ...others] = findThreats(context, null, AVERAGES);

    expect(others).toEqual([]);
    expect(threat).toMatchObject({ slot: 7, heroId: VINDICTA, profiles: ['carry'] });
    // The smaller of the two ratios: 13 / 2.6 = 5, 14 200 / 3 000 ≈ 4.73.
    expect(threat?.ratio).toBeCloseTo(14_200 / 3_000);
  });

  it('flags a tank on the damage he took per death', () => {
    // 45 000 taken for 2 deaths against 3 000 per death.
    const abrams = enemy(7, ABRAMS, { kills: 1, deaths: 2, taken: 45_000 });
    const context = testMatchContext({ durationS: DURATION_S, enemies: [abrams, ...QUIET] });

    const [threat] = findThreats(context, null, AVERAGES);

    expect(threat?.profiles).toEqual(['tank']);
    expect(threat?.damageMitigated).toBe(3_000);
    // A tank has no dangerous moment: it is not about kills.
    expect(threat?.dangerousAtS).toBeNull();
  });

  it('flags the top sustain of the enemy team above 1.5× the median of the twelve', () => {
    const victor = enemy(7, VICTOR, { kills: 2, deaths: 5, sustain: 9_800 });
    const context = testMatchContext({
      durationS: DURATION_S,
      tracked: ally(TRACKED, 6_000),
      teammates: [2, 3, 4, 5, 6].map((slot) => ally(slot, 800)),
      enemies: [victor, ...QUIET],
    });

    const [threat] = findThreats(context, null, AVERAGES);

    expect(threat).toMatchObject({ heroId: VICTOR, profiles: ['support'], sustainGiven: 9_800 });
    // A support only: no figure against his hero's usual level.
    expect(threat?.heroRatio).toBeNull();
  });

  it("keeps a carry's ratio to his hero apart when he is the enemy support too", () => {
    const vindicta = enemy(7, VINDICTA, {
      kills: 9,
      deaths: 1,
      damage: 14_200,
      taken: 3_500,
      sustain: 60_000,
    });
    const context = testMatchContext({
      durationS: DURATION_S,
      tracked: ally(TRACKED, 6_000),
      teammates: [2, 3, 4, 5, 6].map((slot) => ally(slot, 800)),
      enemies: [vindicta, ...QUIET],
    });

    const [threat] = findThreats(context, null, AVERAGES);

    expect(threat?.profiles).toEqual(['carry', 'support']);
    // The support ratio (60 000 against a median of 650) orders him; the carry's ratio to his hero
    // is the one the card shows next to "the usual level of this hero".
    expect(threat?.ratio).toBeGreaterThan(50);
    expect(threat?.heroRatio).toBeCloseTo(14_200 / 3_000);
  });

  it('finds the support profile even without the averages of the heroes', () => {
    const victor = enemy(7, VICTOR, { kills: 2, deaths: 5, sustain: 9_800 });
    const carry = enemy(8, VINDICTA, { kills: 9, deaths: 1, damage: 14_200, taken: 3_500 });
    const context = testMatchContext({ durationS: DURATION_S, enemies: [victor, carry] });

    expect(findThreats(context, null, null).map((threat) => threat.heroId)).toEqual([VICTOR]);
  });

  it('dates a carry from the kill at which he leads by three with three kills', () => {
    const vindicta = enemy(7, VINDICTA, { kills: 9, deaths: 1, damage: 14_200, taken: 3_500 });
    const context = testMatchContext({
      durationS: DURATION_S,
      tracked: testPlayer({ slot: TRACKED }),
      enemies: [vindicta, ...QUIET],
      kills: kills([
        [300, 7, TRACKED],
        [420, 2, 7],
        [600, 7, 2],
        [800, 7, 3],
        // 3 kills, 1 death: a lead of 2.
        [910, 7, TRACKED],
        // 4 kills, 1 death: a lead of 3 at 15:10.
      ]),
    });

    const [threat] = findThreats(context, null, AVERAGES);

    expect(threat?.dangerousAtS).toBe(910);
    expect(threat?.killsOnTracked).toBe(2);
  });

  it('counts a death to the troopers or a tower against his lead', () => {
    const vindicta = enemy(7, VINDICTA, { kills: 9, deaths: 1, damage: 14_200, taken: 3_500 });
    const heroKills = kills([
      [300, 7, TRACKED],
      [600, 7, 2],
      [800, 7, 3],
      [910, 7, TRACKED],
    ]);
    const context = testMatchContext({
      durationS: DURATION_S,
      tracked: testPlayer({ slot: TRACKED }),
      enemies: [vindicta, ...QUIET],
      kills: heroKills,
      // He died to the troopers at 7:00: no hero killed him, but he lost his lead all the same.
      deaths: [...heroKills, { timeS: 420, killerSlot: null, victimSlot: 7 }].toSorted(
        (first, second) => first.timeS - second.timeS,
      ),
    });

    const [threat] = findThreats(context, null, AVERAGES);

    // 3 kills and 1 death at 13:20 (a lead of 2); a lead of 3 only at 15:10.
    expect(threat?.dangerousAtS).toBe(910);
  });

  it('leaves the dangerous moment unknown when the kills of the match are', () => {
    const vindicta = enemy(7, VINDICTA, { kills: 9, deaths: 1, damage: 14_200, taken: 3_500 });
    const context = testMatchContext({
      durationS: DURATION_S,
      enemies: [vindicta, ...QUIET],
      kills: null,
    });

    const [threat] = findThreats(context, null, AVERAGES);

    expect(threat?.profiles).toEqual(['carry']);
    expect(threat?.dangerousAtS).toBeNull();
    expect(threat?.killsOnTracked).toBeNull();
  });

  it('ranks a late-game carry above an early one with the same ratio', () => {
    // Same figures, but one dealt 80 % of his damage after 25:00, the other 10 %.
    const early = enemy(7, VINDICTA, { kills: 9, deaths: 1, damage: 14_200, damageAt25: 12_780 });
    const late = enemy(8, HAZE, { kills: 9, deaths: 1, damage: 14_200, damageAt25: 2_840 });
    const context = testMatchContext({ durationS: DURATION_S, enemies: [early, late] });

    const threats = findThreats(context, null, AVERAGES);

    expect(threats.map((threat) => threat.slot)).toEqual([8, 7]);
    expect(threats[0]?.lateDamageShare).toBeCloseTo(0.8);
  });

  it('keeps at most three threats', () => {
    const carries = [7, 8, 9, 10].map((slot) =>
      enemy(slot, VINDICTA, { kills: 9, deaths: 1, damage: 10_000 + slot * 1_000 }),
    );
    const context = testMatchContext({ durationS: DURATION_S, enemies: carries });

    expect(findThreats(context, null, AVERAGES).map((threat) => threat.slot)).toEqual([10, 9, 8]);
  });

  it('never makes a carry or a tank of a hero without average, nor of an enemy who left', () => {
    const unknownHero = enemy(7, 999, { kills: 9, deaths: 1, damage: 14_200, taken: 3_500 });
    const emptyAverage = enemy(8, ABRAMS, { kills: 9, deaths: 1, damage: 14_200, taken: 3_500 });
    // Left after a few minutes: nothing of note.
    const leaver = enemy(9, VINDICTA, { kills: 0, deaths: 1, assists: 0, damage: 900, taken: 600 });
    const context = testMatchContext({
      durationS: DURATION_S,
      enemies: [unknownHero, emptyAverage, leaver],
    });
    const averages = new Map([
      [ABRAMS, average(ABRAMS, { matches: 0 })],
      [VINDICTA, average(VINDICTA)],
    ]);

    expect(findThreats(context, null, averages)).toEqual([]);
  });

  it('reads the damage each threat dealt to the tracked player from the matrix', () => {
    const vindicta = enemy(7, VINDICTA, { kills: 9, deaths: 1, damage: 14_200, taken: 3_500 });
    const matrix: MatrixFacts = {
      damageTakenFrom: new Map([
        [7, { bullet: 1_500, ability: 300, melee: 100 }],
        [8, { bullet: 100, ability: 0, melee: 0 }],
      ]),
      trackedDamageByKind: { bullet: 0, ability: 0, melee: 0 },
      healPreventedOn: new Map(),
      healingBySource: new Map(),
      damageDealtTo: () => null,
    };
    const context = testMatchContext({ durationS: DURATION_S, enemies: [vindicta, ...QUIET] });

    const [threat] = findThreats(context, matrix, AVERAGES);

    expect(threat?.damageToTracked).toEqual({ bullet: 1_500, ability: 300, melee: 100 });
    expect(threat?.shareOfDamageTaken).toBeCloseTo(1_900 / 2_000);
  });
});
