/**
 * Synthetic answers of deadlock-api for the counter pages of the Paige tab: the matches of Paige
 * against each hero, what her players buy from Oracle up, and what her opponents buy.
 *
 * The purchases against each hero are the ones of the purchase review
 * (`createCounterRatesFixture`): Knockdown stands out against Vindicta and Healbane against Victor,
 * as in the real data, and nothing does against the other heroes.
 *
 * @packageDocumentation
 */
import { PAIGE_HERO_ID } from '../../../core/domain/hero';
import { createHeroSamplesFixture } from './analytics.fixture';
import { FIXTURE_ITEM_CATALOGUE } from './assets.fixture';
import { FIXTURE_HERO_CATALOGUE } from './heroes.fixture';
import {
  AGAINST_HERO_MATCHES,
  BASELINE_MATCHES,
  createPurchaseBaselineFixture,
  type RawItemRateRow,
} from './purchase-showcase.fixture';

/** One row of `hero-counter-stats` (only the fields the app reads). */
export interface RawMatchupRow {
  readonly hero_id: number;
  readonly enemy_hero_id: number;
  readonly matches_played: number;
}

/** How many opponents a player has in a match. */
const OPPONENTS_PER_MATCH = 6;

/**
 * The matches of Paige in the hero statistics of the fixtures, which every rate is a share of.
 *
 * @returns The matches.
 */
function paigeMatches(): number {
  return createHeroSamplesFixture().find((row) => row.hero_id === PAIGE_HERO_ID)?.matches ?? 0;
}

/**
 * Imitate what deadlock-api answers to `GET /v1/analytics/hero-counter-stats`: Paige against every
 * hero, and one row of another hero, which the app must leave out.
 *
 * @returns The rows.
 */
export function createMatchupsFixture(): RawMatchupRow[] {
  return [
    { hero_id: 1, enemy_hero_id: 2, matches_played: 9_000 },
    ...FIXTURE_HERO_CATALOGUE.filter((hero) => hero.id !== PAIGE_HERO_ID).map((hero) => ({
      hero_id: PAIGE_HERO_ID,
      enemy_hero_id: hero.id,
      matches_played: AGAINST_HERO_MATCHES,
    })),
  ];
}

/**
 * Imitate `item-stats` for the Paige players from Oracle up: the rates of the purchase review's
 * baseline, over the matches of the hero statistics.
 *
 * @returns The rows.
 */
export function createCounterBaselineFixture(): RawItemRateRow[] {
  const scale = paigeMatches() / BASELINE_MATCHES;
  return createPurchaseBaselineFixture().map((row) => ({
    ...row,
    matches: Math.round(row.matches * scale),
  }));
}

/** How often the opponents of Paige buy the items that counter her: real figures, 2026-12-27. */
const OPPONENT_SHARES: ReadonlyMap<string, number> = new Map([
  ['upgrade_reduce_debuff_duration', 0.248],
  ['upgrade_unstoppable', 0.106],
  ['upgrade_auto_cleanse', 0.058],
  ['upgrade_debuff_reducer', 0.153],
  ['upgrade_glitch', 0.04],
  ['upgrade_proc_silence', 0.054],
  ['upgrade_spellbreaker', 0.054],
  ['upgrade_tech_purge', 0.25],
  ['upgrade_magic_shield', 0.219],
  ['upgrade_spirit_bubble', 0.09],
  ['upgrade_healbane', 0.292],
  ['upgrade_spirit_burn', 0.14],
  ['upgrade_toxic_bullets', 0.13],
  ['upgrade_warp_stone', 0.173],
  ['upgrade_rocket_booster', 0.029],
  ['upgrade_phantom_strike', 0.033],
  ['upgrade_counterspell', 0.109],
]);

/**
 * Imitate `item-stats` with `enemy_hero_ids`: what the opponents of Paige buy.
 *
 * @returns The rows (only the fields the app reads).
 */
export function createOpponentItemsFixture(): { item_id: number; matches: number }[] {
  const opponents = paigeMatches() * OPPONENTS_PER_MATCH;
  return FIXTURE_ITEM_CATALOGUE.flatMap((entry) => {
    const share = OPPONENT_SHARES.get(entry.class_name);
    return share === undefined
      ? []
      : [{ item_id: entry.id, matches: Math.round(opponents * share) }];
  });
}
