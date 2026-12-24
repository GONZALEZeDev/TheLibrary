/**
 * What deadlock-api answers about Paige's builds in the development app: the build statistics
 * (`GET /v1/analytics/hero-build-stats`), the builds themselves (`GET /v1/builds`) and the item
 * purchases without buckets (`GET /v1/analytics/item-stats`), in the shape of the real answers.
 *
 * The six ranked builds are made up, ids included (from 900,001), and each one exercises a part of
 * the Builds tab:
 * - the first copies the owner's screenshot of an in-game build, "Heal & Stun Paige - Dead
 *   Unlocked": two required categories, an optional "Testing" one, ACTIVE items and imbue items
 *   with the ability the author chose;
 * - the second was deleted since: deadlock-api answers an empty list, and the tab takes the next;
 * - the third uses the game's own category titles (`#Citadel_HeroBuilds_…`), which the app
 *   translates, and a description with a line break and markup that must show as plain text;
 * - the fourth gives a strict purchase order with no optional category;
 * - the fifth and sixth are short.
 *
 * The items are named, and their ids taken from the item catalogue of the fixtures, so that a build
 * and its catalogue always agree.
 *
 * @packageDocumentation
 */
import { PAIGE_HERO_ID } from '../../../core/domain/hero';
import { FIXTURE_ITEM_CATALOGUE, FIXTURE_PAIGE_ABILITY_IDS } from './assets.fixture';
import { createHeroSamplesFixture } from './analytics.fixture';

/** One row of the build statistics, as deadlock-api gives it. */
export interface RawHeroBuildStatsRow {
  readonly hero_id: number;
  readonly hero_build_id: number;
  readonly bucket: number;
  readonly wins: number;
  readonly losses: number;
  readonly matches: number;
  readonly players: number;
}

/** One item of a build category, as deadlock-api gives it. */
interface RawBuildMod {
  readonly ability_id: number;
  readonly annotation: string | null;
  readonly imbue_target_ability_id: number | null;
  readonly sell_priority: number | null;
  readonly required_flex_slots: number | null;
}

/** One category of a build, as deadlock-api gives it. */
interface RawBuildCategory {
  readonly name: string;
  readonly description: string | null;
  readonly optional: boolean | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly mods: readonly RawBuildMod[];
}

/** One point of the ability order of a build, as deadlock-api gives it. */
export interface RawAbilityChange {
  readonly ability_id: number;
  /** What the point is paid with: 2 for the unlock of an ability, 1 for an upgrade. */
  readonly currency_type: number;
  /** The cost, negative: 1 for an unlock, then 1, 2 and 5 for the upgrades. */
  readonly delta: number;
  readonly annotation: string | null;
}

/** One entry of the answer of `GET /v1/builds`, as deadlock-api gives it. */
export interface RawBuild {
  readonly hero_build: {
    readonly hero_id: number;
    readonly hero_build_id: number;
    readonly author_account_id: number;
    readonly last_updated_timestamp: number;
    readonly publish_timestamp: number;
    readonly name: string;
    readonly description: string | null;
    readonly language: number;
    readonly version: number;
    readonly origin_build_id: number;
    readonly tags: readonly number[];
    readonly details: {
      readonly mod_categories: readonly RawBuildCategory[];
      readonly ability_order: { readonly currency_changes: readonly RawAbilityChange[] };
    };
  };
  readonly num_favorites: number | null;
  readonly num_weekly_favorites: number | null;
  readonly num_ignores: number | null;
  readonly num_reports: number | null;
  readonly rollup_category: number | null;
}

/** One row of the item purchases without buckets, as deadlock-api gives it. */
export interface RawItemPurchasesRow {
  readonly item_id: number;
  readonly bucket: number;
  readonly wins: number;
  readonly losses: number;
  readonly matches: number;
  readonly players: number;
}

/** Paige's abilities, by name, for the imbue targets of the builds. */
const BOOKWYRM = FIXTURE_PAIGE_ABILITY_IDS[0];
const PLOT_ARMOR = FIXTURE_PAIGE_ABILITY_IDS[1];
const CAPTIVATING_READ = FIXTURE_PAIGE_ABILITY_IDS[2];

