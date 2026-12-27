/**
 * Tests of the Purchases tab: the review of the items bought in a match, as leads to consider.
 *
 * @packageDocumentation
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import type { EnemyThreat } from '../../../core/analysis/purchases/enemy-threats';
import type { Language } from '../../../core/settings/language';
import type { PurchaseReview } from '../../../services/purchase-review.service';
import { createI18n } from '../../i18n/i18n';
import type { CatalogueItem } from '../../../core/deadlock-api/assets.schema';
import { ItemDataContext, NO_ITEM_DATA } from '../builds/item-data-context';
import { highlightsOf } from './purchases-format';
import { PurchasesView } from './PurchasesTab';
import { refetchWhilePending } from './use-purchases-tab';

/** Heroes and items of the tests. */
const VINDICTA = 3;
const ABRAMS = 6;
const VICTOR = 66;
const KNOCKDOWN = 101;
const WEAPON_SHIELDING = 102;
const HEALBANE = 103;
const EXPRESS_SHOT = 104;
const SUPERIOR_COOLDOWN = 105;
const TANKBUSTER = 106;

/**
 * Render an element in a language.
 *
 * @param language - The language of the interface.
 * @param element - The element.
 */
async function renderIn(language: Language, element: ReactElement): Promise<void> {
  const i18n = await createI18n(language);
  render(<I18nextProvider i18n={i18n}>{element}</I18nextProvider>);
}

/**
 * A threat of the tests.
 *
 * @param overrides - What to change.
 * @returns The threat.
 */
function threat(overrides: Partial<EnemyThreat>): EnemyThreat {
  return {
    slot: 7,
    heroId: VINDICTA,
    profiles: ['carry'],
    ratio: 4.7,
    heroRatio: 4.7,
    score: 7,
    dangerousAtS: 800,
    lateDamageShare: 0.5,
    kills: 9,
    deaths: 1,
    assists: 4,
    playerDamage: 14_200,
    damageTaken: 3_500,
    damageMitigated: 1_200,
    sustainGiven: 500,
    damageToTracked: { bullet: 1_500, ability: 300, melee: 100 },
    shareOfDamageTaken: 0.38,
    killsOnTracked: 3,
    ...overrides,
  };
}

/** A review with every kind of verdict. */
const REVIEW: PurchaseReview = {
  reference: {
    comparedWith: 'tier_above',
    tier: 8,
    signatureItemId: EXPRESS_SHOT,
    styleMatches: 1_240,
    fellBack: false,
    rankFellBack: false,
    stylePending: false,
  },
  threats: [
    {
      threat: threat({}),
      counters: [
        {
          itemId: WEAPON_SHIELDING,
          rateAgainst: 0.34,
          lift: 0.26,
          usualBuyS: 820,
          reason: 'hero',
          styleRate: null,
          verdict: { kind: 'missing', limitS: 1_120 },
        },
        {
          itemId: KNOCKDOWN,
          rateAgainst: 0.81,
          lift: 0.23,
          usualBuyS: 990,
          reason: 'hero',
          styleRate: null,
          verdict: { kind: 'ally', allySlot: 2, allyHeroId: ABRAMS, fromS: 860, boughtAtS: null },
        },
      ],
      healPrevented: 0,
    },
    {
      threat: threat({
        slot: 8,
        heroId: VICTOR,
        profiles: ['support'],
        dangerousAtS: null,
        sustainGiven: 9_800,
        killsOnTracked: 0,
      }),
      counters: [
        {
          itemId: HEALBANE,
          rateAgainst: 0.56,
          lift: 0.13,
          usualBuyS: 910,
          reason: 'hero',
          styleRate: null,
          verdict: { kind: 'on_time', boughtAtS: 860 },
        },
      ],
      healPrevented: 1_240,
    },
  ],
  keyItems: [{ kind: 'missing', itemId: SUPERIOR_COOLDOWN, rate: 0.62, usualBuyS: 1_560 }],
  personalChoices: [TANKBUSTER],
  timeline: [
    { itemId: EXPRESS_SHOT, boughtAtS: 600 },
    { itemId: HEALBANE, boughtAtS: 860 },
  ],
  leads: [],
  niceCalls: [],
  durationS: 2_100,
  pending: false,
  items: new Map(
    [
      [KNOCKDOWN, 'Knockdown'],
      [WEAPON_SHIELDING, 'Weapon Shielding'],
      [HEALBANE, 'Healbane'],
      [EXPRESS_SHOT, 'Express Shot'],
      [SUPERIOR_COOLDOWN, 'Superior Cooldown'],
      [TANKBUSTER, 'Tankbuster'],
    ].map(([id, name]) => [
      Number(id),
      {
        name: String(name),
        imageUrl: null,
        slot: 'spirit',
        role: id === KNOCKDOWN ? 'stun' : null,
      },
    ]),
  ),
  heroes: new Map([
    [VINDICTA, { name: 'Vindicta', imageUrl: null }],
    [ABRAMS, { name: 'Abrams', imageUrl: null }],
    [VICTOR, { name: 'Victor', imageUrl: null }],
  ]),
};

