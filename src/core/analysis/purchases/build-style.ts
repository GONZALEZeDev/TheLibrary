/**
 * The style of a build: what the tracked player's purchases are compared with to judge the items
 * that make Paige effective, without forcing one way of playing her.
 *
 * Paige is played in more than one way (most players go for spirit power, some go "Gun Paige"). The
 * review compares a build with the Paige players of the reference rank who built the same way: its
 * **signature** is its tier 3 or 4 item that those players buy least (an item at least
 * {@link SIGNATURE_MIN_RATE} of them buy, so that there are matches behind it), and the reference of
 * the style is the players who bought that item too. Then:
 * - a **key item** is one at least {@link KEY_ITEM_MIN_RATE} of the style buys; the review leads
 *   with one not bought in a match that lasted past its usual minute, or bought well after it, and
 *   calls one bought well before it a nice call;
 * - a **personal choice** is an item the player bought that fewer than
 *   {@link PERSONAL_CHOICE_MAX_RATE} of the style buys: shown without any judgement, an unusual
 *   choice is not a mistake.
 *
 * A key item is judged on what the player owned, components included: an upgrade bought outright
 * owns the items it is built from, so the caller passes the entries with their components (see
 * `withComponents`), and a key item is never called missing when the catalogue that tells the
 * components (and the tiers) could not be read.
 *
 * @packageDocumentation
 */
import { firstPurchaseS } from '../../match-detail/tracked-items';
import type { ItemEntry } from '../../match-detail/tracked-items';
import type { ItemRates, StyleReference } from './purchase-reference';
import {
  KEY_ITEM_MIN_RATE,
  LATE_MARGIN_S,
  NICE_CALL_MARGIN_S,
  PERSONAL_CHOICE_MAX_RATE,
  SIGNATURE_MIN_RATE,
} from './purchase-rules';

/** The tiers whose items can be a signature: the build-defining ones. */
const SIGNATURE_TIERS: ReadonlySet<number> = new Set([3, 4]);

/** The lowest tier of a personal choice: a cheap tier 1 item says little about a build. */
const PERSONAL_CHOICE_MIN_TIER = 2;

/** What the review says of a key item of the style. */
export type KeyItemAdvice =
  /** Not bought, in a match that lasted past its usual minute and the margin. */
  | {
      readonly kind: 'missing';
      readonly itemId: number;
      readonly rate: number;
      readonly usualBuyS: number;
    }
  /** Bought more than the margin after its usual minute. */
  | {
      readonly kind: 'late';
      readonly itemId: number;
      readonly rate: number;
      readonly usualBuyS: number;
      readonly boughtAtS: number;
    }
  /** Bought well before its usual minute: a nice call. */
  | {
      readonly kind: 'early';
      readonly itemId: number;
      readonly rate: number;
      readonly usualBuyS: number;
      readonly boughtAtS: number;
    };

/**
 * The distinct shop items a player bought, in the order of their first purchase.
 *
 * @param items - The player's entries.
 * @returns The item ids.
 */
function boughtItems(items: readonly ItemEntry[]): number[] {
  const seen = new Set<number>();
  for (const item of items) {
    if (item.isShopItem) {
      seen.add(item.itemId);
    }
  }
  return [...seen];
}

/**
 * Find the signature of a build.
 *
 * @param trackedItems - The tracked player's entries.
 * @param tierOf - The shop tier of an item, or `null` when the catalogue does not know it.
 * @param baseline - What every Paige player of the reference rank buys.
 * @returns The item, or `null` when the build has no tier 3 or 4 item at least one in twenty buys.
 */
export function buildSignature(
  trackedItems: readonly ItemEntry[],
  tierOf: (itemId: number) => number | null,
  baseline: ItemRates,
): number | null {
  let signature: { itemId: number; rate: number } | null = null;
  for (const itemId of boughtItems(trackedItems)) {
    const tier = tierOf(itemId);
    const rate = baseline.items.get(itemId)?.rate ?? 0;
    if (tier === null || !SIGNATURE_TIERS.has(tier) || rate < SIGNATURE_MIN_RATE) {
      continue;
    }
    if (
      signature === null ||
      rate < signature.rate ||
      (rate === signature.rate && itemId < signature.itemId)
    ) {
      signature = { itemId, rate };
    }
  }
  return signature?.itemId ?? null;
}

/**
 * Judge the key items of the style.
 *
 * @param style - The reference of the build's style.
 * @param trackedItems - The tracked player's entries, with the components of their upgrades.
 * @param durationS - The length of the match, in seconds.
 * @param counterIds - The items already advised as counters, left out here so that one item is not
 *   advised twice.
 * @param tierOf - The shop tier of an item, or `null` when the catalogue does not know it (such an
 *   item is never called missing: without the catalogue, its components are unknown too).
 * @returns What to say of each key item that calls for it, the most bought first.
 */
export function keyItemAdvice(
  style: StyleReference,
  trackedItems: readonly ItemEntry[],
  durationS: number,
  counterIds: ReadonlySet<number>,
  tierOf: (itemId: number) => number | null,
): readonly KeyItemAdvice[] {
  const advice: KeyItemAdvice[] = [];
  const keyItems = [...style.rates.items.values()]
    .filter((rate) => rate.rate >= KEY_ITEM_MIN_RATE && !counterIds.has(rate.itemId))
    .toSorted((first, second) => second.rate - first.rate || first.itemId - second.itemId);
  for (const { itemId, rate, avgBuyS: usualBuyS } of keyItems) {
    const boughtAtS = firstPurchaseS(trackedItems, itemId);
    if (boughtAtS === null) {
      if (tierOf(itemId) !== null && usualBuyS + LATE_MARGIN_S <= durationS) {
        advice.push({ kind: 'missing', itemId, rate, usualBuyS });
      }
    } else if (boughtAtS > usualBuyS + LATE_MARGIN_S) {
      advice.push({ kind: 'late', itemId, rate, usualBuyS, boughtAtS });
    } else if (boughtAtS <= usualBuyS - NICE_CALL_MARGIN_S) {
      advice.push({ kind: 'early', itemId, rate, usualBuyS, boughtAtS });
    }
  }
  return advice;
}

/**
 * List the personal choices of a build.
 *
 * @param style - The reference of the build's style.
 * @param trackedItems - The tracked player's entries, as bought (without added components).
 * @param counterIds - The counters of the threats, left out: they are already judged against their
 *   threat, and an item cannot be both a nice call and a personal choice.
 * @param tierOf - The shop tier of an item, or `null` when the catalogue does not know it.
 * @returns The items of tier 2 and up that fewer than one in twenty of the style buys, in the order
 *   they were first bought.
 */
export function personalChoices(
  style: StyleReference,
  trackedItems: readonly ItemEntry[],
  counterIds: ReadonlySet<number>,
  tierOf: (itemId: number) => number | null,
): readonly number[] {
  return boughtItems(trackedItems).filter((itemId) => {
    const tier = tierOf(itemId);
    return (
      !counterIds.has(itemId) &&
      tier !== null &&
      tier >= PERSONAL_CHOICE_MIN_TIER &&
      (style.rates.items.get(itemId)?.rate ?? 0) < PERSONAL_CHOICE_MAX_RATE
    );
  });
}
