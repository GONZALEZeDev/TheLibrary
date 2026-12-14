/**
 * The order of what the purchase review says: the leads to consider first, the nice calls apart.
 *
 * A lead is something the player could try next time, most useful first: a counter missing against
 * a threat, then a counter bought late, then a key item of the style missing, then one bought late.
 * The threats come in their own order (the strongest first), so the counters of the strongest threat
 * lead. A counter an ally covered is neither: it is said where the threat is shown, and nowhere
 * else. The nice calls are the counters bought on time, then the key items bought early.
 *
 * @packageDocumentation
 */
import type { KeyItemAdvice } from './build-style';
import type { CounterAdvice } from './counter-items';
import type { EnemyThreat } from './enemy-threats';

/** One thing the review says about the purchases: about a counter of a threat, or a key item. */
export type PurchaseLead =
  | { readonly kind: 'counter'; readonly threat: EnemyThreat; readonly advice: CounterAdvice }
  | { readonly kind: 'key_item'; readonly advice: KeyItemAdvice };

/** A threat with its counters, in the order of the threats. */
export interface ThreatCounters {
  /** The threat. */
  readonly threat: EnemyThreat;
  /** Its counters. */
  readonly counters: readonly CounterAdvice[];
}

/**
 * Order the leads and the nice calls of a match.
 *
 * @param threats - The threats with their counters, the strongest first.
 * @param keyItems - What the review says of the key items of the style.
 * @returns The leads, most useful first, and the nice calls.
 */
export function orderLeads(
  threats: readonly ThreatCounters[],
  keyItems: readonly KeyItemAdvice[],
): { readonly leads: readonly PurchaseLead[]; readonly niceCalls: readonly PurchaseLead[] } {
  const counters = (kind: CounterAdvice['verdict']['kind']): PurchaseLead[] =>
    threats.flatMap(({ threat, counters: advice }) =>
      advice
        .filter((entry) => entry.verdict.kind === kind)
        .map((entry): PurchaseLead => ({ kind: 'counter', threat, advice: entry })),
    );
  const keys = (kind: KeyItemAdvice['kind']): PurchaseLead[] =>
    keyItems
      .filter((entry) => entry.kind === kind)
      .map((entry): PurchaseLead => ({ kind: 'key_item', advice: entry }));
  return {
    leads: [...counters('missing'), ...counters('late'), ...keys('missing'), ...keys('late')],
    niceCalls: [...counters('on_time'), ...keys('early')],
  };
}
