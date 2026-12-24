/**
 * What the purchase review and the support analysis read from the damage matrix of an archived
 * match, besides the tracked player's damage by source (see `../damage-matrix`):
 * - how much each enemy hurt the tracked player, split into weapon, ability and melee damage;
 * - how much healing the tracked player prevented on each enemy (Healbane and the like);
 * - how much each source of the tracked player healed each player (an ability, an item);
 * - the tracked player's damage to one target up to a time of the match (the damage to the lane
 *   opponents during the laning phase).
 *
 * The matrix layout is the one `../damage-matrix` describes: a table of sources (a stat type and a
 * name each), dealers whose sources refer to that table by index, and per target a cumulative series
 * right-aligned on the matrix's own time grid. The stat types are Valve's
 * `CMsgMatchPlayerDamageMatrix.EStatType`: 0 damage, 1 healing, 2 healing prevented, 3 mitigated,
 * 4 lethal damage, 5 regeneration. In an archive the other dealers keep only what they aimed at the
 * tracked player (the pruning), which is exactly what the damage taken needs.
 *
 * These facts are context: they make the review richer but never decide whether a match can be
 * analysed. So, unlike `readDamageMatrix`, a matrix whose header cannot be read gives no facts
 * (`null`) instead of an error, and an odd row or series is skipped rather than failing the rest.
 * Like every reader of an archive, it never puts a value of the payload anywhere.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import type { ArchiveEnvelope } from '../../match-detail/archive-envelope';
import { findTrackedPlayer } from '../../match-detail/pruning';
import { AGGREGATE_SOURCE_NAMES, DAMAGE_STAT_TYPE } from '../damage-matrix';

/** The stat type of the healing a dealer gave to a target, themselves included. */
const HEALING_STAT_TYPE = 1;

/** The stat type of the healing a dealer prevented on a target (Valve's `HealPrevented`). */
const HEAL_PREVENTED_STAT_TYPE = 2;

/** An enemy's damage to the tracked player, by kind of source. */
export interface DamageByKind {
  /** Weapon damage (the `Bullet` aggregate row). */
  readonly bullet: number;
  /** Ability damage (the `Ability` and `UnknownAbility` aggregate rows): mostly spirit damage. */
  readonly ability: number;
  /** Melee damage (the `Melee` aggregate row). */
  readonly melee: number;
}

/** The facts of the damage matrix of a match. */
export interface MatrixFacts {
  /** Each enemy's final damage to the tracked player, from the aggregate rows, by slot. */
  readonly damageTakenFrom: ReadonlyMap<number, DamageByKind>;
  /** The healing the tracked player prevented on each enemy over the match (stat type 2), by slot. */
  readonly healPreventedOn: ReadonlyMap<number, number>;
  /**
   * The healing each source of the tracked player gave over the match (stat type 1), by the class
   * name of the source then by the slot of who was healed (the tracked player included).
   */
  readonly healingBySource: ReadonlyMap<string, ReadonlyMap<number, number>>;
  /**
   * The tracked player's final damage to the enemies, from their aggregate rows: what they mostly
   * deal (bullets for a "Gun Paige", abilities for most), which picks the resists to shred.
   */
  readonly trackedDamageByKind: DamageByKind;
  /**
   * The tracked player's damage to a target up to a time of the match: the per-source damage rows
   * (the aggregate rows left out, they repeat them), interpolated between the samples of the grid,
   * from 0 at the start of the match, and the final total past the last sample.
   *
   * @param slot - The slot of the target.
   * @param timeS - The time, in seconds since the start of the match.
   * @returns The damage, or `null` when the tracked player never damaged that target.
   */
  damageDealtTo(slot: number, timeS: number): number | null;
}

/** Which kind each aggregate row adds to; `Misc` (falls, the environment) is left out. */
const KIND_OF_AGGREGATE: Readonly<Record<string, keyof DamageByKind | undefined>> = {
  Bullet: 'bullet',
  Ability: 'ability',
  UnknownAbility: 'ability',
  Melee: 'melee',
};

/** The header of the matrix: its time grid and its source table, as two parallel lists. */
const headerSchema = z.looseObject({
  sample_time_s: z.array(z.number().nonnegative()),
  source_details: z
    .looseObject({ stat_type: z.array(z.int()), source_name: z.array(z.string()) })
    .refine((details) => details.stat_type.length === details.source_name.length),
});

/** One dealer, loosely: an odd source or target is skipped on its own (see {@link readRow}). */
const dealerSchema = z.looseObject({
  dealer_player_slot: z.int(),
  damage_sources: z.array(
    z.looseObject({
      source_details_index: z.int().nonnegative(),
      damage_to_players: z.array(z.looseObject({ target_player_slot: z.int() })),
    }),
  ),
});

/** A cumulative series: numbers from 0. Its length is checked against the grid separately. */
const seriesSchema = z.array(z.number().nonnegative());

/**
 * Read a series of the matrix.
 *
 * @param damage - The raw `damage` of a `damage_to_players` entry.
 * @param sampleCount - The number of samples of the grid: a series cannot be longer.
 * @returns The series, or `null` when it is not one (it is then skipped).
 */
function readRow(damage: unknown, sampleCount: number): readonly number[] | null {
  const read = seriesSchema.safeParse(damage);
  return read.success && read.data.length <= sampleCount ? read.data : null;
}

