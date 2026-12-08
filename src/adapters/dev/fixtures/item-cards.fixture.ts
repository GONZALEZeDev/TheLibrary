/**
 * The cards of the shop items of the fixture catalogue (`tooltip_sections` and `properties`), in the
 * shape deadlock-api gives them, in English and in French: what the Builds tab shows on hover of an
 * item in the development app.
 *
 * The real cards are long and different for every item; these are made up from the slot, the tier
 * and the tags of the item, so that every card has the parts the app draws: an innate bonus, a
 * passive or active section with its description, a cooldown for an active item, a value under the
 * text and a highlighted box (conditional for an active item).
 *
 * @packageDocumentation
 */
import { ASSET_IMAGE_ORIGIN } from '../../../core/deadlock-api/assets.schema';

/** The languages of the fixture catalogue, as deadlock-api names them. */
export type FixtureLanguage = 'english' | 'french';

/** What a card is made from: the slot, the tier and the tags of the item. */
export interface CardSpec {
  readonly name: string;
  readonly slot: 'weapon' | 'vitality' | 'spirit';
  readonly tier: number;
  readonly active?: true;
  readonly imbue?: true;
}

/** The card of a shop item, as deadlock-api gives it. */
export interface RawItemCard {
  readonly tooltip_sections: readonly unknown[];
  readonly properties: Readonly<Record<string, unknown>>;
}

/** The folder of the property icons on the asset bucket. */
const ICONS = `${ASSET_IMAGE_ORIGIN}assets-api-res/icons/icons/properties`;

/** The innate bonus of each slot: its key, labels, unit and value per tier. */
const SLOT_BONUSES = {
  weapon: {
    key: 'BaseAttackDamagePercent',
    english: 'Weapon Damage',
    french: 'Dégâts des armes',
    postfix: ' %',
    perTier: 6,
  },
  vitality: {
    key: 'BonusHealth',
    english: 'Bonus Health',
    french: 'PV bonus',
    postfix: '',
    perTier: 50,
  },
  spirit: {
    key: 'TechPower',
    english: 'Spirit Power',
    french: 'Pouvoir spirituel',
    postfix: '',
    perTier: 4,
  },
} as const;

/** The other labels of the cards, by language. */
const LABELS = {
  english: { cooldown: 'Cooldown', duration: 'Duration', strength: 'Effect Strength' },
  french: {
    cooldown: 'Temps de récupération',
    duration: 'Durée',
    strength: "Puissance de l'effet",
  },
} as const;

/**
 * The description of the effect of an item, in a language.
 *
 * @param spec - The item.
 * @param language - The language.
 * @returns The markup, with a highlighted part as the game writes it.
 */
function description(spec: CardSpec, language: FixtureLanguage): string {
  if (spec.active === true) {
    return language === 'french'
      ? `Accorde à une cible l'effet de <span class="highlight">${spec.name}</span>.`
      : `Grants a target the effect of <span class="highlight">${spec.name}</span>.`;
  }
  if (spec.imbue === true) {
    return language === 'french'
      ? 'Imprègne une capacité pour <span class="highlight">l’améliorer</span>.'
      : 'Imbues an ability to <span class="highlight">improve it</span>.';
  }
  return language === 'french'
    ? `Renforce votre <span class="highlight">build</span> pendant les combats.`
    : `Strengthens your <span class="highlight">build</span> in fights.`;
}

/**
 * The card of a shop item of the fixtures, in a language.
 *
 * @param spec - The item.
 * @param language - The language of the texts.
 * @returns Its sections and properties, in the shape of the API.
 */
export function itemCard(spec: CardSpec, language: FixtureLanguage): RawItemCard {
  const bonus = SLOT_BONUSES[spec.slot];
  const labels = LABELS[language];
  const active = spec.active === true;
  return {
    tooltip_sections: [
      {
        section_type: 'innate',
        section_attributes: [{ properties: [], elevated_properties: [bonus.key] }],
      },
      {
        section_type: active ? 'active' : 'passive',
        section_attributes: [
          {
            loc_string: description(spec, language),
            properties: active ? ['AbilityCooldown', 'AbilityDuration'] : ['AbilityDuration'],
            important_properties: ['EffectStrength'],
          },
        ],
      },
    ],
    properties: {
      [bonus.key]: {
        value: String(bonus.perTier * spec.tier),
        label: bonus[language],
        prefix: '{s:sign}',
        postfix: bonus.postfix,
      },
      AbilityCooldown: {
        value: String(20 + 10 * spec.tier),
        label: labels.cooldown,
        postfix: ' s',
        icon: `${ICONS}/cooldown.svg`,
      },
      AbilityDuration: {
        value: String(2 + spec.tier),
        label: labels.duration,
        postfix: ' s',
        icon: `${ICONS}/duration.svg`,
      },
      EffectStrength: {
        value: String(75 * spec.tier),
        label: labels.strength,
        icon: `${ICONS}/armor_alt.svg`,
        conditional: active,
      },
    },
  };
}