/**
 * The id of a shop item of the fixture catalogue.
 *
 * @param name - Its English name.
 * @returns Its id.
 * @throws Error when the catalogue has no such item: a build must only use items it knows.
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

/**
 * One item of a category.
 *
 * @param name - The item's English name.
 * @param note - The author's note, if any.
 * @param imbueTarget - The ability the author chose to imbue, if any.
 * @returns The raw item.
 */
function mod(
  name: string,
  note: string | null = null,
  imbueTarget: number | null = null,
): RawBuildMod {
  return {
    ability_id: itemId(name),
    annotation: note,
    // The real answers write "no target" as 0 or as null; both are used here.
    imbue_target_ability_id: imbueTarget ?? 0,
    sell_priority: null,
    required_flex_slots: null,
  };
}

/**
 * One category of a build.
 *
 * @param name - Its title.
 * @param mods - Its items, in order.
 * @param options - Its description and whether it is optional.
 * @param options.description - The short description under its title, if any.
 * @param options.optional - Whether the author marked it as optional.
 * @returns The raw category.
 */
function category(
  name: string,
  mods: readonly RawBuildMod[],
  options: { readonly description?: string; readonly optional?: boolean } = {},
): RawBuildCategory {
  return {
    name,
    description: options.description ?? null,
    optional: options.optional ?? null,
    width: 0,
    height: 0,
    mods,
  };
}

/** The account of the author of a fixture build: its id plus 7 000 000, far from any player of the fixtures. */
const AUTHOR_ACCOUNT_OFFSET = 7_000_000;

/** The order of a build that levels Bookwyrm first, as indexes of Paige's abilities. */
const DRAGON_ORDER = [1, 1, 2, 0, 0, 0, 3, 0, 2, 2, 3, 1, 1, 2, 3, 3] as const;

/** The order of a build that levels Plot Armor and Captivating Read first. */
const SUPPORT_ORDER = [1, 1, 2, 0, 1, 2, 3, 2, 2, 3, 1, 3, 3, 0, 0, 0] as const;

/** The cost of the unlock of an ability, then of its upgrades. */
const POINT_COSTS = [1, 1, 2, 5] as const;

/**
 * The ability order of a build. Like about half of the real builds, it holds the beginning of
 * another order after the full one, which the app must leave out.
 *
 * @param buildId - The build: the odd ones level Plot Armor first, the even ones Bookwyrm.
 * @returns The changes, in order.
 */
function abilityChanges(buildId: number): RawAbilityChange[] {
  const [order, leftover] =
    buildId % 2 === 0 ? [DRAGON_ORDER, SUPPORT_ORDER] : [SUPPORT_ORDER, DRAGON_ORDER];
  const changesOf = (points: readonly (0 | 1 | 2 | 3)[]) =>
    points.map((ability, index): RawAbilityChange => {
      const level = points.slice(0, index).filter((earlier) => earlier === ability).length;
      return {
        ability_id: FIXTURE_PAIGE_ABILITY_IDS[ability],
        currency_type: level === 0 ? 2 : 1,
        delta: -(POINT_COSTS[level] ?? 1),
        annotation: null,
      };
    });
  return [...changesOf(order), ...changesOf(leftover.slice(0, 10))];
}

/**
 * One build, wrapped as deadlock-api wraps it.
 *
 * @param buildId - Its id.
 * @param name - Its name.
 * @param description - Its description.
 * @param categories - Its categories.
 * @returns The raw entry.
 */
function build(
  buildId: number,
  name: string,
  description: string | null,
  categories: readonly RawBuildCategory[],
): RawBuild {
  return {
    hero_build: {
      hero_id: PAIGE_HERO_ID,
      hero_build_id: buildId,
      author_account_id: AUTHOR_ACCOUNT_OFFSET + buildId,
      last_updated_timestamp: 1_796_700_000,
      publish_timestamp: 1_790_000_000,
      name,
      description,
      language: 0,
      version: 12,
      origin_build_id: 0,
      tags: [],
      details: {
        mod_categories: categories,
        ability_order: { currency_changes: abilityChanges(buildId) },
      },
    },
    num_favorites: null,
    num_weekly_favorites: null,
    num_ignores: null,
    num_reports: null,
    rollup_category: null,
  };
}

