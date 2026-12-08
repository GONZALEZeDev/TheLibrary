/**
 * The cards of the shop items, as the game shows them on hover, read out of the item catalogue
 * (`GET /v1/assets/items` in the language of the UI).
 *
 * The card of an item is a list of sections (`tooltip_sections`):
 * - an `innate` one, the bonuses the item always gives (`+10% Bullet Resist`), one per line;
 * - a `passive` or `active` one, with the description of the effect, its cooldown in the header,
 *   small values under the text (duration, range) and highlighted boxes (`325 Barrier`), sometimes
 *   with the status effects it applies;
 * - rarely a section without a type, read as `other`.
 *
 * Each section names its values by key; the values themselves (number, label, unit, icon) are in the
 * `properties` of the item. The texts come in the language of the answer; the name of the item is
 * not kept here, as the app always shows the English one, from the English catalogue.
 *
 * This module is lenient on purpose: an entry, a section or a value it cannot read is skipped, and
 * the others stay usable. Only a body that is not even a list is an error.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import { AppError } from '../errors/app-error';
import { describeFirstIssue } from '../errors/first-issue';
import { assetImageUrl, ASSET_IMAGE_ORIGIN } from './assets.schema';

/** One value of a card: a bonus, a duration, a highlighted box. */
export interface TooltipValue {
  /** The key of the property in the game data (`BulletResist`). */
  readonly key: string;
  /** The label in the language of the answer, or `null` when the game gives none. */
  readonly label: string | null;
  /** The value as the game writes it, with its sign and unit (`+10%`, `55s`, `30m`). */
  readonly value: string;
  /** The icon of the value, on the asset bucket, or `null`. */
  readonly iconUrl: string | null;
  /** Whether the value only applies under a condition (the game writes "Conditional" under it). */
  readonly conditional: boolean;
}

/** A status effect a section puts forward (Silence, Stun), with its icon. */
export interface TooltipStatus {
  /** Its name in the language of the answer. */
  readonly label: string;
  /** Its icon, on the asset bucket, or `null`. */
  readonly iconUrl: string | null;
}

/** The kinds of section of a card. */
export const TOOLTIP_SECTION_KINDS = ['innate', 'passive', 'active', 'other'] as const;

/** The kind of a section of a card. */
export type TooltipSectionKind = (typeof TOOLTIP_SECTION_KINDS)[number];

/** One section of a card. */
export interface TooltipSection {
  readonly kind: TooltipSectionKind;
  /** The description, as game markup (rendered by the UI from its safe nodes), or `null`. */
  readonly description: string | null;
  /** The cooldown the game writes in the header of the section, or `null`. */
  readonly cooldown: TooltipValue | null;
  /** The plain values: the lines of an innate section, the small values under a description. */
  readonly stats: readonly TooltipValue[];
  /** The values the game puts forward: emphasised lines, or boxes under a description. */
  readonly highlights: readonly TooltipValue[];
  /** The status effects the section applies. */
  readonly statuses: readonly TooltipStatus[];
}

/** The card of one shop item. */
export interface ItemTooltip {
  /** The item, by its id in the item catalogue. */
  readonly itemId: number;
  /** The sections, in the order of the game. */
  readonly sections: readonly TooltipSection[];
}

/** The key of the cooldown, which the game writes in the header of a section. */
const COOLDOWN_KEY = 'AbilityCooldown';

/** The token of the game that asks for the sign of a positive value. */
const SIGN_TOKEN = '{s:sign}';

/** An image link the cache may keep: on the asset bucket, or none. */
const imageUrlSchema = z.string().startsWith(ASSET_IMAGE_ORIGIN).nullable();

/** Schema of a kept value; the cache of the cards checks what it reads back with it. */
const tooltipValueSchema = z.object({
  key: z.string().min(1),
  label: z.string().nullable(),
  value: z.string().min(1),
  iconUrl: imageUrlSchema,
  conditional: z.boolean(),
});

/**
 * Schema of a kept card. The annotation makes the compiler check that it describes an
 * {@link ItemTooltip}.
 */
