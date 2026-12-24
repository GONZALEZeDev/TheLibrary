/**
 * The support figures of a match: what the tracked player did for their team in each phase, the
 * figures a support like Paige must master.
 *
 * For each phase of the match (early, mid, late, see `./phases`) it reads, from the tracked
 * player's snapshots:
 * - the damage they dealt to heroes, and, in the early phase (the laning phase), how much of it went
 *   to their lane opponents (from the damage matrix);
 * - the healing and barrier they gave in all (`player_healing` + `player_barriering`, themselves
 *   included), which is what the community curve can be compared with;
 * - the same split into what went to their allies (`teammate_healing`, `teammate_barriering`) and
 *   what went to themselves (`self_healing`, and the barrier on themselves, which the payload only
 *   gives as `player_barriering − teammate_barriering`).
 *
 * The snapshots are taken every three minutes, then every five, so a phase edge that falls between
 * two of them (10:00 lies between 9:00 and 12:00) is read by linear interpolation, like every phase
 * figure (`statAt`). The healing the player prevented on enemies is read over the whole match only.
 *
 * Two more figures are read over the whole match only: the healing Rallying Charge gave to the allies
 * (the more of it, the more allies the charge reached; its damage is stored with the damage of every
 * source, see `./damage-sources`), and the part taken in the fights (`./team-fights`).
 *
 * The projection keeps these figures with the other values of the match (`support.<stat>.<phase>`),
 * with, for the healing + barrier given, the player's rate over the stretch of the phase the
 * community curve covers (`support.given_total.<phase>.community_window`), as the phase metrics do.
 *
 * @packageDocumentation
 */
import { communitySpan, durationWindowOf } from './cohort';
import type { MatchContext, SnapshotStat } from './match-context';
import { statAt } from './match-context';
import { phaseSpans } from './phases';
import type { PhaseSpan } from './phases';
import type { MatrixFacts } from './purchases/matrix-facts';
import { COMMUNITY_WINDOW_SUFFIX } from './registry';
import type { FightParticipation } from './team-fights';

/** A figure of the support block. */
export type SupportStat =
  | 'hero_damage'
  | 'lane_opponent_damage'
  | 'given_total'
  | 'ally_healing'
  | 'ally_barrier'
  | 'self_healing'
  | 'self_barrier';

/** Every figure of the support block, in the order the block shows them. */
export const SUPPORT_STATS = [
  'hero_damage',
  'lane_opponent_damage',
  'given_total',
  'ally_healing',
  'ally_barrier',
  'self_healing',
  'self_barrier',
] as const satisfies readonly SupportStat[];

/** One figure of one phase. */
export interface SupportCell {
  /** The player's total in the phase, or `null` when it is unknown or does not apply. */
  readonly value: number | null;
}

/** The figures of one phase as played in the match. */
export interface SupportPhase {
  /** The phase as played. */
  readonly span: PhaseSpan;
  /** Every figure of the phase. */
  readonly cells: Readonly<Record<SupportStat, SupportCell>>;
}

/** The support figures of a match. */
export interface SupportBreakdown {
  /** The phases the match reached, in order. */
  readonly phases: readonly SupportPhase[];
  /** The healing the player prevented on enemies over the whole match, or `null` when unknown. */
  readonly healPrevented: number | null;
}

/** The prefix of every projected support key; a key of another family never starts with it. */
export const SUPPORT_KEY_PREFIX = 'support.';

/** The key of the healing prevented over the whole match. */
export const HEAL_PREVENTED_KEY = `${SUPPORT_KEY_PREFIX}heal_prevented`;

/** The class name of Captivating Read, the ability that traps the enemies who stay in it. */
export const CAPTIVATING_READ_CLASS = 'ability_bookworm_aoemagic';

/** The class name of Rallying Charge, the ultimate: it stuns the enemies and heals the allies. */
export const RALLYING_CHARGE_CLASS = 'ability_bookworm_knightcharge';

/** The key of the healing Rallying Charge gave to the allies over the whole match. */
export const CHARGE_HEALING_KEY = `${SUPPORT_KEY_PREFIX}charge_healing`;

