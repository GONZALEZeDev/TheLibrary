/**
 * The view of the support block of a match: the figures a support like Paige must master, phase by
 * phase, compared with the Paige players of the tier above the player's.
 *
 * The block reads the support figures the projection stored with the match (`support.<stat>.<phase>`,
 * see `core/analysis/support`) and places two of them on the community curve of the tier above, in
 * the same duration window as the match:
 * - the damage to heroes, whose rate over the compared stretch of each phase is the one the phase
 *   metric already stores (`hero_damage_per_min_<phase>.community_window`): the stretch depends on
 *   the duration window only, so it is the same for the player's own rank and for the tier above;
 * - the healing + barrier given (`support.given_total.<phase>.community_window`), against the curve's
 *   `given_total`.
 *
 * The community gives no curve of what went to allies or to the player themself, so those rows are
 * shown uncompared, phase by phase; over the whole match, the healing and the barrier given to
 * allies are placed in the percentiles of the tier above (the benchmarks of `teammate_healing` and
 * `teammate_barriering`). The lane-opponent damage of the early phase is the player's own figure.
 *
 * What the key abilities did and the part taken in the fights head the block (see
 * `./support-impact-view`): they are compared with the habits of the player only.
 *
 * Everything here is pure: the service reads the values and the cache, and passes them in.
 *
 * @packageDocumentation
 */
import type { ComparedWith, DurationWindow } from '../core/analysis/cohort';
import type { MetricValues, PreviousMatch } from './metrics.repository';
import { buildSupportImpact, type SupportImpactView } from './support-impact-view';
import type { MetricDefinition } from '../core/analysis/metric';
import { teammateBarrieringMetric } from '../core/analysis/metrics/teammate-barriering.metric';
import { teammateHealingMetric } from '../core/analysis/metrics/teammate-healing.metric';
import { phaseMetricKey } from '../core/analysis/metrics/phase.metric';
import { phaseSpans } from '../core/analysis/phases';
import type { Phase, PhaseSpan } from '../core/analysis/phases';
import { placeOnCurve } from '../core/analysis/references';
import { communityWindowKey, COMMUNITY_WINDOW_SUFFIX } from '../core/analysis/registry';
import { HEAL_PREVENTED_KEY, SUPPORT_STATS, supportKey } from '../core/analysis/support';
import type { SupportStat } from '../core/analysis/support';
import type { CurveStat } from '../core/analysis/metric';
import type { CohortRead } from './benchmark.service';
import {
  communityCellOf,
  communityComparisonOf,
  communityOf,
  curveStretchFor,
  type CommunityCell,
  type CommunityComparison,
  type CommunityReference,
  type CommunityState,
  type PlacementBasis,
} from './community-placement';

/** One figure of one phase of the block. */
export interface SupportCellView {
  /** The phase. */
  readonly phase: Phase;
  /** The player's total in the phase, or `null` when it is unknown or does not apply. */
  readonly value: number | null;
  /**
   * How the figure stands on the curve of the tier above; `null` for a figure the block does not
   * compare (the split rows, the lane-opponent damage).
   */
  readonly community: CommunityCell | null;
  /**
   * The player's and the community's rate over the compared stretch, both as totals of the whole
   * phase; `null` without a comparison.
   */
  readonly comparison: CommunityComparison | null;
}

/** One figure of the block, across the phases the match reached. */
export interface SupportRowView {
  /** The figure. */
  readonly stat: SupportStat;
  /** One cell per phase reached, in the order of the match. */
  readonly cells: readonly SupportCellView[];
}

/** A figure of the whole match compared with the percentiles of the tier above. */
export interface SupportWholeMatchView {
  /** The metric: the healing or the barrier given to allies. */
  readonly key: 'teammate_healing' | 'teammate_barriering';
  /** The player's total over the match, or `null` when unknown. */
  readonly value: number | null;
  /** Where it stands among the tier above. */
  readonly community: CommunityCell;
  /** The player's figure and the tier's median; `null` without a comparison. */
  readonly comparison: CommunityComparison | null;
}

/** The support block of a match. */
export interface SupportBlockView {
  /** The phases the match reached. */
  readonly spans: readonly PhaseSpan[];
  /** Every figure of the block, in the order the block shows them. */
  readonly rows: readonly SupportRowView[];
  /** The healing the player prevented on enemies over the match, or `null` when unknown. */
  readonly healPrevented: number | null;
  /** The healing and barrier given to allies over the match, against the tier above. */
  readonly wholeMatch: readonly SupportWholeMatchView[];
  /** What the key abilities did and the part taken in the fights, over the match. */
  readonly impact: SupportImpactView;
  /** How the cohort compared with relates to the player's rank. */
  readonly comparedWith: ComparedWith;
  /** Where the community data of the tier above stands. */
  readonly community: CommunityState;
}

