/**
 * Tests of the reading of the item cards out of the item catalogue (`GET /v1/assets/items`): the
 * sections of a shop item's card, their descriptions, their values and their highlighted boxes.
 *
 * The payloads copy the shape of the French answer of 2026-12-08 (Indomitable, Healing Rite and
 * Mystic Expansion), trimmed to the fields that matter.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { ASSET_IMAGE_ORIGIN } from './assets.schema';
import { formatTooltipValue, parseItemTooltips } from './item-tooltip.schema';

/** The folder of the property icons on the asset bucket. */
const ICONS = `${ASSET_IMAGE_ORIGIN}assets-api-res/icons/icons/properties`;

/** Indomitable, in French, as deadlock-api gives it. */
const INDOMITABLE = {
  id: 951866250,
  class_name: 'upgrade_auto_cleanse',
  name: 'Indomptable',
  type: 'upgrade',
  activation: 'passive',
  tooltip_sections: [
    {
      section_type: 'innate',
      section_attributes: [
        {
          properties: ['OutOfCombatHealthRegen'],
          elevated_properties: ['BulletResist', 'TechResist'],
        },
      ],
    },
    {
      section_type: 'passive',
      section_attributes: [
        {
          loc_string: 'La prochaine <span class="highlight">immobilisation</span> est purgée.',
          properties: ['AbilityCooldown', 'AbilityDuration'],
          important_properties: ['VexBarrierCombatBarrier'],
        },
      ],
    },
  ],
  properties: {
    AbilityCooldown: {
      value: '55',
      label: 'Temps de récupération',
      postfix: ' s',
      icon: `${ICONS}/cooldown.svg`,
    },
    AbilityDuration: { value: '10', label: 'Durée', postfix: ' s', icon: `${ICONS}/duration.svg` },
    BulletResist: {
      value: '10',
      label: 'Résistance aux balles',
      postfix: ' %',
      prefix: '{s:sign}',
    },
    TechResist: { value: '10', label: 'Résistance spirituelle', postfix: ' %', prefix: '{s:sign}' },
    OutOfCombatHealthRegen: { value: '0', label: 'Régénération en dehors du combat', postfix: '' },
    VexBarrierCombatBarrier: {
      value: '325',
      label: 'Protection',
      icon: `${ICONS}/armor_alt.svg`,
      conditional: true,
    },
  },
};

/** Healing Rite, an active item with a status-free card. */
const HEALING_RITE = {
  id: 1710079648,
  class_name: 'upgrade_healing_rite',
  name: 'Rite de guérison',
  type: 'upgrade',
  activation: 'press',
  tooltip_sections: [
    {
      section_type: 'active',
      section_attributes: [
        {
          loc_string: '<span class="highlight">Régénère les PV</span> de la cible.',
          properties: ['AbilityCooldown', 'RegenDuration', 'AbilityCastRange'],
          important_properties: ['TotalHealthRegen', 'BonusSprintSpeed'],
          important_properties_with_icon: [
            {
              name: 'StatusEffectEMP',
              icon: `${ICONS}/condition_silence.svg`,
              localized_name: 'Silence',
            },
          ],
        },
      ],
    },
  ],
  properties: {
    AbilityCooldown: { value: '70', label: 'Temps de récupération', postfix: ' s' },
    RegenDuration: { value: '20', label: 'Durée de régénération', postfix: ' s' },
    AbilityCastRange: { value: '30m', label: "Portée d'incantation", postfix: ' m' },
    TotalHealthRegen: { value: '300', label: 'Régénération de PV totale' },
    BonusSprintSpeed: {
      value: '2m',
      label: 'Vitesse de course',
      postfix: ' m',
      prefix: '{s:sign}',
    },
  },
};

describe('formatTooltipValue', () => {
  it('writes the value with its unit, and its sign when the game asks for one', () => {
    expect(formatTooltipValue('10', '{s:sign}', ' %')).toBe('+10%');
    expect(formatTooltipValue('55', undefined, ' s')).toBe('55s');
    expect(formatTooltipValue('30m', undefined, ' m')).toBe('30m');
    expect(formatTooltipValue('2.0', undefined, '')).toBe('2');
    expect(formatTooltipValue('-12', '{s:sign}', ' %')).toBe('-12%');
  });

  it('gives nothing for a zero, which the game leaves out', () => {
    expect(formatTooltipValue('0', '{s:sign}', ' %')).toBeNull();
    expect(formatTooltipValue('0.0', undefined, ' s')).toBeNull();
  });

  it('keeps a value that is not a number as it is', () => {
    expect(formatTooltipValue('x2', undefined, undefined)).toBe('x2');
  });
});

