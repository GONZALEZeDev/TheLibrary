/**
 * The short line the analysis tab shows of the purchase review of a match: its first leads and nice
 * call, with a link to the Purchases tab.
 *
 * @packageDocumentation
 */
import { Link } from '@tanstack/react-router';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { MatchId } from '../../../core/domain/match';
import { InsightArrow } from './InsightArrow';
import { SUMMARY_LINE_CLASSES, SUMMARY_TITLE_CLASSES } from './InsightSummary';
import { highlightsOf, leadItemName } from './purchases-format';
import { usePurchasesTab } from './use-purchases-tab';

/** Props of {@link PurchaseHighlights}. */
export interface PurchaseHighlightsProps {
  /** The match. */
  readonly matchId: MatchId;
}

/**
 * The short line the analysis tab shows of the purchase review: the first two leads and the first
 * nice call, and a link to the Purchases tab. Nothing when the review has neither (the comparison
 * is not there, or there is nothing to say).
 *
 * @returns The line, or nothing.
 */
export function PurchaseHighlights({ matchId }: PurchaseHighlightsProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const view = usePurchasesTab(matchId).data;
  if (view?.kind !== 'ready') {
    return null;
  }
  const { review } = view;
  const shown = highlightsOf(review);
  if (shown.length === 0) {
    return null;
  }
  return (
    <div role="group" aria-labelledby={labelId} className={SUMMARY_LINE_CLASSES}>
      <p id={labelId} className={SUMMARY_TITLE_CLASSES}>
        {t('purchases.highlights.title')}
      </p>
      <ul className="flex flex-wrap items-center gap-2">
        {shown.map(({ lead, side }) => (
          <li
            key={`${side}-${String(lead.advice.itemId)}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-sm"
          >
            <InsightArrow side={side} />
            {t(
              side === 'strength' ? 'purchases.highlights.niceCall' : 'purchases.highlights.lead',
              {
                item: leadItemName(lead, review, t),
              },
            )}
          </li>
        ))}
        <li className="inline-flex">
          <Link
            to="."
            search={{ tab: 'purchases' }}
            className="px-1 text-sm font-semibold text-accent-bright underline underline-offset-2 hover:text-fg"
          >
            {t('purchases.highlights.open')}
          </Link>
        </li>
      </ul>
    </div>
  );
}
