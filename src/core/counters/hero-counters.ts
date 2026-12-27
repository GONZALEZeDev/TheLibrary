/**
 * The advice of the counter page, written by hand: for each hero, the items that help Paige against
 * that hero, chosen for what the hero does.
 *
 * The measured counters (`./counter-stats`) come first on the page, but against about a third of the
 * heroes no item stands out, so this table completes them. Each item was checked against its text in
 * the game's item data on 2026-12-27, and is one that Paige players really buy at high rank (at least
 * 5 % of their matches): the best answer another hero has is of no use to Paige.
 *
 * What each hero does is told in the catalogues of the interface (`counters.hero.<key>`), and what
 * each item brings under `counters.role.<role>`.
 *
 * It is hand-kept game data (see `../game-data/game-build`): a patch that reworks a hero or an item
 * can make a line wrong. A hero added by the game shows with the measured counters only, until a
 * line is written here.
 *
 * @packageDocumentation
 */

/** What an item brings against a hero. */
export type CounterRole =
  | 'stun'
  | 'ground'
  | 'anti_heal'
  | 'shutdown'
  | 'disarm'
  | 'fire_rate'
  | 'cleanse'
  | 'rescue'
  | 'spirit_barrier'
  | 'spirit_resist'
  | 'bullet_barrier'
  | 'bullet_resist'
  | 'control_barrier'
  | 'control_block'
  | 'spell_parry';

/**
 * What the items of the page bring, by class name (it stays the same across game updates). The page
 * only shows items listed here: good players also buy more of some items against a hero for reasons of
 * their own (more souls, a longer match), and an item that does nothing to the hero is no counter.
 * The purchase review of a match follows the same list.
 */
export const COUNTER_ITEM_ROLES = {
  // Knockdown: a stun after a delay, longer on a target in the air.
  upgrade_target_stun: 'stun',
  // Slowing Hex: slows, and silences the movement abilities and items.
  upgrade_containment: 'ground',
  // Vortex Web: pulls the enemies together and applies Slowing Hex to them.
  upgrade_aoe_root: 'ground',
  // Healbane, Spirit Burn, Decay: less incoming healing.
  upgrade_healbane: 'anti_heal',
  upgrade_spirit_burn: 'anti_heal',
  upgrade_rupture: 'anti_heal',
  // Cursed Relic: interrupts, silences, disarms, and blocks the items.
  upgrade_glitch: 'shutdown',
  // Disarming Hex, and Rusted Barrel it is built from.
  upgrade_greater_withering_whip: 'disarm',
  upgrade_withering_whip: 'fire_rate',
  // Divine Barrier: removes every debuff but a stun, and gives a barrier.
  upgrade_divine_barrier: 'cleanse',
  // Rescue Beam: heals an ally and can pull them.
  upgrade_rescue_beam: 'rescue',
  // Spirit Shielding, then Enchanter's Emblem and Spirit Resilience.
  upgrade_spirit_bubble: 'spirit_barrier',
  upgrade_magic_shield: 'spirit_resist',
  upgrade_tech_purge: 'spirit_resist',
  // Weapon Shielding, then Battle Vest, Bullet Resilience, Metal Skin and Heroic Aura.
  upgrade_weapon_shielding: 'bullet_barrier',
  upgrade_regenerating_bullet_shield: 'bullet_resist',
  upgrade_improved_bullet_armor: 'bullet_resist',
  upgrade_metal_skin: 'bullet_resist',
  upgrade_dps_aura: 'bullet_resist',
  // Reactive Barrier: a barrier when stunned, chained, immobilized, slept or silenced.
  upgrade_vex_barrier: 'control_barrier',
  // Indomitable: blocks the next control, when it is charged.
  upgrade_auto_cleanse: 'control_block',
  // Counterspell: a parry that blocks an ability.
  upgrade_counterspell: 'spell_parry',
} as const satisfies Readonly<Record<string, CounterRole>>;

