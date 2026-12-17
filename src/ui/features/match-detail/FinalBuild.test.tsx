/**
 * Tests of the final build of a match: its items show the game's card of the item on hover, like the
 * Builds tab, once the item data is there, and their plain picture before.
 *
 * @packageDocumentation
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import type { CatalogueItem } from '../../../core/deadlock-api/assets.schema';
import type { BuildItemView } from '../../../services/match-breakdown-view';
import { createI18n } from '../../i18n/i18n';
import { ItemDataContext, NO_ITEM_DATA } from '../builds/item-data-context';
import { FinalBuild } from './FinalBuild';

/** Divine Barrier, as the item catalogue knows it. */
const DIVINE_BARRIER: CatalogueItem = {
  id: 4,
  className: 'upgrade_divine_barrier',
  name: 'Divine Barrier',
  kind: 'upgrade',
  slot: 'vitality',
  tier: 4,
  imageUrl: null,
  cost: 6_400,
  isActive: true,
  isImbue: false,
  componentClassNames: [],
};

/** Divine Barrier in the final build, bought at 13:40. */
const BUILD: readonly BuildItemView[] = [
  {
    itemId: 4,
    name: 'Divine Barrier',
    imageUrl: null,
    slot: 'vitality',
    tier: 4,
    boughtAtS: 820,
    imbuedInto: null,
  },
];

/**
 * Render in English.
 *
 * @param element - The element.
 */
async function renderInEnglish(element: ReactElement): Promise<void> {
  const i18n = await createI18n('en');
  render(<I18nextProvider i18n={i18n}>{element}</I18nextProvider>);
}

describe('FinalBuild', () => {
  it("gives an item the game's card on hover once the item data is there", async () => {
    await renderInEnglish(
      <ItemDataContext value={{ ...NO_ITEM_DATA, itemsById: new Map([[4, DIVINE_BARRIER]]) }}>
        <FinalBuild build={BUILD} />
      </ItemDataContext>,
    );

    const item = screen.getByRole('group', { name: 'Divine Barrier' });
    // The card is drawn only while the item is hovered or focused.
    fireEvent.mouseEnter(item);
    expect(within(item).getByRole('tooltip', { hidden: true })).toHaveTextContent('Divine Barrier');
    // The name is written once beside the picture, the time under it.
    expect(screen.getAllByText('Divine Barrier', { ignore: '[role=tooltip] *' })).toHaveLength(1);
  });

  it('shows the plain picture without the item data', async () => {
    await renderInEnglish(<FinalBuild build={BUILD} />);

    expect(screen.queryByRole('tooltip', { hidden: true })).toBeNull();
    expect(screen.getByText('Divine Barrier')).toBeInTheDocument();
  });
});
