/**
 * Tests of the support block of the analysis tab: the support figures of a match by phase, compared
 * with the tier above.
 *
 * @packageDocumentation
 */
import { render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { durationWindowOf } from '../../../core/analysis/cohort';
import { phaseSpans } from '../../../core/analysis/phases';
import { SUPPORT_STATS } from '../../../core/analysis/support';
import type { Language } from '../../../core/settings/language';
import type { CommunityState } from '../../../services/community-placement';
import type { SupportBlockView, SupportRowView } from '../../../services/support-view';
import { createI18n } from '../../i18n/i18n';
import { SupportBlock } from './SupportBlock';

/** A 30-minute match: the three phases. */
const DURATION_S = 1_800;

/** The tier above, as the data of the block says it was used. */
const AVAILABLE: CommunityState = {
  kind: 'available',
  used: { rank: { kind: 'tier', tier: 8 }, window: durationWindowOf(DURATION_S) },
  fallback: false,
  stale: false,
  sampleMatches: 4_000,
  fetchedAt: 1_765_000_000_000,
};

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
 * A block where every figure is known, the damage and the healing + barrier compared.
 *
 * @param overrides - What to change.
 * @returns The block.
 */
function testBlock(overrides: Partial<SupportBlockView> = {}): SupportBlockView {
  const spans = phaseSpans(DURATION_S);
  const rows = SUPPORT_STATS.map((stat): SupportRowView => ({
    stat,
    cells: spans.map((span) => {
      const compared = stat === 'hero_damage' || stat === 'given_total';
      if (stat === 'lane_opponent_damage') {
        return {
          phase: span.phase,
          value: span.phase === 'early' ? 1_650 : null,
          community: null,
          comparison: null,
        };
      }
      return {
        phase: span.phase,
        value: 1_200,
        community: compared ? { kind: 'curve', percentile: 84, label: 'above' } : null,
        comparison: compared ? { player: 1_200, community: 1_000 } : null,
      };
    }),
  }));
  return {
    spans,
    rows,
    healPrevented: 640,
    wholeMatch: [
      {
        key: 'teammate_healing',
        value: 2_200,
        community: { kind: 'percentile', percentile: 50 },
        comparison: { player: 2_200, community: 2_200 },
      },
      {
        key: 'teammate_barriering',
        value: 9_000,
        community: { kind: 'percentile', percentile: 72.4 },
        comparison: { player: 9_000, community: 5_200 },
      },
    ],
    impact: {
      captivatingReadDamage: { value: 6_100, usual: 4_300 },
      chargeDamage: { value: 1_450, usual: null },
      chargeHealing: { value: 2_050, usual: 1_900 },
      fights: {
        takedowns: 24,
        teamKills: 48,
        grouped: { skirmishes: 12, teamFights: 5, share: 17 / 24, usualShare: 0.6 },
      },
    },
    comparedWith: 'tier_above',
    community: AVAILABLE,
    ...overrides,
  };
}

describe('SupportBlock', () => {
  it('shows one row per figure and one column per phase reached', async () => {
    await renderIn('en', <SupportBlock block={testBlock()} communityLoading={false} />);

    const table = screen.getByRole('table', { name: 'Support' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual([
      expect.stringContaining('Early'),
      expect.stringContaining('Mid'),
      expect.stringContaining('Late'),
    ]);
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent),
    ).toEqual([
      'Damage to heroes',
      'of which on your lane opponents',
      'Healing + barrier given',
      'Healing to allies',
      'Barrier to allies',
      'Healing on yourself',
      'Barrier on yourself',
    ]);
  });

  it('names the tier above it compares with', async () => {
    await renderIn('en', <SupportBlock block={testBlock()} communityLoading={false} />);

    expect(
      screen.getByText('Compared with Paige players in Oracle, the tier above yours, last 30 days'),
    ).toBeInTheDocument();
  });

  it('says how a compared figure stands and what the tier above did', async () => {
    await renderIn('en', <SupportBlock block={testBlock()} communityLoading={false} />);

    const given = screen.getByRole('row', { name: /Healing \+ barrier given/ });
    expect(within(given).getAllByText('Above the reference')).toHaveLength(3);
    expect(within(given).getAllByText('Reference: 1,000')).toHaveLength(3);
    // The lane-opponent damage is the player's own figure, in the early game only.
    const lane = screen.getByRole('row', { name: /lane opponents/ });
    expect(within(lane).getByText('1,650')).toBeInTheDocument();
    expect(within(lane).queryByText(/Reference:/)).toBeNull();
  });

  it('shows the healing and barrier to allies over the match and the healing prevented', async () => {
    await renderIn('fr', <SupportBlock block={testBlock()} communityLoading={false} />);

    expect(
      screen.getByRole('list', { name: 'Ce que tu as apporté sur toute la partie' }),
    ).toHaveTextContent('Soins aux alliés2 200');
    expect(screen.getByText('Percentile 72 de la référence')).toBeInTheDocument();
    // Item names stay in English in the French interface.
    const healPrevented = screen.getByText('Soins empêchés (Healbane…)').closest('li');
    expect(healPrevented).toHaveTextContent('640');
  });

  it('says what each key ability did, what it tells and the usual figure', async () => {
    await renderIn('en', <SupportBlock block={testBlock()} communityLoading={false} />);

    const abilities = screen.getByRole('list', { name: 'The impact of your abilities' });
    const [trap, stun, heal] = within(abilities).getAllByRole('listitem');
    expect(trap).toHaveTextContent('Captivating Read damage6,100Usually: 4,300');
    expect(trap).toHaveTextContent('the more enemies you trapped in it');
    // Too few earlier matches to tell the usual figure: the tile goes without it.
    expect(stun).toHaveTextContent('1,450');
    expect(stun).not.toHaveTextContent('Usually');
    expect(heal).toHaveTextContent('More healing = more allies supported.');
  });

  it('shows the part taken in the fights, the estimates marked as such', async () => {
    await renderIn('en', <SupportBlock block={testBlock()} communityLoading={false} />);

    const fights = screen.getByRole('list', { name: 'Your part in the fights' });
    const [all, grouped, skirmishes, teamFights] = within(fights).getAllByRole('listitem');
    expect(all).toHaveTextContent('24 / 48');
    expect(all).toHaveTextContent('50% of your team');
    expect(grouped).toHaveTextContent('≈ 17');
    expect(grouped).toHaveTextContent('71% of yours');
    expect(grouped).toHaveTextContent('Usually: 60%');
    expect(skirmishes).toHaveTextContent('≈ 12');
    expect(teamFights).toHaveTextContent('≈ 5');
    expect(screen.getByText(/^≈: an estimate/)).toBeInTheDocument();
  });

  it('shows only the exact count when the fights could not be placed', async () => {
    const { impact } = testBlock();
    const fights = { takedowns: 24, teamKills: 48, grouped: null };
    await renderIn(
      'en',
      <SupportBlock
        block={testBlock({ impact: { ...impact, fights } })}
        communityLoading={false}
      />,
    );

    const list = screen.getByRole('list', { name: 'Your part in the fights' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText(/an estimate/)).toBeNull();
  });

  it('says when the comparison is not there yet', async () => {
    await renderIn(
      'en',
      <SupportBlock block={testBlock({ community: { kind: 'missing' } })} communityLoading />,
    );

    expect(screen.getByText('Loading the comparison…')).toBeInTheDocument();
  });
});
