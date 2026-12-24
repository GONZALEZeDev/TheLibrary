/**
 * Tests of the Builds tab: the order of its parts, the popular items laid out like the game's page,
 * the most played builds with their end-game items, the French labels and the way back from a
 * failed download. The page is rendered in the whole app, on the fixture API.
 *
 * @packageDocumentation
 */
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Language } from '../../../core/settings/language';
import {
  createTestQueryClient,
  createTestServices,
  type TestServices,
} from '../../../test/create-test-services';
import { AppProviders } from '../../app/AppProviders';
import { createAppRouter } from '../../app/router';
import { createI18n } from '../../i18n/i18n';

/** Time of the tests. */
const NOW = Date.UTC(2026, 11, 8, 15, 0, 0);

/**
 * Render the whole app at an address.
 *
 * @param path - The address to open.
 * @param test - The services of the test.
 * @param language - The UI language.
 */
async function renderAt(path: string, test: TestServices, language: Language = 'en') {
  const i18n = await createI18n(language);
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  render(
    <AppProviders
      services={test.services}
      queryClient={createTestQueryClient(test.logger)}
      i18n={i18n}
    >
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

/**
 * Whether an element comes before another one in the document.
 *
 * @param first - The element expected first.
 * @param second - The element expected after it.
 * @returns `true` when `first` precedes `second`.
 */
function precedes(first: Element, second: Element): boolean {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}

describe('BuildsPage', () => {
  it('shows the title, the notice, the popular items, the builds, then the reminder', async () => {
    await renderAt('/builds', createTestServices({ now: () => NOW }));

    const popular = await screen.findByRole('heading', { name: 'Popular items' });
    const title = screen.getByRole('heading', { level: 1, name: 'Builds' });
    const notice = screen.getByText(/not authoritative/);
    const list = screen.getByRole('heading', { name: 'Most played builds' });
    const reminder = screen.getByText(/Deadlock is a MOBA/);
    expect(precedes(title, notice)).toBe(true);
    expect(precedes(notice, popular)).toBe(true);
    expect(precedes(popular, list)).toBe(true);
    expect(precedes(list, reminder)).toBe(true);
  });

  it('lays the popular items out by slot, Weapon, Spirit then Vitality, and by soul cost', async () => {
    await renderAt('/builds', createTestServices({ now: () => NOW }));

    const table = await screen.findByRole('table');
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(headers).toEqual(['Weapon', 'Spirit', 'Vitality']);
    const costs = within(table)
      .getAllByRole('rowheader')
      .map((header) => header.textContent);
    expect(costs).toEqual(['800', '1,600', '3,200', '6,400']);
    for (const header of within(table).getAllByRole('rowheader')) {
      expect(header.querySelector('[data-souls-icon]')).not.toBeNull();
    }
    // The name is on the tile and again on its hover card.
    expect(within(table).getAllByText('Mystic Expansion')[0]).toBeInTheDocument();
    expect(within(table).getByText('84%')).toBeInTheDocument();
    // The ability it is imbued into most often, with its share of the imbues, on the tile itself.
    const mystic = [...table.querySelectorAll('[data-item-tile]')].find((candidate) =>
      candidate.textContent.includes('Mystic Expansion'),
    );
    expect(mystic).toHaveTextContent('Captivating Read73%');
    // Bought in fewer than 30 % of the matches: left out.
    expect(within(table).queryByText('Vortex Web')).toBeNull();
  });

  it('ranks the five most played builds, each linking to its detail', async () => {
    await renderAt('/builds', createTestServices({ now: () => NOW }));

    const links = await screen.findAllByRole('link', { name: /^Open the build/ });
    expect(links).toHaveLength(5);
    const [first] = links;
    expect(first).toHaveAttribute('href', '/builds/900001');
    expect(first).toHaveTextContent('Heal & Stun Paige - Dead Unlocked');
    expect(first).toHaveTextContent('26,738 matches · 58% won');
  });

  it('sums a build up with the items it ends a match with', async () => {
    await renderAt('/builds', createTestServices({ now: () => NOW }));

    const [first] = await screen.findAllByRole('article');
    const build = first ?? expect.unreachable('a build');
    // The tiles, each with its own hover card: outside the link, which holds the name only.
    const tiles = [...build.querySelectorAll('[data-item-tile]')];
    expect(tiles).toHaveLength(12);
    expect(tiles[0]).toHaveTextContent('Transcendent Cooldown');
    const names = tiles.map((tile) => tile.textContent);
    // Built into Superior Duration: consumed by the end of the match.
    expect(names).not.toContain('Duration Extender');
    // Only in the optional "Testing" category.
    expect(names).not.toContain('Curse');
    expect(within(build).getAllByRole('tooltip', { hidden: true })).toHaveLength(12);
  });

  it('tells while it loads that it fetches the data of a new game version', async () => {
    const test = createTestServices({ now: () => NOW });
    vi.spyOn(test.services.builds, 'getGameDataStatus').mockResolvedValue({
      latestVersion: 6900,
      outdated: true,
    });
    // The page never comes: the loading line stays.
    vi.spyOn(test.services.builds, 'getBuildsPage').mockReturnValue(new Promise(() => undefined));
    await renderAt('/builds', test);

    expect(
      await screen.findByText(
        'New game version detected (6900): TheLibrary is fetching the latest data…',
      ),
    ).toBeInTheDocument();
  });

  it('speaks French, item names staying in English', async () => {
    await renderAt('/builds', createTestServices({ now: () => NOW }), 'fr');

    expect(await screen.findByRole('heading', { name: 'Objets populaires' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Builds les plus joués' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Vitalité' })).toBeInTheDocument();
    expect(screen.getAllByText('Mystic Expansion').length).toBeGreaterThan(0);
  });

  it('reads the page once when the player moves between the list and a build', async () => {
    const test = createTestServices({ now: () => NOW });
    const read = vi.spyOn(test.services.builds, 'getBuildsPage');
    await renderAt('/builds', test);

    const [first] = await screen.findAllByRole('link', { name: /^Open the build/ });
    fireEvent.click(first ?? expect.unreachable('a build'));
    await screen.findByRole('link', { name: 'Back to the builds' });
    fireEvent.click(screen.getByRole('link', { name: 'Back to the builds' }));
    await screen.findByRole('heading', { name: 'Popular items' });

    expect(read).toHaveBeenCalledTimes(1);
  });

  it('says it could not load the builds, and tries again on request', async () => {
    const test = createTestServices({ now: () => NOW });
    const read = vi.spyOn(test.services.builds, 'getBuildsPage').mockResolvedValue(null);
    await renderAt('/builds', test);

    expect(await screen.findByText('Could not load the builds.')).toBeInTheDocument();
    read.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('heading', { name: 'Popular items' })).toBeInTheDocument();
  });
});
