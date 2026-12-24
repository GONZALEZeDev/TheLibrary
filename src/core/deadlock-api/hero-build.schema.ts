/**
 * Validation of one hero build as deadlock-api serves it (`GET /v1/builds?hero_id=…&build_id=…`).
 *
 * A build is what a player publishes in the game: a name, a description, and categories of items
 * (each with a title, sometimes a short description, and an "optional" flag). Each item may carry a
 * note of its author and, for an item that imbues an ability, the ability the author chose. Every
 * text is the author's own, in the author's language: none is translated.
 *
 * Build ids are only unique for a hero, so the request names the hero, and an answer whose build is
 * for another hero is treated as no build at all.
 *
 * A build also holds the order its author spends the ability points in, as a list of changes, one
 * per point. Many builds hold more changes than a hero has points (30 to 40 for 16): a first full
 * order, then what is left of other ones. The first is the one that counts. Checked on 2026-12-24
 * on the 30 most played builds of Paige, whose first 16 changes always make a full order, and on the
 * matches of the builds whose two orders differ, where the players follow the first.
 *
 * This module is lenient where it can be: an item or a category it cannot read is skipped, and an
 * odd optional field reads as "none". The build itself must be readable, or the answer is an error.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import type { HeroId } from '../domain/hero';
import { AppError } from '../errors/app-error';
import { describeFirstIssue } from '../errors/first-issue';

/** One item of a build category. */
export interface HeroBuildMod {
  /** The item, by its id in the item catalogue (the build calls it `ability_id`). */
  readonly itemId: number;
  /** The author's note on the item, or `null` when there is none. */
  readonly note: string | null;
  /** The ability the author chose to imbue with the item, by its id, or `null` when none. */
  readonly imbueTargetId: number | null;
}

/** One category of a build: a titled group of items. */
export interface HeroBuildCategory {
  /** The title, as written (it may be a game token such as `#Citadel_HeroBuilds_EarlyGame`). */
  readonly name: string;
  /** The short description under the title, or `null` when there is none. */
  readonly description: string | null;
  /** Whether the author marked the category as optional. */
  readonly optional: boolean;
  /** The items, in the author's order. */
  readonly mods: readonly HeroBuildMod[];
}

/** One build of a hero, reduced to what the Builds tab shows. */
export interface HeroBuild {
  /** The build, as deadlock-api numbers it (unique for a hero only). */
  readonly buildId: number;
  /** The name, as written. */
  readonly name: string;
  /**
   * The Steam account of the author (the build calls it `author_account_id`), or `null` when the
   * answer gives none. Its persona name is asked for separately, for the few builds the page shows.
   */
  readonly authorAccountId: number | null;
  /** The author's description, or `null` when there is none. */
  readonly description: string | null;
  /** The version of the build: it grows each time the author saves it. */
  readonly version: number;
  /** When the build was last saved, in Unix seconds, or `null` when unknown. */
  readonly lastUpdatedUnixS: number | null;
  /** The categories, in the author's order. */
  readonly categories: readonly HeroBuildCategory[];
  /**
   * The order the author spends the ability points in: the ability of each point, by its id in the
   * item catalogue. The first point of an ability unlocks it, the next three upgrade it. Empty when
   * the author gave no order.
   */
  readonly abilityOrder: readonly number[];
}

/** The points an ability takes: its unlock, then its three upgrades. */
const POINTS_PER_ABILITY = 4;

/** The points of a full order: four abilities, {@link POINTS_PER_ABILITY} each. */
const FULL_ORDER_POINTS = 4 * POINTS_PER_ABILITY;

/**
 * Schema of a {@link HeroBuild} the app made itself: the cache of the Builds page checks what it
 * reads back with it. The annotation makes the compiler check that it describes a `HeroBuild`.
 */
export const heroBuildSchema: z.ZodType<HeroBuild> = z.object({
  buildId: z.int().nonnegative(),
  name: z.string(),
  authorAccountId: z.int().positive().nullable(),
  description: z.string().nullable(),
  version: z.int().nonnegative(),
  lastUpdatedUnixS: z.int().nullable(),
  categories: z.array(
    z.object({
      name: z.string(),
      description: z.string().nullable(),
      optional: z.boolean(),
      mods: z.array(
        z.object({
          itemId: z.int().nonnegative(),
          note: z.string().nullable(),
          imbueTargetId: z.int().positive().nullable(),
        }),
      ),
    }),
  ),
  abilityOrder: z.array(z.int().positive()),
});

/**
 * An optional text of the author: a non-blank string, trimmed, or `null` for anything else (absent,
 * `null`, blank or of another type). Zod 4 requires the key of a bare `z.unknown()` field, hence the
 * `optional()`.
 */
const optionalTextSchema = z
  .unknown()
  .optional()
  .transform((value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null));

/** One item of a category, as the API gives it (only the fields the app uses). */
const rawModSchema = z.looseObject({
  ability_id: z.int().nonnegative(),
  annotation: optionalTextSchema,
  // 0 and `null` both mean "no target": only a positive id names an ability.
  imbue_target_ability_id: z
    .unknown()
    .optional()
    .transform((value) =>
      typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null,
    ),
});

