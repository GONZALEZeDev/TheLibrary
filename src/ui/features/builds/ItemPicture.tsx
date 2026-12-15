/**
 * The picture of an item that a page lists by its id, with the game's card of the item on hover and
 * on keyboard focus, like the tiles of the Builds tab.
 *
 * The card needs the item catalogue and the cards in the language of the UI, which the page provides
 * around its items (`ItemDataProvider`). While they are read, when they cannot be, or for an item the
 * catalogue does not know, the plain picture stands in its place, at the same size class.
 *
 * @packageDocumentation
 */
import { GamePicture } from '../../components/GamePicture';
import { ItemCard } from './ItemCard';
import { useItemData } from './item-data-context';

/** Props of {@link ItemPicture}. */
export interface ItemPictureProps {
  /** The asset id of the item, or `null` when the catalogue does not know it. */
  readonly itemId: number | null;
  /** The picture of the item, shown without its card when the catalogue does not know the item. */
  readonly imageUrl: string | null;
  /**
   * `small`: for a line of text (a row of the review); `medium`: for a list of items (the build, the
   * damage sources).
   */
  readonly size: 'small' | 'medium';
}

/**
 * The picture of an item, with its card when the catalogue knows it.
 *
 * The page writes the item's name beside the picture, so the tile holds no hidden name of its own.
 *
 * @returns The tile with its card, or the plain picture (a neutral square when it has none or cannot
 *   be loaded).
 */
export function ItemPicture({ itemId, imageUrl, size }: ItemPictureProps) {
  const { itemsById } = useItemData();
  const known = itemId === null ? undefined : itemsById.get(itemId);
  if (known === undefined) {
    return <GamePicture src={imageUrl} size={size} fit="contain" fallback="square" />;
  }
  return <ItemCard item={known} size={size === 'small' ? 'small' : 'icon'} nameBeside />;
}
