/**
 * An item of the Builds tab, drawn like the game's own item tiles: tinted by its slot (orange for
 * weapon, green for vitality, purple for spirit), with its ACTIVE or IMBUE tag.
 *
 * It comes in three sizes: a small icon for the summary of a collapsed build, a larger square for
 * the purchases of a match (its name beside it, written by the page), and a tile with the name for
 * the popular items and the detail of a build. A tile may also carry the share of matches
 * the item is bought in, and, at its foot in a light green band, the ability to imbue: the one the
 * author of a build chose, or, for a popular item, the one players choose most with its share. A small green mark tells that the author wrote a note on the item.
 *
 * Hovering a tile, or giving it the keyboard focus, opens its card at once (see `ItemHoverCard`):
 * the effects of the item in the language of the UI, its cost and tier, and the ability to imbue and
 * the note of the author. Escape closes it until the pointer and the focus have left.
 *
 * Item and ability names are always the English ones, whatever the language of the UI.
 *
 * @packageDocumentation
 */
import { MessageSquareText } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImbueChoice } from '../../../core/builds/build-rules';
import type { CatalogueItem, ItemSlot } from '../../../core/deadlock-api/assets.schema';
import { GamePicture, type GamePictureSize } from '../../components/GamePicture';
import { useHoverPanel } from '../../components/hover-panel';
import { formatPercent } from '../../format/number';
import { useItemData } from './item-data-context';
import { itemName } from './item-name';
import { ItemHoverCard } from './ItemHoverCard';

/** The classes that tint a tile by its slot. Each is a complete literal for Tailwind. */
const SLOT_CLASSES = {
  weapon: 'border-stat-weapon/50 bg-stat-weapon/15',
  vitality: 'border-stat-vitality/50 bg-stat-vitality/15',
  spirit: 'border-stat-spirit/50 bg-stat-spirit/15',
} as const satisfies Record<ItemSlot, string>;

/** The classes of a tile whose slot is unknown. */
const NO_SLOT_CLASSES = 'border-border bg-surface-raised';

/** No imbue: one list for every tile that has none, so that it stays the same between renders. */
const NO_IMBUES: readonly ImbueChoice[] = [];

/** The box of each size of square tile, and the size of the picture inside it. */
const SQUARE_SIZES = {
  small: { box: 'size-7', picture: 'small' },
  icon: { box: 'size-10', picture: 'medium' },
  square: { box: 'size-14', picture: 'large' },
} as const satisfies Record<string, { box: string; picture: GamePictureSize }>;

/** Props of {@link ItemCard}. */
export interface ItemCardProps {
  /** The item, from the item catalogue. */
  readonly item: CatalogueItem;
  /**
   * `small`: a tinted square (28 px) for a line of text, like a row of the review; `icon`: a tinted
   * square (40 px) with the picture; `square`: a larger one (56 px), for a page that writes the name
   * beside it; `card`: the picture, the tags and the name.
   */
  readonly size: 'small' | 'icon' | 'square' | 'card';
  /** The author's note on the item, if any. */
  readonly note?: string | null;
  /** The ability the author chose to imbue with the item, if the catalogue knows it. */
  readonly imbueTarget?: CatalogueItem | null;
  /**
   * The abilities players imbue the item into, the most common first (a popular item only): the
   * first one shows on the tile, all of them in the card.
   */
  readonly imbues?: readonly ImbueChoice[];
  /** The share of the matches the item is bought in, from 0 to 1 (a tile only). */
  readonly pickRate?: number;
  /**
   * Whether the page writes the item's name beside an icon or a square: the square then holds no
   * hidden name of its own, which would be read twice. `false` by default.
   */
  readonly nameBeside?: boolean;
}

/**
 * The face of a tile: the picture, the tag, the name, the share of matches and the imbue band.
 *
 * @param props - The props.
 * @param props.item - The item.
 * @param props.note - The author's note, if any: a green mark tells there is one.
 * @param props.imbueTarget - The ability to imbue, if any.
 * @param props.pickRate - The share of matches, if any.
 * @param props.usualImbue - The ability players imbue most, if any; the author's choice wins.
 * @returns The face.
 */