/** What the support block is built from. */
export interface SupportBlockInputs {
  /** The values the projection stored for the match. */
  readonly values: MetricValues;
  /** The length of the match, in seconds, as the database holds it. */
  readonly durationS: number;
  /** The matches played before it, most recent first, with their values. */
  readonly previous: readonly PreviousMatch[];
  /** The duration window of the archive's length: the one the stored rates were computed for. */
  readonly ratesWindow: DurationWindow;
  /** What the cache holds for the tier above, in the match's duration window. */
  readonly cohortRead: CohortRead;
  /** How that cohort relates to the player's rank. */
  readonly comparedWith: ComparedWith;
}

/** A figure placed on the curve: the counter of the curve, and the key of the player's rate. */
interface CurveRow {
  /** The counter of the community curve the figure is compared with. */
  readonly stat: CurveStat;
  /** The key under which the projection stored the player's rate over a phase's compared stretch. */
  readonly rateKey: (phase: Phase) => string;
}

/** The figures placed on the curve. */
const CURVE_ROWS: Readonly<Partial<Record<SupportStat, CurveRow>>> = {
  hero_damage: {
    stat: 'player_damage',
    rateKey: (phase) => communityWindowKey(phaseMetricKey('hero_damage', phase)),
  },
  given_total: {
    stat: 'given_total',
    rateKey: (phase) => `${supportKey('given_total', phase)}${COMMUNITY_WINDOW_SUFFIX}`,
  },
};

/** The whole-match metrics compared with the percentiles of the tier above. */
const WHOLE_MATCH_METRICS: readonly (MetricDefinition & {
  readonly key: SupportWholeMatchView['key'];
})[] = [
  { ...teammateHealingMetric, key: 'teammate_healing' },
  { ...teammateBarrieringMetric, key: 'teammate_barriering' },
];

/**
 * Compare one figure of one phase with the curve of the tier above.
 *
 * @param curveRow - The counter of the curve and the key of the player's rate.
 * @param span - The phase as played.
 * @param basis - The phases, the window of the stored rates and the values.
 * @param reference - The data of the tier above, or `null` when there is none.
 * @returns The cell and the comparison; a phase too short to compare, or a figure off the curve,
 *   gives `missing`.
 */
function compareOnCurve(
  curveRow: CurveRow,
  span: PhaseSpan,
  basis: PlacementBasis,
  reference: CommunityReference | null,
): { community: CommunityCell; comparison: CommunityComparison | null } {
  const missing = { community: { kind: 'missing' } as const, comparison: null };
  if (reference === null || !span.comparable) {
    return missing;
  }
  const stretch = curveStretchFor(span.phase, curveRow.stat, basis, reference);
  const rate = basis.values.get(curveRow.rateKey(span.phase)) ?? null;
  if (stretch === null || rate === null) {
    return missing;
  }
  const placement = placeOnCurve(rate, stretch.average);
  if (placement === null) {
    return missing;
  }
  return {
    community: { kind: 'curve', percentile: placement.percentile, label: placement.label },
    // The rates as totals of the whole phase, like the player's figure of the cell: a phase the
    // curve covers only in part (the late phase of a long match) is compared on that stretch, but
    // shown over the phase the player played.
    comparison: {
      player: rate * span.minutes,
      community: stretch.average.rate * span.minutes,
    },
  };
}

/**
 * Build the support block of a match.
 *
 * @param inputs - The stored values, the length of the match and the cache of the tier above.
 * @returns The block.
 */
export function buildSupportBlock(inputs: SupportBlockInputs): SupportBlockView {
  const { values, durationS, previous, ratesWindow, cohortRead, comparedWith } = inputs;
  const { state, reference } = communityOf(cohortRead);
  const spans = phaseSpans(durationS);
  const basis: PlacementBasis = { spans, ratesWindow, values };

  const rows = SUPPORT_STATS.map((stat): SupportRowView => ({
    stat,
    cells: spans.map((span): SupportCellView => {
      const value = values.get(supportKey(stat, span.phase)) ?? null;
      const curveRow = CURVE_ROWS[stat];
      if (curveRow === undefined) {
        return { phase: span.phase, value, community: null, comparison: null };
      }
      return { phase: span.phase, value, ...compareOnCurve(curveRow, span, basis, reference) };
    }),
  }));

  const wholeMatch = WHOLE_MATCH_METRICS.map((definition): SupportWholeMatchView => {
    const value = values.get(definition.key) ?? null;
    return {
      key: definition.key,
      value,
      community: communityCellOf(definition, value, basis, reference),
      comparison: communityComparisonOf(definition, value, basis, reference),
    };
  });

  return {
    spans,
    rows,
    healPrevented: values.get(HEAL_PREVENTED_KEY) ?? null,
    wholeMatch,
    impact: buildSupportImpact(values, durationS, previous),
    comparedWith,
    community: state,
  };
}