/** The build of the owner's screenshot. */
const HEAL_AND_STUN = build(
  900_001,
  'Heal & Stun Paige - Dead Unlocked',
  'Heal your carry, root the diver, then shield whoever they jump.',
  [
    category('Early Game', [
      mod('Extra Spirit'),
      mod('Extra Stamina'),
      mod('Healing Rite', 'Cast it on your lane partner between trades'),
      mod('Guardian Ward'),
      mod('Mystic Expansion', 'Bigger circle, harder to walk out of', CAPTIVATING_READ),
      mod('Improved Spirit'),
      mod('Sprint Boots'),
      mod('Compress Cooldown', null, PLOT_ARMOR),
      mod('Trophy Collector', 'Only if your lane is winning'),
    ]),
    category(
      'Mid Game',
      [
        mod('Superior Cooldown'),
        mod('Healing Nova'),
        mod('Duration Extender', 'Longer root for your team', CAPTIVATING_READ),
        mod('Healing Booster'),
        mod('Transcendent Cooldown'),
        mod('Healing Tempo'),
        mod('Divine Barrier'),
        mod('Rescue Beam'),
        mod('Superior Duration'),
        mod('Stamina Mastery'),
        mod('Boundless Spirit'),
      ],
      { description: 'Left to right, adapt the order to the fight' },
    ),
    category(
      'Testing',
      [
        mod('Curse'),
        mod('Scourge'),
        mod('Vortex Web'),
        mod('Knockdown'),
        mod('Decay'),
        mod('Bullet Resilience'),
        mod('Spirit Resilience'),
        mod('Spellbreaker'),
        mod('Healbane'),
        mod('Greater Expansion'),
        mod('Heroic Aura'),
      ],
      { optional: true },
    ),
  ],
);

/** A build with the game's own category titles and a description with markup. */
const DRAGON_SUPPORT = build(
  900_003,
  'PAIGE DRAGON SUPPORT [60% WR]',
  'Root them with Read, drag the dragon through.\nThe <b>not bold</b> part stays as typed.',
  [
    category('#Citadel_HeroBuilds_EarlyGame', [
      mod('High-Velocity Rounds'),
      mod('Guardian Ward', 'Half the cooldown on a teammate'),
      mod('Extra Charge', 'Two dragons in lane'),
      mod('Mystic Expansion', null, CAPTIVATING_READ),
    ]),
    category('#Citadel_HeroBuilds_MidGame', [
      mod('Compress Cooldown', 'A shield in every fight', PLOT_ARMOR),
      mod('Duration Extender', null, BOOKWYRM),
      mod('Superior Cooldown'),
      mod('Greater Expansion'),
      mod('Superior Duration'),
    ]),
    category('#Citadel_HeroBuilds_LateGame', [
      mod('Transcendent Cooldown'),
      mod('Boundless Spirit'),
      mod('Divine Barrier'),
    ]),
    category('Counters', [mod('Spellbreaker'), mod('Indomitable'), mod('Healbane')], {
      description: 'Only when the game asks',
      optional: true,
    }),
  ],
);

/** A build that gives a strict purchase order with no alternative. */
const STRICT_ORDER = build(900_004, 'Spirit Burst Paige - buy left to right', null, [
  category('Buy in this order', [
    mod('Extra Spirit'),
    mod('Mystic Expansion'),
    mod('Improved Spirit'),
    mod('Arcane Surge'),
    mod('Greater Expansion'),
    mod('Spirit Burn'),
    mod('Boundless Spirit'),
  ]),
]);

/** A short build for a sturdier Paige. */
const FRONTLINE = build(900_005, 'Frontline Paige', 'Stand in front and keep everyone up.', [
  category('Lane', [mod('Extra Stamina'), mod('Grit'), mod('Healing Rite')]),
  category('Core', [mod('Spirit Shielding'), mod('Rescue Beam'), mod('Colossus')]),
]);