/** The key of the kills and assists made with at least one ally near. */
export const GROUPED_TAKEDOWNS_KEY = `${SUPPORT_KEY_PREFIX}grouped_takedowns`;

/** The key of the kills and assists made in a team fight, part of the grouped ones. */
export const TEAM_FIGHT_TAKEDOWNS_KEY = `${SUPPORT_KEY_PREFIX}team_fight_takedowns`;

/** The key of the kills and assists of the player over the match. */
export const TAKEDOWNS_KEY = `${SUPPORT_KEY_PREFIX}takedowns`;

/** The key of the kills of the whole team over the match, the player's included. */
export const TEAM_KILLS_KEY = `${SUPPORT_KEY_PREFIX}team_kills`;

/**
 * The key a support figure of a phase is projected under.
 *
 * The key is stored with the value, so its format never changes once released.
 *
 * @param stat - The figure.
 * @param phase - The phase.
 * @returns `support.<stat>.<phase>`.
 */
export function supportKey(stat: SupportStat, phase: PhaseSpan['phase']): string {
  return `${SUPPORT_KEY_PREFIX}${stat}.${phase}`;
}

/**
 * The change of a counter of the tracked player over a stretch of the match.
 *
 * @param context - The match.
 * @param stat - The counter.
 * @param startS - The start of the stretch.
 * @param endS - Its end.
 * @returns The counter at the end minus the counter at the start, or `null` when either is unknown.
 */
function gained(
  context: MatchContext,
  stat: SnapshotStat,
  startS: number,
  endS: number,
): number | null {
  const atStart = statAt(context.tracked, stat, startS);
  const atEnd = statAt(context.tracked, stat, endS);
  return atStart === null || atEnd === null ? null : atEnd - atStart;
}

/**
 * The sum of two figures, unknown when either is.
 *
 * @param first - A figure.
 * @param second - Another one.
 * @returns Their sum, or `null`.
 */
function sum(first: number | null, second: number | null): number | null {
  return first === null || second === null ? null : first + second;
}

/**
 * The figures of the tracked player over a stretch of the match.
 *
 * @param context - The match.
 * @param matrix - The facts of its damage matrix, for the lane opponents; `null` without a matrix.
 * @param startS - The start of the stretch.
 * @param endS - Its end.
 * @param isLaning - Whether the stretch is the early phase, the only one with a lane-opponent figure.
 * @returns Every figure of the stretch.
 */
function figuresOver(
  context: MatchContext,
  matrix: MatrixFacts | null,
  startS: number,
  endS: number,
  isLaning: boolean,
): Record<SupportStat, number | null> {
  const allyBarrier = gained(context, 'teammate_barriering', startS, endS);
  const barrier = gained(context, 'player_barriering', startS, endS);
  return {
    hero_damage: gained(context, 'player_damage', startS, endS),
    lane_opponent_damage: isLaning ? laneOpponentDamage(context, matrix, startS, endS) : null,
    given_total: sum(gained(context, 'player_healing', startS, endS), barrier),
    ally_healing: gained(context, 'teammate_healing', startS, endS),
    ally_barrier: allyBarrier,
    self_healing: gained(context, 'self_healing', startS, endS),
    // The counters are read at slightly different times by the game: never show a negative barrier.
    self_barrier:
      barrier === null || allyBarrier === null ? null : Math.max(0, barrier - allyBarrier),
  };
}

/**
 * The tracked player's damage to their lane opponents over a stretch of the match.
 *
 * @param context - The match.
 * @param matrix - The facts of its damage matrix, or `null` without one.
 * @param startS - The start of the stretch.
 * @param endS - Its end.
 * @returns The damage, `0` for opponents never damaged; `null` without a matrix or without lane
 *   opponents (the player had no lane).
 */
function laneOpponentDamage(
  context: MatchContext,
  matrix: MatrixFacts | null,
  startS: number,
  endS: number,
): number | null {
  if (matrix === null || context.laneOpponents.length === 0) {
    return null;
  }
  let total = 0;
  for (const opponent of context.laneOpponents) {
    const atEnd = matrix.damageDealtTo(opponent.slot, endS) ?? 0;
    const atStart = matrix.damageDealtTo(opponent.slot, startS) ?? 0;
    total += atEnd - atStart;
  }
  return total;
}

