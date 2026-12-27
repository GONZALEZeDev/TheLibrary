/**
 * Tests of the counters of a threat: the items the Paige players of the reference rank buy markedly
 * more against his hero, and whether the tracked player bought them in time, late, not at all, or
 * had an ally who did.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { testMatchContext, testPlayer } from '../../../test/analysis-context';
import type { ItemEntry } from '../../match-detail/tracked-items';
import { counterAdvice } from './counter-items';
import type { EnemyThreat } from './enemy-threats';
import type { ItemRates, PurchaseReference } from './purchase-reference';

/** Slots: the tracked player, an ally, the threat. */
const TRACKED = 1;
const ALLY = 2;
const THREAT_SLOT = 7;

/** Heroes. */
const VINDICTA = 3;
const ABRAMS = 6;

/** Items. */
const KNOCKDOWN = 101;
const WEAPON_SHIELDING = 102;
const GUN_ITEM = 103;
const MYSTIC_EXPANSION = 104;

/** A 35-minute match. */
const DURATION_S = 2_100;

/**
 * Item rates of a set of matches.
 *
 * @param matches - How many matches.
 * @param rows - `[item, rate, average buy second]`.
 * @returns The rates.
 */
function rates(matches: number, rows: readonly (readonly [number, number, number])[]): ItemRates {
  return {
    matches,
    items: new Map(
      rows.map(([itemId, rate, avgBuyS]) => [
        itemId,
        { itemId, rate, avgBuyS, matches: Math.round(rate * matches) },
      ]),
    ),
  };
}

/**
 * The reference: Knockdown 58 % in every match and 81 % against Vindicta around 16:30; Weapon
 * Shielding 8 % and 34 %; a gun item 4 % and 6 % (a big lift in relative terms, but rare); Mystic
 * Expansion bought always, whoever the enemy.
 */
const REFERENCE: PurchaseReference = {
  baseline: rates(24_000, [
    [KNOCKDOWN, 0.58, 990],
    [WEAPON_SHIELDING, 0.08, 750],
    [GUN_ITEM, 0.04, 1_100],
    [MYSTIC_EXPANSION, 1, 700],
  ]),
  againstHero: new Map([
    [
      VINDICTA,
      rates(4_500, [
        [KNOCKDOWN, 0.81, 990],
        [WEAPON_SHIELDING, 0.34, 820],
        [GUN_ITEM, 0.06, 1_100],
        [MYSTIC_EXPANSION, 1, 700],
      ]),
    ],
  ]),
  heroAverages: new Map(),
};

/**
 * A threat of the tests.
 *
 * @param dangerousAtS - When he became dangerous.
 * @returns A Vindicta not handled.
 */
function threat(dangerousAtS: number | null): EnemyThreat {
  return {
    slot: THREAT_SLOT,
    heroId: VINDICTA,
    profiles: ['carry'],
    ratio: 4.7,
    heroRatio: 4.7,
    score: 7,
    dangerousAtS,
    lateDamageShare: 0.5,
    kills: 9,
    deaths: 1,
    assists: 4,
    playerDamage: 14_200,
    damageTaken: 3_500,
    damageMitigated: 1_000,
    sustainGiven: 500,
    damageToTracked: null,
    shareOfDamageTaken: null,
    killsOnTracked: 3,
  };
}

/**
 * A shop item bought and kept, unless the overrides say otherwise.
 *
 * @param itemId - The item.
 * @param timeS - When it was bought.
 * @param overrides - What to change.
 * @returns The entry.
 */
function bought(itemId: number, timeS: number, overrides: Partial<ItemEntry> = {}): ItemEntry {
  return {
    itemId,
    timeS,
    soldAtS: null,
    isShopItem: true,
    imbuedAbilityId: null,
    consumedByUpgrade: false,
    ...overrides,
  };
}

/** The match: the tracked player and an Abrams ally. */
const CONTEXT = testMatchContext({
  durationS: DURATION_S,
  tracked: testPlayer({ slot: TRACKED }),
  teammates: [testPlayer({ slot: ALLY, heroId: ABRAMS })],
});

/**
 * The items of the players.
 *
 * @param tracked - The tracked player's.
 * @param ally - The ally's.
 * @returns The items by slot.
 */
function itemsOf(
  tracked: readonly ItemEntry[],
  ally: readonly ItemEntry[] = [],
): ReadonlyMap<number, readonly ItemEntry[]> {
  return new Map([
    [TRACKED, tracked],
    [ALLY, ally],
  ]);
}

