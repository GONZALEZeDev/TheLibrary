/**
 * Gives the item tiles of a match page what they need to show the game's card of an item on hover,
 * like the Builds tab does (see `ItemCard`): the item catalogue and the cards in the language of the
 * UI, read once for the launch.
 *
 * While the data is read, or when it cannot be, the tiles get none: a page that draws an item tile
 * only for an item the catalogue knows then shows its items as before, without their cards.
 *
 * @packageDocumentation
 */
import type { ReactNode } from 'react';
import { ItemDataContext, NO_ITEM_DATA } from './item-data-context';
import { useItemDataQuery } from './use-builds-page';

/** Props of {@link ItemDataProvider}. */
export interface ItemDataProviderProps {
  /** The part of the page whose items show their cards. */
  readonly children: ReactNode;
}

/**
 * Provide the item data to the tiles of a part of a match page.
 *
 * @param props - The props.
 * @param props.children - The part of the page.
 * @returns The part of the page, with the item data around it.
 */
export function ItemDataProvider({ children }: ItemDataProviderProps) {
  const { data } = useItemDataQuery();
  return <ItemDataContext value={data ?? NO_ITEM_DATA}>{children}</ItemDataContext>;
}
