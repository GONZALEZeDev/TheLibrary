/**
 * What a threat's profile calls for: the families of items that answer what the enemy did in the
 * match, beyond the counters Paige players buy against his hero in general.
 *
 * - an **enemy support** (much healing and barrier given): anti-heal;
 * - an **unkillable tank**: resist shred, of the kind of damage the tracked player deals (spirit for
 *   most, bullets for a "Gun Paige"; both when the damage matrix is missing);
 * - a **carry not handled**: control, and the resist of the damage he dealt to the player (bullets:
 *   bullet resist and a disarm; spirit: spirit resist; every one of them when it is unknown).
 *
 * The items of each family are in `PROFILE_ITEM_CLASS_NAMES` (purchase-rules.ts); the counters
 * keep those that the Paige players of the build's style actually buy.
 *
 * @packageDocumentation
 */
import type { EnemyThreat } from './enemy-threats';
import type { DamageByKind } from './matrix-facts';
import type { ProfileNeed } from './purchase-rules';

/**
 * Whether damage is mostly bullets: weapon and melee against abilities.
 *
 * @param damage - The damage by kind.
 * @returns `true` when the bullets and melee hits are at least the abilities.
 */
function mostlyBullets(damage: DamageByKind): boolean {
  return damage.bullet + damage.melee >= damage.ability;
}

/**
 * The needs of a threat, in the order of its profiles (carry, tank, support), each once.
 *
 * @param threat - The threat.
 * @param trackedDamage - The tracked player's damage to the enemies by kind, or `null` without the
 *   damage matrix.
 * @returns The needs.
 */
export function profileNeeds(
  threat: EnemyThreat,
  trackedDamage: DamageByKind | null,
): readonly ProfileNeed[] {
  const needs: ProfileNeed[] = [];
  for (const profile of threat.profiles) {
    switch (profile) {
      case 'carry': {
        const taken = threat.damageToTracked;
        needs.push('control');
        if (taken === null) {
          needs.push('disarm', 'bullet_defense', 'spirit_defense');
        } else if (mostlyBullets(taken)) {
          needs.push('disarm', 'bullet_defense');
        } else {
          needs.push('spirit_defense');
        }
        break;
      }
      case 'tank':
        if (trackedDamage === null) {
          needs.push('spirit_shred', 'bullet_shred');
        } else {
          needs.push(mostlyBullets(trackedDamage) ? 'bullet_shred' : 'spirit_shred');
        }
        break;
      case 'support':
        needs.push('anti_heal');
        break;
    }
  }
  return [...new Set(needs)];
}