/** The class name of an item the page can advise. */
export type CounterItemClass = keyof typeof COUNTER_ITEM_ROLES;

/**
 * What an item brings against a hero.
 *
 * @param className - The class name of the item.
 * @returns Its role, or `null` for an item that is no counter (see {@link COUNTER_ITEM_ROLES}).
 */
export function counterRoleOf(className: string): CounterRole | null {
  const roles: Readonly<Record<string, CounterRole | undefined>> = COUNTER_ITEM_ROLES;
  return roles[className] ?? null;
}

/** The items that make the table readable: their names in the game, for their class names. */
const KNOCKDOWN = 'upgrade_target_stun';
const SLOWING_HEX = 'upgrade_containment';
const HEALBANE = 'upgrade_healbane';
const SPIRIT_BURN = 'upgrade_spirit_burn';
const CURSED_RELIC = 'upgrade_glitch';
const DISARMING_HEX = 'upgrade_greater_withering_whip';
const RUSTED_BARREL = 'upgrade_withering_whip';
const DIVINE_BARRIER = 'upgrade_divine_barrier';
const RESCUE_BEAM = 'upgrade_rescue_beam';
const SPIRIT_SHIELDING = 'upgrade_spirit_bubble';
const WEAPON_SHIELDING = 'upgrade_weapon_shielding';
const REACTIVE_BARRIER = 'upgrade_vex_barrier';

/** One hero of the page, as written by hand. */
interface HeroCounterEntry {
  /** The id of the hero in the hero catalogue. */
  readonly heroId: number;
  /** The English name, used while the hero catalogue is not there. */
  readonly name: string;
  /** The key of the sentence on what the hero does (`counters.hero.<key>`). */
  readonly key: string;
  /** The items advised, the most useful first. */
  readonly items: readonly CounterItemClass[];
}

