/**
 * The Purchases tab of a match: the items bought, reviewed as leads to consider, never as rules.
 *
 * From top to bottom:
 * - what the purchases are compared with (the Paige players of the tier above who built the same
 *   way, or all of them), and the reminder that these are leads and Deadlock a MOBA;
 * - one card per enemy who weighed on the match: how (carry not handled, unkillable tank, enemy
 *   support), his figures, when he became dangerous, what he did to the player, then each counter
 *   Paige players buy against his hero, with what the player did (a nice call, a lead, or the ally
 *   who had it);
 * - the key items of the build's style (leads and nice calls), then the personal choices, shown
 *   without judgement;
 * - the purchases minute by minute, with the moments the threats became dangerous.
 *
 * {@link PurchasesView} draws a review; {@link PurchasesTab} reads it for a match. Item names stay in
 * English in every language, like the game's. The sentences are written by `purchases-format.ts`,
 * the cards by `PurchaseAdvice.tsx`, and `PurchaseHighlights.tsx` is the short line the analysis tab
 * shows of the review, linking here.
 *
 * @packageDocumentation
 */
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { MatchId } from '../../../core/domain/match';
import type { PurchaseReview } from '../../../services/purchase-review.service';
import { StatusLine } from '../../components/StatusLine';
import { ItemDataProvider } from '../builds/ItemDataProvider';
import { ItemPicture, KeyItemEntry, ThreatCard } from './PurchaseAdvice';
import { PurchaseTimeline } from './PurchaseTimeline';
import { heroNameOf, itemNameOf, referenceSentence } from './purchases-format';
import { usePurchasesTab } from './use-purchases-tab';

/** Props of {@link PurchasesView}. */
export interface PurchasesViewProps {
  /** The review of the match. */
  readonly review: PurchaseReview;
}

/** The classes of a section title of the tab: in the titles' face, apart from the figures. */
const SECTION_TITLE = 'font-title text-lg font-bold';

/**
 * Draw the purchase review of a match.
 *
 * @returns The tab's content.
 */
export function PurchasesView({ review }: PurchasesViewProps) {
  const { t, i18n } = useTranslation();
  const { language } = i18n;
  const threatsId = useId();
  const keyItemsId = useId();
  const personalId = useId();
  const timelineId = useId();
  return (
    <div className="space-y-8">
      <div className="max-w-4xl space-y-1">
        <p>{referenceSentence(review, t, language)}</p>
        <p className="text-sm text-fg-muted">{t('purchases.notice')}</p>
      </div>

      <section aria-labelledby={threatsId} className="space-y-3">
        <h2 id={threatsId} className={SECTION_TITLE}>
          {t('purchases.threats.title')}
        </h2>
        {review.threats.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('purchases.threats.none')}</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {review.threats.map((entry) => (
              <ThreatCard key={entry.threat.slot} review={review} entry={entry} />
            ))}
          </div>
        )}
      </section>

      {/* The key items take the width, two by two; the personal choices sit beside them on a
            wide window, under them otherwise. */}
      <div className="grid gap-8 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {review.reference !== null && (
          <section aria-labelledby={keyItemsId} className="space-y-3">
            <h2 id={keyItemsId} className={SECTION_TITLE}>
              {t('purchases.keyItems.title')}
            </h2>
            {review.keyItems.length === 0 ? (
              <p className="text-sm text-fg-muted">{t('purchases.keyItems.none')}</p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {review.keyItems.map((advice) => (
                  <KeyItemEntry key={advice.itemId} review={review} advice={advice} />
                ))}
              </ul>
            )}
          </section>
        )}

        {review.personalChoices.length > 0 && (
          <section aria-labelledby={personalId} className="space-y-3">
            <h2 id={personalId} className={SECTION_TITLE}>
              {t('purchases.personal.title')}
            </h2>
            <p className="text-sm text-fg-muted">{t('purchases.personal.note')}</p>
            <ul className="flex flex-wrap gap-3">
              {review.personalChoices.map((itemId) => (
                <li key={itemId} className="flex w-24 flex-col items-center gap-1.5 text-center">
                  <ItemPicture review={review} itemId={itemId} size="square" nameBeside />
                  <span className="text-sm leading-tight font-semibold">
                    {itemNameOf(review, itemId, t)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section className="space-y-3">
        <h2 id={timelineId} className={SECTION_TITLE}>
          {t('purchases.timeline.title')}
        </h2>
        <PurchaseTimeline
          review={review}
          labelledBy={timelineId}
          renderItem={(itemId) => (
            <ItemPicture review={review} itemId={itemId} size="square" nameBeside={false} />
          )}
          heroName={(heroId) => heroNameOf(review, heroId, t)}
        />
      </section>
    </div>
  );
}

/** Props of {@link PurchasesTab}. */
export interface PurchasesTabProps {
  /** The match. */
  readonly matchId: MatchId;
}

/**
 * The Purchases tab of a match: reads its review and draws it.
 *
 * @returns The tab's content, or nothing while it is read.
 */
export function PurchasesTab({ matchId }: PurchasesTabProps) {
  const { t } = useTranslation();
  const purchases = usePurchasesTab(matchId);
  const view = purchases.data;
  if (view === undefined) {
    // While the view is read nothing is shown; a failed read shows its error.
    return purchases.isError ? <StatusLine kind="error" error={purchases.error} /> : null;
  }
  switch (view.kind) {
    case 'not_archived':
      return null;
    case 'unreadable':
      return <p className="text-sm text-fg-muted">{t('purchases.unreadable')}</p>;
    case 'ready':
      // The items show the game's card on hover, like in the Builds tab.
      return (
        <ItemDataProvider>
          <PurchasesView review={view.review} />
        </ItemDataProvider>
      );
  }
}
