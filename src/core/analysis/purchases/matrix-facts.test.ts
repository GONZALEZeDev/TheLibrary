/**
 * Tests of the facts the purchase review and the support analysis read from the damage matrix.
 *
 * Every payload here is synthetic: it has the shape of a real one (twelve players listed out of slot
 * order, a source table mixing stat types, aggregate rows next to the per-source rows, series
 * right-aligned on the grid) but none of its data.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { parseMatchMetadata } from '../../deadlock-api/match-metadata.schema';
import { PAIGE_HERO_ID } from '../../domain/hero';
import { createArchiveEnvelope } from '../../match-detail/archive-envelope';
import type { ArchiveEnvelope } from '../../match-detail/archive-envelope';
import { testAccountId } from '../../../test/test-data';
import { readMatrixFacts } from './matrix-facts';
import type { MatrixFacts } from './matrix-facts';

/** The slot of the tracked player (team 1: slots 7 to 12). */
const TRACKED_SLOT = 9;

/** Two enemies (team 0) and a teammate of the tracked player. */
const ENEMY = 1;
const OTHER_ENEMY = 2;
const TEAMMATE = 8;

/** The source table: [stat type, name]. */
const SOURCE_ROWS: readonly (readonly [number, string])[] = [
  [0, 'Bullet'],
  [0, 'Ability'],
  [0, 'Melee'],
  [0, 'citadel_weapon_hornet_set1'],
  [0, 'ability_bookworm_dragonfire'],
  [1, 'ability_bookworm_knightcharge'],
  [2, 'upgrade_healbane'],
];
const BULLET = 0;
const ABILITY = 1;
const MELEE = 2;
const ENEMY_WEAPON = 3;
const DRAGONFIRE = 4;
const KNIGHTCHARGE_HEALING = 5;
const HEALBANE = 6;

/** The time grid of the matrix. */
const SAMPLES = [180, 360, 540, 720, 900];

/**
 * One damage source of a dealer, with its series to each target.
 *
 * @param sourceIndex - The index in the source table.
 * @param targets - `[target slot, series]` pairs; a series is right-aligned on the grid.
 * @returns The raw damage source.
 */
function rawSource(sourceIndex: number, targets: readonly (readonly [number, unknown])[]) {
  return {
    source_details_index: sourceIndex,
    damage_to_players: targets.map(([target, damage]) => ({ target_player_slot: target, damage })),
  };
}

/**
 * Build an archive envelope of a twelve-player match with the given dealers, validated like the app
 * does.
 *
 * @param dealers - The raw damage dealers, or `undefined` for a match without a damage matrix.
 * @returns The envelope.
 */
function archive(dealers: readonly unknown[] | undefined): ArchiveEnvelope {
  const slots = Array.from({ length: 12 }, (_, index) => 12 - index);
  const payload = parseMatchMetadata({
    match_info: {
      match_id: 100_000_001,
      start_time: 1_760_000_000,
      duration_s: 2_070,
      game_mode: 1,
      match_mode: 4,
      players: slots.map((slot) => ({
        account_id: slot === TRACKED_SLOT ? 1_000_001 : 2_000_000 + slot,
        player_slot: slot,
        team: slot <= 6 ? 0 : 1,
        hero_id: slot === TRACKED_SLOT ? PAIGE_HERO_ID : 100 + slot,
      })),
      ...(dealers === undefined
        ? {}
        : {
            damage_matrix: {
              sample_time_s: SAMPLES,
              source_details: {
                stat_type: SOURCE_ROWS.map(([statType]) => statType),
                source_name: SOURCE_ROWS.map(([, name]) => name),
              },
              damage_dealers: dealers,
            },
          }),
    },
  });
  return createArchiveEnvelope(payload, testAccountId(1_000_001), 1_760_000_123_456);
}

/**
 * Read the facts of a match that has a damage matrix.
 *
 * @param dealers - The raw damage dealers.
 * @returns The facts.
 */
function factsOf(dealers: readonly unknown[]): MatrixFacts {
  const facts = readMatrixFacts(archive(dealers));
  if (facts === null) {
    return expect.unreachable('the archive has a damage matrix');
  }
  return facts;
}

