/**
 * The arrow that marks a strength or a weakness everywhere in the app: the zigzag arrow of the
 * game's shop, turned so that its tip points right, rising for a strength and falling for a
 * weakness, in the colour of its side.
 *
 * The file of the game points up and to the left, so a strength draws it mirrored left to right,
 * and a weakness turned half a turn (mirrored both ways). It is drawn the way the map draws its
 * tinted icons: an inline SVG whose `<mask>` holds the picture, over a square of `currentColor`
 * (a CSS mask would fetch the picture in CORS mode, which the browser refuses once the picture was
 * fetched without it). When the picture cannot be loaded, the triangle of the side (▲ or ▼) stands
 * in its place, so the mark is never lost.
 *
 * It is decorative: a word beside it (on screen or for assistive technologies) always says which
 * side it is, and the colour never says it alone.
 *
 * @packageDocumentation
 */
import { useId, useState } from 'react';
import { GAME_ICONS } from '../../../core/match-map/game-icons';
import { INSIGHT_STYLE } from './analysis-format';

/** A side of the analysis: what the arrow marks. */
export type InsightSide = keyof typeof INSIGHT_STYLE;

/** The side of the drawing box of the arrow, in SVG units. */
const BOX = 24;

/**
 * How the picture is turned for each side, in the drawing box: mirrored left to right for a
 * strength (the tip then points up and to the right), half a turn for a weakness (down and to the
 * right).
 */
const PICTURE_TRANSFORM = {
  strength: `translate(${String(BOX)} 0) scale(-1 1)`,
  weakness: `translate(${String(BOX)} ${String(BOX)}) scale(-1 -1)`,
} as const satisfies Record<InsightSide, string>;

/** Props of {@link InsightArrow}. */
export interface InsightArrowProps {
  /** The side the arrow marks. */
  readonly side: InsightSide;
  /** Extra classes for layout only (a margin, say); the colour is the side's. */
  readonly className?: string;
}

/**
 * The arrow of a side.
 *
 * @returns The arrow, a little taller than the text beside it (1.3 em), hidden from assistive
 *   technologies; the triangle of the side once the picture failed.
 */
export function InsightArrow({ side, className = '' }: InsightArrowProps) {
  const maskId = useId();
  const [failed, setFailed] = useState(false);
  const style = INSIGHT_STYLE[side];
  if (failed) {
    return (
      <span aria-hidden="true" data-insight-arrow={side} className={`${style.text} ${className}`}>
        {style.arrow}
      </span>
    );
  }
  return (
    <svg
      aria-hidden="true"
      data-insight-arrow={side}
      viewBox={`0 0 ${String(BOX)} ${String(BOX)}`}
      className={`inline-block size-[1.3em] shrink-0 ${style.text} ${className}`}
    >
      <defs>
        {/* The picture as a stencil: only its opaque parts let the colour of the side through. */}
        <mask id={maskId} style={{ maskType: 'alpha' }}>
          <image
            href={GAME_ICONS.trend}
            x={0}
            y={0}
            width={BOX}
            height={BOX}
            transform={PICTURE_TRANSFORM[side]}
            onError={() => {
              setFailed(true);
            }}
          />
        </mask>
      </defs>
      <rect width={BOX} height={BOX} fill="currentColor" mask={`url(#${maskId})`} />
    </svg>
  );
}
