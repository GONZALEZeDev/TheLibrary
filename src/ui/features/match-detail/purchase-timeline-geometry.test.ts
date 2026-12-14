/**
 * Tests of the geometry of the horizontal purchase timeline: where each mark sits on the time axis,
 * on which row when it would overlap another, and where the minute ticks go.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { layoutTimeline, timelineTicks } from './purchase-timeline-geometry';

/** 20 px a minute, marks 56 px wide with 8 px between them. */
const SCALE = { pxPerMinute: 20, markWidthPx: 56, gapPx: 8 };

describe('layoutTimeline', () => {
  it('centres each mark on its time, on the first row while nothing overlaps', () => {
    const layout = layoutTimeline(
      [
        { key: 'a', timeS: 300 },
        { key: 'b', timeS: 900 },
      ],
      1_200,
      SCALE,
    );

    // 5:00 is 100 px from the start: the mark spans 72 to 128.
    expect(layout.marks).toEqual([
      { key: 'a', timeS: 300, centerPx: 100, leftPx: 72, row: 0 },
      { key: 'b', timeS: 900, centerPx: 300, leftPx: 272, row: 0 },
    ]);
    expect(layout.rows).toBe(1);
    // The axis runs to the end of the match.
    expect(layout.widthPx).toBe(400);
  });

  it('puts a mark that would overlap on the next free row, in time order', () => {
    const layout = layoutTimeline(
      [
        { key: 'late', timeS: 660 },
        { key: 'first', timeS: 600 },
        { key: 'third', timeS: 690 },
        { key: 'clear', timeS: 840 },
      ],
      1_200,
      SCALE,
    );

    expect(layout.marks.map((mark) => [mark.key, mark.row])).toEqual([
      ['first', 0],
      ['late', 1],
      ['third', 2],
      // 14:00 is 80 px after 10:00: the first row is free again.
      ['clear', 0],
    ]);
    expect(layout.rows).toBe(3);
  });

  it('keeps the first mark inside the axis and widens the axis for the last one', () => {
    const layout = layoutTimeline(
      [
        { key: 'start', timeS: 30 },
        { key: 'end', timeS: 1_200 },
      ],
      1_200,
      SCALE,
    );

    expect(layout.marks[0]?.leftPx).toBe(0);
    // The last mark ends at 400 + 28 px.
    expect(layout.widthPx).toBe(428);
  });

  it('lays out no mark on an axis of the length of the match', () => {
    expect(layoutTimeline([], 600, SCALE)).toEqual({ marks: [], rows: 0, widthPx: 200 });
  });
});

describe('timelineTicks', () => {
  it('ticks every five minutes from the start to the end of the match', () => {
    expect(timelineTicks(1_380, 20)).toEqual([
      { timeS: 0, leftPx: 0 },
      { timeS: 300, leftPx: 100 },
      { timeS: 600, leftPx: 200 },
      { timeS: 900, leftPx: 300 },
      { timeS: 1_200, leftPx: 400 },
    ]);
  });
});
