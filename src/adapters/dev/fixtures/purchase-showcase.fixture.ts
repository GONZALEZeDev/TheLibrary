/**
 * The purchase review in the dev demo mode: the answers of deadlock-api it reads, and the one match
 * of the fixtures that shows every kind of verdict.
 *
 * The answers (`GET /v1/analytics/item-stats` for the purchase review):
 * - {@link createPurchaseBaselineFixture}: the purchase rates of Paige players in every match, the
 *   most bought item (Mystic Expansion) in all of them;
 * - {@link createCounterRatesFixture}: the same against each enemy hero (`bucket=enemy_hero`), where
 *   Vindicta lifts Knockdown, Weapon Shielding and Metal Skin, and Victor lifts Healbane;
 * - {@link createStyleRatesFixture}: the rates among the players who also bought an item; Express
 *   Shot has 1 240 such matches, any other item too few (the review then falls back).
 *
 * The showcase match ({@link PURCHASE_SHOWCASE_MATCH_ID}, the most recent Paige match of the
 * history) is the ordinary generated match with a few changes made where the generator builds it,
 * so that every figure stays consistent (the kills of the snapshots, the death details, the paths):
 * - two enemies become a Vindicta and a Victor ({@link showcaseSeats});
 * - the Vindicta dies once, late, and makes the first kills of the tracked team, so she is fed and
 *   dangerous early ({@link showcaseDeaths});
 * - the Vindicta takes little damage (no tank), the Victor heals a lot (an enemy support), and Paige
 *   buys Weapon Shielding late ({@link applyPurchaseShowcase}).
 * With the Knockdown Paige buys early and the Metal Skin her Ivy ally owns from the start, the review
 * shows a nice call, a counter an ally had, a late counter, a missing counter (Healbane against the
 * Victor), a missing key item (Superior Cooldown) and an early one (Divine Barrier).
 *
 * @packageDocumentation
 */
import { PAIGE_HERO_ID } from '../../../core/domain/hero';
import { createHeroSamplesFixture } from './analytics.fixture';
import { FIXTURE_EXPRESS_SHOT_ID, FIXTURE_ITEM_CATALOGUE } from './assets.fixture';
import { FIXTURE_HERO_CATALOGUE } from './heroes.fixture';

/** The match of the fixtures that shows the purchase review: the most recent Paige match. */
export const PURCHASE_SHOWCASE_MATCH_ID = 108_600_000;

/** The hero the showcase gives to the fed enemy carry. */
export const SHOWCASE_VINDICTA_ID = 3;

/** The hero the showcase gives to the enemy support; no other fixture match draws him. */
export const SHOWCASE_VICTOR_ID = 66;

/** The heroes only the showcase uses: the generator leaves them out of its draws. */
export const SHOWCASE_ONLY_HERO_IDS: ReadonlySet<number> = new Set([SHOWCASE_VICTOR_ID]);

/** How many kills the Vindicta of the showcase makes. */
const VINDICTA_KILLS = 9;

/** The damage the Vindicta took over the match: low, so that she is a carry and not a tank. */
const VINDICTA_DAMAGE_TAKEN = 9_000;

/** The healing the Victor gave over the match: the most of his team, far above the median. */
const VICTOR_HEALING = 32_000;

/** When Paige buys Weapon Shielding: well after the Vindicta became dangerous. */
const PAIGE_WEAPON_SHIELDING_S = 1_700;

/** The matches of the Paige players of a tier against each hero. */
export const AGAINST_HERO_MATCHES = 1_200;

/** The matches of the players who bought the item of a style: enough ones, then too few. */
const STYLE_MATCHES = 1_240;
const RARE_STYLE_MATCHES = 120;

/**
 * The id of a shop item of the fixture catalogue.
 *
 * @param name - Its English name.
 * @returns Its id.
 * @throws Error when the catalogue has no such item.
 */
function itemId(name: string): number {
  const entry = FIXTURE_ITEM_CATALOGUE.find(
    (candidate) => candidate.type === 'upgrade' && candidate.name === name,
  );
  if (entry === undefined) {
    throw new Error(`The fixture item catalogue has no shop item named ${name}`);
  }
  return entry.id;
}

/** One row of `item-stats`, as deadlock-api answers it. */
export interface RawItemRateRow {
  readonly item_id: number;
  readonly bucket: number;
  readonly matches: number;
  readonly wins: number;
  readonly losses: number;
  readonly avg_buy_time_s: number;
}

/**
 * Rows of a set of matches.
 *
 * @param matches - The matches of the set.
 * @param rates - `[item name, rate, average buy second]`.
 * @param bucket - The bucket (an enemy hero, or 0).
 * @returns The rows.
 */
