/**
 * The purchases of a match on a horizontal time axis, the moments the threats became dangerous
 * drawn across it: what was bought when, and against what, at a glance.
 *
 * The axis is linear in time (see `purchase-timeline-geometry.ts`), so a long gap without purchases
 * shows as one. Each purchase is the item's picture above its time, the item's card on hover; items
 * bought close together stack upwards rather than hide each other. A threat's moment is a red line
 * from the purchases down to its label under the axis. A long match scrolls sideways.
 *
 * For assistive technologies the timeline is an ordered list of its entries in time order, each
 * with its time; the axis and the lines are decoration.
 *
 * @packageDocumentation
 */
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { PurchaseReview } from '../../../services/purchase-review.service';
import { formatGameTime, INSIGHT_STYLE } from './analysis-format';
import {
  layoutTimeline,
  timelineTicks,
  type PlacedMark,
  type TimelineScale,
} from './purchase-timeline-geometry';

/** The marks of the purchases: as wide as an item square. */
const ITEM_MARK = { markWidthPx: 56, gapPx: 6 };

/** The width of a threat label under the axis: wider marks, for a sentence. */
const DANGER_MARK_PX = 176;

/**
 * The least and the most pixels a minute takes. Between them, the axis fills the width of the tab;
 * under the least, items would crowd into many rows, so a long match scrolls sideways instead.
 */
const MIN_PX_PER_MINUTE = 24;
const MAX_PX_PER_MINUTE = 60;

/** The scale before the width of the tab is known (and where it cannot be measured). */
const DEFAULT_PX_PER_MINUTE = 36;

/** The height of a row of purchases: the square, its time under it and a gap. */
const ITEM_ROW_PX = 84;

/** The height of a row of threat labels. */
const DANGER_ROW_PX = 40;

/** The height of the axis band: the line and the minutes under it. */
const AXIS_PX = 28;

/** The margin on each side, so the first and last marks are not cut by the scroll box. */
const SIDE_PX = 12;

/**
 * The width of an element, followed as it changes.
 *
 * @param ref - The element.
 * @returns Its width in pixels, or `null` before it is measured or where it cannot be (no
 *   `ResizeObserver`).
 */
function useWidthOf(ref: RefObject<HTMLElement | null>): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) {
        setWidth(entry.contentRect.width);
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [ref]);
  return width;
}

/** Props of {@link PurchaseTimeline}. */
export interface PurchaseTimelineProps {
  /** The review: its purchases, its threats and the length of the match. */
  readonly review: PurchaseReview;
  /** The id of the title that names the timeline. */
  readonly labelledBy: string;
  /**
   * Draws an item square with its card on hover.
   *
   * @param itemId - The item.
   * @returns The square.
   */
  readonly renderItem: (itemId: number) => ReactNode;
  /**
   * The name of a hero.
   *
   * @param heroId - The hero.
   * @returns The name.
   */
  readonly heroName: (heroId: number) => string;
}

/** One entry of the timeline, placed. */
type Entry =
  | { readonly kind: 'item'; readonly itemId: number; readonly mark: PlacedMark }
  | { readonly kind: 'danger'; readonly heroId: number; readonly mark: PlacedMark };

/**
 * Show the purchases of a match on a time axis.
 *
 * @param props - The props.
 * @param props.review - The review: its purchases, its threats and the length of the match.
 * @param props.labelledBy - The id of the title that names the timeline.
 * @param props.renderItem - Draws an item square with its card on hover.
 * @param props.heroName - The name of a hero.
 * @returns The timeline.
 */