function TileFace({
  item,
  note,
  imbueTarget,
  pickRate,
  usualImbue,
}: {
  readonly item: CatalogueItem;
  readonly note: string | null;
  readonly imbueTarget: CatalogueItem | null;
  readonly pickRate: number | undefined;
  readonly usualImbue: ImbueChoice | undefined;
}) {
  const { t, i18n } = useTranslation();
  const imbued = imbueTarget ?? usualImbue?.ability ?? null;
  // The tag the game prints under the picture: ACTIVE wins, as an item is rarely both.
  let tag: string | null = null;
  if (item.isActive) {
    tag = t('builds.tag.active');
  } else if (item.isImbue) {
    tag = t('builds.tag.imbue');
  }
  return (
    <>
      {note !== null && (
        <MessageSquareText
          aria-hidden="true"
          className="absolute top-1 left-1 size-3.5 text-accent-bright"
        />
      )}
      <div className="flex flex-col items-center gap-1 px-1 pt-2 pb-1.5">
        <GamePicture src={item.imageUrl} size="large" fit="contain" fallback="square" />
        {tag !== null && (
          <span className="rounded-sm bg-bg/70 px-1 text-[0.625rem] leading-tight font-bold tracking-wide">
            {tag}
          </span>
        )}
        <span className="text-center text-xs leading-tight font-semibold break-words">
          {itemName(item)}
        </span>
        {pickRate !== undefined && (
          <span className="text-xs text-fg-muted">{formatPercent(pickRate, i18n.language)}</span>
        )}
      </div>
      {imbued !== null && (
        <span className="flex items-center justify-center gap-1 rounded-b border-t border-accent-bright/30 bg-accent-bright/15 px-1 py-0.5 text-center text-[0.6875rem] leading-tight font-semibold text-accent-bright">
          <GamePicture src={imbued.imageUrl} size="small" fit="contain" fallback="none" />
          <span>
            {itemName(imbued)}
            {imbueTarget === null && usualImbue !== undefined && (
              <span className="block font-normal tabular-nums">
                {formatPercent(usualImbue.share, i18n.language)}
              </span>
            )}
          </span>
        </span>
      )}
    </>
  );
}

/**
 * One item, as an icon or as a tile, with its card on hover and on keyboard focus.
 *
 * @returns The tile, named after the item, with its card as its description.
 */
export function ItemCard({
  item,
  size,
  note = null,
  imbueTarget = null,
  imbues = NO_IMBUES,
  pickRate,
  nameBeside = false,
}: ItemCardProps) {
  const panelId = useId();
  const { tooltipsById, itemsByClassName } = useItemData();
  const { wrapperRef, panelRef, open, dismissed, handlers } = useHoverPanel('start', item.id);
  const tint = item.slot === null ? NO_SLOT_CLASSES : SLOT_CLASSES[item.slot];
  // The items it is built from, as the catalogue knows them.
  const components = item.componentClassNames.flatMap((className) => {
    const component = itemsByClassName.get(className);
    return component === undefined ? [] : [component];
  });
  const name = itemName(item);
  return (
    // An item is no control, but the keyboard has to reach it for its card to open without a
    // pointer, and Escape has to close the card from there. The rule disabled here is for the cases
    // where focus means "something to press", which this is not.
    <div
      ref={wrapperRef}
      role="group"
      aria-label={name}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      aria-describedby={panelId}
      {...handlers}
      className="group relative rounded focus-visible:outline-2"
    >
      {size === 'card' ? null : (
        <span
          data-item-tile
          className={`relative flex items-center justify-center rounded border transition-colors group-hover:border-fg-muted ${tint} ${SQUARE_SIZES[size].box}`}
        >
          <GamePicture
            src={item.imageUrl}
            size={SQUARE_SIZES[size].picture}
            fit="contain"
            fallback="none"
          />
          {!nameBeside && <span className="sr-only">{name}</span>}
        </span>
      )}
      {size === 'card' && (
        <div
          data-item-tile
          className={`relative flex w-24 flex-col rounded border transition-colors group-hover:border-fg-muted ${tint}`}
        >
          <TileFace
            item={item}
            note={note}
            imbueTarget={imbueTarget}
            pickRate={pickRate}
            usualImbue={imbues[0]}
          />
        </div>
      )}
      <div
        ref={panelRef}
        id={panelId}
        role="tooltip"
        className={`invisible fixed top-0 left-0 z-50 w-80 overflow-hidden rounded-lg border border-border bg-surface-raised shadow-xl data-placed:visible ${
          dismissed ? 'hidden' : 'hidden group-focus-visible:block group-hover:block'
        }`}
      >
        {/* The card is drawn only while it is open: a page shows dozens of tiles (a hundred on the
            Builds tab), and each card holds sections, descriptions and pictures nobody sees. The
            panel itself stays, empty, so that the tile always names its description. */}
        {open && (
          <ItemHoverCard
            item={item}
            tooltip={tooltipsById.get(item.id) ?? null}
            components={components}
            imbueTarget={imbueTarget}
            imbues={imbues}
            note={note}
          />
        )}
      </div>
    </div>
  );
}