function rowsOf(
  matches: number,
  rates: readonly (readonly [string, number, number])[],
  bucket = 0,
): RawItemRateRow[] {
  return rates.map(([name, rate, avgBuyS]) => {
    const itemMatches = Math.round(matches * rate);
    const wins = Math.round(itemMatches * 0.52);
    return {
      item_id: itemId(name),
      bucket,
      matches: itemMatches,
      wins,
      losses: itemMatches - wins,
      avg_buy_time_s: avgBuyS,
    };
  });
}

/**
 * The matches of Paige in the hero statistics of the fixtures, which every rate is a share of.
 *
 * @returns The matches.
 */
export function paigeMatchesFixture(): number {
  return createHeroSamplesFixture().find((row) => row.hero_id === PAIGE_HERO_ID)?.matches ?? 0;
}

/** What every Paige player of a tier buys, shaped after a live answer (2026-12-14). */
const BASELINE_RATES: readonly (readonly [string, number, number])[] = [
  ['Mystic Expansion', 1, 708],
  ['High-Velocity Rounds', 0.97, 84],
  ['Guardian Ward', 0.93, 714],
  ['Extra Charge', 0.74, 612],
  ['Greater Expansion', 0.8, 1_464],
  ['Superior Cooldown', 0.73, 1_398],
  ['Trophy Collector', 0.66, 492],
  ['Knockdown', 0.36, 990],
  ['Divine Barrier', 0.55, 1_548],
  ['Healbane', 0.43, 966],
  ['Rescue Beam', 0.27, 1_044],
  ['Heroic Aura', 0.22, 960],
  ['Express Shot', 0.19, 588],
  ['Spirit Shielding', 0.2, 876],
  ['Reactive Barrier', 0.15, 1_266],
  // Under one in twenty: never a build's signature.
  ['Indomitable', 0.04, 1_920],
  ['Weapon Shielding', 0.08, 750],
  ['Metal Skin', 0.04, 1_500],
  // The other items the counter page advises by hand, which a match advises too.
  ['Slowing Hex', 0.66, 840],
  ['Cursed Relic', 0.25, 1_860],
  ['Rusted Barrel', 0.13, 420],
  ['Disarming Hex', 0.12, 1_320],
  ['Spirit Burn', 0.13, 1_900],
];

/**
 * Imitate `item-stats` without a bucket, asked for a cohort by the purchase review.
 *
 * @returns The rows.
 */
export function createPurchaseBaselineFixture(): RawItemRateRow[] {
  return rowsOf(paigeMatchesFixture(), BASELINE_RATES);
}

/** The items each hero lifts above the baseline, by hero id. */
const LIFTS: ReadonlyMap<number, readonly (readonly [string, number, number])[]> = new Map([
  [
    SHOWCASE_VINDICTA_ID,
    [
      ['Knockdown', 0.81, 990],
      ['Weapon Shielding', 0.34, 820],
      ['Metal Skin', 0.25, 1_200],
    ],
  ],
  [SHOWCASE_VICTOR_ID, [['Healbane', 0.56, 910]]],
]);

/**
 * Imitate `item-stats` with `bucket=enemy_hero`: for every hero of the catalogue, the baseline's
 * main items, with the lifts of {@link LIFTS}.
 *
 * @returns The rows.
 */
export function createCounterRatesFixture(): RawItemRateRow[] {
  return FIXTURE_HERO_CATALOGUE.flatMap((hero) => {
    const lifted = LIFTS.get(hero.id) ?? [];
    const rates = BASELINE_RATES.map((rate) => lifted.find(([name]) => name === rate[0]) ?? rate);
    return rowsOf(AGAINST_HERO_MATCHES, rates, hero.id);
  });
}

/** What the Paige players who also bought Express Shot buy. */
const GUN_STYLE_RATES: readonly (readonly [string, number, number])[] = [
  ['Express Shot', 1, 588],
  ['High-Velocity Rounds', 0.99, 84],
  ['Mystic Expansion', 0.88, 882],
  ['Guardian Ward', 0.79, 714],
  ['Superior Cooldown', 0.62, 1_560],
  ['Divine Barrier', 0.61, 1_680],
  ['Healbane', 0.6, 918],
  ['Knockdown', 0.45, 1_092],
  ['Trophy Collector', 0.45, 564],
  ['Heroic Aura', 0.3, 1_020],
  ['Spirit Shielding', 0.26, 828],
  ['Rescue Beam', 0.2, 1_200],
  ['Reactive Barrier', 0.12, 1_300],
  ['Indomitable', 0.08, 1_900],
  ['Weapon Shielding', 0.26, 750],
];

