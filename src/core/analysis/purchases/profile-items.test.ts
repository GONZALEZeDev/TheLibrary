/**
 * Tests of the needs of a threat: which family of items its profile calls for, chosen by the damage
 * the tracked player deals and the damage the threat dealt to them.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import type { EnemyThreat } from './enemy-threats';
import { profileNeeds } from './profile-items';
import { PROFILE_ITEM_CLASS_NAMES } from './purchase-rules';

/**
 * A threat of the tests.
 *
 * @param overrides - What to change.
 * @returns The threat.
 */
function threat(overrides: Partial<EnemyThreat>): EnemyThreat {
  return {
    slot: 7,
    heroId: 3,
    profiles: ['carry'],
    ratio: 2,
    heroRatio: 2,
    score: 2,
    dangerousAtS: 800,
    lateDamageShare: 0.5,
    kills: 9,
    deaths: 1,
    assists: 4,
    playerDamage: 14_200,
    damageTaken: 3_500,
    damageMitigated: 1_200,
    sustainGiven: 500,
    damageToTracked: null,
    shareOfDamageTaken: null,
    killsOnTracked: null,
    ...overrides,
  };
}

/** A spirit Paige: most of her damage from abilities. */
const SPIRIT_PAIGE = { bullet: 3_000, ability: 20_000, melee: 500 };

/** A Gun Paige: most of her damage from bullets. */
const GUN_PAIGE = { bullet: 18_000, ability: 6_000, melee: 500 };

describe('profileNeeds', () => {
  it('asks for anti-heal against an enemy support', () => {
    expect(profileNeeds(threat({ profiles: ['support'] }), SPIRIT_PAIGE)).toEqual(['anti_heal']);
  });

  it("shreds a tank's resists with the kind of damage the player deals", () => {
    const tank = threat({ profiles: ['tank'] });

    expect(profileNeeds(tank, SPIRIT_PAIGE)).toEqual(['spirit_shred']);
    expect(profileNeeds(tank, GUN_PAIGE)).toEqual(['bullet_shred']);
    // Without the damage matrix, both kinds.
    expect(profileNeeds(tank, null)).toEqual(['spirit_shred', 'bullet_shred']);
  });

  it('answers a carry with control and the resist of the damage he dealt to the player', () => {
    const bullets = threat({ damageToTracked: { bullet: 4_000, ability: 800, melee: 300 } });
    const spells = threat({ damageToTracked: { bullet: 500, ability: 6_000, melee: 0 } });

    expect(profileNeeds(bullets, SPIRIT_PAIGE)).toEqual(['control', 'disarm', 'bullet_defense']);
    expect(profileNeeds(spells, SPIRIT_PAIGE)).toEqual(['control', 'spirit_defense']);
    expect(profileNeeds(threat({}), SPIRIT_PAIGE)).toEqual([
      'control',
      'disarm',
      'bullet_defense',
      'spirit_defense',
    ]);
  });

  it('adds the needs of each profile of a threat once, in the order carry, tank, support', () => {
    const both = threat({ profiles: ['carry', 'support'], damageToTracked: null });

    expect(profileNeeds(both, SPIRIT_PAIGE)).toEqual([
      'control',
      'disarm',
      'bullet_defense',
      'spirit_defense',
      'anti_heal',
    ]);
  });
});

describe('PROFILE_ITEM_CLASS_NAMES', () => {
  it('holds the anti-heal items reviewed for Paige, and never one that heals or hurts its buyer', () => {
    expect(PROFILE_ITEM_CLASS_NAMES.anti_heal).toContain('upgrade_healbane');
    expect(PROFILE_ITEM_CLASS_NAMES.anti_heal).toContain('upgrade_spirit_burn');
    // Cheat Death reduces its buyer's own healing; Mystic Reverb is lifesteal for its buyer.
    expect(PROFILE_ITEM_CLASS_NAMES.anti_heal).not.toContain('upgrade_cheat_death');
    expect(PROFILE_ITEM_CLASS_NAMES.anti_heal).not.toContain('upgrade_mystic_reverb');
  });
});
