/**
 * Tests of the style of a build: its signature, its key items against the players who built the same
 * way, its personal choices, and the order in which the leads of the purchase review come.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { withComponents } from '../../match-detail/tracked-items';
import type { ItemEntry } from '../../match-detail/tracked-items';
import { buildSignature, keyItemAdvice, personalChoices } from './build-style';
import type { CounterAdvice } from './counter-items';
import type { EnemyThreat } from './enemy-threats';
import type { ItemRates, StyleReference } from './purchase-reference';
import { orderLeads } from './purchase-leads';

/** Items and their shop tiers. */
const EXPRESS_SHOT = 201;
const SUPERIOR_COOLDOWN = 202;
const GUARDIAN_WARD = 203;
const TANKBUSTER = 204;
const ODD_TIER_4 = 205;
const HVR = 206;
const COMPRESS_COOLDOWN = 207;
const TIERS = new Map([
  [EXPRESS_SHOT, 3],
  [SUPERIOR_COOLDOWN, 3],
  [GUARDIAN_WARD, 2],
  [TANKBUSTER, 3],
  [ODD_TIER_4, 4],
  [HVR, 1],
  [COMPRESS_COOLDOWN, 2],
]);

/**
 * The shop tier of an item of the tests.
 *
 * @param itemId - The item.
 * @returns Its tier, or `null` for an item the catalogue does not know.
 */
function tierOf(itemId: number): number | null {
  return TIERS.get(itemId) ?? null;
}

/**
 * Item rates of a set of matches.
 *
 * @param rows - `[item, rate, average buy second]`.
 * @returns The rates of 4 000 matches.
 */
function rates(rows: readonly (readonly [number, number, number])[]): ItemRates {
  return {
    matches: 4_000,
    items: new Map(
      rows.map(([itemId, rate, avgBuyS]) => [
        itemId,
        { itemId, rate, avgBuyS, matches: Math.round(rate * 4_000) },
      ]),
    ),
  };
}

/** Every Paige player of the reference rank. */
const BASELINE = rates([
  [EXPRESS_SHOT, 0.19, 590],
  [SUPERIOR_COOLDOWN, 0.73, 1_400],
  [GUARDIAN_WARD, 0.93, 714],
  [TANKBUSTER, 0.15, 1_460],
  [ODD_TIER_4, 0.01, 1_800],
  [HVR, 0.97, 84],
  [COMPRESS_COOLDOWN, 0.63, 1_180],
]);

/** The Paige players who also bought Express Shot. */
const GUN_STYLE: StyleReference = {
  signatureItemId: EXPRESS_SHOT,
  fellBack: false,
  rates: rates([
    [EXPRESS_SHOT, 1, 590],
    [HVR, 0.99, 84],
    [GUARDIAN_WARD, 0.79, 714],
    [SUPERIOR_COOLDOWN, 0.62, 1_560],
    [COMPRESS_COOLDOWN, 0.61, 1_440],
    [TANKBUSTER, 0.03, 1_460],
  ]),
};

/**
 * A shop item bought and kept.
 *
 * @param itemId - The item.
 * @param timeS - When it was bought.
 * @returns The entry.
 */
function bought(itemId: number, timeS: number): ItemEntry {
  return {
    itemId,
    timeS,
    soldAtS: null,
    isShopItem: true,
    imbuedAbilityId: null,
    consumedByUpgrade: false,
  };
}

describe('buildSignature', () => {
  it('is the rarest tier 3 or 4 item of the build, above one player in twenty', () => {
    const items = [
      bought(HVR, 80),
      bought(EXPRESS_SHOT, 600),
      bought(TANKBUSTER, 1_500),
      bought(ODD_TIER_4, 1_900),
    ];

    // Tankbuster (15 %) is rarer than Express Shot (19 %); the odd tier 4 item (1 %) is too rare.
    expect(buildSignature(items, tierOf, BASELINE)).toBe(TANKBUSTER);
  });

  it('is none for a build without a tier 3 or 4 item the reference buys', () => {
    expect(
      buildSignature([bought(HVR, 80), bought(GUARDIAN_WARD, 700)], tierOf, BASELINE),
    ).toBeNull();
  });
});