/**
 * Imitate `item-stats` with `include_item_ids`: the players who bought Express Shot hold enough
 * matches; any other item is the item alone in a few matches (the review then falls back).
 *
 * @param includeItemId - The item asked for.
 * @returns The rows.
 */
export function createStyleRatesFixture(includeItemId: number): RawItemRateRow[] {
  if (includeItemId === FIXTURE_EXPRESS_SHOT_ID) {
    return rowsOf(STYLE_MATCHES, GUN_STYLE_RATES);
  }
  return [
    {
      item_id: includeItemId,
      bucket: 0,
      matches: RARE_STYLE_MATCHES,
      wins: 60,
      losses: 60,
      avg_buy_time_s: 1_200,
    },
  ];
}

/** The parts of a seat of the generator that the showcase reads and changes. */
interface ShowcaseSeat {
  readonly slot: number;
  readonly team: number;
  readonly heroId: number;
  readonly tracked: boolean;
}

/** The parts of a death of the generator that the showcase reads and changes. */
interface ShowcaseDeath {
  readonly victim: number;
  readonly killer: number;
  readonly timeS: number;
}

/**
 * Give the Vindicta and the Victor of the showcase to the third and fourth enemies.
 *
 * @param seats - The seats as drawn, ordered by slot.
 * @returns The seats with the two heroes changed.
 */
export function showcaseSeats<Seat extends ShowcaseSeat>(seats: readonly Seat[]): Seat[] {
  const trackedTeam = seats.find((seat) => seat.tracked)?.team;
  const enemies = seats.filter((seat) => seat.team !== trackedTeam).map((seat) => seat.slot);
  const vindictaSlot = enemies[2];
  const victorSlot = enemies[3];
  return seats.map((seat) => {
    if (seat.slot === vindictaSlot) {
      return { ...seat, heroId: SHOWCASE_VINDICTA_ID };
    }
    return seat.slot === victorSlot ? { ...seat, heroId: SHOWCASE_VICTOR_ID } : seat;
  });
}

/**
 * Make the Vindicta of the showcase fed: she dies only once, at her last death, and makes the
 * first kills of the tracked team (in place of the enemies who made them), up to
 * {@link VINDICTA_KILLS} in all.
 *
 * @param deaths - The deaths as drawn; replaced in place, in the same order (each replacement
 *   spreads the drawn death, so it keeps every field of the generator's).
 * @param seats - The seats, the Vindicta among them.
 */
export function showcaseDeaths(deaths: ShowcaseDeath[], seats: readonly ShowcaseSeat[]): void {
  const vindicta = seats.find((seat) => seat.heroId === SHOWCASE_VINDICTA_ID);
  const trackedTeam = seats.find((seat) => seat.tracked)?.team;
  if (vindicta === undefined || trackedTeam === undefined) {
    return;
  }
  const teamOf = new Map(seats.map((seat) => [seat.slot, seat.team]));
  // Her deaths: only the last one stays.
  const ownDeaths = deaths.filter((death) => death.victim === vindicta.slot);
  const lastOwn = ownDeaths.at(-1);
  for (let index = deaths.length - 1; index >= 0; index -= 1) {
    const death = deaths[index];
    if (death?.victim === vindicta.slot && death !== lastOwn) {
      deaths.splice(index, 1);
    }
  }
  // Her kills: the first deaths of the tracked team that an enemy made, in time order.
  let kills = deaths.filter((death) => death.killer === vindicta.slot).length;
  const order = deaths
    .map((death, index) => ({ death, index }))
    .toSorted((first, second) => first.death.timeS - second.death.timeS);
  for (const { death, index } of order) {
    if (kills >= VINDICTA_KILLS) {
      break;
    }
    const killerTeam = teamOf.get(death.killer);
    if (
      teamOf.get(death.victim) === trackedTeam &&
      killerTeam !== undefined &&
      killerTeam !== trackedTeam &&
      death.killer !== vindicta.slot
    ) {
      deaths[index] = { ...death, killer: vindicta.slot };
      kills += 1;
    }
  }
}

/** The parts of a player of the detail the showcase reads and changes. */
interface ShowcasePlayer {
  readonly account_id: number;
  readonly team: number;
  readonly hero_id: number;
  readonly stats: readonly Readonly<Record<string, number>>[];
  readonly items: readonly object[];
}

/**
 * Scale a counter of every snapshot so that its last value is `final`.
 *
 * @param stats - The snapshots of a player.
 * @param stat - The counter.
 * @param final - Its value at the last snapshot.
 * @returns The snapshots with the counter scaled.
 */