describe('PurchasesView', () => {
  it('sets the counters of the hero apart from what the match called for', async () => {
    const [vindicta] = REVIEW.threats;
    const entry = vindicta ?? expect.unreachable('the review has a threat');
    const [shielding, knockdown] = entry.counters;
    const threats = [
      {
        ...entry,
        counters: [
          {
            ...(knockdown ?? expect.unreachable('a counter')),
            reason: 'page' as const,
            rateAgainst: 0,
            styleRate: 0.4,
            verdict: { kind: 'missing' as const, limitS: 1_290 },
          },
          {
            ...(shielding ?? expect.unreachable('a counter')),
            reason: 'bullet_defense' as const,
          },
        ],
      },
    ];
    await renderIn('en', <PurchasesView review={{ ...REVIEW, threats }} />);

    const hero = screen.getByRole('list', { name: 'Against this hero' });
    expect(hero).toHaveTextContent('Knockdown');
    // What the item brings, in the words of the counter page, then what the player did.
    expect(hero).toHaveTextContent('Stuns, for longer on a target in the air');
    expect(hero).toHaveTextContent('40% of the players of your style buy it');
    expect(hero).not.toHaveTextContent('Weapon Shielding');
    const match = screen.getByRole('list', { name: 'From how they played' });
    expect(match).toHaveTextContent('Weapon Shielding');
    expect(match).toHaveTextContent('Bullet resist');
  });

  it('names what the purchases are compared with', async () => {
    await renderIn('en', <PurchasesView review={REVIEW} />);

    expect(
      screen.getByText(
        'Your purchases are compared with those of Paige players in Oracle (the tier above yours) who play your style: like you, they bought Express Shot. 1,240 matches over the last 30 days.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/Leads to consider, not rules/)).toBeInTheDocument();
  });

  it('keeps the punctuation of the reference of a build without a signature', async () => {
    const reference = REVIEW.reference ?? expect.unreachable('the review has a reference');
    const baseline = { ...reference, signatureItemId: null, styleMatches: 4_506 };
    await renderIn('en', <PurchasesView review={{ ...REVIEW, reference: baseline }} />);
    expect(
      screen.getByText(
        'Your purchases are compared with those of Paige players in Oracle (the tier above yours). 4,506 matches over the last 30 days.',
      ),
    ).toBeInTheDocument();
  });

  it('says why it compares with every rank when the tier above held too few matches', async () => {
    const reference = REVIEW.reference ?? expect.unreachable('the review has a reference');
    const everyRank = { ...reference, tier: null, rankFellBack: true };
    await renderIn('en', <PurchasesView review={{ ...REVIEW, reference: everyRank }} />);
    expect(
      screen.getByText(
        'Your purchases are compared with those of Paige players of all ranks (too few matches in the tier above) who play your style: like you, they bought Express Shot. 1,240 matches over the last 30 days.',
      ),
    ).toBeInTheDocument();
  });

  it('keeps the punctuation of the reference when the style fell back, in French', async () => {
    const reference = REVIEW.reference ?? expect.unreachable('the review has a reference');
    const fellBack = { ...reference, fellBack: true, styleMatches: 4_506 };
    await renderIn('fr', <PurchasesView review={{ ...REVIEW, reference: fellBack }} />);
    expect(
      screen.getByText(
        /^Tes achats sont comparés à ceux des joueurs de Paige Oracle \(le palier au-dessus du tien\) : trop peu/,
      ),
    ).toBeInTheDocument();
  });

  it("says why a profile item is advised, with the style's share", async () => {
    const [first, ...others] = REVIEW.threats;
    const support = {
      ...(first ?? expect.unreachable('the review has threats')),
      counters: [
        {
          itemId: HEALBANE,
          rateAgainst: 0,
          lift: -0.45,
          usualBuyS: 860,
          reason: 'anti_heal' as const,
          styleRate: 0.45,
          verdict: { kind: 'missing' as const, limitS: 1_160 },
        },
        {
          itemId: WEAPON_SHIELDING,
          rateAgainst: 0.34,
          lift: 0.04,
          usualBuyS: 820,
          reason: 'bullet_defense' as const,
          styleRate: 0.07,
          verdict: { kind: 'on_time' as const, boughtAtS: 800 },
        },
      ],
    };
    await renderIn('fr', <PurchasesView review={{ ...REVIEW, threats: [support, ...others] }} />);

    const card = screen.getByRole('article', { name: /Vindicta/ });
    expect(within(card).getByText('Anti-soin')).toBeInTheDocument();
    expect(
      within(card).getByText(
        'Piste : pas acheté. 45 % des joueurs de ton style le prennent, vers 14:20.',
      ),
    ).toBeInTheDocument();
    // Bought by few players of the style, but by one in three against this hero: that share.
    expect(within(card).getByText('Résistance aux balles')).toBeInTheDocument();
    expect(
      within(card).getByText(
        'Bien vu : acheté à 13:20. Les joueurs de Paige le prennent face à ce héros dans 34 % des parties, vers 13:40.',
      ),
    ).toBeInTheDocument();
  });

  it.each([
    // The counter page gives a counter of the hero: it keeps its line, which blames nobody.
    ['hero', 'Not bought: it usually comes around 16:30, too late for this match.', true],
    // An item his match called for gets none: the card says it once.
    [
      'control',
      'Paige players usually buy their counters to this hero later than this match lasted.',
      false,
    ],
  ] as const)('says when a counter (%s) was due after the end', async (reason, text, named) => {
    const [first, ...others] = REVIEW.threats;
    const shortMatch = {
      ...(first ?? expect.unreachable('the review has threats')),
      counters: [
        {
          itemId: KNOCKDOWN,
          rateAgainst: 0.81,
          lift: 0.23,
          usualBuyS: 990,
          reason,
          styleRate: null,
          verdict: { kind: 'after_end' as const, limitS: 1_290 },
        },
      ],
    };
    await renderIn(
      'en',
      <PurchasesView review={{ ...REVIEW, threats: [shortMatch, ...others] }} />,
    );

    const vindicta = screen.getByRole('article', { name: /Vindicta/ });
    expect(within(vindicta).getByText(text)).toBeInTheDocument();
    expect(within(vindicta).queryByText('Knockdown') !== null).toBe(named);
    expect(within(vindicta).queryByText(/No item stands out/)).toBeNull();
  });

  it('shows the ratio to the hero and the sustain of a carry who is the enemy support too', async () => {
    const [first, ...others] = REVIEW.threats;
    const both = {
      ...(first ?? expect.unreachable('the review has threats')),
      threat: threat({ profiles: ['carry', 'support'], ratio: 9, sustainGiven: 9_800 }),
    };
    await renderIn('en', <PurchasesView review={{ ...REVIEW, threats: [both, ...others] }} />);

    const vindicta = screen.getByRole('article', { name: /Vindicta/ });
    expect(within(vindicta).getByText('4.7× the usual level of this hero')).toBeInTheDocument();
    expect(within(vindicta).getByText('9,800 healing and barrier given')).toBeInTheDocument();
  });

  it('says when the player bought a counter late while an ally already had it', async () => {
    const [first, ...others] = REVIEW.threats;
    const lateWithAlly = {
      ...(first ?? expect.unreachable('the review has threats')),
      counters: [
        {
          itemId: KNOCKDOWN,
          rateAgainst: 0.81,
          lift: 0.23,
          usualBuyS: 990,
          reason: 'hero' as const,
          styleRate: null,
          verdict: {
            kind: 'ally' as const,
            allySlot: 2,
            allyHeroId: ABRAMS,
            fromS: 860,
            boughtAtS: 1_620,
          },
        },
      ],
    };
    await renderIn(
      'en',
      <PurchasesView review={{ ...REVIEW, threats: [lateWithAlly, ...others] }} />,
    );

    expect(
      screen.getByText('Bought at 27:00; Abrams already had it from 14:20.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Not bought, but Abrams/)).toBeNull();
  });

  it('shows a card per threat with why it stood out and its counters', async () => {
    await renderIn('en', <PurchasesView review={REVIEW} />);

    const vindicta = screen.getByRole('article', { name: /Vindicta/ });
    expect(within(vindicta).getByText('Carry not handled')).toBeInTheDocument();
    expect(within(vindicta).getByText('14,200 damage · K / D / A 9 / 1 / 4')).toBeInTheDocument();
    expect(within(vindicta).getByText('Dangerous from 13:20')).toBeInTheDocument();
    expect(
      within(vindicta).getByText('38% of the damage you took · 3 of your deaths'),
    ).toBeInTheDocument();
    // The missing counter is a lead, the one an ally had is no blame.
    expect(
      within(vindicta).getByText(
        /Lead: not bought\. Paige players take it against this hero in 34% of matches/,
      ),
    ).toBeInTheDocument();
    expect(
      within(vindicta).getByText('Not bought, but Abrams had it from 14:20.'),
    ).toBeInTheDocument();
    const victor = screen.getByRole('article', { name: /Victor/ });
    // Killed the player no time: the share of the damage alone.
    expect(within(victor).getByText('38% of the damage you took')).toBeInTheDocument();
    expect(within(victor).getByText(/Nice call: bought at 14:20/)).toBeInTheDocument();
    expect(
      within(victor).getByText('Healing you prevented on this hero: 1,240'),
    ).toBeInTheDocument();
  });

  it('shows the key items, the personal choices and the timeline, items in English in French', async () => {
    await renderIn('fr', <PurchasesView review={REVIEW} />);

    const keyItems = screen.getByRole('region', { name: 'Objets clés de ton style' });
    expect(within(keyItems).getByText('Superior Cooldown')).toBeInTheDocument();
    expect(
      within(keyItems).getByText(
        /Piste : pas acheté\. 62 % des joueurs de ton style le prennent, vers 26:00\./,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Choix personnels' })).toHaveTextContent(
      'Tankbuster',
    );
    const timeline = screen.getByRole('list', { name: 'Tes achats, minute par minute' });
    expect(
      within(timeline)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      expect.stringContaining('10:00'),
      expect.stringContaining('13:20'),
      expect.stringContaining('14:20'),
    ]);
  });

  it('says the comparison is on its way while deadlock-api computes it', async () => {
    await renderIn(
      'fr',
      <PurchasesView review={{ ...REVIEW, reference: null, pending: true, threats: [] }} />,
    );

    expect(screen.getByText(/^La comparaison est en cours de téléchargement/)).toBeInTheDocument();
    expect(screen.queryByText(/n'a pas pu être téléchargée/)).toBeNull();
  });

  it('says the players of the signature are on their way', async () => {
    const reference = REVIEW.reference ?? expect.unreachable('the review has a reference');
    await renderIn(
      'en',
      <PurchasesView
        review={{ ...REVIEW, pending: true, reference: { ...reference, stylePending: true } }}
      />,
    );

    expect(
      screen.getByText(
        'Your purchases are compared with those of Paige players in Oracle (the tier above yours); the ones who play your style (with Express Shot, like you) are on their way. 1,240 matches over the last 30 days.',
      ),
    ).toBeInTheDocument();
  });

  it("gives every item the game's card on hover once the item data is there", async () => {
    const superiorCooldown: CatalogueItem = {
      id: SUPERIOR_COOLDOWN,
      className: 'upgrade_superior_cooldown',
      name: 'Superior Cooldown',
      kind: 'upgrade',
      slot: 'spirit',
      tier: 3,
      imageUrl: null,
      cost: 3_200,
      isActive: false,
      isImbue: false,
      componentClassNames: [],
    };
    await renderIn(
      'en',
      <ItemDataContext
        value={{ ...NO_ITEM_DATA, itemsById: new Map([[SUPERIOR_COOLDOWN, superiorCooldown]]) }}
      >
        <PurchasesView review={REVIEW} />
      </ItemDataContext>,
    );

    const keyItems = screen.getByRole('region', { name: 'Key items of your style' });
    const tile = within(keyItems).getByRole('group', { name: 'Superior Cooldown' });
    // The card is drawn only while the item is hovered or focused.
    fireEvent.mouseEnter(tile);
    expect(within(tile).getByRole('tooltip', { hidden: true })).toHaveTextContent(
      'Superior Cooldown',
    );
  });

  it('says when the comparison is not there and when no enemy stood out', async () => {
    await renderIn(
      'en',
      <PurchasesView review={{ ...REVIEW, reference: null, threats: [], keyItems: [] }} />,
    );

    expect(screen.getByText(/The comparison could not be downloaded/)).toBeInTheDocument();
    expect(screen.getByText('No enemy stood out in this match.')).toBeInTheDocument();
  });
});

describe('highlightsOf', () => {
  it('names an item once, even when it is a lead against two threats', () => {
    // Weapon Shielding missing against the Vindicta and against the Victor.
    const [vindicta, victor] = REVIEW.threats;
    if (vindicta === undefined || victor === undefined) {
      return expect.unreachable('the review has two threats');
    }
    const advice = vindicta.counters[0] ?? expect.unreachable('the Vindicta has counters');

    const shown = highlightsOf({
      ...REVIEW,
      leads: [
        { kind: 'counter', threat: vindicta.threat, advice },
        { kind: 'counter', threat: victor.threat, advice },
      ],
      niceCalls: [],
    });

    expect(shown.map((entry) => entry.lead.advice.itemId)).toEqual([WEAPON_SHIELDING]);
  });
});

describe('refetchWhilePending', () => {
  it('reads the tab again while a download is on its way, and stops after', () => {
    const view = (pending: boolean) => ({ kind: 'ready' as const, review: { ...REVIEW, pending } });

    expect(refetchWhilePending(view(true))).toBeGreaterThan(0);
    expect(refetchWhilePending(view(false))).toBe(false);
    expect(refetchWhilePending({ kind: 'unreadable' })).toBe(false);
    expect(refetchWhilePending(undefined)).toBe(false);
  });
});
