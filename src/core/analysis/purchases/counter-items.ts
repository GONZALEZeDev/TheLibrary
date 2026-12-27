/**
 * The counters of a threat: the items that the Paige players of the reference rank buy markedly
 * more in matches against his hero, and what the tracked player did about each one.
 *
 * A counter is an item bought by at least {@link COUNTER_MIN_RATE} of those players against the hero,
 * and at least {@link COUNTER_MIN_LIFT} more often than in every match. Taking the counters from
 * what Paige players buy keeps every advice fit for Paige: an item built for another hero (a
 * fast-firing weapon item, a personal sustain item) that her players do not buy never qualifies.
 *
 * The counters the counter page of the Paige tab gives for the hero always come first, in the order of
 * that page (see {@link KnownCounters}), whether or not the reference of the review tells them apart:
 * a match never forgets what the page advises. The items the page would not call counters, as they do
 * nothing to a hero, are not advised here either.
 *
 * The items of the threat's profile are advised too (see `profile-items.ts`): anti-heal against an
 * enemy support, resist shred against a tank, control and resists against a carry. Each one is kept
 * when the Paige players of the build's style buy it in at least {@link PROFILE_ITEM_MIN_RATE} of
 * their matches, or in at least {@link COUNTER_MIN_RATE} of the matches against the threat's hero,
 * so the advice stays fit for Paige; an item that is already a counter of the hero stays one.
 *
 * Each counter gets one verdict, judged against a limit: the later of the moment the threat became
 * dangerous and the minute the reference usually buys the item against him, plus
 * {@link LATE_MARGIN_S}:
 * - bought by the limit: on time (a nice call);
 * - not bought by the limit, but an ally owned it within the window: the ally covered it (so the
 *   review does not blame the player for an item their team already had), with the time of the
 *   player's late purchase if there was one;
 * - bought after the limit: late;
 * - never bought: missing — unless the match ended before the limit: then it was due after the end,
 *   which blames nobody but tells that the hero has counters all the same.
 *
 * @packageDocumentation
 */
import type { MatchContext } from '../match-context';
import type { DamageByKind } from './matrix-facts';
import { profileNeeds } from './profile-items';
import { firstPurchaseS, ownedDuring } from '../../match-detail/tracked-items';
import type { ItemEntry } from '../../match-detail/tracked-items';
import type { EnemyThreat } from './enemy-threats';
import type { ItemRates, PurchaseReference } from './purchase-reference';
import {
  COUNTER_MIN_LIFT,
  COUNTER_MIN_RATE,
  LATE_MARGIN_S,
  PROFILE_ITEM_MIN_RATE,
  type ProfileNeed,
} from './purchase-rules';

/** What the tracked player did about a counter. */
export type CounterVerdict =
  /** Bought by the limit. */
  | { readonly kind: 'on_time'; readonly boughtAtS: number }
  /** Bought after the limit, and no ally had it within the window. */
  | { readonly kind: 'late'; readonly boughtAtS: number; readonly limitS: number }
  /** Never bought, and no ally had it within the window. */
  | { readonly kind: 'missing'; readonly limitS: number }
  /** Never bought, and due after the end of the match: no lead, the match was too short. */
  | { readonly kind: 'after_end'; readonly limitS: number }
  /**
   * Not bought by the limit, but an ally owned it within the window, from `fromS`. `boughtAtS` is
   * when the player bought it after the limit, or `null` when they never did.
   */
  | {
      readonly kind: 'ally';
      readonly allySlot: number;
      readonly allyHeroId: number;
      readonly fromS: number;
      readonly boughtAtS: number | null;
    };

/** A counter of a threat, with what the reference does and what the tracked player did. */
export interface CounterAdvice {
  /** The item. */
  readonly itemId: number;
  /** The share of the reference's matches against the hero in which it is bought. */
  readonly rateAgainst: number;
  /** How much more often it is bought against the hero than in every match. */
  readonly lift: number;
  /** When the reference usually buys it against the hero, in seconds. */
  readonly usualBuyS: number;
  /** What the tracked player did. */
  readonly verdict: CounterVerdict;
  /**
   * Why it is advised: `hero` for a counter of the hero bought markedly more against him, `page` for
   * one the counter page gives and the reference does not tell apart, or the need of the threat's
   * profile it meets.
   */
  readonly reason: 'hero' | 'page' | ProfileNeed;
  /** The share of the style's matches in which it is bought, or `null` when unknown. */
  readonly styleRate: number | null;
}