function scaleCounter<Snapshot extends Readonly<Record<string, number>>>(
  stats: readonly Snapshot[],
  stat: string,
  final: number,
): Snapshot[] {
  const last = stats.at(-1)?.[stat] ?? 0;
  return stats.map((snapshot) => ({
    ...snapshot,
    [stat]: last === 0 ? 0 : Math.round(((snapshot[stat] ?? 0) * final) / last),
  }));
}

/**
 * A shop item entry of `items[]`, kept to the end of the match.
 *
 * @param name - The item's English name.
 * @param gameTimeS - When it was bought.
 * @returns The entry.
 */
function shopEntry(name: string, gameTimeS: number) {
  return {
    item_id: itemId(name),
    game_time_s: gameTimeS,
    upgrade_id: 1,
    sold_time_s: 0,
    flags: 0,
    imbued_ability_id: 0,
    upgrade_info: 1 << 16,
  };
}

/** The inventory holds at most twelve shop items at once. */
const INVENTORY_SIZE = 12;

/**
 * Items that deal no damage, which the showcase may sell to make room: selling them changes no
 * damage source of the matrix.
 */
const SELLABLE_ITEM_NAMES: readonly string[] = [
  'Battle Vest',
  "Enchanter's Emblem",
  'Spirit Shielding',
  'Bullet Resilience',
  'Spirit Resilience',
  'Dispel Magic',
  'Spellbreaker',
  'Witchmail',
  'Indomitable',
  'Colossus',
  'Reactive Barrier',
];

/** A raw entry of `items[]`, as the generator and {@link shopEntry} write them. */
interface RawEntry {
  readonly item_id: number;
  readonly game_time_s: number;
  readonly upgrade_id: number;
  readonly sold_time_s?: number | null;
  readonly flags?: number | null;
}

/**
 * Add a purchase to a player's items, in time order, making room when the inventory is full: the
 * earliest item that deals no damage and is still kept is sold at the time of the purchase.
 *
 * @param items - The player's entries, in time order.
 * @param name - The item bought.
 * @param timeS - When.
 * @returns The entries with the purchase.
 */
function withPurchase<Entry extends object>(
  items: readonly Entry[],
  name: string,
  timeS: number,
): Entry[] {
  const entries = items as readonly (Entry & RawEntry)[];
  const isKept = (entry: RawEntry) => entry.upgrade_id === 1 && (entry.sold_time_s ?? 0) === 0;
  const sellable = new Set(SELLABLE_ITEM_NAMES.map(itemId));
  let changed = [...entries];
  if (changed.filter(isKept).length >= INVENTORY_SIZE) {
    const sold = changed.find(
      (entry) => isKept(entry) && sellable.has(entry.item_id) && entry.game_time_s < timeS,
    );
    changed = changed.map((entry) =>
      entry === sold ? { ...entry, sold_time_s: timeS, flags: 0 } : entry,
    );
  }
  const purchase = shopEntry(name, timeS) as unknown as Entry & RawEntry;
  const at = changed.findIndex((entry) => entry.game_time_s > timeS);
  if (at === -1) {
    changed.push(purchase);
  } else {
    changed.splice(at, 0, purchase);
  }
  return changed;
}

/**
 * Finish the showcase on the players of the detail: the Vindicta takes little damage, the Victor
 * heals a lot, Paige buys Weapon Shielding late.
 *
 * @param players - The players of the detail.
 * @param trackedAccountId - The tracked account.
 * @returns The players with those changes.
 */
export function applyPurchaseShowcase<Player extends ShowcasePlayer>(
  players: readonly Player[],
  trackedAccountId: number,
): Player[] {
  const paige = players.find((player) => player.account_id === trackedAccountId);
  if (paige === undefined) {
    return [...players];
  }
  return players.map((player): Player => {
    if (player.hero_id === SHOWCASE_VINDICTA_ID && player.team !== paige.team) {
      return {
        ...player,
        stats: scaleCounter(player.stats, 'player_damage_taken', VINDICTA_DAMAGE_TAKEN),
      };
    }
    if (player.hero_id === SHOWCASE_VICTOR_ID) {
      const healing = scaleCounter(player.stats, 'player_healing', VICTOR_HEALING);
      return { ...player, stats: scaleCounter(healing, 'self_healing', VICTOR_HEALING / 4) };
    }
    if (player === paige) {
      return {
        ...player,
        items: withPurchase(player.items, 'Weapon Shielding', PAIGE_WEAPON_SHIELDING_S),
      };
    }
    return player;
  });
}
