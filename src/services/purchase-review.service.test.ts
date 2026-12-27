/**
 * Tests of the purchase review of a match: the threats, their counters, the style of the build and
 * the leads, built from a hand-made archive and stand-ins for the references and the catalogue.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { FIXTURE_EXPRESS_SHOT_ID } from '../adapters/dev/fixtures/assets.fixture';
import {
  PURCHASE_SHOWCASE_MATCH_ID,
  SHOWCASE_VICTOR_ID,
  SHOWCASE_VINDICTA_ID,
} from '../adapters/dev/fixtures/purchase-showcase.fixture';
import { archived } from '../test/match-detail-page';
import { MemoryLogger } from '../adapters/dev/memory-logger.adapter';
import { parseMatchMetadata } from '../core/deadlock-api/match-metadata.schema';
import type { CounterStats } from './counters.service';
import type { CatalogueItem } from '../core/deadlock-api/assets.schema';
import type { ItemRates, PurchaseReference } from '../core/analysis/purchases/purchase-reference';
import { PAIGE_HERO_ID } from '../core/domain/hero';
import { createArchiveEnvelope } from '../core/match-detail/archive-envelope';
import { testAccountId, testMatchId } from '../test/test-data';
import type { CohortRefresh } from './analytics-cache';
import type { PurchaseReferenceRead, StyleRatesRead } from './purchase-benchmark.service';
import {
  PurchaseReviewService,
  REFERENCE_BUDGET_MS,
  type PurchaseReview,
  type PurchasesTabView,
} from './purchase-review.service';

const ACCOUNT_ID = testAccountId(1_000_001);
const MATCH_ID = testMatchId(100_000_001);

/** Slots: Paige (1), her Abrams ally (2), a fed Vindicta (7) and a Victor who heals (8). */
const PAIGE = 1;
const ABRAMS_SLOT = 2;
const VINDICTA_SLOT = 7;
const VICTOR_SLOT = 8;
const VINDICTA = 3;
const ABRAMS = 6;
const VICTOR = 66;
const HAZE = 13;

/** Items: their tiers are in the catalogue below. */
const KNOCKDOWN = 101;
const WEAPON_SHIELDING = 102;
const HEALBANE = 103;
const EXPRESS_SHOT = 104;
const SUPERIOR_COOLDOWN = 105;
const MYSTIC_EXPANSION = 106;

/** A 35-minute match. */
const DURATION_S = 2_100;

/**
 * A player of the archive.
 *
 * @param slot - The slot.
 * @param heroId - The hero.
 * @param fields - The end counts, the last snapshot, the deaths and the items.
 * @returns The raw player.
 */
function rawPlayer(
  slot: number,
  heroId: number,
  fields: {
    kills?: number;
    deaths?: number;
    stats?: Record<string, number>;
    deathDetails?: { game_time_s: number; killer_player_slot: number }[];
    items?: { item_id: number; game_time_s: number }[];
  } = {},
) {
  // Four deaths to no hero (troopers, a fall) unless said otherwise: the usual figures of a match.
  const deathDetails =
    fields.deathDetails ??
    [400, 800, 1_200, 1_600].map((timeS) => ({ game_time_s: timeS, killer_player_slot: 0 }));
  return {
    account_id: slot === PAIGE ? 1_000_001 : 2_000_000 + slot,
    player_slot: slot,
    team: slot <= 6 ? 0 : 1,
    hero_id: heroId,
    kills: fields.kills ?? 1,
    deaths: deathDetails.length,
    assists: 4,
    net_worth: 30_000,
    last_hits: 100,
    denies: 2,
    assigned_lane: 1,
    stats: [
      {
        time_stamp_s: 1_500,
        player_damage: (fields.stats?.player_damage ?? 10_000) / 2,
      },
      {
        time_stamp_s: DURATION_S,
        player_damage: 10_000,
        player_damage_taken: 10_000,
        // A few thousand healing, self-healing included, like most heroes of a match.
        player_healing: 3_000,
        player_barriering: 0,
        damage_mitigated: 2_000,
        ...fields.stats,
      },
    ],
    death_details: deathDetails,
    items: (fields.items ?? []).map((item) => ({
      ...item,
      upgrade_id: 1,
      sold_time_s: 0,
      flags: 0,
    })),
  };
}