describe('readMatrixFacts', () => {
  it("sums each enemy's aggregate rows aimed at the tracked player", () => {
    const facts = factsOf([
      {
        dealer_player_slot: ENEMY,
        damage_sources: [
          rawSource(BULLET, [[TRACKED_SLOT, [100, 300, 771]]]),
          rawSource(ABILITY, [[TRACKED_SLOT, [754]]]),
          rawSource(MELEE, [[TRACKED_SLOT, [405]]]),
          // A per-source row duplicates the aggregate ones: it must not be counted twice.
          rawSource(ENEMY_WEAPON, [[TRACKED_SLOT, [771]]]),
        ],
      },
      {
        dealer_player_slot: OTHER_ENEMY,
        damage_sources: [rawSource(ABILITY, [[TRACKED_SLOT, [153]]])],
      },
    ]);

    expect(facts.damageTakenFrom.get(ENEMY)).toEqual({ bullet: 771, ability: 754, melee: 405 });
    expect(facts.damageTakenFrom.get(OTHER_ENEMY)).toEqual({ bullet: 0, ability: 153, melee: 0 });
  });

  it('reads the healing the tracked player prevented on each enemy', () => {
    const facts = factsOf([
      {
        dealer_player_slot: TRACKED_SLOT,
        damage_sources: [
          rawSource(HEALBANE, [
            [ENEMY, [40, 1_240]],
            [OTHER_ENEMY, [90]],
          ]),
          // Healing is no healing prevented.
          rawSource(KNIGHTCHARGE_HEALING, [[TEAMMATE, [1_530]]]),
        ],
      },
    ]);

    expect(facts.healPreventedOn.get(ENEMY)).toBe(1_240);
    expect(facts.healPreventedOn.get(OTHER_ENEMY)).toBe(90);
    expect(facts.healPreventedOn.has(TEAMMATE)).toBe(false);
  });

  it('reads what each source of the tracked player healed, by who was healed', () => {
    const facts = factsOf([
      {
        dealer_player_slot: TRACKED_SLOT,
        damage_sources: [
          rawSource(KNIGHTCHARGE_HEALING, [
            [TEAMMATE, [500, 1_530]],
            [TRACKED_SLOT, [300]],
          ]),
        ],
      },
      // The healing of another player is not the tracked player's.
      {
        dealer_player_slot: TEAMMATE,
        damage_sources: [rawSource(KNIGHTCHARGE_HEALING, [[TRACKED_SLOT, [90]]])],
      },
    ]);

    expect([...facts.healingBySource.values()]).toEqual([
      new Map([
        [TEAMMATE, 1_530],
        [TRACKED_SLOT, 300],
      ]),
    ]);
  });

  it("interpolates the tracked player's damage to a target at 600 s between 540 and 720", () => {
    const facts = factsOf([
      {
        dealer_player_slot: TRACKED_SLOT,
        damage_sources: [
          // Right-aligned: 360 → 200, 540 → 400, 720 → 1 000, 900 → 1 200.
          rawSource(DRAGONFIRE, [[ENEMY, [200, 400, 1_000, 1_200]]]),
          rawSource(BULLET, [[ENEMY, [5_000]]]),
        ],
      },
    ]);

    // 400 + (1 000 − 400) × (600 − 540) / (720 − 540) = 600; the aggregate row is left out.
    expect(facts.damageDealtTo(ENEMY, 600)).toBeCloseTo(600);
    // Before the first sample, the damage grows from 0 at 0 s.
    expect(facts.damageDealtTo(ENEMY, 90)).toBe(0);
    // Past the last sample, the final total.
    expect(facts.damageDealtTo(ENEMY, 2_000)).toBe(1_200);
    expect(facts.damageDealtTo(OTHER_ENEMY, 600)).toBeNull();
  });

  it("sums the tracked player's aggregate rows to every enemy, by kind", () => {
    const facts = factsOf([
      {
        dealer_player_slot: TRACKED_SLOT,
        damage_sources: [
          rawSource(BULLET, [
            [ENEMY, [1_000]],
            [OTHER_ENEMY, [500]],
          ]),
          rawSource(ABILITY, [[ENEMY, [4_000]]]),
          // A per-source row repeats the aggregate ones: it must not be counted twice.
          rawSource(DRAGONFIRE, [[ENEMY, [4_000]]]),
        ],
      },
    ]);

    expect(facts.trackedDamageByKind).toEqual({ bullet: 1_500, ability: 4_000, melee: 0 });
  });

  it('skips a dealer with slot 0, an empty series and an odd series', () => {
    const facts = factsOf([
      { dealer_player_slot: 0, damage_sources: [rawSource(BULLET, [[TRACKED_SLOT, [999]]])] },
      {
        dealer_player_slot: ENEMY,
        damage_sources: [
          rawSource(BULLET, [[TRACKED_SLOT, []]]),
          rawSource(ABILITY, [[TRACKED_SLOT, ['S3CR3T']]]),
          rawSource(MELEE, [[TRACKED_SLOT, [12]]]),
        ],
      },
    ]);

    expect(facts.damageTakenFrom.has(0)).toBe(false);
    expect(facts.damageTakenFrom.get(ENEMY)).toEqual({ bullet: 0, ability: 0, melee: 12 });
  });

  it('returns null without a damage matrix', () => {
    expect(readMatrixFacts(archive(undefined))).toBeNull();
  });
});
