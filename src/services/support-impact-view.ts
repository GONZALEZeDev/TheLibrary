/**
 * The impact of the tracked player on their team over a match: what their two key abilities did, and
 * the part they took in the fights. It heads the support block, above the figures phase by phase.
 *
 * Nobody counts the enemies Captivating Read traps, nor the enemies stunned and the allies healed by
 * Rallying Charge. Their damage and healing stand for them: each enemy or ally reached adds to them,
 * so the more there is, the more were reached.
 *
 * Each figure comes with what the player usually does, over their last matches: the abilities per
 * minute, brought back to the length of this match, so that a long match does not look better only
 * for being long; the fights as a share of the kills and assists.
 *
 * Everything here is pure: it reads the values the projection stored.
 *
 * @packageDocumentation
 */
import { damageSourceKey } from '../core/analysis/damage-sources';
import { PERSONAL_WINDOW } from '../core/analysis/insights/thresholds';
import { minutesOf } from '../core/analysis/match-context';
import { comparePersonal } from '../core/analysis/references';
import {
  CAPTIVATING_READ_CLASS,
  CHARGE_HEALING_KEY,
  GROUPED_TAKEDOWNS_KEY,
  RALLYING_CHARGE_CLASS,
  TAKEDOWNS_KEY,
  TEAM_FIGHT_TAKEDOWNS_KEY,
  TEAM_KILLS_KEY,
} from '../core/analysis/support';
import type { MetricValues, PreviousMatch } from './metrics.repository';

/** A total of the match, with what the player usually does. */
export interface ImpactFigure {
  /** The total over the match, or `null` when it is unknown. */
  readonly value: number | null;
  /** The usual total for a match of this length; `null` with too few earlier matches to tell. */
  readonly usual: number | null;
}

/** The part the player took in the fights of the match. */
export interface FightsView {
  /** Their kills and assists. */
  readonly takedowns: number;
  /** The kills of the whole team, theirs included. */
  readonly teamKills: number;
  /**
   * How many of the kills and assists were made next to an ally, which is an estimate (see
   * `core/analysis/team-fights`); `null` when it is not known.
   */
  readonly grouped: {
    /** Those with one or two allies near. */
    readonly skirmishes: number;
    /** Those with three allies near or more. */
    readonly teamFights: number;
    /** The share of the kills and assists made in a group, from 0 to 1; `null` without any. */
    readonly share: number | null;
    /** The usual share; `null` with too few earlier matches to tell. */
    readonly usualShare: number | null;
  } | null;
}

/** The impact part of the support block. */
export interface SupportImpactView {
  /** The damage of Captivating Read: the more, the more enemies were trapped in it. */
  readonly captivatingReadDamage: ImpactFigure;
  /** The damage of Rallying Charge: the more, the more enemies were stunned. */
  readonly chargeDamage: ImpactFigure;
  /** The healing Rallying Charge gave to the allies: the more, the more allies were supported. */
  readonly chargeHealing: ImpactFigure;
  /** The part taken in the fights, or `null` when the kills and assists are not known. */
  readonly fights: FightsView | null;
}

/**
 * The damage of an ability to the enemy heroes over a match.
 *
 * @param values - The values stored for the match.
 * @param className - The class name of the ability.
 * @returns The damage: `0` when other sources dealt some and the ability none, `null` when the match
 *   holds the damage of no source (it came without a damage matrix).
 */
function abilityDamage(values: MetricValues, className: string): number | null {
  const damage = values.get(damageSourceKey(className)) ?? null;
  if (damage !== null) {
    return damage;
  }
  const prefix = damageSourceKey('');
  return [...values.keys()].some((key) => key.startsWith(prefix)) ? 0 : null;
}

/**
 * The share of the kills and assists of a match that were made in a group.
 *
 * @param values - The values stored for the match.
 * @returns The share, or `null` when it is not known or the match has no kill and no assist.
 */
function groupedShare(values: MetricValues): number | null {
  const takedowns = values.get(TAKEDOWNS_KEY) ?? 0;
  const grouped = values.get(GROUPED_TAKEDOWNS_KEY) ?? null;
  return grouped === null || takedowns === 0 ? null : grouped / takedowns;
}

/**
 * What the player usually does: the median of their most recent earlier matches where the figure is
 * known.
 *
 * @param previous - The earlier matches, most recent first.
 * @param read - Reads the compared figure of a match, or `null` when it is unknown.
 * @param scale - What turns the compared figure back into the one shown.
 * @returns The usual figure, or `null` with too few matches.
 */
function usualOf(
  previous: readonly PreviousMatch[],
  read: (match: PreviousMatch) => number | null,
  scale: number,
): number | null {
  const habits = previous
    .map(read)
    .filter((value) => value !== null)
    .slice(0, PERSONAL_WINDOW);
  // Only the median is read: the value compared with it does not matter.
  return (
    comparePersonal({ value: 0, previous: habits, display: 'absolute', scale })?.median ?? null
  );
}

/**
 * Build the part the player took in the fights.
 *
 * @param values - The values stored for the match.
 * @param previous - The earlier matches, most recent first.
 * @returns The part taken, or `null` when the kills and assists are not known.
 */
function buildFights(values: MetricValues, previous: readonly PreviousMatch[]): FightsView | null {
  const takedowns = values.get(TAKEDOWNS_KEY) ?? null;
  const teamKills = values.get(TEAM_KILLS_KEY) ?? null;
  if (takedowns === null || teamKills === null) {
    return null;
  }
  const grouped = values.get(GROUPED_TAKEDOWNS_KEY) ?? null;
  const teamFights = values.get(TEAM_FIGHT_TAKEDOWNS_KEY) ?? null;
  return {
    takedowns,
    teamKills,
    grouped:
      grouped === null || teamFights === null
        ? null
        : {
            skirmishes: grouped - teamFights,
            teamFights,
            share: groupedShare(values),
            usualShare: usualOf(previous, (match) => groupedShare(match.values), 1),
          },
  };
}

/**
 * Build the impact part of the support block of a match.
 *
 * @param values - The values the projection stored for the match.
 * @param durationS - The length of the match, in seconds.
 * @param previous - The matches played before it, most recent first, with their values.
 * @returns The view.
 */
export function buildSupportImpact(
  values: MetricValues,
  durationS: number,
  previous: readonly PreviousMatch[],
): SupportImpactView {
  const figureOf = (read: (of: MetricValues) => number | null): ImpactFigure => ({
    value: read(values),
    usual: usualOf(
      previous,
      (match) => {
        const total = read(match.values);
        return total === null ? null : total / minutesOf(match.durationS);
      },
      minutesOf(durationS),
    ),
  });
  return {
    captivatingReadDamage: figureOf((of) => abilityDamage(of, CAPTIVATING_READ_CLASS)),
    chargeDamage: figureOf((of) => abilityDamage(of, RALLYING_CHARGE_CLASS)),
    chargeHealing: figureOf((of) => of.get(CHARGE_HEALING_KEY) ?? null),
    fights: buildFights(values, previous),
  };
}
