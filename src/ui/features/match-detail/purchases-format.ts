/**
 * The words of the Purchases tab: the names of its items and heroes, and the sentences it writes of
 * a counter, a key item and the comparison, plus what the analysis tab names of the review. Kept
 * apart from the components so that each sentence can be read, and tested, on its own.
 *
 * Item names stay in English in every language, like the game's.
 *
 * @packageDocumentation
 */
import type { TFunction } from 'i18next';
import type { CounterAdvice } from '../../../core/analysis/purchases/counter-items';
import type { KeyItemAdvice } from '../../../core/analysis/purchases/build-style';
import type { PurchaseLead } from '../../../core/analysis/purchases/purchase-leads';
import { PROFILE_ITEM_MIN_RATE } from '../../../core/analysis/purchases/purchase-rules';
import { RANK_TIER_NAMES } from '../../../core/domain/rank';
import type { PurchaseReview } from '../../../services/purchase-review.service';
import { formatGameTime, formatMetricValue } from './analysis-format';

/**
 * The name of an item: the catalogue's English name, or a placeholder with its id.
 *
 * @param review - The review, which holds how to show its items.
 * @param itemId - The item.
 * @param t - Translation function.
 * @returns The name.
 */
export function itemNameOf(review: PurchaseReview, itemId: number, t: TFunction): string {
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
export function heroNameOf(review: PurchaseReview, heroId: number, t: TFunction): string {
  return review.heroes.get(heroId)?.name ?? t('purchases.unknownHero', { id: heroId });
}

/**
 * A share from 0 to 1 written as a percentage, in the language's way.
 *
 * @param share - The share.
 * @param language - The language of the interface.
 * @returns The percentage.
 */
export function sharePercent(share: number, language: string): string {
  return formatMetricValue(share, 'percent', language);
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
export function counterSentence(
  counter: CounterAdvice,
  review: PurchaseReview,
  t: TFunction,
  language: string,
): string {
  const shared = {
    rate: sharePercent(counter.rateAgainst, language),
    usual: formatGameTime(counter.usualBuyS),
  };
  const { verdict } = counter;
  // An item of the threat's profile says how many players of the style buy it; one advised for
  // being bought against this hero (by few players of the style) says how many do against him.
  const byStyle = counter.reason !== 'hero' && (counter.styleRate ?? 0) >= PROFILE_ITEM_MIN_RATE;
  const prefix = counter.reason === 'hero' ? 'purchases.counter' : 'purchases.counter.profile';
  const who = byStyle
    ? t('purchases.counter.whoStyle', { rate: sharePercent(counter.styleRate ?? 0, language) })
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
export function keyItemSentence(advice: KeyItemAdvice, t: TFunction, language: string): string {
  const shared = {
    rate: sharePercent(advice.rate, language),
    usual: formatGameTime(advice.usualBuyS),
  };
  return advice.kind === 'missing'
    ? t('purchases.keyItems.missing', shared)
    : t(`purchases.keyItems.${advice.kind}`, {
        ...shared,
        bought: formatGameTime(advice.boughtAtS),
      });
}

/**
 * What the purchases are compared with.
 *
 * @param review - The review.
 * @param t - Translation function.
 * @param language - The language of the interface.
 * @returns The sentence.
 */
export function referenceSentence(review: PurchaseReview, t: TFunction, language: string): string {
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
 * The label of a lead or a nice call in the analysis tab's short line.
 *
 * @param lead - The lead.
 * @param review - The review, for the item's name.
 * @param t - Translation function.
 * @returns The item's name.
 */
export function leadItemName(lead: PurchaseLead, review: PurchaseReview, t: TFunction): string {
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
