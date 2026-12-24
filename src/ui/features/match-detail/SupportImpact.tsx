/**
 * The head of the support block: what the player brought to their team over the whole match, in three
 * rows of tiles:
 * - what they gave to their allies: the healing and the protection (barrier), kept well apart, each
 *   placed in the percentiles of the tier above, and the healing they prevented on enemies;
 * - what their key abilities did: the damage of Captivating Read, the damage and the healing of
 *   Rallying Charge, each with what it tells (the more damage, the more enemies trapped…) and what
 *   the player usually does;
 * - the part they took in the fights: the kills of the team they were in on, and how many of their
 *   kills and assists were made next to an ally, in skirmishes and in team fights. Those last counts
 *   are estimates, marked with `≈`, and a line says why.
 *
 * @packageDocumentation
 */
import type { TFunction } from 'i18next';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImpactFigure, FightsView } from '../../../services/support-impact-view';
import type { SupportBlockView } from '../../../services/support-view';
import { formatNumber, formatPercent } from '../../format/number';
import { formatMetricValue, percentileText } from './analysis-format';

/** Props of {@link SupportImpact}. */
export interface SupportImpactProps {
  /** The support block of the match. */
  readonly block: SupportBlockView;
}

/** The colour of the edge and the figure of a tile. Each class is a complete literal for Tailwind. */
const TONES = {
  healing: { edge: 'border-l-stat-vitality', figure: 'text-stat-vitality' },
  barrier: { edge: 'border-l-accent-bright', figure: 'text-accent-bright' },
  spirit: { edge: 'border-l-stat-spirit', figure: 'text-stat-spirit' },
  neutral: { edge: 'border-l-border', figure: 'text-fg' },
} as const;

/** The tone of each whole-match figure. */
const GIVEN_TONES = {
  teammate_healing: 'healing',
  teammate_barriering: 'barrier',
} as const satisfies Record<SupportBlockView['wholeMatch'][number]['key'], keyof typeof TONES>;

/**
 * One figure as a tile: its label small above, the figure large under it, then what explains it.
 *
 * @param props - The props.
 * @param props.label - What the figure is.
 * @param props.value - The figure, written.
 * @param props.tone - Its colour.
 * @param props.children - The lines under the figure.
 * @returns The tile, an item of a list.
 */
function Tile({
  label,
  value,
  tone = 'neutral',
  children,
}: {
  readonly label: string;
  readonly value: string;
  readonly tone?: keyof typeof TONES;
  readonly children?: ReactNode;
}) {
  const { edge, figure } = TONES[tone];
  return (
    <li className={`rounded-lg border-l-4 bg-bg/40 px-3 py-2 ${edge}`}>
      <span className="block text-sm text-fg">{label}</span>
      <span className={`block text-2xl font-bold tabular-nums ${figure}`}>{value}</span>
      {children}
    </li>
  );
}

/**
 * A line under the figure of a tile.
 *
 * @param props - The props.
 * @param props.children - The text.
 * @returns The line.
 */
function TileLine({ children }: { readonly children: ReactNode }) {
  return <span className="block text-sm leading-snug text-fg-muted tabular-nums">{children}</span>;
}

/**
 * A row of tiles under its title.
 *
 * @param props - The props.
 * @param props.title - The title.
 * @param props.columns - The columns of the row on a wide page.
 * @param props.children - The tiles.
 * @returns The row.
 */
function TileRow({
  title,
  columns,
  children,
}: {
  readonly title: string;
  readonly columns: 3 | 4;
  readonly children: ReactNode;
}) {
  const titleId = useId();
  return (
    <div>
      <h4 id={titleId} className="mb-2 text-sm font-semibold text-fg-muted">
        {title}
      </h4>
      <ul
        aria-labelledby={titleId}
        className={`grid gap-3 ${columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4'}`}
      >
        {children}
      </ul>
    </div>
  );
}

/**
 * The tile of an ability: its total, what it tells, and the usual total.
 *
 * @param key - The figure, which names its texts.
 * @param figure - The figure.
 * @param tone - Its colour.
 * @param t - Translation function.
 * @param language - The language of the interface.
 * @returns The tile.
 */