/** Kills of Paige and her team by the Vindicta: five of them by 15:10, without dying. */
const VINDICTA_KILLS = [300, 600, 800, 910, 1_400].map((timeS) => ({
  game_time_s: timeS,
  killer_player_slot: VINDICTA_SLOT,
}));

/**
 * The archive of the match.
 *
 * @param paigeItems - Paige's purchases.
 * @returns The envelope.
 */
function archive(paigeItems: { item_id: number; game_time_s: number }[]) {
  const players = [
    rawPlayer(PAIGE, PAIGE_HERO_ID, {
      deathDetails: VINDICTA_KILLS.slice(0, 3),
      items: paigeItems,
      stats: { player_healing: 2_000, player_barriering: 6_000 },
    }),
    rawPlayer(ABRAMS_SLOT, ABRAMS, {
      deathDetails: VINDICTA_KILLS.slice(3),
      items: [{ item_id: KNOCKDOWN, game_time_s: 860 }],
    }),
    ...[3, 4, 5, 6].map((slot) => rawPlayer(slot, HAZE)),
    rawPlayer(VINDICTA_SLOT, VINDICTA, {
      kills: 5,
      // Never died.
      deathDetails: [],
      stats: { player_damage: 14_200, player_damage_taken: 3_500 },
    }),
    rawPlayer(VICTOR_SLOT, VICTOR, { stats: { player_healing: 9_800 } }),
    ...[9, 10, 11, 12].map((slot) => rawPlayer(slot, HAZE)),
  ];
  const payload = parseMatchMetadata({
    match_info: {
      match_id: 100_000_001,
      start_time: 1_765_000_000,
      duration_s: DURATION_S,
      game_mode: 1,
      match_mode: 1,
      players,
    },
  });
  return createArchiveEnvelope(payload, ACCOUNT_ID, 1_765_000_100_000);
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
        { itemId, rate, avgBuyS, matches: rate * 4_000 },
      ]),
    ),
  };
}

/** Every hero averages 5 kills, 5 deaths, 8 assists, 15 000 damage dealt and taken per match. */
const AVERAGES = new Map(
  [PAIGE_HERO_ID, VINDICTA, ABRAMS, VICTOR, HAZE].map((heroId) => [
    heroId,
    {
      heroId,
      matches: 2_000,
      kills: 5,
      deaths: 5,
      assists: 8,
      playerDamage: 15_000,
      damageTaken: 15_000,
    },
  ]),
);

/** The reference of the tier above. */
const REFERENCE: PurchaseReference = {
  baseline: rates([
    [MYSTIC_EXPANSION, 1, 700],
    [KNOCKDOWN, 0.58, 990],
    [WEAPON_SHIELDING, 0.08, 750],
    [HEALBANE, 0.43, 960],
    [EXPRESS_SHOT, 0.19, 590],
    [SUPERIOR_COOLDOWN, 0.73, 1_400],
  ]),
  againstHero: new Map([
    [
      VINDICTA,
      rates([
        [KNOCKDOWN, 0.81, 990],
        [WEAPON_SHIELDING, 0.34, 820],
      ]),
    ],
    [VICTOR, rates([[HEALBANE, 0.56, 910]])],
  ]),
  heroAverages: AVERAGES,
};

/** The players who bought Express Shot, as the style reference. */
const GUN_STYLE = rates([
  [EXPRESS_SHOT, 1, 590],
  [SUPERIOR_COOLDOWN, 0.62, 1_560],
  [HEALBANE, 0.6, 920],
]);

/** The real class names of the counters of the tests: an item is a counter by its class name. */
const CLASS_NAMES = new Map([
  [KNOCKDOWN, 'upgrade_target_stun'],
  [WEAPON_SHIELDING, 'upgrade_weapon_shielding'],
  [HEALBANE, 'upgrade_healbane'],
]);