/** What the items of a threat's profile are chosen from. */
export interface ProfileItems {
  /** The items of each need, by id (see `PROFILE_ITEM_CLASS_NAMES`). */
  readonly idsByNeed: ReadonlyMap<ProfileNeed, readonly number[]>;
  /** What the Paige players of the build's style buy. */
  readonly styleRates: ItemRates;
  /** The tracked player's damage to the enemies by kind, or `null` without the damage matrix. */
  readonly trackedDamage: DamageByKind | null;
}

/** What the counter page of the Paige tab knows. */
export interface KnownCounters {
  /** The items it gives against the threat's hero, by id, in its order. */
  readonly itemIds: readonly number[];
  /** Whether an item does something to a hero: any other is no counter. */
  readonly isCounter: (itemId: number) => boolean;
}

/** Nothing known: the counters are the reference's only. */
const NOTHING_KNOWN: KnownCounters = { itemIds: [], isCounter: () => true };

/**
 * Judge the counters of a threat.
 *
 * @param threat - The threat.
 * @param reference - What the Paige players of the reference rank buy.
 * @param context - The match, seen from the tracked player.
 * @param items - The items of every player, by slot, each list holding the components of the
 *   upgrades bought (see `withComponents`): an upgrade built from a counter owns the counter.
 * @param profile - What the items of the threat's profile are chosen from, or `null` to advise the
 *   counters of the hero only.
 * @param known - What the counter page knows; nothing by default.
 * @returns The counters of the counter page in its order, then the other counters of the hero, the
 *   biggest lift first, then the items of the profile, in the order of its needs. An item of the page
 *   nobody of the reference buys is left out: nothing says when it is due.
 */
export function counterAdvice(
  threat: EnemyThreat,
  reference: PurchaseReference,
  context: MatchContext,
  items: ReadonlyMap<number, readonly ItemEntry[]>,
  profile: ProfileItems | null = null,
  known: KnownCounters = NOTHING_KNOWN,
): readonly CounterAdvice[] {
  const against = reference.againstHero.get(threat.heroId);
  const tracked = items.get(context.tracked.slot) ?? [];
  const advice: CounterAdvice[] = [];
  for (const rate of against?.items.values() ?? []) {
    const lift = rate.rate - (reference.baseline.items.get(rate.itemId)?.rate ?? 0);
    if (rate.rate < COUNTER_MIN_RATE || lift < COUNTER_MIN_LIFT || !known.isCounter(rate.itemId)) {
      continue;
    }
    advice.push(
      judged(rate.itemId, 'hero', {
        threat,
        context,
        items,
        tracked,
        usualBuyS: rate.avgBuyS,
        rateAgainst: rate.rate,
        baselineRate: rate.rate - lift,
        styleRate: profile?.styleRates.items.get(rate.itemId)?.rate ?? null,
      }),
    );
  }
  const byLift = advice.toSorted(
    (first, second) => second.lift - first.lift || first.itemId - second.itemId,
  );
  const pageCounters = known.itemIds.flatMap((itemId): readonly CounterAdvice[] => {
    const measured = byLift.find((counter) => counter.itemId === itemId);
    if (measured !== undefined) {
      return [measured];
    }
    const style = profile?.styleRates.items.get(itemId);
    const vsHero = against?.items.get(itemId);
    const usual = vsHero ?? style ?? reference.baseline.items.get(itemId);
    return usual === undefined
      ? []
      : [
          judged(itemId, 'page', {
            threat,
            context,
            items,
            tracked,
            usualBuyS: usual.avgBuyS,
            rateAgainst: vsHero?.rate ?? 0,
            baselineRate: reference.baseline.items.get(itemId)?.rate ?? 0,
            styleRate: style?.rate ?? null,
          }),
        ];
  });
  const pageIds = new Set(known.itemIds);
  const heroCounters = [
    ...pageCounters,
    ...byLift.filter((counter) => !pageIds.has(counter.itemId)),
  ];
  return profile === null
    ? heroCounters
    : [...heroCounters, ...profileAdvice(threat, reference, context, items, profile, heroCounters)];
}

/** What an item is judged on. */
interface JudgedOn {
  readonly threat: EnemyThreat;
  readonly context: MatchContext;
  /** The items of every player, by slot (with the components of their upgrades). */
  readonly items: ReadonlyMap<number, readonly ItemEntry[]>;
  /** The tracked player's. */
  readonly tracked: readonly ItemEntry[];
  /** When the item is usually bought, in seconds. */
  readonly usualBuyS: number;
  /** The share of the matches against the hero in which it is bought. */
  readonly rateAgainst: number;
  /** The share of every match in which it is bought. */
  readonly baselineRate: number;
  /** The share of the style's matches in which it is bought, or `null`. */
  readonly styleRate: number | null;
}