/**
 * Read the support figures of a match.
 *
 * @param context - The match, seen from the tracked player.
 * @param matrix - The facts of its damage matrix, or `null` when it has none.
 * @returns The figures of every phase the match reached, and the healing prevented.
 */
export function supportBreakdown(
  context: MatchContext,
  matrix: MatrixFacts | null,
): SupportBreakdown {
  const phases = phaseSpans(context.durationS).map((span): SupportPhase => {
    const figures = figuresOver(context, matrix, span.startS, span.endS, span.phase === 'early');
    const cells = Object.fromEntries(
      SUPPORT_STATS.map((stat) => [stat, { value: figures[stat] }]),
    ) as Record<SupportStat, SupportCell>;
    return { span, cells };
  });
  return { phases, healPrevented: statAt(context.tracked, 'heal_prevented', context.durationS) };
}

/**
 * The healing Rallying Charge gave to the allies of the tracked player.
 *
 * @param context - The match.
 * @param matrix - The facts of its damage matrix, or `null` without one.
 * @returns The healing, `0` when the charge healed no ally; `null` without a matrix.
 */
function chargeHealing(context: MatchContext, matrix: MatrixFacts | null): number | null {
  if (matrix === null) {
    return null;
  }
  const healed = matrix.healingBySource.get(RALLYING_CHARGE_CLASS);
  return context.teammates.reduce((total, { slot }) => total + (healed?.get(slot) ?? 0), 0);
}

/**
 * Project the support figures of a match into the values the analysis stores.
 *
 * Only known values are written, never replaced by `0`: a key that is absent is an unknown figure
 * (or one that does not apply, as the lane-opponent damage of the mid and late phases).
 *
 * @param context - The match, seen from the tracked player.
 * @param matrix - The facts of its damage matrix, or `null` when it has none.
 * @param fights - The part the player took in the fights, or `null` when it is not known.
 * @returns The projected values by key: `support.<stat>.<phase>`, the figures of the whole match
 *   (`support.heal_prevented`, `support.charge_healing`, the takedowns and the kills of the team),
 *   and the community window of the healing + barrier given of each phase that has one.
 */
export function projectSupportValues(
  context: MatchContext,
  matrix: MatrixFacts | null,
  fights: FightParticipation | null,
): ReadonlyMap<string, number> {
  const values = new Map<string, number>();
  const breakdown = supportBreakdown(context, matrix);
  const window = durationWindowOf(context.durationS);
  for (const { span, cells } of breakdown.phases) {
    for (const stat of SUPPORT_STATS) {
      const { value } = cells[stat];
      if (value !== null) {
        values.set(supportKey(stat, span.phase), value);
      }
    }
    // The rate over the stretch of the phase that the community curve covers, as the phase metrics
    // store theirs: the community's average is read on that stretch only.
    const shared = communitySpan(span, window);
    if (shared !== null) {
      const given = figuresOver(context, matrix, shared.startS, shared.endS, false).given_total;
      if (given !== null) {
        values.set(
          `${supportKey('given_total', span.phase)}${COMMUNITY_WINDOW_SUFFIX}`,
          given / ((shared.endS - shared.startS) / 60),
        );
      }
    }
  }
  const { tracked, teammates } = context;
  const wholeMatch: readonly (readonly [string, number | null])[] = [
    [HEAL_PREVENTED_KEY, breakdown.healPrevented],
    [CHARGE_HEALING_KEY, chargeHealing(context, matrix)],
    [TAKEDOWNS_KEY, tracked.kills + tracked.assists],
    [TEAM_KILLS_KEY, teammates.reduce((total, { kills }) => total + kills, tracked.kills)],
    [GROUPED_TAKEDOWNS_KEY, fights?.grouped ?? null],
    [TEAM_FIGHT_TAKEDOWNS_KEY, fights?.teamFights ?? null],
  ];
  for (const [key, value] of wholeMatch) {
    if (value !== null) {
      values.set(key, value);
    }
  }
  return values;
}