/** The catalogue, for the tiers and the class names. */
const CATALOGUE = {
  byId: new Map(
    [
      [KNOCKDOWN, 3],
      [WEAPON_SHIELDING, 2],
      [HEALBANE, 2],
      [EXPRESS_SHOT, 3],
      [SUPERIOR_COOLDOWN, 3],
      [MYSTIC_EXPANSION, 1],
    ].map(([id = 0, tier = 0]) => [
      id,
      {
        id,
        tier,
        name: id === KNOCKDOWN ? 'Knockdown' : null,
        className: CLASS_NAMES.get(id) ?? `upgrade_${String(id)}`,
        imageUrl: null,
        slot: 'spirit',
      } as unknown as CatalogueItem,
    ]),
  ),
  byClassName: new Map<string, CatalogueItem>(),
};

/**
 * The service on stand-ins.
 *
 * @param options - What the references answer, Paige's purchases, and how long a refresh takes.
 * @returns The service and the calls it made.
 */
function setUp(
  options: {
    readonly reference?: PurchaseReferenceRead;
    readonly style?: StyleRatesRead;
    readonly paigeItems?: { item_id: number; game_time_s: number }[];
    readonly refreshNeverEnds?: boolean;
    readonly styleNeverEnds?: boolean;
    readonly catalogue?: typeof CATALOGUE;
    readonly counterStats?: () => Promise<CounterStats>;
  } = {},
) {
  const waited: number[] = [];
  const refresh = (): Promise<CohortRefresh> =>
    options.refreshNeverEnds === true ? new Promise(() => undefined) : Promise.resolve('fresh');
  const service = new PurchaseReviewService({
    accountSource: { currentAccountId: () => Promise.resolve(ACCOUNT_ID) },
    details: { getDetail: () => Promise.resolve({ status: 'ready' } as never) },
    reader: {
      readArchive: () =>
        Promise.resolve({
          kind: 'read',
          envelope: archive(
            options.paigeItems ?? [
              { item_id: MYSTIC_EXPANSION, game_time_s: 600 },
              { item_id: EXPRESS_SHOT, game_time_s: 600 },
              { item_id: HEALBANE, game_time_s: 860 },
              { item_id: KNOCKDOWN, game_time_s: 1_620 },
            ],
          ),
        }),
    },
    accounts: { getRank: () => Promise.resolve({ badge: 72 } as never) },
    purchases: {
      refresh,
      refreshStyle: () =>
        options.styleNeverEnds === true ? new Promise<CohortRefresh>(() => undefined) : refresh(),
      read: () =>
        Promise.resolve(
          options.reference ?? {
            kind: 'ready',
            reference: REFERENCE,
            rank: { kind: 'tier', tier: 8 },
            fetchedAt: 0,
            stale: false,
          },
        ),
      readStyle: () => Promise.resolve(options.style ?? { kind: 'ready', rates: GUN_STYLE }),
    },
    counters: {
      getStats: options.counterStats ?? (() => Promise.resolve({ heroes: [], opponents: [] })),
    },
    assets: { getItemCatalogue: () => Promise.resolve(options.catalogue ?? CATALOGUE) },
    heroes: {
      getHeroAssets: () =>
        Promise.resolve(
          [
            [VINDICTA, 'Vindicta'],
            [ABRAMS, 'Abrams'],
            [VICTOR, 'Victor'],
          ].map(([id = 0, name = '']) => ({
            id: Number(id),
            name: String(name),
            imageUrl: null,
            minimapImageUrl: null,
            loadout: null,
          })),
        ),
    },
    logger: new MemoryLogger(),
    sleep: (ms) => {
      waited.push(ms);
      return Promise.resolve();
    },
    now: () => 1_765_000_000_000,
  });
  return { service, waited };
}

/**
 * The review of a ready view.
 *
 * @param view - The view.
 * @returns Its review.
 */