describe('counterAdvice', () => {
  it('qualifies only the items bought by 20 % and 8 points more against the hero', () => {
    const advice = counterAdvice(threat(910), REFERENCE, CONTEXT, itemsOf([]));

    // Knockdown +23 points, Weapon Shielding +26; the gun item (6 %) and Mystic Expansion (no lift)
    // are no counters. The biggest lift comes first.
    expect(advice.map((entry) => entry.itemId)).toEqual([WEAPON_SHIELDING, KNOCKDOWN]);
    expect(advice[1]).toMatchObject({ rateAgainst: 0.81, usualBuyS: 990 });
    expect(advice[1]?.lift).toBeCloseTo(0.23);
  });

  it('calls a Knockdown at 27:00 late against a Vindicta dangerous from 15:10', () => {
    const advice = counterAdvice(
      threat(910),
      REFERENCE,
      CONTEXT,
      itemsOf([bought(KNOCKDOWN, 1_620)]),
    );

    // The limit: the later of 15:10 and 16:30, plus five minutes.
    expect(advice.find((entry) => entry.itemId === KNOCKDOWN)?.verdict).toEqual({
      kind: 'late',
      boughtAtS: 1_620,
      limitS: 1_290,
    });
  });

  it('calls a counter bought before the limit on time', () => {
    const advice = counterAdvice(
      threat(910),
      REFERENCE,
      CONTEXT,
      itemsOf([bought(KNOCKDOWN, 1_100)]),
    );

    expect(advice.find((entry) => entry.itemId === KNOCKDOWN)?.verdict).toEqual({
      kind: 'on_time',
      boughtAtS: 1_100,
    });
  });

  it('says an ally had the counter instead of calling it missing', () => {
    const advice = counterAdvice(
      threat(910),
      REFERENCE,
      CONTEXT,
      itemsOf([], [bought(KNOCKDOWN, 860)]),
    );

    expect(advice.find((entry) => entry.itemId === KNOCKDOWN)?.verdict).toEqual({
      kind: 'ally',
      allySlot: ALLY,
      allyHeroId: ABRAMS,
      fromS: 860,
      boughtAtS: null,
    });
    // Nobody had Weapon Shielding: missing, with the limit it was due by (15:10, after its usual
    // 13:40, plus five minutes).
    expect(advice.find((entry) => entry.itemId === WEAPON_SHIELDING)?.verdict).toEqual({
      kind: 'missing',
      limitS: 1_210,
    });
  });

  it('says when the player bought it late while an ally already had it', () => {
    const advice = counterAdvice(
      threat(910),
      REFERENCE,
      CONTEXT,
      itemsOf([bought(KNOCKDOWN, 1_620)], [bought(KNOCKDOWN, 860)]),
    );

    // The ally explains the late purchase, and the verdict keeps when the player bought it.
    expect(advice.find((entry) => entry.itemId === KNOCKDOWN)?.verdict).toEqual({
      kind: 'ally',
      allySlot: ALLY,
      allyHeroId: ABRAMS,
      fromS: 860,
      boughtAtS: 1_620,
    });
  });

  it("counts an ally's component consumed into an upgrade as still owned", () => {
    const ally = [bought(KNOCKDOWN, 600, { soldAtS: 800, consumedByUpgrade: true })];

    const advice = counterAdvice(threat(910), REFERENCE, CONTEXT, itemsOf([], ally));

    expect(advice.find((entry) => entry.itemId === KNOCKDOWN)?.verdict.kind).toBe('ally');
  });

  it('says a counter never bought was due after the end of a match shorter than its limit', () => {
    const short = { ...CONTEXT, durationS: 1_200 };

    // Due by 18:10 and 21:30: nothing to blame in a 20-minute match, but the counters exist.
    expect(
      counterAdvice(threat(910), REFERENCE, short, itemsOf([])).map((entry) => entry.verdict),
    ).toEqual([
      { kind: 'after_end', limitS: 1_210 },
      { kind: 'after_end', limitS: 1_290 },
    ]);
  });

  it("falls back on the reference's usual minute when the threat has no dangerous moment", () => {
    const advice = counterAdvice(threat(null), REFERENCE, CONTEXT, itemsOf([]));

    // Weapon Shielding: 820 + 300.
    expect(advice.find((entry) => entry.itemId === WEAPON_SHIELDING)?.verdict).toEqual({
      kind: 'missing',
      limitS: 1_120,
    });
  });

  it('gives no counter against a hero the reference has no matches against', () => {
    const other = { ...threat(910), heroId: 999 };

    expect(counterAdvice(other, REFERENCE, CONTEXT, itemsOf([]))).toEqual([]);
  });
});

