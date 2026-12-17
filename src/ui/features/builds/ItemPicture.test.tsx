/**
 * Tests of the picture of an item listed by its id: the game's card on hover once the item data is
 * there and the catalogue knows the item, the plain picture otherwise.
 *
 * @packageDocumentation
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it } from 'vitest';
import type { CatalogueItem } from '../../../core/deadlock-api/assets.schema';
import { createI18n } from '../../i18n/i18n';
import { ItemDataContext, NO_ITEM_DATA } from './item-data-context';
import { ItemPicture } from './ItemPicture';

afterEach(cleanup);

/** Metal Skin, as the item catalogue knows it. */
const METAL_SKIN: CatalogueItem = {
  id: 7,
  className: 'upgrade_metal_skin',
  name: 'Metal Skin',
  kind: 'upgrade',
  slot: 'vitality',
  tier: 3,
  imageUrl: 'https://assets-bucket.deadlock-api.com/items/metal_skin.webp',
  cost: 3_200,
  isActive: true,
  isImbue: false,
  componentClassNames: [],
};

/** Item data whose catalogue knows Metal Skin only. */
const ITEM_DATA = { ...NO_ITEM_DATA, itemsById: new Map([[7, METAL_SKIN]]) };

/**
 * Render in English, with the item data when it is given.
 *
 * @param element - The element.
 * @param withData - Whether the page provides the item data.
 */
async function renderPicture(element: ReactElement, withData = true): Promise<void> {
  const i18n = await createI18n('en');
  render(
    <I18nextProvider i18n={i18n}>
      {withData ? <ItemDataContext value={ITEM_DATA}>{element}</ItemDataContext> : element}
    </I18nextProvider>,
  );
}

describe('ItemPicture', () => {
  it("shows the game's card of a known item on hover, without naming it twice", async () => {
    await renderPicture(<ItemPicture itemId={7} imageUrl={null} size="medium" />);

    const item = screen.getByRole('group', { name: 'Metal Skin' });
    // The card is drawn only while the item is hovered or focused: its panel is empty until then.
    expect(within(item).getByRole('tooltip', { hidden: true })).toBeEmptyDOMElement();
    fireEvent.mouseEnter(item);
    expect(within(item).getByRole('tooltip', { hidden: true })).toHaveTextContent('Metal Skin');
    fireEvent.mouseLeave(item);
    expect(within(item).getByRole('tooltip', { hidden: true })).toBeEmptyDOMElement();
    fireEvent.mouseEnter(item);
    // The page writes the name beside the picture: the tile holds no hidden name of its own.
    expect(item.querySelector('.sr-only')).toBeNull();
    expect(item.querySelector('[data-item-tile]')).toHaveClass('size-10');
  });

  it('draws a small tile for a line of text', async () => {
    await renderPicture(<ItemPicture itemId={7} imageUrl={null} size="small" />);

    const tile = screen
      .getByRole('group', { name: 'Metal Skin' })
      .querySelector('[data-item-tile]');
    expect(tile).toHaveClass('size-7');
  });

  it.each([
    ['an item the catalogue does not know', 99, true],
    ['an item without an id', null, true],
    ['a page without the item data', 7, false],
  ] as const)('shows the plain picture for %s', async (_case, itemId, withData) => {
    await renderPicture(
      <ItemPicture itemId={itemId} imageUrl={METAL_SKIN.imageUrl} size="small" />,
      withData,
    );

    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();
    expect(document.querySelector('img')).toHaveAttribute('src', METAL_SKIN.imageUrl);
  });
});