/**
 * Judge one item advised against a threat.
 *
 * @param itemId - The item.
 * @param reason - Why it is advised.
 * @param on - See {@link JudgedOn}.
 * @returns The advice: the item is due {@link LATE_MARGIN_S} after the later of its usual minute and
 *   the moment the threat became dangerous.
 */
function judged(itemId: number, reason: CounterAdvice['reason'], on: JudgedOn): CounterAdvice {
  const { threat, context, items, tracked, usualBuyS, rateAgainst, baselineRate, styleRate } = on;
  const limitS = Math.max(threat.dangerousAtS ?? 0, usualBuyS) + LATE_MARGIN_S;
  return {
    itemId,
    rateAgainst,
    lift: rateAgainst - baselineRate,
    usualBuyS,
    verdict: verdictOf(itemId, limitS, threat.dangerousAtS ?? usualBuyS, tracked, context, items),
    reason,
    styleRate,
  };
}

/**
 * The items of a threat's profile that Paige players buy, judged like the counters of the hero.
 *
 * @param threat - The threat.
 * @param reference - What the Paige players of the reference rank buy.
 * @param context - The match.
 * @param items - The items of every player, by slot (with the components of their upgrades).
 * @param profile - What the items are chosen from.
 * @param heroCounters - The counters of the hero already advised: an item among them is left out.
 * @returns The items, in the order of the needs, then of each need's list.
 */
function profileAdvice(
  threat: EnemyThreat,
  reference: PurchaseReference,
  context: MatchContext,
  items: ReadonlyMap<number, readonly ItemEntry[]>,
  profile: ProfileItems,
  heroCounters: readonly CounterAdvice[],
): CounterAdvice[] {
  const against = reference.againstHero.get(threat.heroId);
  const tracked = items.get(context.tracked.slot) ?? [];
  const advised = new Set(heroCounters.map((counter) => counter.itemId));
  const advice: CounterAdvice[] = [];
  for (const need of profileNeeds(threat, profile.trackedDamage)) {
    for (const itemId of profile.idsByNeed.get(need) ?? []) {
      const style = profile.styleRates.items.get(itemId);
      const vsHero = against?.items.get(itemId);
      const rateAgainst = vsHero?.rate ?? 0;
      // Fit for Paige: bought by her players of the style, or by one in five against this hero.
      const fit = (style?.rate ?? 0) >= PROFILE_ITEM_MIN_RATE || rateAgainst >= COUNTER_MIN_RATE;
      if (advised.has(itemId) || !fit) {
        continue;
      }
      advised.add(itemId);
      // When it is usually bought: against the hero when known, in the style otherwise.
      const usualBuyS = vsHero?.avgBuyS ?? style?.avgBuyS ?? 0;
      advice.push(
        judged(itemId, need, {
          threat,
          context,
          items,
          tracked,
          usualBuyS,
          rateAgainst,
          baselineRate: reference.baseline.items.get(itemId)?.rate ?? 0,
          styleRate: style?.rate ?? null,
        }),
      );
    }
  }
  return advice;
}

/**
 * What the tracked player did about one counter.
 *
 * @param itemId - The counter.
 * @param limitS - When it was due by.
 * @param windowStartS - When it started to matter: the danger moment, or the reference's minute.
 * @param tracked - The tracked player's items.
 * @param context - The match.
 * @param items - The items of every player, by slot.
 * @returns The verdict.
 */
function verdictOf(
  itemId: number,
  limitS: number,
  windowStartS: number,
  tracked: readonly ItemEntry[],
  context: MatchContext,
  items: ReadonlyMap<number, readonly ItemEntry[]>,
): CounterVerdict {
  const boughtAtS = firstPurchaseS(tracked, itemId);
  if (boughtAtS !== null && boughtAtS <= limitS) {
    return { kind: 'on_time', boughtAtS };
  }
  // An ally who owned it while it mattered explains why the player did not (or did late).
  for (const ally of context.teammates) {
    const fromS = ownedDuring(
      items.get(ally.slot) ?? [],
      itemId,
      windowStartS,
      limitS,
      context.durationS,
    );
    if (fromS !== null) {
      return { kind: 'ally', allySlot: ally.slot, allyHeroId: ally.heroId, fromS, boughtAtS };
    }
  }
  if (boughtAtS !== null) {
    return { kind: 'late', boughtAtS, limitS };
  }
  // Due after the end of the match: no lead, the match was too short for it.
  return { kind: limitS > context.durationS ? 'after_end' : 'missing', limitS };
}