describe('counterAdvice: what the counter page knows', () => {
  /** The page gives a gun item then Knockdown, and says that Weapon Shielding is no counter. */
  const KNOWN = {
    itemIds: [GUN_ITEM, KNOCKDOWN, 999],
    isCounter: (itemId: number) => itemId !== WEAPON_SHIELDING,
  };

  it('puts the items of the page first, in its order, and drops what is no counter', () => {
    const advice = counterAdvice(threat(910), REFERENCE, CONTEXT, itemsOf([]), null, KNOWN);

    // The gun item does not stand out here (6 %), but the page gives it; nobody buys item 999.
    expect(advice.map((entry) => [entry.itemId, entry.reason])).toEqual([
      [GUN_ITEM, 'page'],
      [KNOCKDOWN, 'hero'],
    ]);
    expect(advice[0]).toMatchObject({
      rateAgainst: 0.06,
      usualBuyS: 1_100,
      verdict: { kind: 'missing', limitS: 1_400 },
    });
  });

  it('judges an item of the page against a hero the reference has no matches against', () => {
    const other = { ...threat(null), heroId: 999 };

    const advice = counterAdvice(
      other,
      REFERENCE,
      CONTEXT,
      itemsOf([bought(KNOCKDOWN, 900)]),
      null,
      KNOWN,
    );

    // The usual minute is then the one of every match.
    expect(advice.find((entry) => entry.itemId === KNOCKDOWN)).toMatchObject({
      reason: 'page',
      usualBuyS: 990,
      verdict: { kind: 'on_time', boughtAtS: 900 },
    });
  });
});

describe("counterAdvice: the items of a threat's profile", () => {
  /** Items of the profiles. */
  const HEALBANE = 201;
  const TOXIC_BULLETS = 202;
  const SPIRIT_SHIELDING = 203;

  /** The Paige players of the build's style: Healbane 45 %, Weapon Shielding 7 %, Toxic Bullets 0. */
  const STYLE = rates(4_000, [
    [HEALBANE, 0.45, 860],
    [WEAPON_SHIELDING, 0.07, 1_000],
    [SPIRIT_SHIELDING, 0.23, 700],
    [KNOCKDOWN, 0.6, 990],
  ]);

  /** The families of items of the tests. */
  const PROFILE = {
    idsByNeed: new Map([
      ['anti_heal', [HEALBANE, TOXIC_BULLETS]],
      ['control', [KNOCKDOWN]],
      ['bullet_defense', [WEAPON_SHIELDING]],
      ['spirit_defense', [SPIRIT_SHIELDING]],
    ] as const),
    styleRates: STYLE,
    trackedDamage: null,
  };

  /** An enemy support (a hero the reference has no counter against). */
  const SUPPORT: EnemyThreat = { ...threat(null), heroId: 66, profiles: ['support'] };

  it('advises the anti-heal Paige players of the style buy against an enemy support', () => {
    const advice = counterAdvice(SUPPORT, REFERENCE, CONTEXT, itemsOf([]), PROFILE);

    // Healbane (45 %) is advised, Toxic Bullets (never bought by Paige players) is not.
    expect(advice.map((entry) => [entry.itemId, entry.reason, entry.styleRate])).toEqual([
      [HEALBANE, 'anti_heal', 0.45],
    ]);
    // Judged like a counter: due by its usual minute plus five minutes (14:20 + 5:00 = 19:20).
    expect(advice[0]?.verdict).toEqual({ kind: 'missing', limitS: 1_160 });
  });

  it('advises an item rare overall but bought by one in five against the hero', () => {
    // A Vindicta who dealt mostly bullets to the player: bullet resist.
    const vindicta = { ...threat(910), damageToTracked: { bullet: 4_000, ability: 500, melee: 0 } };

    const advice = counterAdvice(vindicta, REFERENCE, CONTEXT, itemsOf([]), PROFILE);

    // Weapon Shielding is already a counter of Vindicta, and Knockdown too: each is listed once,
    // as a counter of the hero; no spirit resist against bullets.
    expect(advice.map((entry) => [entry.itemId, entry.reason])).toEqual([
      [WEAPON_SHIELDING, 'hero'],
      [KNOCKDOWN, 'hero'],
    ]);
  });

  it('keeps a profile item when it is bought by one in five against the hero, under the lift', () => {
    // Weapon Shielding at 34 % against Vindicta but 30 % overall: under the lift, no counter of the
    // hero; still bought by one in five against him, so advised for the bullets he dealt.
    const reference = {
      ...REFERENCE,
      baseline: rates(24_000, [
        [KNOCKDOWN, 0.58, 990],
        [WEAPON_SHIELDING, 0.3, 750],
      ]),
    };
    const vindicta = { ...threat(910), damageToTracked: { bullet: 4_000, ability: 500, melee: 0 } };

    const advice = counterAdvice(vindicta, reference, CONTEXT, itemsOf([]), PROFILE);

    expect(advice.find((entry) => entry.itemId === WEAPON_SHIELDING)).toMatchObject({
      reason: 'bullet_defense',
      rateAgainst: 0.34,
      styleRate: 0.07,
    });
  });
});