/** Every hero of the game but Paige, by name. */
export const HERO_COUNTERS = [
  { heroId: 6, name: 'Abrams', key: 'abrams', items: [HEALBANE, SLOWING_HEX] },
  { heroId: 77, name: 'Apollo', key: 'apollo', items: [SLOWING_HEX, SPIRIT_SHIELDING] },
  { heroId: 88, name: 'Baba', key: 'baba', items: [REACTIVE_BARRIER, CURSED_RELIC] },
  { heroId: 15, name: 'Bebop', key: 'bebop', items: [RESCUE_BEAM, KNOCKDOWN] },
  { heroId: 72, name: 'Billy', key: 'billy', items: [REACTIVE_BARRIER, SLOWING_HEX] },
  { heroId: 16, name: 'Calico', key: 'calico', items: [SLOWING_HEX, SPIRIT_SHIELDING] },
  { heroId: 81, name: 'Celeste', key: 'celeste', items: [HEALBANE, SPIRIT_SHIELDING] },
  { heroId: 78, name: 'Deadman Danny', key: 'deadman_danny', items: [KNOCKDOWN, SLOWING_HEX] },
  { heroId: 64, name: 'Drifter', key: 'drifter', items: [SLOWING_HEX, RESCUE_BEAM] },
  { heroId: 11, name: 'Dynamo', key: 'dynamo', items: [CURSED_RELIC, RESCUE_BEAM] },
  { heroId: 76, name: 'Graves', key: 'graves', items: [DIVINE_BARRIER, REACTIVE_BARRIER] },
  { heroId: 17, name: 'Grey Talon', key: 'grey_talon', items: [KNOCKDOWN, SLOWING_HEX] },
  { heroId: 13, name: 'Haze', key: 'haze', items: [DISARMING_HEX, WEAPON_SHIELDING] },
  { heroId: 14, name: 'Holliday', key: 'holliday', items: [RESCUE_BEAM, REACTIVE_BARRIER] },
  { heroId: 1, name: 'Infernus', key: 'infernus', items: [DIVINE_BARRIER, RUSTED_BARREL] },
  { heroId: 20, name: 'Ivy', key: 'ivy', items: [HEALBANE, RUSTED_BARREL] },
  { heroId: 12, name: 'Kelvin', key: 'kelvin', items: [HEALBANE, DIVINE_BARRIER] },
  { heroId: 4, name: 'Lady Geist', key: 'lady_geist', items: [HEALBANE, SPIRIT_BURN] },
  { heroId: 31, name: 'Lash', key: 'lash', items: [KNOCKDOWN, SLOWING_HEX] },
  { heroId: 8, name: 'McGinnis', key: 'mcginnis', items: [HEALBANE, KNOCKDOWN] },
  { heroId: 63, name: 'Mina', key: 'mina', items: [SLOWING_HEX, SPIRIT_SHIELDING] },
  { heroId: 52, name: 'Mirage', key: 'mirage', items: [HEALBANE, SPIRIT_SHIELDING] },
  { heroId: 18, name: 'Mo & Krill', key: 'mo_krill', items: [HEALBANE, REACTIVE_BARRIER] },
  { heroId: 87, name: 'Nurse Harrow', key: 'nurse_harrow', items: [HEALBANE, SPIRIT_BURN] },
  { heroId: 10, name: 'Paradox', key: 'paradox', items: [RESCUE_BEAM, SPIRIT_SHIELDING] },
  { heroId: 50, name: 'Pocket', key: 'pocket', items: [DIVINE_BARRIER, SLOWING_HEX] },
  { heroId: 84, name: 'Rat King', key: 'rat_king', items: [CURSED_RELIC, KNOCKDOWN] },
  { heroId: 79, name: 'Rem', key: 'rem', items: [HEALBANE, REACTIVE_BARRIER] },
  { heroId: 2, name: 'Seven', key: 'seven', items: [KNOCKDOWN, CURSED_RELIC] },
  { heroId: 19, name: 'Shiv', key: 'shiv', items: [SLOWING_HEX, DIVINE_BARRIER] },
  { heroId: 80, name: 'Silver', key: 'silver', items: [DISARMING_HEX, WEAPON_SHIELDING] },
  { heroId: 60, name: 'Sinclair', key: 'sinclair', items: [SPIRIT_SHIELDING, CURSED_RELIC] },
  { heroId: 85, name: 'Solomon', key: 'solomon', items: [CURSED_RELIC, REACTIVE_BARRIER] },
  { heroId: 69, name: 'The Doorman', key: 'the_doorman', items: [CURSED_RELIC, SPIRIT_SHIELDING] },
  { heroId: 65, name: 'Venator', key: 'venator', items: [DISARMING_HEX, WEAPON_SHIELDING] },
  { heroId: 66, name: 'Victor', key: 'victor', items: [HEALBANE, SPIRIT_SHIELDING] },
  { heroId: 3, name: 'Vindicta', key: 'vindicta', items: [KNOCKDOWN, SLOWING_HEX] },
  { heroId: 86, name: 'Violet', key: 'violet', items: [SPIRIT_SHIELDING, REACTIVE_BARRIER] },
  { heroId: 35, name: 'Viscous', key: 'viscous', items: [REACTIVE_BARRIER, CURSED_RELIC] },
  { heroId: 58, name: 'Vyper', key: 'vyper', items: [DISARMING_HEX, RUSTED_BARREL] },
  { heroId: 25, name: 'Warden', key: 'warden', items: [SLOWING_HEX, HEALBANE] },
  { heroId: 7, name: 'Wraith', key: 'wraith', items: [DISARMING_HEX, SLOWING_HEX] },
  { heroId: 27, name: 'Yamato', key: 'yamato', items: [SLOWING_HEX, HEALBANE] },
] as const satisfies readonly HeroCounterEntry[];

/** The key of the sentence on what a hero does. */
export type HeroCounterKey = (typeof HERO_COUNTERS)[number]['key'];
