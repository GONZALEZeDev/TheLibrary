/**
 * An amount of souls, written as the game writes a price: its souls glyph, then the number.
 *
 * The glyph is the game's own (`icon_soul.svg` on deadlock-api's asset bucket, the only host the
 * app loads images from). It is drawn white, so it is used as a mask over the colour of the text:
 * the glyph takes whatever colour its amount is written in.
 *
 * @packageDocumentation
 */
import { useTranslation } from 'react-i18next';
import { ASSET_IMAGE_ORIGIN } from '../../../core/deadlock-api/assets.schema';
import { formatNumber } from '../../format/number';

/** The souls glyph of the game, as the shop shows it before a price. */
export const SOULS_ICON = `${ASSET_IMAGE_ORIGIN}assets-api-res/icons/hud/icons/icon_soul.svg`;

/** The mask that cuts the colour of the text to the shape of the glyph. */
const GLYPH_STYLE = {
  maskImage: `url("${SOULS_ICON}")`,
  maskSize: 'contain',
  maskRepeat: 'no-repeat',
  maskPosition: 'center',
} as const;

/** Props of {@link SoulsAmount}. */
export interface SoulsAmountProps {
  /** The number of souls. */
  readonly amount: number;
  /** The classes of the amount (its size, weight and colour, which the glyph takes too). */
  readonly className?: string;
}

/**
 * An amount of souls with the glyph of the game.
 *
 * @returns The glyph, hidden from assistive technologies, and the number in the UI language.
 */
export function SoulsAmount({ amount, className = '' }: SoulsAmountProps) {
  const { i18n } = useTranslation();
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      {/* The glyph is half as wide as tall, like the game's. */}
      <span
        aria-hidden="true"
        data-souls-icon
        className="inline-block h-[1em] w-[0.55em] shrink-0 bg-current"
        style={GLYPH_STYLE}
      />
      {formatNumber(amount, i18n.language)}
    </span>
  );
}