describe('parseItemTooltips', () => {
  it('reads the innate lines and the passive section of an item', () => {
    const [card] = parseItemTooltips([INDOMITABLE]);

    expect(card?.itemId).toBe(951866250);
    expect(card?.sections).toEqual([
      {
        kind: 'innate',
        description: null,
        cooldown: null,
        // The regeneration is zero: the game leaves it out.
        stats: [],
        highlights: [
          {
            key: 'BulletResist',
            label: 'Résistance aux balles',
            value: '+10%',
            iconUrl: null,
            conditional: false,
          },
          {
            key: 'TechResist',
            label: 'Résistance spirituelle',
            value: '+10%',
            iconUrl: null,
            conditional: false,
          },
        ],
        statuses: [],
      },
      {
        kind: 'passive',
        description: 'La prochaine <span class="highlight">immobilisation</span> est purgée.',
        cooldown: {
          key: 'AbilityCooldown',
          label: 'Temps de récupération',
          value: '55s',
          iconUrl: `${ICONS}/cooldown.svg`,
          conditional: false,
        },
        stats: [
          {
            key: 'AbilityDuration',
            label: 'Durée',
            value: '10s',
            iconUrl: `${ICONS}/duration.svg`,
            conditional: false,
          },
        ],
        highlights: [
          {
            key: 'VexBarrierCombatBarrier',
            label: 'Protection',
            value: '325',
            iconUrl: `${ICONS}/armor_alt.svg`,
            conditional: true,
          },
        ],
        statuses: [],
      },
    ]);
  });

  it('reads an active section, its boxes and the status effects it puts forward', () => {
    const [card] = parseItemTooltips([HEALING_RITE]);
    const [active] = card?.sections ?? [];

    expect(active?.kind).toBe('active');
    expect(active?.cooldown?.value).toBe('70s');
    expect(active?.stats.map((stat) => stat.value)).toEqual(['20s', '30m']);
    expect(active?.highlights.map((box) => box.value)).toEqual(['300', '+2m']);
    expect(active?.statuses).toEqual([
      { label: 'Silence', iconUrl: `${ICONS}/condition_silence.svg` },
    ]);
  });

  it('keeps the shop items only, and skips an entry or a property it cannot read', () => {
    const ability = { ...HEALING_RITE, id: 1, type: 'ability' };
    const broken = { ...INDOMITABLE, id: 'x' };
    const missingProperty = {
      ...HEALING_RITE,
      id: 2,
      tooltip_sections: [
        {
          section_type: 'active',
          section_attributes: [{ properties: ['Nowhere', 'RegenDuration'] }],
        },
      ],
    };

    const cards = parseItemTooltips([ability, broken, missingProperty]);

    expect(cards.map((card) => card.itemId)).toEqual([2]);
    expect(cards[0]?.sections[0]?.stats.map((stat) => stat.key)).toEqual(['RegenDuration']);
  });

  it('reads a section without a type as another section, and an image outside the bucket as none', () => {
    const [card] = parseItemTooltips([
      {
        ...INDOMITABLE,
        tooltip_sections: [{ section_attributes: [{ elevated_properties: ['AbilityDuration'] }] }],
        properties: {
          AbilityDuration: {
            value: '4',
            label: 'Durée',
            postfix: ' s',
            icon: 'https://example.net/d.svg',
          },
        },
      },
    ]);

    expect(card?.sections[0]).toMatchObject({
      kind: 'other',
      highlights: [{ key: 'AbilityDuration', value: '4s', iconUrl: null }],
    });
  });

  it('throws invalid_payload when the body is not a list', () => {
    expect(() => parseItemTooltips({ items: [] })).toThrow(
      expect.objectContaining({ kind: 'invalid_payload', message: 'The item cards are invalid' }),
    );
  });
});
