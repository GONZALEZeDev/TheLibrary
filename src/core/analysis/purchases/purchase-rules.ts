/**
 * The thresholds of the purchase review, in one place so that they can be tuned without hunting
 * through the rules. Each one says why it has its value; none is a fact of the game, they are the
 * calls made when the review was designed, and the owner may change them.
 *
 * The review advises, it does not train: a threshold that is too low makes it nag about every match,
 * one too high makes it silent. They lean towards silence.
 *
 * @packageDocumentation
 */

/**
 * How far above his hero's usual figures an enemy must be to count as a threat: 1.5 times the
 * average of the same hero at the reference rank. Below that, a good match of his is just his hero
 * doing what it does.
 */
export const THREAT_RATIO = 1.5;

/**
 * How far above the median of the twelve players the healing + barrier an enemy gave must be for him
 * to count as an enemy support (and he must give the most of his team). The community gives no
 * average of these per hero, so the match itself is the yardstick.
 */
export const SUPPORT_THREAT_MEDIAN_RATIO = 1.5;

/**
 * When a carry became dangerous: the kill at which his kills minus his deaths first reached this
 * lead, with at least {@link DANGER_MIN_KILLS} kills. A lead of three kills is a fed hero in any
 * phase of the match.
 */
export const DANGER_KILL_LEAD = 3;

/** The fewest kills a carry has when he becomes dangerous (see {@link DANGER_KILL_LEAD}). */
export const DANGER_MIN_KILLS = 3;

/** The most threats the review shows: past three, the tab would be a list of everyone. */
export const MAX_THREATS = 3;

/**
 * How much the late game weighs in the order of the threats: the score is the threat's ratio times
 * `1 + LATE_WEIGHT × the share of his damage dealt after 25:00`. The teamfights of the late game are
 * where an enemy who was not handled hurts most, so a late carry comes before an early one with the
 * same ratio; the detection itself stays on the whole match.
 */
export const LATE_WEIGHT = 1;

/**
 * The fewest Paige players of the reference rank who buy an item against a hero for it to count as
 * a counter to him: one in five. This is what keeps every advice fit for Paige: an item her players
 * do not buy is never advised, however well it counters the hero on another one.
 */
export const COUNTER_MIN_RATE = 0.2;

/**
 * How much more often an item must be bought against a hero than in every match for it to count as
 * a counter to him: eight points of purchase rate. Below that, it is an item bought anyway.
 */
export const COUNTER_MIN_LIFT = 0.08;

/**
 * How late a purchase may be before the review calls it late: five minutes after the later of the
 * moment the enemy became dangerous and the minute the reference usually buys it. Shopping takes a
 * trip back and souls, so a few minutes is no lateness.
 */
export const LATE_MARGIN_S = 300;

/**
 * The fewest players of the style reference who buy an item for it to count as a key item of the
 * style: three in five. A choice most players of the style make.
 */
export const KEY_ITEM_MIN_RATE = 0.6;

/**
 * How much earlier than the reference's usual minute a key item must be bought to be called a nice
 * call: three minutes. Less than that is the usual timing.
 */
export const NICE_CALL_MARGIN_S = 180;

/**
 * The fewest Paige players of the reference rank who buy an item for it to be a build's signature:
 * one in twenty. A rarer item has too few matches behind it to compare a style with.
 */
export const SIGNATURE_MIN_RATE = 0.05;

/**
 * The fewest matches the style reference must hold to be used: below that, the review compares with
 * every Paige player of the reference rank instead, and says so.
 */
export const SIGNATURE_MIN_MATCHES = 300;

/**
 * The purchase rate under which an item the player bought is a personal choice, shown without any
 * judgement: fewer than one in twenty of the style reference buys it.
 */
export const PERSONAL_CHOICE_MAX_RATE = 0.05;

/** The start of the late game, in seconds: the threats' late share is read from there. */
export const LATE_GAME_START_S = 1_500;

