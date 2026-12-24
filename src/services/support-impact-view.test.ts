/**
 * Tests of the impact part of the support block: the key abilities and the fights, with what the
 * player usually does.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { testMatchId } from '../test/test-data';
import type { PreviousMatch } from './metrics.repository';
import { buildSupportImpact } from './support-impact-view';

/** A 30-minute match. */
const DURATION_S = 1_800;

/** The values of the match. */
const VALUES = new Map<string, number | null>([
  ['damage_source.ability_bookworm_aoemagic', 6_000],
  ['damage_source.ability_bookworm_knightcharge', 1_500],
  ['support.charge_healing', 3_000],
  ['support.takedowns', 20],
  ['support.team_kills', 40],
  ['support.grouped_takedowns', 15],
  ['support.team_fight_takedowns', 6],
]);

/**
 * Earlier matches of 15 minutes, all alike.
 *
 * @param count - How many.
 * @param values - What each holds.
 * @returns The matches.
 */
function earlier(count: number, values: ReadonlyMap<string, number | null>): PreviousMatch[] {
  return Array.from({ length: count }, (_, index) => ({
    matchId: testMatchId(100_000_001 + index),
    durationS: 900,
    values,
  }));
}

describe('buildSupportImpact', () => {
  it('gives each figure with the usual one, brought to the length of the match', () => {
    const habits = new Map([
      ['damage_source.ability_bookworm_aoemagic', 1_500],
      ['support.charge_healing', 900],
      ['support.takedowns', 10],
      ['support.grouped_takedowns', 6],
    ]);

    const impact = buildSupportImpact(VALUES, DURATION_S, earlier(5, habits));

    // 1,500 in 15 minutes is 3,000 in 30.
    expect(impact.captivatingReadDamage).toEqual({ value: 6_000, usual: 3_000 });
    expect(impact.chargeHealing).toEqual({ value: 3_000, usual: 1_800 });
    // The charge dealt nothing in the earlier matches, which hold the damage of another source.
    expect(impact.chargeDamage).toEqual({ value: 1_500, usual: 0 });
    expect(impact.fights).toEqual({
      takedowns: 20,
      teamKills: 40,
      grouped: { skirmishes: 9, teamFights: 6, share: 0.75, usualShare: 0.6 },
    });
  });

  it('gives no usual figure with too few earlier matches', () => {
    const impact = buildSupportImpact(VALUES, DURATION_S, earlier(4, VALUES));

    expect(impact.captivatingReadDamage.usual).toBeNull();
    expect(impact.fights?.grouped?.usualShare).toBeNull();
  });

  it('keeps an unknown figure unknown', () => {
    const impact = buildSupportImpact(new Map(), DURATION_S, []);

    expect(impact).toEqual({
      captivatingReadDamage: { value: null, usual: null },
      chargeDamage: { value: null, usual: null },
      chargeHealing: { value: null, usual: null },
      fights: null,
    });
  });

  it('keeps the exact counts when the fights cannot be placed, and no share without a takedown', () => {
    const exact = new Map([
      ['support.takedowns', 20],
      ['support.team_kills', 40],
    ]);
    expect(buildSupportImpact(exact, DURATION_S, []).fights).toEqual({
      takedowns: 20,
      teamKills: 40,
      grouped: null,
    });
    const none = new Map([
      ['support.takedowns', 0],
      ['support.team_kills', 5],
      ['support.grouped_takedowns', 0],
      ['support.team_fight_takedowns', 0],
    ]);
    expect(buildSupportImpact(none, DURATION_S, []).fights?.grouped?.share).toBeNull();
  });
});