function ready(view: PurchasesTabView): PurchaseReview {
  if (view.kind !== 'ready') {
    return expect.unreachable('the view is ready');
  }
  return view.review;
}

describe('PurchaseReviewService', () => {
  it('builds the review of a match with each kind of verdict', async () => {
    const { service } = setUp();

    const review = ready(await service.getPurchasesTab(MATCH_ID));

    // The Vindicta (carry, dangerous at 13:20: three kills, no death) first, then the Victor (support).
    expect(review.threats.map((entry) => entry.threat.heroId)).toEqual([VINDICTA, VICTOR]);
    expect(review.threats[0]?.threat.dangerousAtS).toBe(800);
    const vindictaCounters = review.threats[0]?.counters ?? [];
    // Knockdown: Paige bought it at 27:00, but Abrams had it from 14:20.
    expect(vindictaCounters.find((counter) => counter.itemId === KNOCKDOWN)?.verdict).toMatchObject(
      {
        kind: 'ally',
        allyHeroId: ABRAMS,
        fromS: 860,
        boughtAtS: 1_620,
      },
    );
    expect(
      vindictaCounters.find((counter) => counter.itemId === WEAPON_SHIELDING)?.verdict.kind,
    ).toBe('missing');
    expect(review.threats[1]?.counters[0]?.verdict).toEqual({ kind: 'on_time', boughtAtS: 860 });
    // The build's signature is Express Shot; Superior Cooldown is a key item of its style.
    expect(review.reference).toEqual({
      // An unranked match: the current badge (Oracle 2) decides, so the tier above is Phantom.
      comparedWith: 'tier_above',
      tier: 8,
      signatureItemId: EXPRESS_SHOT,
      styleMatches: 4_000,
      fellBack: false,
      rankFellBack: false,
      stylePending: false,
    });
    expect(review.keyItems).toEqual([
      { kind: 'missing', itemId: SUPERIOR_COOLDOWN, rate: 0.62, usualBuyS: 1_560 },
    ]);
    expect(review.leads.map((lead) => lead.advice.itemId)).toEqual([
      WEAPON_SHIELDING,
      SUPERIOR_COOLDOWN,
    ]);
    expect(review.niceCalls.map((lead) => lead.advice.itemId)).toEqual([HEALBANE]);
    // The heroes it names (the threats and the ally) and the items, ready to show.
    expect(review.heroes.get(ABRAMS)?.name).toBe('Abrams');
    expect([...review.heroes.keys()].toSorted((first, second) => first - second)).toEqual(
      [VINDICTA, ABRAMS, VICTOR].toSorted((first, second) => first - second),
    );
    expect(review.items.get(KNOCKDOWN)).toEqual({
      name: 'Knockdown',
      imageUrl: null,
      slot: 'spirit',
      role: 'stun',
    });
    expect(review.timeline.map((entry) => entry.itemId)).toEqual([
      EXPRESS_SHOT,
      MYSTIC_EXPANSION,
      HEALBANE,
      KNOCKDOWN,
    ]);
  });

  it('gives the facts and no lead when the references are not available', async () => {
    const { service } = setUp({ reference: { kind: 'missing' } });

    const review = ready(await service.getPurchasesTab(MATCH_ID));

    expect(review.reference).toBeNull();
    expect(review.leads).toEqual([]);
    expect(review.keyItems).toEqual([]);
    // Without the hero averages, only the support profile can be found.
    expect(review.threats.map((entry) => entry.threat.heroId)).toEqual([VICTOR]);
    expect(review.timeline).toHaveLength(4);
  });

  it('compares with every player of the tier when the signature has too few', async () => {
    const { service } = setUp({ style: { kind: 'ready', rates: { ...GUN_STYLE, matches: 120 } } });

    const review = ready(await service.getPurchasesTab(MATCH_ID));

    expect(review.reference).toMatchObject({
      signatureItemId: EXPRESS_SHOT,
      fellBack: true,
      styleMatches: 4_000,
    });
    // Against every player of the tier, Superior Cooldown (73 %, around 23:20) is still key.
    expect(review.keyItems.map((entry) => entry.itemId)).toEqual([SUPERIOR_COOLDOWN]);
  });

  it('says when the tier above held too few matches and every rank is used', async () => {
    const { service } = setUp({
      reference: {
        kind: 'ready',
        reference: REFERENCE,
        rank: { kind: 'all' },
        fetchedAt: 0,
        stale: false,
      },
    });

    const review = ready(await service.getPurchasesTab(MATCH_ID));

    expect(review.reference).toMatchObject({ tier: null, rankFellBack: true });
  });

  it('gives the counters of the counter page first, in its order', async () => {
    const byClassName = new Map([...CATALOGUE.byId.values()].map((item) => [item.className, item]));
    const { service } = setUp({
      catalogue: { byId: CATALOGUE.byId, byClassName },
      // The page measures Healbane against Vindicta, which the reference of the review does not.
      counterStats: () =>
        Promise.resolve({
          heroes: [
            { heroId: VINDICTA, counters: [{ itemId: HEALBANE, rate: 0.5, usualRate: 0.4 }] },
          ],
          opponents: [],
        }),
    });

    const review = ready(await service.getPurchasesTab(MATCH_ID));

    // Healbane (measured by the page), Knockdown (advised by the page, and measured here), then
    // Weapon Shielding, which only the reference tells apart.
    const advised = review.threats[0]?.counters.map((counter) => [counter.itemId, counter.reason]);
    expect(advised).toEqual([
      [HEALBANE, 'page'],
      [KNOCKDOWN, 'hero'],
      [WEAPON_SHIELDING, 'hero'],
    ]);
    expect(review.items.get(HEALBANE)?.role).toBe('anti_heal');
  });

  it('advises what the page says by hand when its figures fail or are late', async () => {
    const byClassName = new Map([...CATALOGUE.byId.values()].map((item) => [item.className, item]));
    const catalogue = { byId: CATALOGUE.byId, byClassName };
    const failed = setUp({ catalogue, counterStats: () => Promise.reject(new Error('down')) });
    const late = setUp({ catalogue, counterStats: () => new Promise(() => undefined) });

    const withoutFigures = ready(await failed.service.getPurchasesTab(MATCH_ID));
    expect(withoutFigures.threats[0]?.counters[0]?.itemId).toBe(KNOCKDOWN);
    expect(withoutFigures.pending).toBe(false);
    // The figures are on their way: the tab is read again once they are there.
    const waiting = ready(await late.service.getPurchasesTab(MATCH_ID));
    expect(waiting.threats[0]?.counters[0]?.itemId).toBe(KNOCKDOWN);
    expect(waiting.pending).toBe(true);
  });

  it('says how many players of the style buy an item of the page the reference does not tell apart', async () => {
    // No counter of Victor in the reference: the page advises Healbane against him, and his profile
    // (an enemy support) calls for it too. It is listed once, as the page's.
    const withHealbane = new Map(CATALOGUE.byId);
    const healbane = {
      ...(CATALOGUE.byId.get(HEALBANE) ?? expect.unreachable('Healbane is in the catalogue')),
      className: 'upgrade_healbane',
    };
    withHealbane.set(HEALBANE, healbane);
    const { service } = setUp({
      catalogue: {
        byId: withHealbane,
        byClassName: new Map([...withHealbane.values()].map((item) => [item.className, item])),
      },
      reference: {
        kind: 'ready',
        reference: { ...REFERENCE, againstHero: new Map([...REFERENCE.againstHero].slice(0, 1)) },
        rank: { kind: 'tier', tier: 8 },
        fetchedAt: 0,
        stale: false,
      },
    });

    const review = ready(await service.getPurchasesTab(MATCH_ID));

    const victor = review.threats.find((entry) => entry.threat.heroId === VICTOR);
    // 60 % of the Express Shot players buy Healbane; Paige bought it at 14:20.
    expect(victor?.counters).toEqual([
      expect.objectContaining({
        itemId: HEALBANE,
        reason: 'page',
        styleRate: 0.6,
        verdict: { kind: 'on_time', boughtAtS: 860 },
      }),
    ]);
  });

  it('counts a counter as bought when the player bought an upgrade built from it', async () => {
    // Metal Skin (tier 3) is built from Weapon Shielding (tier 2): buying it outright at 16:40 owns
    // Weapon Shielding too, within its limit against the Vindicta (18:40).
    const METAL_SKIN = 107;
    const withUpgrade = new Map(CATALOGUE.byId);
    withUpgrade.set(METAL_SKIN, {
      id: METAL_SKIN,
      tier: 3,
      name: null,
      className: 'upgrade_metal_skin',
      imageUrl: null,
      slot: 'vitality',
      componentClassNames: ['upgrade_weapon_shielding'],
    } as unknown as CatalogueItem);
    const catalogue = {
      byId: withUpgrade,
      byClassName: new Map([...withUpgrade.values()].map((item) => [item.className, item])),
    };
    const { service } = setUp({
      catalogue,
      paigeItems: [
        { item_id: EXPRESS_SHOT, game_time_s: 600 },
        { item_id: METAL_SKIN, game_time_s: 1_000 },
      ],
    });

    const review = ready(await service.getPurchasesTab(MATCH_ID));

    const counters = review.threats[0]?.counters ?? [];
    expect(counters.find((counter) => counter.itemId === WEAPON_SHIELDING)?.verdict).toEqual({
      kind: 'on_time',
      boughtAtS: 1_000,
    });
    // The purchase timeline still shows what the player bought, not the components.
    expect(review.timeline.map((entry) => entry.itemId)).toEqual([EXPRESS_SHOT, METAL_SKIN]);
  });

  it('never waits for the references longer than the budget, and says they are coming', async () => {
    const { service, waited } = setUp({ refreshNeverEnds: true, reference: { kind: 'missing' } });

    const review = ready(await service.getPurchasesTab(MATCH_ID));

    expect(waited[0]).toBe(REFERENCE_BUDGET_MS);
    // The download goes on: the tab says it is coming rather than that it failed.
    expect(review.reference).toBeNull();
    expect(review.pending).toBe(true);
  });

  it('says the players of the signature are coming when their download outlasts the budget', async () => {
    // Nothing cached yet for the signature, and its download goes on.
    const { service } = setUp({ styleNeverEnds: true, style: { kind: 'missing' } });

    const review = ready(await service.getPurchasesTab(MATCH_ID));

    expect(review.pending).toBe(true);
    expect(review.reference).toMatchObject({ signatureItemId: EXPRESS_SHOT, stylePending: true });
  });

  it('says nothing is coming once every download has ended', async () => {
    const { service } = setUp();

    const review = ready(await service.getPurchasesTab(MATCH_ID));

    expect(review.pending).toBe(false);
    expect(review.reference?.stylePending).toBe(false);
  });
});

describe('PurchaseReviewService on the dev fixtures', () => {
  it('shows each kind of verdict on the showcase match of the dev demo mode', async () => {
    const testServices = await archived();
    const review = ready(
      await testServices.services.purchases.getPurchasesTab(
        testMatchId(PURCHASE_SHOWCASE_MATCH_ID),
      ),
    );

    const verdicts = review.threats.flatMap((entry) =>
      entry.counters.map((counter) => counter.verdict.kind),
    );
    expect(verdicts).toEqual(
      expect.arrayContaining(['on_time', 'ally', 'late', 'missing', 'after_end']),
    );
    expect(review.threats.map((entry) => entry.threat.heroId)).toEqual(
      expect.arrayContaining([SHOWCASE_VINDICTA_ID, SHOWCASE_VICTOR_ID]),
    );
    expect(review.reference?.signatureItemId).toBe(FIXTURE_EXPRESS_SHOT_ID);
    expect(review.keyItems.map((entry) => entry.kind)).toEqual(
      expect.arrayContaining(['missing', 'early']),
    );
    expect(review.leads.length).toBeGreaterThan(0);
    expect(review.niceCalls.length).toBeGreaterThan(0);
  });
});
