/**
 * The community reference the purchase review compares a match with: what the Paige players of the
 * reference rank buy, in every match and against each enemy hero, and what each hero usually does at
 * that rank. The services download and cache it (`purchase-benchmark.service`); the rules here only
 * read it.
 *
 * @packageDocumentation
 */

/** What a hero usually does in a match at the reference rank: averages per match. */
export interface HeroAverage {
  /** The hero. */
  readonly heroId: number;
  /** How many matches the averages are made of. */
  readonly matches: number;
  /** Kills per match. */
  readonly kills: number;
  /** Deaths per match. */
  readonly deaths: number;
  /** Assists per match. */
  readonly assists: number;
  /** Damage dealt to heroes per match. */
  readonly playerDamage: number;
  /** Damage taken from heroes per match. */
  readonly damageTaken: number;
}

/** How often an item is bought, and when. */
export interface ItemRate {
  /** The item. */
  readonly itemId: number;
  /** The share of the matches in which it was bought, from 0 to 1. */
  readonly rate: number;
  /** The average time it was bought at, in seconds since the start of the match. */
  readonly avgBuyS: number;
  /** In how many matches it was bought. */
  readonly matches: number;
}

/** The items bought in a set of matches. */
export interface ItemRates {
  /** How many matches the rates are of. */
  readonly matches: number;
  /** The rate of each item bought in them, by item id. */
  readonly items: ReadonlyMap<number, ItemRate>;
}

/** What the Paige players of the reference rank buy, and what each hero usually does at that rank. */
export interface PurchaseReference {
  /** Their purchases in every match. */
  readonly baseline: ItemRates;
  /**
   * Their purchases in the matches against each hero, by hero id. Only the items bought in at least
   * one match in five are kept (the counters need no rarer ones).
   */
  readonly againstHero: ReadonlyMap<number, ItemRates>;
  /** The averages of each hero at that rank, by hero id. */
  readonly heroAverages: ReadonlyMap<number, HeroAverage>;
}

/** The reference of a build's style: the Paige players of the reference rank who built the same way. */
export interface StyleReference {
  /** The build's signature item, or `null` when the build has none (the baseline is then used). */
  readonly signatureItemId: number | null;
  /** Their purchases. */
  readonly rates: ItemRates;
  /** `true` when the signature's players were too few and the baseline is used instead. */
  readonly fellBack: boolean;
}