/** A short build that leans on the gun. */
const GUN_PAIGE = build(900_006, 'Gun Paige', null, [
  category('Gun', [mod('High-Velocity Rounds'), mod('Opening Rounds'), mod('Express Shot')]),
]);

/** The id of the build deleted since: deadlock-api holds it no more. */
const DELETED_BUILD_ID = 900_002;

/** The builds deadlock-api still holds, by id. */
const BUILDS_BY_ID: ReadonlyMap<number, RawBuild> = new Map(
  [HEAL_AND_STUN, DRAGON_SUPPORT, STRICT_ORDER, FRONTLINE, GUN_PAIGE].map((entry) => [
    entry.hero_build.hero_build_id,
    entry,
  ]),
);

/**
 * One row of the build statistics.
 *
 * @param buildId - The build.
 * @param wins - Its matches won.
 * @param losses - Its matches lost.
 * @returns The raw row.
 */
function statsRow(buildId: number, wins: number, losses: number): RawHeroBuildStatsRow {
  return {
    hero_id: PAIGE_HERO_ID,
    hero_build_id: buildId,
    bucket: 0,
    wins,
    losses,
    matches: wins + losses,
    players: Math.round((wins + losses) * 0.45),
  };
}

/**
 * Imitate what deadlock-api answers to `GET /v1/analytics/hero-build-stats` for Paige: six builds,
 * not in order (the app sorts them), the deleted one second most played. The answer does not
 * depend on the period asked for.
 *
 * @returns The raw rows of the answer.
 */
export function createHeroBuildStatsFixture(): RawHeroBuildStatsRow[] {
  return [
    statsRow(900_005, 7_971, 5_839),
    statsRow(900_001, 15_631, 11_107),
    statsRow(DELETED_BUILD_ID, 13_488, 9_952),
    statsRow(900_003, 10_060, 7_657),
    statsRow(900_006, 5_961, 4_862),
    statsRow(900_004, 8_231, 6_804),
  ];
}

/**
 * The persona names of the authors of the fixture builds, invented for the demo. The author of Gun
 * Paige has none, to show a build whose author is not named.
 */
const AUTHOR_NAMES: ReadonlyMap<number, string> = new Map([
  [900_001 + AUTHOR_ACCOUNT_OFFSET, 'Inkwell'],
  [900_003 + AUTHOR_ACCOUNT_OFFSET, 'Margin Notes'],
  [900_004 + AUTHOR_ACCOUNT_OFFSET, 'Hardcover'],
  [900_005 + AUTHOR_ACCOUNT_OFFSET, 'Bookmark'],
]);

/**
 * Whether an account is the author of a fixture build: the Steam profile endpoint then answers with
 * the authors' profiles rather than with the player's own.
 *
 * @param accountId - The account.
 * @returns `true` for the author of any fixture build.
 */
export function isBuildAuthorFixture(accountId: number): boolean {
  return (
    BUILDS_BY_ID.has(accountId - AUTHOR_ACCOUNT_OFFSET) ||
    accountId === DELETED_BUILD_ID + AUTHOR_ACCOUNT_OFFSET
  );
}

/**
 * Imitate what deadlock-api answers to `GET /v1/players/steam?account_ids=…` for the authors of the
 * fixture builds: the profile of each author with a name, in the order asked.
 *
 * @param accountIds - The authors asked for.
 * @returns The profiles (only the fields the app reads, and the URL every profile has).
 */
export function createBuildAuthorProfilesFixture(accountIds: readonly number[]): unknown[] {
  return accountIds.flatMap((accountId) => {
    const name = AUTHOR_NAMES.get(accountId);
    return name === undefined
      ? []
      : [
          {
            account_id: accountId,
            personaname: name,
            avatar: null,
            avatarmedium: null,
            avatarfull: null,
          },
        ];
  });
}

/**
 * Imitate what deadlock-api answers to `GET /v1/builds?hero_id=67&build_id=…&only_latest=true`.
 *
 * @param buildId - The build asked for.
 * @returns A list of the build alone, or an empty list for a build deadlock-api does not hold (the
 *   deleted one, or any unknown id).
 */
