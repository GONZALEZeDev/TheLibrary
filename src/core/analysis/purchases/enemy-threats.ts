/**
 * The threats of a match: the enemies who weighed on it because they were not handled — by the
 * tracked player or by their team.
 *
 * An enemy is a threat in one of three ways, each measured against what his hero usually does at
 * the reference rank (the averages per match of `hero-stats`), so that a hero who always deals a lot
 * of damage is not a threat for doing so:
 * - **carry not handled:** his damage to heroes per death, and his kills + assists per death, are
 *   both at least {@link THREAT_RATIO} times his hero's (0 deaths count as 1);
 * - **unkillable tank:** the damage he took per death is at least {@link THREAT_RATIO} times his
 *   hero's — he soaked damage without dying; the damage his resistances mitigated is kept as
 *   evidence;
 * - **enemy support:** the healing + barrier he gave is the most of his team and at least
 *   {@link SUPPORT_THREAT_MEDIAN_RATIO} times the median of the twelve players (the community has no
 *   average of these per hero, so the match is the yardstick).
 *
 * The threats are ordered by how far above his hero's usual figure each one is, weighted by the share
 * of his damage dealt in the late game, where the teamfights decide the match ({@link LATE_WEIGHT});
 * at most {@link MAX_THREATS} are kept. A carry also gets the moment he became dangerous: the kill at
 * which his lead of kills over deaths (every death, the ones no hero caused included) first reached
 * {@link DANGER_KILL_LEAD}.
 *
 * @packageDocumentation
 */
import type { MatchContext, PlayerContext } from '../match-context';
import { statAt } from '../match-context';
import { finalStat } from '../metric';
import type { DamageByKind, MatrixFacts } from './matrix-facts';
import type { HeroAverage } from './purchase-reference';
import {
  DANGER_KILL_LEAD,
  DANGER_MIN_KILLS,
  LATE_GAME_START_S,
  LATE_WEIGHT,
  MAX_THREATS,
  SUPPORT_THREAT_MEDIAN_RATIO,
  THREAT_RATIO,
} from './purchase-rules';

/** How an enemy weighed on the match. */
export type ThreatProfile = 'carry' | 'tank' | 'support';

/** An enemy who weighed on the match, with the evidence the review shows. */
export interface EnemyThreat {
  /** His slot. */
  readonly slot: number;
  /** His hero. */
  readonly heroId: number;
  /** How he weighed, in the order carry, tank, support. */
  readonly profiles: readonly ThreatProfile[];
  /** The largest of his profiles' ratios to the usual figure (his hero's, or the match median). */
  readonly ratio: number;
  /**
   * The largest of his carry and tank ratios, which are to his hero's usual figures; `null` for a
   * support only, whose ratio is to the match median.
   */
  readonly heroRatio: number | null;
  /** What orders the threats: the ratio weighted by his late-game share. */
  readonly score: number;
  /** When a carry became dangerous, in seconds; `null` for another profile or unknown kills. */
  readonly dangerousAtS: number | null;
  /** The share of his damage to heroes dealt after 25:00, from 0 to 1 (0 without a late game). */
  readonly lateDamageShare: number;
  /** His kills over the match. */
  readonly kills: number;
  /** His deaths over the match. */
  readonly deaths: number;
  /** His assists over the match. */
  readonly assists: number;
  /** His damage to heroes over the match, or `null` when unknown. */
  readonly playerDamage: number | null;
  /** The damage he took from heroes over the match, or `null` when unknown. */
  readonly damageTaken: number | null;
  /** The damage his resistances mitigated over the match, or `null` when unknown. */
  readonly damageMitigated: number | null;
  /** The healing + barrier he gave over the match, or `null` when unknown. */
  readonly sustainGiven: number | null;
  /** His damage to the tracked player by kind, or `null` without the damage matrix. */
  readonly damageToTracked: DamageByKind | null;
  /** The share of the damage the tracked player took from enemies that came from him, or `null`. */
  readonly shareOfDamageTaken: number | null;
  /** How many times he killed the tracked player, or `null` when the kills are unknown. */
  readonly killsOnTracked: number | null;
}

