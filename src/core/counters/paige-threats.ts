/**
 * What counters Paige: the items her opponents answer her with, by what they take from her, written
 * by hand.
 *
 * The community data cannot give this list. The opponents barely change what they buy when she is in
 * the match (measured on 2026-12-27 from Oracle up, over 30 days: the largest gap is Dispel Magic,
 * bought 1.5 points more often), so it only tells how often each item is met. What an item does to
 * her, and how to adapt, is told in the catalogues of the interface (`threats.item.<class name>` and
 * `threats.family.<family>`).
 *
 * Each item was checked against its text in the game's item data on 2026-12-27. It is hand-kept game
 * data (see `../game-data/game-build`).
 *
 * @packageDocumentation
 */

/** What a family of items takes from Paige. */
export type ThreatFamily =
  /** Her control: Captivating Read and the stun of Rallying Charge. */
  | 'control'
  /** Her spirit damage. */
  | 'damage'
  /** Her abilities altogether. */
  | 'shutdown'
  /** Her healing. */
  | 'healing'
  /** Her distance. */
  | 'dive'
  /** One ability, by a parry. */
  | 'parry';

/** The families in the order the page shows them, each with its items. */
export const PAIGE_THREATS = [
  {
    family: 'control',
    // Dispel Magic, Unstoppable, Indomitable, Debuff Reducer.
    items: [
      'upgrade_reduce_debuff_duration',
      'upgrade_unstoppable',
      'upgrade_auto_cleanse',
      'upgrade_debuff_reducer',
    ],
    tips: 3,
  },
  {
    family: 'shutdown',
    // Cursed Relic, Silencer.
    items: ['upgrade_glitch', 'upgrade_proc_silence'],
    tips: 3,
  },
  {
    family: 'damage',
    // Spellbreaker, Spirit Resilience, Enchanter's Emblem, Spirit Shielding.
    items: [
      'upgrade_spellbreaker',
      'upgrade_tech_purge',
      'upgrade_magic_shield',
      'upgrade_spirit_bubble',
    ],
    tips: 3,
  },
  {
    family: 'healing',
    // Healbane, Spirit Burn, Toxic Bullets.
    items: ['upgrade_healbane', 'upgrade_spirit_burn', 'upgrade_toxic_bullets'],
    tips: 2,
  },
  {
    family: 'dive',
    // Warp Stone, Majestic Leap, Phantom Strike.
    items: ['upgrade_warp_stone', 'upgrade_rocket_booster', 'upgrade_phantom_strike'],
    tips: 3,
  },
  {
    family: 'parry',
    // Counterspell.
    items: ['upgrade_counterspell'],
    tips: 2,
  },
] as const satisfies readonly {
  readonly family: ThreatFamily;
  readonly items: readonly string[];
  /** How many tips the catalogues hold for the family (`tip1`, `tip2`…). */
  readonly tips: 2 | 3;
}[];

/** The class name of an item of the page. */
export type ThreatItemClass = (typeof PAIGE_THREATS)[number]['items'][number];
