/**
 * What every item tile needs beyond its own item to draw its hover card: the cards of the items in
 * the language of the UI, and the items by class name (a card names the items its item is built
 * from), and by id (a page that only knows an item's id finds it there). The Builds page provides
 * it to its pages, and `ItemDataProvider` to the tabs of a match, so that the tiles do not take it
 * through every component between them.
 *
 * @packageDocumentation
 */
import { createContext, useContext } from 'react';
import type { CatalogueItem } from '../../../core/deadlock-api/assets.schema';
import type { ItemTooltip } from '../../../core/deadlock-api/item-tooltip.schema';

/** The item data the tiles share. */
export interface ItemData {
  /** The cards of the shop items, by item id; an item without one shows its card without details. */
  readonly tooltipsById: ReadonlyMap<number, ItemTooltip>;
  /** The item catalogue, by class name. */
  readonly itemsByClassName: ReadonlyMap<string, CatalogueItem>;
  /** The item catalogue, by id. */
  readonly itemsById: ReadonlyMap<number, CatalogueItem>;
}

/** No item data: the tiles then show their cards with what their own item says. */
export const NO_ITEM_DATA: ItemData = {
  tooltipsById: new Map(),
  itemsByClassName: new Map(),
  itemsById: new Map(),
};

/** The context of the item data of the tab. */
export const ItemDataContext = createContext<ItemData>(NO_ITEM_DATA);

/**
 * The item data the pages of the tab provide.
 *
 * @returns The cards and the items by class name; empty ones outside a page of the tab.
 */
export function useItemData(): ItemData {
  return useContext(ItemDataContext);
}