describe('keyItemAdvice', () => {
  it('flags a key item of the style not bought in a match that lasted past its minute', () => {
    const items = [bought(EXPRESS_SHOT, 600), bought(HVR, 80), bought(GUARDIAN_WARD, 700)];

    const advice = keyItemAdvice(GUN_STYLE, items, 2_100, new Set(), tierOf);

    // Compress Cooldown too (tier 2): no upgrade built from it was bought either.
    expect(advice).toEqual([
      { kind: 'missing', itemId: SUPERIOR_COOLDOWN, rate: 0.62, usualBuyS: 1_560 },
      { kind: 'missing', itemId: COMPRESS_COOLDOWN, rate: 0.61, usualBuyS: 1_440 },
    ]);
  });

  it('calls a tier 2 key item missing only when no upgrade built from it was bought', () => {
    // Compress Cooldown (tier 2, 61 %) is never bought on its own; Superior Cooldown is built from it.
    const bare = [bought(SUPERIOR_COOLDOWN, 1_500)];
    const covered = withComponents(bare, (itemId) =>
      itemId === SUPERIOR_COOLDOWN ? [COMPRESS_COOLDOWN] : [],
    );

    const missing = (items: readonly ItemEntry[]) =>
      keyItemAdvice(GUN_STYLE, items, 2_100, new Set(), tierOf)
        .filter((entry) => entry.kind === 'missing')
        .map((entry) => entry.itemId);

    expect(missing(bare)).toContain(COMPRESS_COOLDOWN);
    expect(missing(covered)).not.toContain(COMPRESS_COOLDOWN);
  });

  it('flags a key item bought five minutes after its usual minute as late', () => {
    const advice = keyItemAdvice(
      GUN_STYLE,
      [bought(SUPERIOR_COOLDOWN, 1_900)],
      2_400,
      new Set(),
      tierOf,
    );

    expect(advice).toContainEqual({
      kind: 'late',
      itemId: SUPERIOR_COOLDOWN,
      rate: 0.62,
      usualBuyS: 1_560,
      boughtAtS: 1_900,
    });
  });

  it('calls a key item bought three minutes early a nice call', () => {
    const advice = keyItemAdvice(GUN_STYLE, [bought(GUARDIAN_WARD, 490)], 2_100, new Set(), tierOf);

    expect(advice).toContainEqual({
      kind: 'early',
      itemId: GUARDIAN_WARD,
      rate: 0.79,
      usualBuyS: 714,
      boughtAtS: 490,
    });
  });

  it('says nothing of a key item due after the end of the match, or already a counter', () => {
    // Superior Cooldown is due by 1 560 + 300 s and Compress Cooldown by 1 440 + 300 s: both after
    // the end of a 25-minute match.
    const early = [bought(EXPRESS_SHOT, 600), bought(HVR, 80), bought(GUARDIAN_WARD, 700)];
    expect(keyItemAdvice(GUN_STYLE, early, 1_500, new Set(), tierOf)).toEqual([]);
    expect(
      keyItemAdvice(GUN_STYLE, [], 2_100, new Set([SUPERIOR_COOLDOWN]), tierOf).map(
        (entry) => entry.itemId,
      ),
    ).not.toContain(SUPERIOR_COOLDOWN);
  });
});

describe('personalChoices', () => {
  it('lists the items of tier 2 and up that fewer than one in twenty of the style buys', () => {
    const items = [
      bought(HVR, 80),
      bought(TANKBUSTER, 1_500),
      bought(GUARDIAN_WARD, 700),
      bought(ODD_TIER_4, 1_900),
    ];

    // Tankbuster 3 % of the style; the odd tier 4 item is unknown to the style (0 %).
    expect(personalChoices(GUN_STYLE, items, new Set(), tierOf)).toEqual([TANKBUSTER, ODD_TIER_4]);
  });

  it('leaves out a counter, already judged against its threat', () => {
    const items = [bought(TANKBUSTER, 1_500)];

    expect(personalChoices(GUN_STYLE, items, new Set([TANKBUSTER]), tierOf)).toEqual([]);
  });
});

describe('orderLeads', () => {
  /**
   * A threat of the tests.
   *
   * @param slot - His slot.
   * @returns The threat.
   */
  function threat(slot: number): EnemyThreat {
    return {
      slot,
      heroId: 3,
      profiles: ['carry'],
      ratio: 3,
      heroRatio: 3,
      score: 4,
      dangerousAtS: 900,
      lateDamageShare: 0.3,
      kills: 8,
      deaths: 1,
      assists: 3,
      playerDamage: 12_000,
      damageTaken: 4_000,
      damageMitigated: 1_000,
      sustainGiven: 300,
      damageToTracked: null,
      shareOfDamageTaken: null,
      killsOnTracked: 2,
    };
  }

  /**
   * A counter with a verdict.
   *
   * @param itemId - The item.
   * @param verdict - Its verdict.
   * @returns The counter.
   */
  function counter(itemId: number, verdict: CounterAdvice['verdict']): CounterAdvice {
    return {
      itemId,
      rateAgainst: 0.5,
      lift: 0.2,
      usualBuyS: 900,
      verdict,
      reason: 'hero',
      styleRate: null,
    };
  }

  it('puts missing counters before late counters before key items, and nice calls apart', () => {
    const { leads, niceCalls } = orderLeads(
      [
        {
          threat: threat(7),
          counters: [
            counter(1, { kind: 'late', boughtAtS: 1_700, limitS: 1_200 }),
            counter(2, { kind: 'on_time', boughtAtS: 800 }),
            counter(3, { kind: 'ally', allySlot: 2, allyHeroId: 6, fromS: 700, boughtAtS: null }),
          ],
        },
        { threat: threat(8), counters: [counter(4, { kind: 'missing', limitS: 1_200 })] },
      ],
      [
        { kind: 'early', itemId: 5, rate: 0.8, usualBuyS: 700, boughtAtS: 400 },
        { kind: 'missing', itemId: 6, rate: 0.7, usualBuyS: 1_500 },
      ],
    );

    expect(
      leads.map((lead) => (lead.kind === 'counter' ? lead.advice.itemId : lead.advice.itemId)),
    ).toEqual([4, 1, 6]);
    expect(
      niceCalls.map((lead) => (lead.kind === 'counter' ? lead.advice.itemId : lead.advice.itemId)),
    ).toEqual([2, 5]);
  });
});