/**
 * One category, as the API gives it. Its items are read one by one afterwards, so that an odd item
 * does not cost the whole category.
 */
const rawCategorySchema = z.looseObject({
  name: z.string(),
  description: optionalTextSchema,
  optional: z.boolean().nullable().catch(null),
  mods: z.array(z.unknown()).nullable().catch(null),
});

/** The build of an entry, as the API gives it. Its categories are read one by one afterwards. */
const rawBuildSchema = z.looseObject({
  hero_id: z.int().nonnegative(),
  hero_build_id: z.int().nonnegative(),
  name: z.string(),
  // Absent, 0 or odd: no author to name, never an unreadable build.
  author_account_id: z.int().positive().nullable().catch(null),
  description: optionalTextSchema,
  version: z.int().nonnegative(),
  last_updated_timestamp: z.int().nullable().catch(null),
  details: z.looseObject({
    mod_categories: z.array(z.unknown()),
    // Absent, `null` or odd: a build without an order, never an unreadable build.
    ability_order: z
      .looseObject({ currency_changes: z.array(z.unknown()) })
      .nullable()
      .catch(null),
  }),
});

/** One change of the ability order: a point spent on an ability (only the field the app uses). */
const rawAbilityChangeSchema = z.looseObject({ ability_id: z.int().positive() });

/** One entry of the answer: the build, plus counters (favourites, reports) the app does not read. */
const rawEntrySchema = z.looseObject({ hero_build: rawBuildSchema });

/** The body of the answer: a list of entries, of which only the first is read. */
const bodySchema = z.array(z.unknown());

/**
 * Throw the error of an answer that holds no readable build.
 *
 * @param error - What the schema reported.
 * @throws AppError of kind `invalid_payload`, whose context `issue` is `<path>: <code>` of the first
 *   problem, never a value of the payload.
 */
function invalidBuild(error: z.ZodError): never {
  throw new AppError('invalid_payload', 'The build is invalid', {
    context: { issue: describeFirstIssue(error) },
  });
}

/**
 * Read one category, skipping the items it cannot read.
 *
 * @param element - A raw category.
 * @returns The category, or `null` when it cannot be read (no title, say).
 */
function readCategory(element: unknown): HeroBuildCategory | null {
  const category = rawCategorySchema.safeParse(element);
  if (!category.success) {
    return null;
  }
  const mods: HeroBuildMod[] = [];
  for (const rawMod of category.data.mods ?? []) {
    const mod = rawModSchema.safeParse(rawMod);
    // An item that cannot be read is skipped: the rest of the category stays usable.
    if (mod.success) {
      mods.push({
        itemId: mod.data.ability_id,
        note: mod.data.annotation,
        imbueTargetId: mod.data.imbue_target_ability_id,
      });
    }
  }
  return {
    name: category.data.name,
    description: category.data.description,
    optional: category.data.optional === true,
    mods,
  };
}

/**
 * Read the ability order of the author: the first full order of the list, see the module comment.
 *
 * @param changes - The raw changes, in order.
 * @returns The ability of each point. A change that cannot be read, and a point past the last
 *   upgrade of its ability, are skipped.
 */
function readAbilityOrder(changes: readonly unknown[]): readonly number[] {
  const order: number[] = [];
  for (const rawChange of changes) {
    if (order.length === FULL_ORDER_POINTS) {
      break;
    }
    const change = rawAbilityChangeSchema.safeParse(rawChange);
    if (!change.success) {
      continue;
    }
    const { ability_id: abilityId } = change.data;
    if (order.filter((spentOn) => spentOn === abilityId).length < POINTS_PER_ABILITY) {
      order.push(abilityId);
    }
  }
  return order;
}

/**
 * Read a build out of the answer of deadlock-api.
 *
 * @param body - The parsed JSON body of the response.
 * @param heroId - The hero the build was asked for.
 * @returns The build, or `null` when the answer holds none (an empty list: the build was deleted or
 *   hidden) or when it is a build of another hero.
 * @throws AppError of kind `invalid_payload` when the body is not a list, or when its first entry
 *   holds no readable build.
 */
export function parseHeroBuild(body: unknown, heroId: HeroId): HeroBuild | null {
  const entries = bodySchema.safeParse(body);
  if (!entries.success) {
    return invalidBuild(entries.error);
  }
  const [first] = entries.data;
  if (first === undefined) {
    return null;
  }
  const entry = rawEntrySchema.safeParse(first);
  if (!entry.success) {
    return invalidBuild(entry.error);
  }
  const build = entry.data.hero_build;
  if (build.hero_id !== heroId) {
    return null;
  }
  return {
    buildId: build.hero_build_id,
    name: build.name,
    authorAccountId: build.author_account_id,
    description: build.description,
    version: build.version,
    lastUpdatedUnixS: build.last_updated_timestamp,
    categories: build.details.mod_categories
      .map(readCategory)
      .filter((category) => category !== null),
    abilityOrder: readAbilityOrder(build.details.ability_order?.currency_changes ?? []),
  };
}