function renderAbility(
  key: 'captivatingReadDamage' | 'chargeDamage' | 'chargeHealing',
  figure: ImpactFigure,
  tone: keyof typeof TONES,
  t: TFunction,
  language: string,
) {
  return (
    <Tile
      key={key}
      label={t(`analysis.support.impact.${key}.label`)}
      value={formatMetricValue(figure.value, 'amount', language)}
      tone={tone}
    >
      {figure.usual !== null && (
        <TileLine>
          {t('analysis.support.impact.usual', {
            value: formatMetricValue(figure.usual, 'amount', language),
          })}
        </TileLine>
      )}
      <TileLine>{t(`analysis.support.impact.${key}.meaning`)}</TileLine>
    </Tile>
  );
}

/**
 * The part the player took in the fights.
 *
 * @param props - The props.
 * @param props.fights - The part taken.
 * @returns The row of tiles, with the line that says what is estimated.
 */
function Fights({ fights }: { readonly fights: FightsView }) {
  const { t, i18n } = useTranslation();
  const { language } = i18n;
  const { takedowns, teamKills, grouped } = fights;
  // An estimated count is marked as such.
  const estimate = (count: number) => `≈ ${formatNumber(count, language)}`;
  return (
    <div>
      <TileRow title={t('analysis.support.impact.fightsTitle')} columns={grouped === null ? 3 : 4}>
        <Tile
          label={t('analysis.support.impact.participation.label')}
          value={t('analysis.support.impact.outOf', {
            takedowns: formatNumber(takedowns, language),
            total: formatNumber(teamKills, language),
          })}
        >
          <TileLine>
            {t('analysis.support.impact.participation.meaning', {
              share: formatPercent(teamKills === 0 ? 0 : takedowns / teamKills, language),
            })}
          </TileLine>
        </Tile>
        {grouped !== null && (
          <>
            <Tile
              label={t('analysis.support.impact.grouped.label')}
              value={estimate(grouped.skirmishes + grouped.teamFights)}
            >
              {grouped.share !== null && (
                <TileLine>
                  {t('analysis.support.impact.grouped.share', {
                    share: formatPercent(grouped.share, language),
                  })}
                </TileLine>
              )}
              {grouped.usualShare !== null && (
                <TileLine>
                  {t('analysis.support.impact.usual', {
                    value: formatPercent(grouped.usualShare, language),
                  })}
                </TileLine>
              )}
            </Tile>
            <Tile
              label={t('analysis.support.impact.skirmishes.label')}
              value={estimate(grouped.skirmishes)}
            >
              <TileLine>{t('analysis.support.impact.skirmishes.meaning')}</TileLine>
            </Tile>
            <Tile
              label={t('analysis.support.impact.teamFights.label')}
              value={estimate(grouped.teamFights)}
            >
              <TileLine>{t('analysis.support.impact.teamFights.meaning')}</TileLine>
            </Tile>
          </>
        )}
      </TileRow>
      {grouped !== null && (
        <p className="mt-2 text-xs text-fg-muted">{t('analysis.support.impact.estimate')}</p>
      )}
    </div>
  );
}

/**
 * The head of the support block.
 *
 * @returns The rows of tiles.
 */
export function SupportImpact({ block }: SupportImpactProps) {
  const { t, i18n } = useTranslation();
  const { language } = i18n;
  const { wholeMatch, healPrevented, impact } = block;
  return (
    <div className="space-y-5 p-3">
      <TileRow title={t('analysis.support.impact.givenTitle')} columns={3}>
        {wholeMatch.map((figure) => (
          <Tile
            key={figure.key}
            label={t(`analysis.support.wholeMatch.${figure.key}`)}
            value={formatMetricValue(figure.value, 'amount', language)}
            tone={GIVEN_TONES[figure.key]}
          >
            {figure.community.kind === 'percentile' && (
              <TileLine>
                {t('analysis.support.percentile', {
                  percentile: percentileText(figure.community.percentile),
                })}
              </TileLine>
            )}
          </Tile>
        ))}
        <Tile
          label={t('analysis.support.healPreventedLabel')}
          value={formatMetricValue(healPrevented, 'amount', language)}
        />
      </TileRow>
      <TileRow title={t('analysis.support.impact.abilitiesTitle')} columns={3}>
        {renderAbility(
          'captivatingReadDamage',
          impact.captivatingReadDamage,
          'spirit',
          t,
          language,
        )}
        {renderAbility('chargeDamage', impact.chargeDamage, 'spirit', t, language)}
        {renderAbility('chargeHealing', impact.chargeHealing, 'healing', t, language)}
      </TileRow>
      {impact.fights !== null && <Fights fights={impact.fights} />}
    </div>
  );
}
