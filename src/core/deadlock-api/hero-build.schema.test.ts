/**
 * Tests of the reading of one hero build (`GET /v1/builds?hero_id=…&build_id=…&only_latest=true`).
 *
 * The payloads are trimmed copies of the shape of a real answer, with made-up texts.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { PAIGE_HERO_ID } from '../domain/hero';
import { parseHeroBuild } from './hero-build.schema';

/** The id of Captivating Read, an imbue target of the tests. */
const CAPTIVATING_READ_ID = 3054993162;

/**
 * One entry of the answer in the shape of the API.
 *
 * @param overrides - Fields of `hero_build` to change.
 * @returns The raw entry.
 */
function rawBuild(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    hero_build: {
      hero_id: PAIGE_HERO_ID,
      hero_build_id: 923614,
      author_account_id: 1,
      last_updated_timestamp: 1796728151,
      publish_timestamp: 1796000000,
      name: '#Citadel_HeroBuilds_Name Dragon Support',
      description: 'Root them with Read.',
      language: 0,
      version: 340,
      origin_build_id: 0,
      tags: [],
      details: {
        mod_categories: [
          {
            name: '#Citadel_HeroBuilds_EarlyGame',
            description: 'Dragon poke',
            width: 0,
            height: 0,
            mods: [
              {
                ability_id: 754480263,
                annotation: 'Imbue Captivating Read',
                imbue_target_ability_id: CAPTIVATING_READ_ID,
                sell_priority: null,
                required_flex_slots: null,
              },
              { ability_id: 3077079169, annotation: '   ', imbue_target_ability_id: 0 },
            ],
          },
          {
            name: 'Counters',
            optional: true,
            mods: [{ ability_id: 1662311306, imbue_target_ability_id: null }],
          },
        ],
      },
      ...overrides,
    },
    num_favorites: null,
    num_weekly_favorites: null,
  };
}

describe('parseHeroBuild', () => {
  it('reads the build, its categories and its items', () => {
    expect(parseHeroBuild([rawBuild()], PAIGE_HERO_ID)).toEqual({
      buildId: 923614,
      name: '#Citadel_HeroBuilds_Name Dragon Support',
      authorAccountId: 1,
      description: 'Root them with Read.',
      version: 340,
      lastUpdatedUnixS: 1796728151,
      categories: [
        {
          name: '#Citadel_HeroBuilds_EarlyGame',
          description: 'Dragon poke',
          optional: false,
          mods: [
            {
              itemId: 754480263,
              note: 'Imbue Captivating Read',
              imbueTargetId: CAPTIVATING_READ_ID,
            },
            { itemId: 3077079169, note: null, imbueTargetId: null },
          ],
        },
        {
          name: 'Counters',
          description: null,
          optional: true,
          mods: [{ itemId: 1662311306, note: null, imbueTargetId: null }],
        },
      ],
      // The build of the test has no order.
      abilityOrder: [],
    });
  });

  /**
   * The ability order read from a list of changes.
   *
   * @param changes - The raw changes.
   * @returns The order.
   */
  function orderOf(changes: unknown) {
    const details = { mod_categories: [], ability_order: { currency_changes: changes } };
    return parseHeroBuild([rawBuild({ details })], PAIGE_HERO_ID)?.abilityOrder;
  }

  /** The changes that spend a point on each of the abilities given. */
  const pointsOn = (abilityIds: readonly number[]) =>
    abilityIds.map((id) => ({ ability_id: id, currency_type: 1, delta: -1, annotation: null }));

  it("reads the author's ability order, leaving out what follows the first full one", () => {
    const full = [2, 2, 3, 1, 2, 3, 4, 3, 3, 4, 2, 4, 4, 1, 1, 1];

    // Another order, then an ability of another hero: leftovers real builds hold.
    expect(orderOf(pointsOn([...full, 1, 1, 2, 3, 99]))).toEqual(full);
  });

  it('skips a point past the last upgrade of its ability and a change it cannot read', () => {
    expect(orderOf([...pointsOn([1, 1, 1, 1, 1]), { ability_id: '2' }, ...pointsOn([2])])).toEqual([
      1, 1, 1, 1, 2,
    ]);
  });

  it('reads an odd ability order as none', () => {
    expect(orderOf(null)).toEqual([]);
  });

  it('reads an absent imbue target, an absent description and absent mods as none', () => {
    const build = parseHeroBuild(
      [
        rawBuild({
          description: '',
          last_updated_timestamp: null,
          details: {
            mod_categories: [
              { name: 'Lane', mods: null },
              { name: 'Mid', mods: [{ ability_id: 5 }] },
            ],
          },
        }),
      ],
      PAIGE_HERO_ID,
    );

    expect(build?.description).toBeNull();
    expect(build?.lastUpdatedUnixS).toBeNull();
    expect(build?.categories).toEqual([
      { name: 'Lane', description: null, optional: false, mods: [] },
      {
        name: 'Mid',
        description: null,
        optional: false,
        mods: [{ itemId: 5, note: null, imbueTargetId: null }],
      },
    ]);
  });

  it('skips a mod and a category it cannot read, and keeps the others', () => {
    const build = parseHeroBuild(
      [
        rawBuild({
          details: {
            mod_categories: [
              { description: 'no name' },
              { name: 'Lane', mods: [{ annotation: 'no id' }, { ability_id: 9 }] },
            ],
          },
        }),
      ],
      PAIGE_HERO_ID,
    );

    expect(build?.categories).toEqual([
      {
        name: 'Lane',
        description: null,
        optional: false,
        mods: [{ itemId: 9, note: null, imbueTargetId: null }],
      },
    ]);
  });

  it.each([
    ['absent', undefined],
    ['null', null],
    ['0', 0],
    ['not a number', 'someone'],
  ])(
    'reads an author account that is %s as no author, never as an unreadable build',
    (_case, value) => {
      const build = parseHeroBuild([rawBuild({ author_account_id: value })], PAIGE_HERO_ID);

      expect(build?.authorAccountId).toBeNull();
      expect(build?.buildId).toBe(923614);
    },
  );

  it('answers no build for an empty list', () => {
    expect(parseHeroBuild([], PAIGE_HERO_ID)).toBeNull();
  });

  it('answers no build when the build is for another hero', () => {
    expect(parseHeroBuild([rawBuild({ hero_id: 60 })], PAIGE_HERO_ID)).toBeNull();
  });

  it('throws invalid_payload when the body is not a list or its entry has no build', () => {
    for (const body of [{ builds: [] }, [{ num_favorites: 3 }]]) {
      expect(() => parseHeroBuild(body, PAIGE_HERO_ID)).toThrow(
        expect.objectContaining({ kind: 'invalid_payload', message: 'The build is invalid' }),
      );
    }
  });
});
