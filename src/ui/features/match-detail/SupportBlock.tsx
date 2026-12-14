/**
 * The support block of the analysis tab: the figures a support like Paige must master, phase by
 * phase, compared with the Paige players of the tier above the player's.
 *
 * It is a table like the phase table below it: one row per figure (the damage to heroes and, in the
 * laning phase, how much of it went to the lane opponents; the healing + barrier given; then the
 * same split into what went to allies and to the player), one column per phase the match reached.
 * The damage and the healing + barrier given say how they stand on the curve of the tier above and
 * what that tier did over the same stretch; the split rows are the player's own figures, since the
 * community gives no curve of them. Under the table, the healing and the barrier given to allies
 * over the whole match are placed in the percentiles of the tier above, with the healing the player
 * prevented on enemies.
 *
 * A caption under the title says which players the block compares with: the tier above, the
 * highest tier itself, or every rank, and when the comparison is on its way or not available.
 *
 * @packageDocumentation
 */
import type { TFunction } from 'i18next';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { RANK_TIER_NAMES } from '../../../core/domain/rank';
import type {
  SupportCellView,
  SupportBlockView,
  SupportRowView,
} from '../../../services/support-view';
import { PANEL_CLASSES } from '../../components/Panel';
import { formatGameTime, formatMetricValue, NO_VALUE, percentileText } from './analysis-format';
import {
  GRID_CELL,
  GRID_COLUMN_HEADER,
  GRID_CORNER_CELL,
  GRID_ROW_START_CELL,
} from './table-styles';

/** Props of {@link SupportBlock}. */
export interface SupportBlockProps {
  /** The support block of the match. */
  readonly block: SupportBlockView;
  /** Whether the community data is being downloaded now: a missing comparison is then on its way. */
  readonly communityLoading: boolean;
}

/** The split rows, shown a step in from the figures they split. */
const INDENTED_ROWS: ReadonlySet<SupportRowView['stat']> = new Set([
  'lane_opponent_damage',
  'ally_healing',
  'ally_barrier',
  'self_healing',
  'self_barrier',
]);

/**
 * Say which players the block compares with.
 *
 * @param block - The block.
 * @param communityLoading - Whether the data is being downloaded now.
 * @param t - Translation function.
 * @returns The sentence.
 */
function referenceSentence(
  block: SupportBlockView,
  communityLoading: boolean,
  t: TFunction,
): string {
  const { community, comparedWith } = block;
  if (community.kind === 'missing') {
    return communityLoading
      ? t('analysis.support.reference.loading')
      : t('analysis.support.reference.unavailable');
  }
  if (community.kind === 'unavailable') {
    return t('analysis.support.reference.unavailable');
  }
  if (community.fallback) {
    return t('analysis.support.reference.fallback');
  }
  const { rank } = community.used;
  if (rank.kind === 'all') {
    return t('analysis.support.reference.all');
  }
  // The names of the ranks stay in English, like the game's, in both languages.
  const tier = RANK_TIER_NAMES[rank.tier] ?? String(rank.tier);
  return comparedWith === 'own_tier'
    ? t('analysis.support.reference.ownTier', { tier })
    : t('analysis.support.reference.tier', { tier });
}

/**
 * One cell of the table: the player's total in the phase and, for a compared figure, how it stands
 * and what the tier above did.
 *
 * @param cell - The cell.
 * @param t - Translation function.
 * @param language - The language of the interface, which writes the numbers.
 * @returns The table cell.
 */
function renderCell(cell: SupportCellView, t: TFunction, language: string) {
  const { community, comparison } = cell;
  return (
    <td key={cell.phase} className={GRID_CELL}>
      <div className="text-lg font-semibold">
        {formatMetricValue(cell.value, 'amount', language)}
      </div>
      {community?.kind === 'curve' && (
        <div className="mt-0.5 space-y-0.5 text-sm leading-snug text-fg-muted">
          <p>{t(`analysis.support.curve.${community.label}`)}</p>
          {comparison !== null && (
            <p>
              {t('analysis.support.versus', {
                value: formatMetricValue(comparison.community, 'amount', language),
              })}
            </p>
          )}
        </div>
      )}
    </td>
  );
}

/**
 * Show the support block of a match.
 *
 * @returns The block, or nothing for a match that reached no phase.
 */
export function SupportBlock({ block, communityLoading }: SupportBlockProps) {
  const { t, i18n } = useTranslation();
  const { language } = i18n;
  // The table is named by its title only: the sentence of the caption under it is a description.
  const titleId = useId();

  if (block.spans.length === 0) {
    return null;
  }
  return (
    <div className={PANEL_CLASSES.base}>
      <table
        className="w-full table-fixed border-separate border-spacing-0 text-left text-base tabular-nums"
        aria-labelledby={titleId}
      >
        <caption className="px-3 py-2 text-left">
          <span id={titleId} className="block font-title text-xl font-bold">
            {t('analysis.support.title')}
          </span>
          <span className="block text-sm font-normal text-fg-muted">
            {referenceSentence(block, communityLoading, t)}
          </span>
        </caption>
        <colgroup>
          <col className="w-56" />
          {block.spans.map((span) => (
            <col key={span.phase} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <td className={GRID_CORNER_CELL} />
            {block.spans.map((span) => (
              <th key={span.phase} scope="col" className={GRID_COLUMN_HEADER}>
                <span className="block text-base font-medium text-fg">
                  {t(`analysis.phase.${span.phase}`)}
                </span>
                <span className="block text-sm font-normal text-fg-muted tabular-nums">
                  {t('analysis.phaseRange', {
                    from: formatGameTime(span.startS),
                    to: formatGameTime(span.endS),
                  })}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>td:last-child]:rounded-br-xl">
          {block.rows.map((row) => (
            <tr key={row.stat}>
              <th
                scope="row"
                className={
                  INDENTED_ROWS.has(row.stat)
                    ? `${GRID_ROW_START_CELL} pl-6 font-normal text-fg-muted`
                    : GRID_ROW_START_CELL
                }
              >
                {t(`analysis.support.stat.${row.stat}`)}
              </th>
              {row.cells.map((cell) => renderCell(cell, t, language))}
            </tr>
          ))}
        </tbody>
      </table>
      {/* The figures of the whole match, as tiles: the label small and quiet above, the figure
          large under it, then how it stands, so a label never reads as a figure. */}
      <ul className="grid gap-3 border-t border-border p-3 sm:grid-cols-3">
        {block.wholeMatch.map((figure) => (
          <li key={figure.key} className="rounded-lg bg-bg/40 px-3 py-2">
            <span className="block text-sm text-fg-muted">
              {t(`analysis.support.wholeMatch.${figure.key}`)}
            </span>
            <span className="block text-2xl font-bold tabular-nums">
              {formatMetricValue(figure.value, 'amount', language)}
            </span>
            {figure.community.kind === 'percentile' && (
              <span className="block text-sm text-fg-muted">
                {t('analysis.support.percentile', {
                  percentile: percentileText(figure.community.percentile),
                })}
              </span>
            )}
          </li>
        ))}
        <li className="rounded-lg bg-bg/40 px-3 py-2">
          <span className="block text-sm text-fg-muted">
            {t('analysis.support.healPreventedLabel')}
          </span>
          <span className="block text-2xl font-bold tabular-nums">
            {block.healPrevented === null
              ? NO_VALUE
              : formatMetricValue(block.healPrevented, 'amount', language)}
          </span>
        </li>
      </ul>
    </div>
  );
}