/**
 * The least share of the matches of the build's style in which Paige players buy an item for it to
 * be advised against a threat's profile (see {@link PROFILE_ITEM_CLASS_NAMES}): one in ten keeps the
 * advice to items Paige players actually build (Healbane, 45 %, is in; Toxic Bullets, 0 %, is not).
 * An item bought in at least {@link COUNTER_MIN_RATE} of the matches against the threat's hero is
 * advised too, whatever its share overall (Weapon Shielding: 7 % overall, 34 % against Vindicta).
 */
export const PROFILE_ITEM_MIN_RATE = 0.1;

/** What a threat's profile calls for. */
export type ProfileNeed =
  /** Against an enemy support: reduce his healing. */
  | 'anti_heal'
  /** Against an unkillable tank, for a player who deals mostly spirit damage: shred spirit resist. */
  | 'spirit_shred'
  /** Against an unkillable tank, for a player who deals mostly bullets: shred bullet resist. */
  | 'bullet_shred'
  /** Against a carry not handled: stop him. */
  | 'control'
  /** Against a carry who dealt mostly bullets to the player: disarm him. */
  | 'disarm'
  /** Against a carry who dealt mostly spirit damage to the player: spirit resist. */
  | 'spirit_defense'
  /** Against a carry who dealt mostly bullets to the player: bullet resist. */
  | 'bullet_defense';

/**
 * The items each need is met by, by class name (the names stay the same across game updates; an
 * item the catalogue no longer knows is skipped). Reviewed one by one in the game's item data on
 * 2026-12-14: each one's effect is the need's, on the enemy, as its primary effect. Left out on
 * purpose: Cheat Death (its healing reduction is its buyer's own), Mystic Reverb (lifesteal for its
 * buyer, no healing reduction), and the items whose resist is a side stat bought for something else
 * (Greater Expansion, Superior Duration, Refresher, Heroic Aura).
 */
export const PROFILE_ITEM_CLASS_NAMES: Readonly<Record<ProfileNeed, readonly string[]>> = {
  anti_heal: [
    // Healbane: −35 % incoming healing on the targets of your spirit damage.
    'upgrade_healbane',
    // Spirit Burn: −70 % incoming healing while burning.
    'upgrade_spirit_burn',
    // Decay, Toxic Bullets, Inhibitor, Crippling Headshot, Haunting Shot: −40 to −55 %.
    'upgrade_rupture',
    'upgrade_toxic_bullets',
    'upgrade_inhibitor',
    'upgrade_banshee_slugs',
    'upgrade_eldritch_shot',
  ],
  spirit_shred: [
    // Mystic Vulnerability: −8 spirit resist on spirit damage.
    'upgrade_magic_vulnerability',
    // Escalating Exposure: −8 spirit resist, stacking spirit amplification.
    'upgrade_escalating_exposure',
    // Spirit Sap, Focus Lens: −9 spirit resist.
    'upgrade_spirit_sap',
    'upgrade_focus_lens',
  ],
  bullet_shred: [
    // Rusted Barrel: −8 bullet resist and −32 % fire rate.
    'upgrade_withering_whip',
    // Disarming Hex: −13 bullet resist and disarm.
    'upgrade_greater_withering_whip',
    // Alchemical Fire: −7 bullet resist in an area.
    'upgrade_thermal_detonator',
    // Bullet Resist Shredder, Weakening Headshot: −10 to −12 bullet resist.
    'upgrade_bullet_resist_shredder',
    'upgrade_headshot_booster2',
  ],
  control: [
    // Knockdown: a stun after 2 s.
    'upgrade_target_stun',
  ],
  disarm: [
    // Disarming Hex: the target cannot shoot.
    'upgrade_greater_withering_whip',
  ],
  spirit_defense: [
    // Spirit Shielding: +15 spirit resist; Enchanter's Emblem: +18; Spirit Resilience: +30.
    'upgrade_spirit_bubble',
    'upgrade_magic_shield',
    'upgrade_tech_purge',
  ],
  bullet_defense: [
    // Weapon Shielding: +18 bullet resist; Battle Vest: +18; Indomitable: +10 bullet and spirit.
    'upgrade_weapon_shielding',
    'upgrade_regenerating_bullet_shield',
    'upgrade_auto_cleanse',
  ],
};
