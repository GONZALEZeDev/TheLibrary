/**
 * The section of the dashboard that shows the items the player buys most in each phase of the match,
 * over their last analysed matches: one column per phase (the early, the mid and the late game), each
 * listing the items whose first purchase fell in it in the most matches, with how often.
 *
 * The figures come from the review (`ReviewItemsByPhase`), which counts them over the same last
 * matches as the rest of the review. Each item shows the game's card on hover, like everywhere in
 * the app. Without a linked account the section is still there, and says that one must be linked
 * first.
 *
 * @packageDocumentation
 */
import type { TFunction } from 'i18next';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PHASES, type Phase } from '../../../core/analysis/phases';
import type { ReviewItemsByPhase, ReviewPhaseItem } from '../../../services/review-view';
import { Panel } from '../../components/Panel';
import { StatusLine } from '../../components/StatusLine';
import { ItemDataProvider } from '../builds/ItemDataProvider';
import { ItemPicture } from '../builds/ItemPicture';
import { formatShare } from '../match-detail/analysis-format';
import { REVIEW_SECTION_TITLE } from '../review/review-layout';
import { useReviewWithCommunity } from '../review/use-review';

/** Props of {@link ItemsPanel}. */
interface ItemsPanelProps {
  /** What the panel holds under its title. */
  readonly children: ReactNode;
}

/**
 * The panel of the section, with its title, around whatever the section has to say.
 *
 * @returns The section.
 */
function ItemsPanel({ children }: ItemsPanelProps) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <Panel aria-labelledby={titleId} padding="normal">
      <h2 id={titleId} className={REVIEW_SECTION_TITLE}>
        {t('dashboard.items.title')}
      </h2>
      <div className="mt-3">{children}</div>
    </Panel>
  );
}

/**
 * One item of a phase: its picture with its card, its name and how often it was bought then.
 *
 * @param item - The item.
 * @param total - The matches its share is taken over.
 * @param t - Translation function.
 * @param language - The language of the interface.
 * @returns The list item.
 */
function renderItem(item: ReviewPhaseItem, total: number, t: TFunction, language: string) {
  return (
    <li key={item.itemId} className="flex items-center gap-2.5">
      <ItemPicture itemId={item.itemId} imageUrl={item.imageUrl} size="small" />
      {/* Item names stay in English, as the game writes them. */}
      <span className="min-w-0 flex-1 truncate text-sm">
        {item.name ?? t('purchases.unknownItem', { id: item.itemId })}
      </span>
      <span
        className="text-sm font-semibold tabular-nums"
        title={t('dashboard.items.matches', { count: item.matches, total })}
      >
        {formatShare(item.share, language)}
      </span>
    </li>
  );
}

/**
 * The three phases side by side, each with its items.
 *
 * @param items - The items of each phase.
 * @param t - Translation function.
 * @param language - The language of the interface.
 * @returns The caption that says what the figures are over, then the columns.
 */
function renderPhases(items: ReviewItemsByPhase, t: TFunction, language: string) {
  return (
    <>
      <p className="text-sm text-fg-muted">
        {t('dashboard.items.caption', { count: items.matches })}
      </p>
      <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-3">
        {PHASES.map((phase: Phase) => {
          const list = items.phases[phase];
          return (
            <div key={phase} className="rounded-lg bg-surface-raised p-3">
              <h3 className="text-sm font-semibold">{t(`builds.phase.${phase}`)}</h3>
              {list.length === 0 ? (
                <p className="mt-2 text-sm text-fg-muted">{t('dashboard.items.none')}</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {list.map((item) => renderItem(item, items.matches, t, language))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

/**
 * The items section of a dashboard whose account is linked.
 *
 * @returns The section: a line while the review is read or when it cannot be, the sentence of an
 *   empty review or of a catalogue that cannot be read, or the items of each phase.
 */
export function DashboardItems() {
  const { t, i18n } = useTranslation();
  const { review } = useReviewWithCommunity();
  const view = review.data;

  let body: ReactNode;
  if (view === undefined) {
    body = review.isError ? (
      <StatusLine kind="error" error={review.error} />
    ) : (
      <StatusLine kind="loading" text={t('dashboard.items.loading')} />
    );
  } else if (view.kind === 'no_account') {
    body = <p className="text-sm text-fg-muted">{t('dashboard.items.unlinked')}</p>;
  } else if (view.kind === 'empty') {
    body = <p className="text-sm text-fg-muted">{t('dashboard.items.empty')}</p>;
  } else if (view.review.items.kind === 'catalogue_unavailable') {
    body = <p className="text-sm text-fg-muted">{t('review.catalogueUnavailable')}</p>;
  } else if (view.review.items.value.matches === 0) {
    body = <p className="text-sm text-fg-muted">{t('dashboard.items.noPurchase')}</p>;
  } else {
    body = (
      // The items show the game's card on hover.
      <ItemDataProvider>{renderPhases(view.review.items.value, t, i18n.language)}</ItemDataProvider>
    );
  }
  return <ItemsPanel>{body}</ItemsPanel>;
}

/**
 * The items section of a dashboard without a linked account: it says that one must be linked first.
 *
 * @returns The section.
 */
export function DashboardItemsUnlinked() {
  const { t } = useTranslation();
  return (
    <ItemsPanel>
      <p className="text-sm text-fg-muted">{t('dashboard.items.unlinked')}</p>
    </ItemsPanel>
  );
}