export const itemTooltipSchema: z.ZodType<ItemTooltip> = z.object({
  itemId: z.int().positive(),
  sections: z.array(
    z.object({
      kind: z.enum(TOOLTIP_SECTION_KINDS),
      description: z.string().nullable(),
      cooldown: tooltipValueSchema.nullable(),
      stats: z.array(tooltipValueSchema),
      highlights: z.array(tooltipValueSchema),
      statuses: z.array(z.object({ label: z.string().min(1), iconUrl: imageUrlSchema })),
    }),
  ),
});

/** A list of property keys of a section: any odd element reads as no key. */
const keyListSchema = z
  .array(z.unknown())
  .optional()
  .catch(undefined)
  .transform((keys) =>
    (keys ?? []).filter((key): key is string => typeof key === 'string' && key !== ''),
  );

/** An optional text: anything that is not a string reads as absent. */
const optionalText = z.string().optional().catch(undefined);

/** One property of the item, as deadlock-api gives it (only the fields the card uses). */
const rawPropertySchema = z.looseObject({
  value: z.union([z.string(), z.number()]).transform(String),
  label: optionalText,
  prefix: optionalText,
  postfix: optionalText,
  icon: z.unknown().optional(),
  conditional: z.boolean().optional().catch(undefined),
});

/** A status effect a section puts forward, as deadlock-api gives it. */
const rawStatusSchema = z.looseObject({
  localized_name: z.string().min(1),
  icon: z.unknown().optional(),
});

/** One group of values of a section, as deadlock-api gives it. */
const rawAttributesSchema = z.looseObject({
  loc_string: optionalText,
  properties: keyListSchema,
  elevated_properties: keyListSchema,
  important_properties: keyListSchema,
  important_properties_with_icon: z.array(z.unknown()).optional().catch(undefined),
});

/** One section of a card, as deadlock-api gives it. */
const rawSectionSchema = z.looseObject({
  section_type: optionalText,
  section_attributes: z.array(z.unknown()).optional().catch(undefined),
});

/** One entry of the catalogue (only the fields the cards use). */
const rawEntrySchema = z.looseObject({
  id: z.int().positive(),
  type: z.string(),
  tooltip_sections: z.array(z.unknown()).optional().catch(undefined),
  properties: z.record(z.string(), z.unknown()).optional().catch(undefined),
});

/** The body of the answer: a list of anything, each entry being read on its own. */
const bodySchema = z.array(z.unknown());

/**
 * Write a value as the game does: its number, its sign when the game asks for one, and its unit.
 *
 * @param raw - The value as the API gives it (`"10"`, `"30m"`, `"2.0"`).
 * @param prefix - The prefix of the property; `{s:sign}` asks for a `+` before a positive value.
 * @param postfix - The unit of the property (`" %"`, `" s"`), if any.
 * @returns The value (`+10%`, `30m`), or `null` for a zero, which the game leaves out of its cards.
 *   A value that does not start with a number is kept as it is.
 */
export function formatTooltipValue(
  raw: string,
  prefix: string | undefined,
  postfix: string | undefined,
): string | null {
  const number = Number.parseFloat(raw);
  if (Number.isNaN(number)) {
    return raw;
  }
  if (number === 0) {
    return null;
  }
  const sign = prefix?.includes(SIGN_TOKEN) === true && number > 0 ? '+' : '';
  return `${sign}${String(number)}${(postfix ?? '').trim()}`;
}

/**
 * Read one value of a section out of the properties of the item.
 *
 * @param key - The key the section names.
 * @param properties - The properties of the item.
 * @returns The value, or `null` when the item has no readable property of that key, or its value is
 *   zero.
 */
function readValue(
  key: string,
  properties: Readonly<Record<string, unknown>>,
): TooltipValue | null {
  const property = rawPropertySchema.safeParse(properties[key]);
  if (!property.success) {
    return null;
  }
  const { value, label, prefix, postfix, icon, conditional } = property.data;
  const formatted = formatTooltipValue(value, prefix, postfix);
  if (formatted === null) {
    return null;
  }
  return {
    key,
    label: label === undefined || label === '' ? null : label,
    value: formatted,
    iconUrl: assetImageUrl(icon),
    conditional: conditional === true,
  };
}

