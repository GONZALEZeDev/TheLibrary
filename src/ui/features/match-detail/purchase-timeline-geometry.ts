/**
 * The geometry of the horizontal purchase timeline of the Purchases tab: where each mark (an item
 * bought, or the moment a threat became dangerous) sits on the time axis of the match, and on which
 * row.
 *
 * The axis is linear in time, so the gaps between purchases read as they were. Marks are centred on
 * their time; a mark that would overlap a mark of the first row moves to the first row where it
 * fits, so purchases close in time stack instead of hiding each other. Everything is in pixels from
 * the start of the axis, which the component turns into positions.
 *
 * @packageDocumentation
 */

/** A mark to place: what it stands for, and when. */
export interface TimelineMarkInput {
  /** A key unique among the marks. */
  readonly key: string;
  /** Its time, in seconds since the start of the match. */
  readonly timeS: number;
}

/** A mark placed on the axis. */
export interface PlacedMark extends TimelineMarkInput {
  /** Where its time falls on the axis, in pixels from the start. */
  readonly centerPx: number;
  /** Its left edge, in pixels from the start (never before the start of the axis). */
  readonly leftPx: number;
  /** Its row, from 0 (the one nearest the axis). */
  readonly row: number;
}

/** The scale of the timeline. */
export interface TimelineScale {
  /** How many pixels a minute of the match takes. */
  readonly pxPerMinute: number;
  /** The width of a mark, in pixels. */
  readonly markWidthPx: number;
  /** The least space between two marks of the same row, in pixels. */
  readonly gapPx: number;
}

/** The timeline laid out. */
export interface TimelineLayout {
  /** The marks, in time order (then in the order given). */
  readonly marks: readonly PlacedMark[];
  /** How many rows the marks take. */
  readonly rows: number;
  /** The width of the axis: the length of the match, or more when the last mark goes past it. */
  readonly widthPx: number;
}

/** A tick of the time axis. */
export interface TimelineTick {
  /** Its time, in seconds since the start of the match. */
  readonly timeS: number;
  /** Where it falls, in pixels from the start of the axis. */
  readonly leftPx: number;
}

/** The time between two ticks of the axis: five minutes, the steps the analysis reads phases in. */
const TICK_EVERY_S = 300;

/**
 * Place the marks of a timeline.
 *
 * @param marks - The marks, in any order.
 * @param durationS - The length of the match, in seconds.
 * @param scale - The scale.
 * @returns The layout.
 */
export function layoutTimeline(
  marks: readonly TimelineMarkInput[],
  durationS: number,
  scale: TimelineScale,
): TimelineLayout {
  const { pxPerMinute, markWidthPx, gapPx } = scale;
  // The right edge of the last mark of each row, which the next mark of the row must clear.
  const rowEnds: number[] = [];
  const placed: PlacedMark[] = [];
  // `toSorted` is stable: marks at the same time keep the order given.
  for (const mark of marks.toSorted((first, second) => first.timeS - second.timeS)) {
    const centerPx = (mark.timeS / 60) * pxPerMinute;
    const leftPx = Math.max(0, centerPx - markWidthPx / 2);
    let row = rowEnds.findIndex((end) => end + gapPx <= leftPx);
    if (row === -1) {
      row = rowEnds.length;
    }
    rowEnds[row] = leftPx + markWidthPx;
    placed.push({ ...mark, centerPx, leftPx, row });
  }
  const axisPx = (durationS / 60) * pxPerMinute;
  return {
    marks: placed,
    rows: rowEnds.length,
    widthPx: Math.max(axisPx, ...rowEnds),
  };
}

/**
 * The ticks of the time axis: every five minutes, from the start to the end of the match.
 *
 * @param durationS - The length of the match, in seconds.
 * @param pxPerMinute - How many pixels a minute takes.
 * @returns The ticks, in time order.
 */
export function timelineTicks(durationS: number, pxPerMinute: number): readonly TimelineTick[] {
  const ticks: TimelineTick[] = [];
  for (let timeS = 0; timeS <= durationS; timeS += TICK_EVERY_S) {
    ticks.push({ timeS, leftPx: (timeS / 60) * pxPerMinute });
  }
  return ticks;
}