export function PurchaseTimeline({
  review,
  labelledBy,
  renderItem,
  heroName,
}: PurchaseTimelineProps) {
  const { t } = useTranslation();
  // The axis fills the width of the tab, within the bounds of the scale.
  const boxRef = useRef<HTMLDivElement>(null);
  const boxWidth = useWidthOf(boxRef);
  const pxPerMinute =
    boxWidth === null
      ? DEFAULT_PX_PER_MINUTE
      : Math.min(
          MAX_PX_PER_MINUTE,
          Math.max(
            MIN_PX_PER_MINUTE,
            (boxWidth - SIDE_PX * 2 - ITEM_MARK.markWidthPx / 2) / (review.durationS / 60),
          ),
        );
  const itemScale: TimelineScale = { ...ITEM_MARK, pxPerMinute };
  const dangerScale: TimelineScale = { ...itemScale, markWidthPx: DANGER_MARK_PX };
  const items = layoutTimeline(
    review.timeline.map((entry) => ({ key: String(entry.itemId), timeS: entry.boughtAtS })),
    review.durationS,
    itemScale,
  );
  const dangerThreats = review.threats.flatMap(({ threat }) =>
    threat.dangerousAtS === null ? [] : [{ heroId: threat.heroId, timeS: threat.dangerousAtS }],
  );
  const dangers = layoutTimeline(
    dangerThreats.map((threat) => ({ key: String(threat.heroId), timeS: threat.timeS })),
    review.durationS,
    dangerScale,
  );
  const ticks = timelineTicks(review.durationS, pxPerMinute);
  const itemsHeight = Math.max(1, items.rows) * ITEM_ROW_PX;
  const height = itemsHeight + AXIS_PX + dangers.rows * DANGER_ROW_PX;
  const width = Math.max(items.widthPx, dangers.widthPx) + SIDE_PX * 2;

  // Every entry in time order, for the list read aloud; their places come from the layouts.
  const entries: Entry[] = [
    ...items.marks.map((mark): Entry => ({ kind: 'item', itemId: Number(mark.key), mark })),
    ...dangers.marks.map((mark): Entry => ({ kind: 'danger', heroId: Number(mark.key), mark })),
  ].toSorted((first, second) => first.mark.timeS - second.mark.timeS);

  return (
    <div ref={boxRef} className="overflow-x-auto pb-2">
      <div className="relative" style={{ width, height }}>
        {/* The axis, its ticks and the threat lines: decoration, the list says it all. */}
        <div aria-hidden="true">
          <div
            className="absolute h-px bg-border"
            style={{ top: itemsHeight + 6, left: SIDE_PX, width: width - SIDE_PX * 2 }}
          />
          {ticks.map((tick) => (
            <span
              key={tick.timeS}
              className="absolute -translate-x-1/2 text-xs text-fg-muted tabular-nums"
              style={{ top: itemsHeight + 10, left: SIDE_PX + tick.leftPx }}
            >
              {formatGameTime(tick.timeS)}
            </span>
          ))}
          {dangers.marks.map((mark) => (
            <span
              key={mark.key}
              className={`absolute w-0 border-l border-dashed border-current ${INSIGHT_STYLE.weakness.text}`}
              style={{
                top: 0,
                left: SIDE_PX + mark.centerPx,
                height: itemsHeight + AXIS_PX + mark.row * DANGER_ROW_PX + 4,
              }}
            />
          ))}
        </div>
        <ol aria-labelledby={labelledBy}>
          {entries.map((entry) =>
            entry.kind === 'item' ? (
              <li
                key={`item-${entry.mark.key}`}
                className="absolute flex w-14 flex-col items-center gap-1"
                style={{
                  left: SIDE_PX + entry.mark.leftPx,
                  top: itemsHeight - (entry.mark.row + 1) * ITEM_ROW_PX + 4,
                }}
              >
                {renderItem(entry.itemId)}
                <span className="text-xs text-fg-muted tabular-nums">
                  {formatGameTime(entry.mark.timeS)}
                </span>
              </li>
            ) : (
              <li
                key={`danger-${entry.mark.key}`}
                className={`absolute rounded border border-current bg-surface px-1.5 py-0.5 text-xs leading-tight ${INSIGHT_STYLE.weakness.text}`}
                style={{
                  left: SIDE_PX + entry.mark.leftPx,
                  top: itemsHeight + AXIS_PX + entry.mark.row * DANGER_ROW_PX + 4,
                  width: DANGER_MARK_PX,
                }}
              >
                <span className="tabular-nums">{formatGameTime(entry.mark.timeS)}</span>{' '}
                {t('purchases.timeline.danger', { hero: heroName(entry.heroId) })}
              </li>
            ),
          )}
        </ol>
      </div>
    </div>
  );
}