/** An enemy who passed at least one profile, before the threats are ordered and cut. */
interface Candidate {
  readonly player: PlayerContext;
  readonly profiles: ThreatProfile[];
  readonly ratio: number;
  readonly heroRatio: number | null;
}

/**
 * The healing + barrier a player gave over the match.
 *
 * @param player - The player.
 * @returns `player_healing + player_barriering`, or `null` when either is unknown.
 */
function sustainOf(player: PlayerContext): number | null {
  const healing = finalStat(player, 'player_healing');
  const barrier = finalStat(player, 'player_barriering');
  return healing === null || barrier === null ? null : healing + barrier;
}

/**
 * The median of a list of numbers.
 *
 * @param values - The numbers; not modified.
 * @returns Their median, or `null` for an empty list.
 */
function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = values.toSorted((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/**
 * A figure per death, the deaths counted at least once (a player who never died is not infinitely
 * good, and the averages of a hero are read the same way).
 *
 * @param figure - The figure.
 * @param deaths - The deaths.
 * @returns The figure per death.
 */
function perDeath(figure: number, deaths: number): number {
  return figure / Math.max(1, deaths);
}

/**
 * The profiles an enemy passes against his hero's averages, with their ratios.
 *
 * @param player - The enemy.
 * @param average - His hero's averages at the reference rank, or `undefined` when unknown.
 * @returns The carry and tank profiles he passes, each with its ratio.
 */
function heroProfiles(
  player: PlayerContext,
  average: HeroAverage | undefined,
): { profile: ThreatProfile; ratio: number }[] {
  if (average === undefined || average.matches <= 0) {
    return [];
  }
  const found: { profile: ThreatProfile; ratio: number }[] = [];
  const damage = finalStat(player, 'player_damage');
  const usualDamage = perDeath(average.playerDamage, average.deaths);
  const usualContribution = perDeath(average.kills + average.assists, average.deaths);
  if (damage !== null && usualDamage > 0 && usualContribution > 0) {
    const damageRatio = perDeath(damage, player.deaths) / usualDamage;
    const contributionRatio =
      perDeath(player.kills + player.assists, player.deaths) / usualContribution;
    // Both must stand out; the damage ratio says how much (the kills are a small, jumpy count).
    if (damageRatio >= THREAT_RATIO && contributionRatio >= THREAT_RATIO) {
      found.push({ profile: 'carry', ratio: damageRatio });
    }
  }
  const taken = finalStat(player, 'player_damage_taken');
  const usualTaken = perDeath(average.damageTaken, average.deaths);
  if (taken !== null && usualTaken > 0) {
    const takenRatio = perDeath(taken, player.deaths) / usualTaken;
    if (takenRatio >= THREAT_RATIO) {
      found.push({ profile: 'tank', ratio: takenRatio });
    }
  }
  return found;
}

/**
 * When a carry became dangerous: the first of his kills at which his kills minus his deaths reached
 * {@link DANGER_KILL_LEAD}, with at least {@link DANGER_MIN_KILLS} kills. Every death counts, the
 * ones to troopers or a tower included.
 *
 * @param context - The match.
 * @param slot - The carry's slot.
 * @returns The time of that kill, or `null` when the kills are unknown or he never got there.
 */
function dangerousAt(context: MatchContext, slot: number): number | null {
  if (context.deaths === null) {
    return null;
  }
  let kills = 0;
  let deaths = 0;
  // Every death counts against his lead, the ones to troopers or a tower included; only the
  // deaths a hero caused are his kills.
  for (const death of context.deaths) {
    if (death.victimSlot === slot) {
      deaths += 1;
    } else if (death.killerSlot === slot) {
      kills += 1;
      if (kills >= DANGER_MIN_KILLS && kills - deaths >= DANGER_KILL_LEAD) {
        return death.timeS;
      }
    }
  }
  return null;
}

/**
 * The share of a player's damage to heroes dealt in the late game.
 *
 * @param context - The match.
 * @param player - The player.
 * @returns From 0 to 1; 0 when the match has no late game or the damage is unknown or 0.
 */
function lateShareOf(context: MatchContext, player: PlayerContext): number {
  if (context.durationS <= LATE_GAME_START_S) {
    return 0;
  }
  const total = finalStat(player, 'player_damage');
  const atLateStart = statAt(player, 'player_damage', LATE_GAME_START_S);
  if (total === null || atLateStart === null || total <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, (total - atLateStart) / total));
}

/**
 * Find the threats of a match.
 *
 * @param context - The match, seen from the tracked player.
 * @param matrix - The facts of its damage matrix, or `null` without one (no damage-to-you evidence).
 * @param heroAverages - What each hero usually does at the reference rank, or `null` when the
 *   reference is not available: only the support profile, measured on the match, can then be found.
 * @returns At most {@link MAX_THREATS} threats, the strongest first.
 */
export function findThreats(
  context: MatchContext,
  matrix: MatrixFacts | null,
  heroAverages: ReadonlyMap<number, HeroAverage> | null,
): readonly EnemyThreat[] {
  const everyone = [context.tracked, ...context.teammates, ...context.enemies];
  const sustains = everyone.map(sustainOf).filter((value): value is number => value !== null);
  const sustainMedian = median(sustains);
  const topEnemySustain = Math.max(
    0,
    ...context.enemies.map(sustainOf).filter((value): value is number => value !== null),
  );

  const candidates: Candidate[] = [];
  for (const player of context.enemies) {
    const found = heroProfiles(player, heroAverages?.get(player.heroId));
    const sustain = sustainOf(player);
    if (
      sustain !== null &&
      sustain > 0 &&
      sustain === topEnemySustain &&
      sustainMedian !== null &&
      sustain >= SUPPORT_THREAT_MEDIAN_RATIO * sustainMedian
    ) {
      // A median of 0 (nobody else healed): the floor ratio, so the support still ranks.
      found.push({
        profile: 'support',
        ratio: sustainMedian > 0 ? sustain / sustainMedian : SUPPORT_THREAT_MEDIAN_RATIO,
      });
    }
    if (found.length > 0) {
      const heroRatios = found
        .filter((entry) => entry.profile !== 'support')
        .map((entry) => entry.ratio);
      candidates.push({
        player,
        profiles: found.map((entry) => entry.profile),
        ratio: Math.max(...found.map((entry) => entry.ratio)),
        heroRatio: heroRatios.length === 0 ? null : Math.max(...heroRatios),
      });
    }
  }

  // The damage the tracked player took from every enemy, for each one's share of it.
  const takenTotal =
    matrix === null
      ? 0
      : [...matrix.damageTakenFrom.values()].reduce(
          (sum, damage) => sum + damage.bullet + damage.ability + damage.melee,
          0,
        );

  return candidates
    .map(({ player, profiles, ratio, heroRatio }): EnemyThreat => {
      const lateDamageShare = lateShareOf(context, player);
      const damageToTracked = matrix?.damageTakenFrom.get(player.slot) ?? null;
      return {
        slot: player.slot,
        heroId: player.heroId,
        profiles,
        ratio,
        heroRatio,
        score: ratio * (1 + LATE_WEIGHT * lateDamageShare),
        dangerousAtS: profiles.includes('carry') ? dangerousAt(context, player.slot) : null,
        lateDamageShare,
        kills: player.kills,
        deaths: player.deaths,
        assists: player.assists,
        playerDamage: finalStat(player, 'player_damage'),
        damageTaken: finalStat(player, 'player_damage_taken'),
        damageMitigated: finalStat(player, 'damage_mitigated'),
        sustainGiven: sustainOf(player),
        damageToTracked,
        shareOfDamageTaken:
          damageToTracked === null || takenTotal <= 0
            ? null
            : (damageToTracked.bullet + damageToTracked.ability + damageToTracked.melee) /
              takenTotal,
        killsOnTracked:
          context.kills === null
            ? null
            : context.kills.filter(
                (kill) =>
                  kill.killerSlot === player.slot && kill.victimSlot === context.tracked.slot,
              ).length,
      };
    })
    .toSorted((first, second) => second.score - first.score || first.slot - second.slot)
    .slice(0, MAX_THREATS);
}
