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
 * English in every language, like the game's. {@link PurchaseHighlights} is the short line the
 * analysis tab shows of the review, linking here.
 *
 * @packageDocumentation
 */
import { Link } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { CounterAdvice } from '../../../core/analysis/purchases/counter-items';
import type { KeyItemAdvice } from '../../../core/analysis/purchases/build-style';
import type { PurchaseLead } from '../../../core/analysis/purchases/purchase-leads';
import { PROFILE_ITEM_MIN_RATE } from '../../../core/analysis/purchases/purchase-rules';
import { RANK_TIER_NAMES } from '../../../core/domain/rank';
import type { MatchId } from '../../../core/domain/match';
import type { PurchaseReview, ThreatView } from '../../../services/purchase-review.service';
import { StatusLine } from '../../components/StatusLine';
import { ItemCard } from '../builds/ItemCard';
import { useItemData } from '../builds/item-data-context';
import { ItemDataProvider } from '../builds/ItemDataProvider';
import { PANEL_CLASSES } from '../../components/Panel';
import { formatGameTime, formatMetricValue, INSIGHT_STYLE } from './analysis-format';
import { SUMMARY_LINE_CLASSES, SUMMARY_TITLE_CLASSES } from './InsightSummary';
import { PurchaseTimeline } from './PurchaseTimeline';
import { usePurchasesTab } from './use-purchases-tab';
import { InsightArrow } from './InsightArrow';

/** Props of {@link PurchasesView}. */
export interface PurchasesViewProps {
  /** The review of the match. */
  readonly review: PurchaseReview;
}

/**
 * The name of an item: the catalogue's English name, or a placeholder with its id.
 *
 * @param review - The review, which holds how to show its items.
 * @param itemId - The item.
 * @param t - Translation function.
 * @returns The name.
 */
function itemNameOf(review: PurchaseReview, itemId: number, t: TFunction): string {
  return review.items.get(itemId)?.name ?? t('purchases.unknownItem', { id: itemId });
}

/**
 * The name of a hero: the catalogue's, or a placeholder with his id.
 *
 * @param review - The review, which holds how to show its heroes.
 * @param heroId - The hero.
 * @param t - Translation function.
 * @returns The name.
 */
function heroNameOf(review: PurchaseReview, heroId: number, t: TFunction): string {
  return review.heroes.get(heroId)?.name ?? t('purchases.unknownHero', { id: heroId });
}

/**
 * A share from 0 to 1 written as a percentage, in the language's way.
 *
 * @param share - The share.
 * @param language - The language of the interface.
 * @returns The percentage.
 */
function percent(share: number, language: string): string {
  return formatMetricValue(share, 'percent', language);
}

/**
 * The picture of an item, with the game's card of the item on hover when the item data is there
 * (see `ItemDataProvider`); a plain picture otherwise.
 *
 * @param props - The review, the item and the size.
 * @param props.review - The review, which holds the picture of its items.
 * @param props.itemId - The item.
 * @param props.size - `icon` (40 px) beside a sentence, `square` (56 px) for an item to see.
 * @param props.nameBeside - Whether the name is written beside it (the square then holds none).
 * @returns The picture.
 */