/**
 * Add a right-aligned series into a sum of the grid's length.
 *
 * @param sum - The running sum, as long as the grid; modified.
 * @param series - The series, as long as the grid or shorter (its leading zeros trimmed).
 */
function addRightAligned(sum: number[], series: readonly number[]): void {
  const offset = sum.length - series.length;
  for (const [position, value] of series.entries()) {
    sum[offset + position] = (sum[offset + position] ?? 0) + value;
  }
}

/**
 * The value of a cumulative series at a time: linear between the samples, from 0 at 0 s, and the
 * last value past the last sample.
 *
 * @param times - The time of each sample, never decreasing.
 * @param values - The cumulative value at each sample.
 * @param timeS - The time to read.
 * @returns The value at that time.
 */
function valueAt(times: readonly number[], values: readonly number[], timeS: number): number {
  let previousTime = 0;
  let previousValue = 0;
  for (const [index, time] of times.entries()) {
    const value = values[index] ?? previousValue;
    if (timeS <= time) {
      // Two samples at the same time (the match end repeating the last one) give no slope.
      return time === previousTime
        ? value
        : previousValue +
            ((value - previousValue) * (timeS - previousTime)) / (time - previousTime);
    }
    previousTime = time;
    previousValue = value;
  }
  return previousValue;
}

/**
 * Read the facts of the damage matrix of an archive.
 *
 * @param envelope - The decoded archive; it is not modified.
 * @returns The facts, or `null` when the archive has no damage matrix or its header cannot be read.
 * @throws AppError of kind `invalid_payload` when the tracked player is missing (see
 *   `findTrackedPlayer`): such an archive is never read by anything.
 */
export function readMatrixFacts(envelope: ArchiveEnvelope): MatrixFacts | null {
  const { payload } = envelope;
  const tracked = findTrackedPlayer(payload, envelope.prunedForAccountId);
  const matrix = payload.match_info.damage_matrix;
  if (matrix === undefined) {
    return null;
  }
  const header = headerSchema.safeParse(matrix);
  if (!header.success) {
    return null;
  }
  const { stat_type: statTypes, source_name: sourceNames } = header.data.source_details;
  const sampleTimes = header.data.sample_time_s;
  const sampleCount = sampleTimes.length;

  const damageTakenFrom = new Map<number, { bullet: number; ability: number; melee: number }>();
  const healPreventedOn = new Map<number, number>();
  const healingBySource = new Map<string, Map<number, number>>();
  const dealtTo = new Map<number, number[]>();
  const trackedDamageByKind = { bullet: 0, ability: 0, melee: 0 };

  for (const rawDealer of matrix.damage_dealers) {
    const dealer = dealerSchema.safeParse(rawDealer);
    // Slot 0 is no player (troopers, the environment): nothing of the review is about it.
    if (!dealer.success || dealer.data.dealer_player_slot <= 0) {
      continue;
    }
    const dealerSlot = dealer.data.dealer_player_slot;
    const isTracked = dealerSlot === tracked.playerSlot;
    for (const source of dealer.data.damage_sources) {
      const statType = statTypes[source.source_details_index];
      const name = sourceNames[source.source_details_index];
      if (statType === undefined || name === undefined) {
        continue;
      }
      const isAggregate = (AGGREGATE_SOURCE_NAMES as readonly string[]).includes(name);
      for (const target of source.damage_to_players) {
        const series = readRow(target.damage, sampleCount);
        if (series === null || series.length === 0) {
          continue;
        }
        const final = series.at(-1) ?? 0;
        const targetSlot = target.target_player_slot;
        if (isTracked) {
          if (statType === HEAL_PREVENTED_STAT_TYPE) {
            healPreventedOn.set(targetSlot, (healPreventedOn.get(targetSlot) ?? 0) + final);
          } else if (statType === HEALING_STAT_TYPE && !isAggregate) {
            const healed = healingBySource.get(name) ?? new Map<number, number>();
            healed.set(targetSlot, (healed.get(targetSlot) ?? 0) + final);
            healingBySource.set(name, healed);
          } else if (statType === DAMAGE_STAT_TYPE && !isAggregate) {
            const sum = dealtTo.get(targetSlot) ?? Array.from({ length: sampleCount }, () => 0);
            addRightAligned(sum, series);
            dealtTo.set(targetSlot, sum);
          } else if (statType === DAMAGE_STAT_TYPE) {
            // An aggregate row: its kind, summed over the targets (the tracked player's damage
            // only ever lands on enemies).
            const kind = KIND_OF_AGGREGATE[name];
            if (kind !== undefined) {
              trackedDamageByKind[kind] += final;
            }
          }
        } else if (targetSlot === tracked.playerSlot && statType === DAMAGE_STAT_TYPE) {
          // Only the aggregate rows tell the kind of a source; the per-source rows repeat them.
          const kind = KIND_OF_AGGREGATE[name];
          if (kind === undefined) {
            continue;
          }
          const taken = damageTakenFrom.get(dealerSlot) ?? { bullet: 0, ability: 0, melee: 0 };
          taken[kind] += final;
          damageTakenFrom.set(dealerSlot, taken);
        }
      }
    }
  }

  return {
    damageTakenFrom,
    healPreventedOn,
    healingBySource,
    trackedDamageByKind,
    damageDealtTo: (slot, timeS) => {
      const values = dealtTo.get(slot);
      return values === undefined ? null : valueAt(sampleTimes, values, timeS);
    },
  };
}
