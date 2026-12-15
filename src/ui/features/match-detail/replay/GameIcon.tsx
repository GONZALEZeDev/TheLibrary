/**
 * A game icon for the HTML parts of the replay: the picture of the asset bucket while it loads,
 * and a drawn shape in its place when it fails, in the very same box so that nothing around it
 * moves. (The map is an SVG and draws its own fallback.)
 *
 * A tinted icon is drawn the way the map draws its tinted markers: an inline SVG whose `<mask>`
 * holds the picture, over a square of the team colour. A CSS `mask-image` would fetch the picture
 * in CORS mode, and the browser refuses that request once the map has fetched the same picture
 * without CORS: the tracks then showed their fallback shapes instead of the icons of the map.
 *
 * @packageDocumentation
 */

import { useId, useState } from 'react';
import {
  GAME_ICONS,
  gameIconContentScale,
  type GameIconId,
} from '../../../../core/match-map/game-icons';
import type { TeamIdentity } from '../../../../core/match-map/team-identity';
import { TEAM_TEXT } from './team-style';

/** The shape drawn when the picture of an icon cannot be loaded. */
export type GameIconFallback = 'circle' | 'diamond' | 'square';

/** The props of {@link GameIcon}. */
export interface GameIconProps {
  /** Which icon to show. */
  readonly icon: GameIconId;
  /** What the icon is, read by screen readers (the alternative text of the picture). */
  readonly label: string;
  /** The side of the square box the icon fills, in pixels. */
  readonly size: number;
  /** The shape drawn instead of the picture when it fails to load. */
  readonly fallback: GameIconFallback;
  /** Whether the icon only decorates a text that already says what it is (hidden from readers). */
  readonly decorative?: boolean;
  /**
   * Paints the icon in one flat colour: a team's, or `'neutral'` for the muted text colour. The
   * picture then only serves as a mask, so the colour of the file itself is ignored.
   */
  readonly tint?: TeamIdentity | 'neutral';
}

/**
 * The text class of a tinted icon: its mask and its fallback shape are both filled with
 * `currentColor`.
 *
 * @param tint - The team of the icon, or `'neutral'`.
 * @returns The `text-` class.
 */
function tintText(tint: TeamIdentity | 'neutral'): string {
  return tint === 'neutral' ? 'text-fg-muted' : TEAM_TEXT[tint];
}

/** The side of the drawing box of a fallback shape and of a tinted icon, in SVG units. */
const VIEW_BOX_SIDE = 24;

/** The shape of each fallback, in a 24 by 24 box, filled with the text colour of the parent. */
const FALLBACK_SHAPES: Readonly<Record<GameIconFallback, React.JSX.Element>> = {
  circle: <circle cx="12" cy="12" r="10" fill="currentColor" />,
  diamond: <polygon points="12,1 23,12 12,23 1,12" fill="currentColor" />,
  square: <rect x="2" y="2" width="20" height="20" rx="4" fill="currentColor" />,
};

/**
 * One game icon: the picture of the bucket, or the drawn fallback once the picture has failed.
 *
 * @returns The picture or the drawn shape, both `size` pixels wide and high.
 */
export function GameIcon({ icon, label, size, fallback, decorative = false, tint }: GameIconProps) {
  // The icon whose picture failed: a different icon gets its own try.
  const [failedIcon, setFailedIcon] = useState<GameIconId | null>(null);
  // One mask per tinted icon: the ids must not collide in the page.
  const maskId = useId();

  // Some files carry transparent margin: the drawing is enlarged, the outer box is not.
  const contentScale = gameIconContentScale(icon);
  const enlarged = contentScale !== 1;

  if (failedIcon === icon) {
    return (
      <svg
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : label}
        aria-hidden={decorative ? true : undefined}
        viewBox={`0 0 ${String(VIEW_BOX_SIDE)} ${String(VIEW_BOX_SIDE)}`}
        width={size}
        height={size}
        className={tint === undefined ? 'shrink-0' : `shrink-0 ${tintText(tint)}`}
      >
        {FALLBACK_SHAPES[fallback]}
      </svg>
    );
  }
  if (tint !== undefined) {
    // The picture is the mask and a square of the team colour shows through it. The picture is as
    // large as the scale says and stays centred; the box clips what overflows it.
    const side = VIEW_BOX_SIDE * contentScale;
    const offset = (VIEW_BOX_SIDE - side) / 2;
    return (
      <svg
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : label}
        aria-hidden={decorative ? true : undefined}
        viewBox={`0 0 ${String(VIEW_BOX_SIDE)} ${String(VIEW_BOX_SIDE)}`}
        width={size}
        height={size}
        className={`shrink-0 ${tintText(tint)}`}
      >
        <defs>
          {/* The picture as a stencil: only its opaque parts let the team colour through. */}
          <mask id={maskId} style={{ maskType: 'alpha' }}>
            <image
              href={GAME_ICONS[icon]}
              x={offset}
              y={offset}
              width={side}
              height={side}
              onError={() => {
                setFailedIcon(icon);
              }}
            />
          </mask>
        </defs>
        <rect
          x={offset}
          y={offset}
          width={side}
          height={side}
          fill="currentColor"
          mask={`url(#${maskId})`}
        />
      </svg>
    );
  }
  return (
    <img
      src={GAME_ICONS[icon]}
      alt={decorative ? '' : label}
      width={size}
      height={size}
      className="shrink-0 object-contain"
      // The box keeps its size; only the drawing grows, overflowing the box around its centre.
      style={enlarged ? { transform: `scale(${String(contentScale)})` } : undefined}
      onError={() => {
        setFailedIcon(icon);
      }}
    />
  );
}