function ItemPicture({
  review,
  itemId,
  size,
  nameBeside,
}: {
  readonly review: PurchaseReview;
  readonly itemId: number;
  readonly size: 'icon' | 'square';
  readonly nameBeside: boolean;
}) {
  const { t } = useTranslation();
  const item = useItemData().itemsById.get(itemId);
  if (item !== undefined) {
    return <ItemCard item={item} size={size} nameBeside={nameBeside} />;
  }
  const imageUrl = review.items.get(itemId)?.imageUrl ?? null;
  const box = size === 'icon' ? 'size-10' : 'size-14';
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded border border-border bg-surface-raised ${box}`}
    >
      {imageUrl !== null && (
        <img src={imageUrl} alt="" className={size === 'icon' ? 'size-8' : 'size-12'} />
      )}
      {!nameBeside && <span className="sr-only">{itemNameOf(review, itemId, t)}</span>}
    </span>
  );
}

/**
 * The picture and the name of an item.
 *
 * @param props - The review and the item.
 * @param props.review - The review, which holds how to show its items.
 * @param props.itemId - The item.
 * @returns The item: its picture, with its card on hover, and its English name.
 */
function ItemLabel({
  review,
  itemId,
}: {
  readonly review: PurchaseReview;
  readonly itemId: number;
}) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-2 font-semibold">
      <ItemPicture review={review} itemId={itemId} size="icon" nameBeside />
      {itemNameOf(review, itemId, t)}
    </span>
  );
}

/**
 * The sentence of a counter's verdict.
 *
 * @param counter - The counter.
 * @param review - The review, for the ally's hero.
 * @param t - Translation function.
 * @param language - The language of the interface.
 * @returns The sentence.
 */
function counterSentence(
  counter: CounterAdvice,
  review: PurchaseReview,
  t: TFunction,
  language: string,
): string {
  const shared = {
    rate: percent(counter.rateAgainst, language),
    usual: formatGameTime(counter.usualBuyS),
  };
  const { verdict } = counter;
  // An item of the threat's profile says how many players of the style buy it; one advised for
  // being bought against this hero (by few players of the style) says how many do against him.
  const byStyle = counter.reason !== 'hero' && (counter.styleRate ?? 0) >= PROFILE_ITEM_MIN_RATE;
  const prefix = counter.reason === 'hero' ? 'purchases.counter' : 'purchases.counter.profile';
  const who = byStyle
    ? t('purchases.counter.whoStyle', { rate: percent(counter.styleRate ?? 0, language) })
    : t('purchases.counter.whoHero', { rate: shared.rate });
  switch (verdict.kind) {
    case 'on_time':
      return t(`${prefix}.on_time`, {
        ...shared,
        who,
        bought: formatGameTime(verdict.boughtAtS),
      });
    case 'late':
      return t(`${prefix}.late`, {
        ...shared,
        who,
        bought: formatGameTime(verdict.boughtAtS),
        limit: formatGameTime(verdict.limitS),
      });
    case 'missing':
      return t(`${prefix}.missing`, { ...shared, who, lift: Math.round(counter.lift * 100) });
    case 'after_end':
      // Not shown as a line (the card says it once for all of them); kept for a complete switch.
      return t('purchases.threat.countersAfterEnd');
    case 'ally': {
      const ally = {
        ally: heroNameOf(review, verdict.allyHeroId, t),
        from: formatGameTime(verdict.fromS),
      };
      // Bought late with an ally already covering it, or never bought: the sentence says which.
      return verdict.boughtAtS === null
        ? t('purchases.counter.ally', ally)
        : t('purchases.counter.allyLate', { ...ally, bought: formatGameTime(verdict.boughtAtS) });
    }
  }
}

/**
 * The sentence of a key item.
 *
 * @param advice - What the review says of it.
 * @param t - Translation function.
 * @param language - The language of the interface.
 * @returns The sentence.
 */
function keyItemSentence(advice: KeyItemAdvice, t: TFunction, language: string): string {
  const shared = { rate: percent(advice.rate, language), usual: formatGameTime(advice.usualBuyS) };
  return advice.kind === 'missing'
    ? t('purchases.keyItems.missing', shared)
    : t(`purchases.keyItems.${advice.kind}`, {
        ...shared,
        bought: formatGameTime(advice.boughtAtS),
      });
}

/**
 * The mark of a sentence: a nice call or a lead get the arrows of the analysis's strengths and
 * weaknesses, an ally's item gets none.
 *
 * @param kind - The verdict.
 * @returns The arrow and its colour, or `null`.
 */
function markOf(kind: CounterAdvice['verdict']['kind'] | KeyItemAdvice['kind']) {
  if (kind === 'on_time' || kind === 'early') {
    return INSIGHT_STYLE.strength;
  }
  return kind === 'ally' || kind === 'after_end' ? null : INSIGHT_STYLE.weakness;
}

/**
 * One line of advice: the item, then the sentence.
 *
 * @param props - The review, the item, the verdict and the sentence.
 * @param props.review - The review.
 * @param props.itemId - The item.
 * @param props.kind - The verdict, for the mark.
 * @param props.sentence - The sentence.
 * @param props.why - Why the item is advised, for an item of the threat's profile.
 * @returns The list item.
 */
function AdviceLine({
  review,
  itemId,
  kind,
  sentence,
  why = null,
}: {
  readonly review: PurchaseReview;
  readonly itemId: number;
  readonly kind: CounterAdvice['verdict']['kind'] | KeyItemAdvice['kind'];
  readonly sentence: string;
  readonly why?: string | null;
}) {
  const mark = markOf(kind);
  return (
    <li className="flex gap-2 text-sm">
      {mark === null ? (
        // A verdict that is neither: a neutral dot, as wide as an arrow.
        <span aria-hidden="true" className="w-[1.3em] shrink-0 text-center">
          ·
        </span>
      ) : (
        <InsightArrow side={mark.side} className="mt-0.5" />
      )}
      <span className="space-y-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <ItemLabel review={review} itemId={itemId} />
          {why !== null && (
            <span className="rounded-full border border-border px-2 py-0.5 text-xs text-fg-muted">
              {why}
            </span>
          )}
        </span>
        <span className="block text-fg-muted">{sentence}</span>
      </span>
    </li>
  );
}

/**
 * The card of a threat.
 *
 * @param props - The review and the threat.
 * @param props.review - The review.
 * @param props.entry - The threat with its counters.
 * @returns The card, an article named by the hero.
 */
function ThreatCard({
  review,
  entry,
}: {
  readonly review: PurchaseReview;
  readonly entry: ThreatView;
}) {
  const { t, i18n } = useTranslation();
  const { language } = i18n;
  const titleId = useId();
  const { threat, healPrevented } = entry;
  // A counter due after the end of the match gets no line: the card says once that there were some.
  const counters = entry.counters.filter((counter) => counter.verdict.kind !== 'after_end');
  const noCounterKey =
    counters.length < entry.counters.length
      ? 'purchases.threat.countersAfterEnd'
      : 'purchases.threat.noCounter';
  const hero = review.heroes.get(threat.heroId);
  const amount = (value: number) => formatMetricValue(value, 'amount', language);
  return (
    <article aria-labelledby={titleId} className={`${PANEL_CLASSES.base} space-y-2 p-3`}>
      <header className="flex flex-wrap items-center gap-2">
        {hero?.imageUrl != null && (
          <img src={hero.imageUrl} alt="" width={28} height={28} className="size-7 rounded-full" />
        )}
        <h3 id={titleId} className="text-base font-semibold">
          {heroNameOf(review, threat.heroId, t)}
        </h3>
        {threat.profiles.map((profile) => (
          <span key={profile} className="rounded-full border border-border px-2 py-0.5 text-xs">
            {t(`purchases.profile.${profile}`)}
          </span>
        ))}
      </header>
      <ul className="space-y-0.5 text-sm text-fg-muted tabular-nums">
        <li>
          {t('purchases.threat.stats', {
            damage: threat.playerDamage === null ? '—' : amount(threat.playerDamage),
            kills: threat.kills,
            deaths: threat.deaths,
            assists: threat.assists,
          })}
        </li>
        {/* The ratio to his hero's usual level (carry, tank) and the sustain (support): both when
            he is both. */}
        {threat.heroRatio !== null && (
          <li>
            {t('purchases.threat.ratio', {
              ratio: formatMetricValue(threat.heroRatio, 'ratio', language),
            })}
          </li>
        )}
        {threat.profiles.includes('support') && threat.sustainGiven !== null && (
          <li>{t('purchases.threat.sustain', { value: amount(threat.sustainGiven) })}</li>
        )}
        {threat.profiles.includes('tank') && threat.damageMitigated !== null && (
          <li>{t('purchases.threat.mitigated', { value: amount(threat.damageMitigated) })}</li>
        )}
        {threat.dangerousAtS !== null && (
          <li>{t('purchases.threat.dangerous', { time: formatGameTime(threat.dangerousAtS) })}</li>
        )}
        {threat.shareOfDamageTaken !== null && (
          <li>
            {threat.killsOnTracked === null || threat.killsOnTracked === 0
              ? t('purchases.threat.shareOnly', {
                  share: percent(threat.shareOfDamageTaken, language),
                })
              : t('purchases.threat.onYou', {
                  share: percent(threat.shareOfDamageTaken, language),
                  count: threat.killsOnTracked,
                })}
          </li>
        )}
        {healPrevented !== null && healPrevented > 0 && (
          <li>{t('purchases.threat.healPrevented', { value: amount(healPrevented) })}</li>
        )}
      </ul>
      {counters.length === 0 ? (
        review.reference !== null && <p className="text-sm text-fg-muted">{t(noCounterKey)}</p>
      ) : (
        <ul className="space-y-2">
          {counters.map((counter) => (
            <AdviceLine
              key={counter.itemId}
              review={review}
              itemId={counter.itemId}
              kind={counter.verdict.kind}
              sentence={counterSentence(counter, review, t, language)}
              why={counter.reason === 'hero' ? null : t(`purchases.need.${counter.reason}`)}
            />
          ))}
        </ul>
      )}
    </article>
  );
}

/**
 * What the purchases are compared with.
 *
 * @param review - The review.
 * @param t - Translation function.
 * @param language - The language of the interface.
 * @returns The sentence.
 */
function referenceSentence(review: PurchaseReview, t: TFunction, language: string): string {
  const { reference } = review;
  if (reference === null) {
    return t(review.pending ? 'purchases.reference.pending' : 'purchases.reference.unavailable');
  }
  // The names of the ranks stay in English, like the game's.
  const tier =
    reference.tier === null ? '' : (RANK_TIER_NAMES[reference.tier] ?? String(reference.tier));
  // Every rank either because the match has no rank to start from, or because the tier above held
  // too few matches, which the sentence then says.
  const whoKey =
    reference.tier !== null
      ? reference.comparedWith
      : reference.rankFellBack
        ? 'every_rank_fallback'
        : 'every_rank';
  const who = t(`purchases.who.${whoKey}`, { tier });
  const matches = formatMetricValue(reference.styleMatches, 'count', language);
  if (reference.signatureItemId === null) {
    return t('purchases.reference.baseline', { who, matches });
  }
  const item = itemNameOf(review, reference.signatureItemId, t);
  if (reference.stylePending) {
    // The tier's players stand in until the players of the signature arrive.
    return t('purchases.reference.stylePending', { who, item, matches });
  }
  return reference.fellBack
    ? t('purchases.reference.fellBack', { who, item, matches })
    : t('purchases.reference.style', { who, item, matches });
}

/**
 * A key item of the style: its square, its name with the mark of the verdict, and the sentence.
 *
 * @param props - The review and the advice.
 * @param props.review - The review.
 * @param props.advice - What the review says of the key item.
 * @returns The list item.
 */
function KeyItemEntry({
  review,
  advice,
}: {
  readonly review: PurchaseReview;
  readonly advice: KeyItemAdvice;
}) {
  const { t, i18n } = useTranslation();
  const mark = markOf(advice.kind);
  return (
    <li className="flex gap-3 rounded-lg border border-border bg-surface p-3">
      <ItemPicture review={review} itemId={advice.itemId} size="square" nameBeside />
      <div className="min-w-0 space-y-1">
        <p className="flex items-center gap-1.5 font-semibold">
          {mark !== null && <InsightArrow side={mark.side} />}
          {itemNameOf(review, advice.itemId, t)}
        </p>
        <p className="text-sm text-fg-muted">{keyItemSentence(advice, t, i18n.language)}</p>
      </div>
    </li>
  );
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

/**
 * The label of a lead or a nice call in the analysis tab's short line.
 *
 * @param lead - The lead.
 * @param review - The review, for the item's name.
 * @param t - Translation function.
 * @returns The item's name.
 */
function leadItemName(lead: PurchaseLead, review: PurchaseReview, t: TFunction): string {
  return itemNameOf(review, lead.advice.itemId, t);
}

/** A lead or a nice call the analysis tab names, with the side it is on. */
export interface Highlight {
  /** The lead or the nice call. */
  readonly lead: PurchaseLead;
  /** `weakness` for a lead, `strength` for a nice call. */
  readonly side: 'weakness' | 'strength';
}

/**
 * The leads and the nice call the analysis tab names: the first two items of the leads and the
 * first of the nice calls. An item that is a lead against two threats (Healbane against two
 * healers) is named once.
 *
 * @param review - The review.
 * @returns What to name, leads first.
 */
export function highlightsOf(review: PurchaseReview): readonly Highlight[] {
  const firstItems = (leads: readonly PurchaseLead[], count: number): PurchaseLead[] => {
    const seen = new Set<number>();
    return leads
      .filter((lead) => {
        const fresh = !seen.has(lead.advice.itemId);
        seen.add(lead.advice.itemId);
        return fresh;
      })
      .slice(0, count);
  };
  return [
    ...firstItems(review.leads, 2).map((lead) => ({ lead, side: 'weakness' as const })),
    ...firstItems(review.niceCalls, 1).map((lead) => ({ lead, side: 'strength' as const })),
  ];
}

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
