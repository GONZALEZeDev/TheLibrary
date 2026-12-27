/**
 * Tests of the Thanks page: its tab right above the settings, the players it names, all the
 * same, in both languages, and the page without its portrait. It is rendered in the whole app.
 *
 * @packageDocumentation
 */
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Language } from '../../../core/settings/language';
import { createTestQueryClient, createTestServices } from '../../../test/create-test-services';
import { AppProviders } from '../../app/AppProviders';
import { createAppRouter } from '../../app/router';
import { createI18n } from '../../i18n/i18n';
import { CONTRIBUTORS } from './contributors';
import { GLOAT_PORTRAIT_URL } from './ThanksPage';

/**
 * Render the whole app at an address.
 *
 * @param path - The address to open.
 * @param language - The UI language.
 * @returns The render result.
 */
async function renderAt(path: string, language: Language = 'en') {
  const test = createTestServices();
  const i18n = await createI18n(language);
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  return render(
    <AppProviders
      services={test.services}
      queryClient={createTestQueryClient(test.logger)}
      i18n={i18n}
    >
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

/** The portrait: decorative, so it has no role to find it by. */
const portraitIn = (container: HTMLElement) =>
  container.querySelector(`img[src="${GLOAT_PORTRAIT_URL}"]`);

describe('ThanksPage', () => {
  it('opens from the tab right above the settings', async () => {
    await renderAt('/settings');

    const navigation = await screen.findByRole('navigation', { name: 'Main navigation' });
    const tabs = within(navigation).getAllByRole('link');
    expect(tabs.slice(-2).map((tab) => tab.textContent)).toEqual(['Thanks', 'Settings']);
    fireEvent.click(within(navigation).getByRole('link', { name: 'Thanks' }));

    // The page, and not only its loading gate, which has the same title.
    expect(await screen.findByRole('list', { name: 'Players thanked' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Thanks' })).toBeInTheDocument();
  });

  it('names every player in one list, and says where they come from for all of them', async () => {
    const { container } = await renderAt('/thanks');

    const list = await screen.findByRole('list', { name: 'Players thanked' });
    // A name and nothing else: no player stands out from the others.
    const names = within(list).getAllByRole('listitem');
    expect(names.map((name) => name.textContent)).toEqual(CONTRIBUTORS);
    expect(
      screen.getByText(/from the Paige leaderboards and the official Deadlock Discord/),
    ).toBeInTheDocument();
    expect(portraitIn(container)).toBeInTheDocument();
  });

  it('lists the names in alphabetical order', () => {
    expect(CONTRIBUTORS).toEqual(
      CONTRIBUTORS.toSorted((first, second) => first.localeCompare(second, 'en')),
    );
  });

  it('shows without the portrait when it cannot be loaded', async () => {
    const { container } = await renderAt('/thanks');
    await screen.findByText('Oniby');

    fireEvent.error(portraitIn(container) ?? expect.unreachable('the portrait is there'));

    expect(portraitIn(container)).toBeNull();
    expect(screen.getByText('Oniby')).toBeInTheDocument();
  });

  it('speaks French, the names staying as they are', async () => {
    await renderAt('/thanks', 'fr');

    expect(await screen.findByRole('list', { name: 'Joueurs remerciés' })).toHaveTextContent(
      'Oniby',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Remerciements' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Remerciements' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});
