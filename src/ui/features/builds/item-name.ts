/**
 * The name the Builds tab shows for an item of the catalogue.
 *
 * @packageDocumentation
 */
import type { CatalogueItem } from '../../../core/deadlock-api/assets.schema';

/**
 * The display name of an item: its English name, or its class name when the catalogue has none.
 *
 * @param item - The item.
 * @returns The name.
 */
export function itemName(item: CatalogueItem): string {
  return item.name ?? item.className;
}