/**
 * Read the values of a list of keys, skipping those that cannot be read.
 *
 * @param keys - The keys, in order.
 * @param properties - The properties of the item.
 * @returns The values, in order.
 */
function readValues(
  keys: readonly string[],
  properties: Readonly<Record<string, unknown>>,
): TooltipValue[] {
  return keys.flatMap((key) => {
    const value = readValue(key, properties);
    return value === null ? [] : [value];
  });
}

/**
 * The kind of a section, from its type.
 *
 * @param type - The `section_type`, if any.
 * @returns The kind; `other` for a type the app does not know, or none.
 */
function sectionKind(type: string | undefined): TooltipSectionKind {
  return type === 'innate' || type === 'passive' || type === 'active' ? type : 'other';
}

/**
 * Read one section of a card: its groups of values are put together, in order.
 *
 * @param element - The raw section.
 * @param properties - The properties of the item.
 * @returns The section, or `null` when it cannot be read.
 */
function readSection(
  element: unknown,
  properties: Readonly<Record<string, unknown>>,
): TooltipSection | null {
  const section = rawSectionSchema.safeParse(element);
  if (!section.success) {
    return null;
  }
  const descriptions: string[] = [];
  const statKeys: string[] = [];
  const highlightKeys: string[] = [];
  const statuses: TooltipStatus[] = [];
  for (const rawAttributes of section.data.section_attributes ?? []) {
    const attributes = rawAttributesSchema.safeParse(rawAttributes);
    if (!attributes.success) {
      continue;
    }
    const group = attributes.data;
    if (group.loc_string !== undefined && group.loc_string.trim() !== '') {
      descriptions.push(group.loc_string);
    }
    statKeys.push(...group.properties);
    highlightKeys.push(...group.elevated_properties, ...group.important_properties);
    for (const rawStatus of group.important_properties_with_icon ?? []) {
      const status = rawStatusSchema.safeParse(rawStatus);
      if (status.success) {
        statuses.push({
          label: status.data.localized_name,
          iconUrl: assetImageUrl(status.data.icon),
        });
      }
    }
  }
  // The cooldown leaves the plain values: the game writes it in the header of the section.
  const stats = readValues(statKeys, properties);
  const cooldown = stats.find((stat) => stat.key === COOLDOWN_KEY) ?? null;
  return {
    kind: sectionKind(section.data.section_type),
    description: descriptions.length === 0 ? null : descriptions.join('<br>'),
    cooldown,
    stats: stats.filter((stat) => stat.key !== COOLDOWN_KEY),
    highlights: readValues(highlightKeys, properties),
    statuses,
  };
}

/**
 * Read the cards of the shop items out of the item catalogue.
 *
 * @param body - The parsed JSON body of the response.
 * @returns The card of each readable shop item (`type` `upgrade`), in the order of the body. An
 *   entry, a section or a value that cannot be read is skipped.
 * @throws AppError of kind `invalid_payload` when the body is not an array (the context `issue` is
 *   `<path>: <code>` of the first problem, never a value of the payload).
 */
export function parseItemTooltips(body: unknown): ItemTooltip[] {
  const entries = bodySchema.safeParse(body);
  if (!entries.success) {
    throw new AppError('invalid_payload', 'The item cards are invalid', {
      context: { issue: describeFirstIssue(entries.error) },
    });
  }
  return entries.data.flatMap((element) => {
    const entry = rawEntrySchema.safeParse(element);
    if (!entry.success || entry.data.type !== 'upgrade') {
      return [];
    }
    const properties = entry.data.properties ?? {};
    const sections = (entry.data.tooltip_sections ?? []).flatMap((section) => {
      const read = readSection(section, properties);
      return read === null ? [] : [read];
    });
    return [{ itemId: entry.data.id, sections }];
  });
}
