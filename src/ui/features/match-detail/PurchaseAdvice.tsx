/**
 * The pieces of advice of the Purchases tab: the card of an enemy who weighed on the match with the
 * counters of his hero (the counter page's first) then what his match called for, a key item of the build's style, and the picture of an item with
 * the game's card on hover. The sentences come from `purchases-format.ts`.
 *
 * @packageDocumentation
 */
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { CounterAdvice } from '../../../core/analysis/purchases/counter-items';
import type { KeyItemAdvice } from '../../../core/analysis/purchases/build-style';
import type { PurchaseReview, ThreatView } from '../../../services/purchase-review.service';
import { PANEL_CLASSES } from '../../components/Panel';
import { ItemCard } from '../builds/ItemCard';
import { useItemData } from '../builds/item-data-context';
import { formatGameTime, formatMetricValue, INSIGHT_STYLE } from './analysis-format';
import { InsightArrow } from './InsightArrow';
import {
  counterSentence,
  heroNameOf,
  itemNameOf,
  keyItemSentence,
  sharePercent,
} from './purchases-format';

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
export function ItemPicture({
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
 * @param props.effect - What the item brings, in the words of the counter page.
 * @returns The list item.
 */
function AdviceLine({
  review,
  itemId,
  kind,
  sentence,
  why = null,
  effect = null,
}: {
  readonly review: PurchaseReview;
  readonly itemId: number;
  readonly kind: CounterAdvice['verdict']['kind'] | KeyItemAdvice['kind'];
  readonly sentence: string;
  readonly why?: string | null;
  readonly effect?: string | null;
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
        {effect !== null && <span className="block">{effect}</span>}
        <span className="block text-fg-muted">{sentence}</span>
      </span>
    </li>
  );
}

/**
 * Whether an item is advised against the hero himself, whatever he did in the match: the advice of
 * the counter page.
 *
 * @param counter - The advice.
 * @returns `false` for an item of the threat's profile.
 */
function isHeroCounter(counter: CounterAdvice): boolean {
  return counter.reason === 'hero' || counter.reason === 'page';
}

/**
 * The counters of a threat advised for the same kind of reason, under a title.
 *
 * @param props - The props.
 * @param props.title - The title of the group.
 * @param props.counters - Its counters.
 * @param props.review - The review.
 * @returns The group, or nothing without a counter.
 */
function CounterGroup({
  title,
  counters,
  review,
}: {
  readonly title: string;
  readonly counters: readonly CounterAdvice[];
  readonly review: PurchaseReview;
}) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  if (counters.length === 0) {
    return null;
  }
  return (
    <div className="pt-1">
      <h4 id={titleId} className="mb-1.5 text-xs font-semibold text-fg-muted uppercase">
        {title}
      </h4>
      <ul aria-labelledby={titleId} className="space-y-2">
        {counters.map((counter) => {
          const role = review.items.get(counter.itemId)?.role ?? null;
          return (
            <AdviceLine
              key={counter.itemId}
              review={review}
              itemId={counter.itemId}
              kind={counter.verdict.kind}
              sentence={counterSentence(counter, review, t, i18n.language)}
              why={
                counter.reason === 'hero' || counter.reason === 'page'
                  ? null
                  : t(`purchases.need.${counter.reason}`)
              }
              effect={isHeroCounter(counter) && role !== null ? t(`counters.role.${role}`) : null}
            />
          );
        })}
      </ul>
    </div>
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
export function ThreatCard({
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
  // An item of the enemy's profile due after the end of the match gets no line: the card says once
  // that there were some. A counter of the hero keeps its line, which blames nobody: the counter page
  // gives it, and the match must not seem to disagree.
  const counters = entry.counters.filter(
    (counter) => counter.verdict.kind !== 'after_end' || isHeroCounter(counter),
  );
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
                  share: sharePercent(threat.shareOfDamageTaken, language),
                })
              : t('purchases.threat.onYou', {
                  share: sharePercent(threat.shareOfDamageTaken, language),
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
        <>
          <CounterGroup
            title={t('purchases.threat.againstHero')}
            counters={counters.filter(isHeroCounter)}
            review={review}
          />
          <CounterGroup
            title={t('purchases.threat.forThisMatch')}
            counters={counters.filter((counter) => !isHeroCounter(counter))}
            review={review}
          />
        </>
      )}
    </article>
  );
}

/**
 * A key item of the style: its square, its name with the mark of the verdict, and the sentence.
 *
 * @param props - The review and the advice.
 * @param props.review - The review.
 * @param props.advice - What the review says of the key item.
 * @returns The list item.
 */
export function KeyItemEntry({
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