export function createHeroBuildFixture(buildId: number): RawBuild[] {
  const entry = BUILDS_BY_ID.get(buildId);
  return entry === undefined ? [] : [entry];
}

/**
 * The share of Paige's matches each item of the popular items fixture is bought in: about twenty
 * items at 30 % or more, over the three slots, and a few below that the tab leaves out.
 */
const PICK_SHARES: readonly (readonly [string, number])[] = [
  ['Mystic Expansion', 0.84],
  ['Extra Charge', 0.78],
  ['Greater Expansion', 0.76],
  ['High-Velocity Rounds', 0.72],
  ['Superior Cooldown', 0.68],
  ['Guardian Ward', 0.67],
  ['Rapid Recharge', 0.63],
  ['Compress Cooldown', 0.63],
  ['Improved Spirit', 0.62],
  ['Opening Rounds', 0.61],
  ['Extra Spirit', 0.61],
  ['Grit', 0.59],
  ['Superior Duration', 0.56],
  ['Transcendent Cooldown', 0.52],
  ['Duration Extender', 0.48],
  ['Trophy Collector', 0.46],
  ['Boundless Spirit', 0.45],
  ['Divine Barrier', 0.39],
  ['Sprint Boots', 0.39],
  ['Healing Rite', 0.35],
  ['Spirit Resilience', 0.33],
  ['Rescue Beam', 0.31],
  ['Knockdown', 0.301],
  ['Vortex Web', 0.22],
  ['Curse', 0.12],
  ['Heroic Aura', 0.08],
];

/**
 * Imitate what deadlock-api answers to `GET /v1/analytics/item-stats` without a bucket for Paige:
 * one row per item, its matches a share of Paige's matches in the hero statistics of the fixtures,
 * so that the pick rates come out as {@link PICK_SHARES} says. The answer does not depend on the
 * period asked for.
 *
 * @returns The raw rows of the answer.
 */
export function createPopularItemsFixture(): RawItemPurchasesRow[] {
  const paige = createHeroSamplesFixture().find((row) => row.hero_id === PAIGE_HERO_ID);
  const heroMatches = paige?.matches ?? 0;
  return PICK_SHARES.map(([name, share]) => {
    const matches = Math.ceil(heroMatches * share);
    const wins = Math.round(matches * 0.55);
    return {
      item_id: itemId(name),
      bucket: 0,
      wins,
      losses: matches - wins,
      matches,
      players: Math.round(matches * 0.4),
    };
  });
}

/** One row of the item statistics by imbued ability, as deadlock-api gives it. */
export interface RawItemImbuesRow {
  readonly item_id: number;
  /** The ability the item was imbued into. */
  readonly bucket: number;
  readonly matches: number;
}

/** The share of the imbues of some items that went into each ability, close to the real ones. */
const IMBUE_SHARES: readonly (readonly [string, readonly (readonly [number, number])[]])[] = [
  [
    'Mystic Expansion',
    [
      [CAPTIVATING_READ, 0.73],
      [BOOKWYRM, 0.24],
      [PLOT_ARMOR, 0.03],
    ],
  ],
  [
    'Compress Cooldown',
    [
      [PLOT_ARMOR, 0.41],
      [BOOKWYRM, 0.35],
      [CAPTIVATING_READ, 0.24],
    ],
  ],
  [
    'Duration Extender',
    [
      [CAPTIVATING_READ, 0.62],
      [BOOKWYRM, 0.38],
    ],
  ],
];

/**
 * Imitate what deadlock-api answers to `GET /v1/analytics/item-stats` with `bucket=imbued_ability`
 * for Paige.
 *
 * @returns The raw rows of the answer (only the fields the app reads).
 */
export function createItemImbuesFixture(): RawItemImbuesRow[] {
  return IMBUE_SHARES.flatMap(([name, shares]) =>
    shares.map(([abilityId, share]) => ({
      item_id: itemId(name),
      bucket: abilityId,
      matches: Math.round(share * 10_000),
    })),
  );
}
