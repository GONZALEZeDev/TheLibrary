/**
 * Tests of the two counter pages of the Paige tab: the way in and back, the heroes with their items
 * and figures, the search, the families of items that counter Paige with how to adapt, and the pages
 * without the figures. They are rendered in the whole app, on the fixture API.
 *
 * @packageDocumentation
 */
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PAIGE_THREATS } from '../../../core/counters/paige-threats';
import { AppError } from '../../../core/errors/app-error';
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
const NOW = Date.UTC(2026, 11, 27, 15, 0, 0);

/** The line that says the figures are there, in English. */
const FIGURES_LINE = 'Figures from Paige matches from Oracle rank up, last 30 days.';

/**
 * Render the whole app at an address.
 *
 * @param path - The address to open.
 * @param test - The services of the test.
 * @param language - The UI language.
 */
async function renderAt(
  path: string,
  test: TestServices = createTestServices({ now: () => NOW }),
  language: Language = 'en',
) {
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
 * The row of a hero, once the figures and the items are there.
 *
 * @param name - The hero.
 * @param figuresLine - The line that says the figures are there.
 * @returns The list item of the hero.
 */
async function findHero(name: string, figuresLine = FIGURES_LINE): Promise<HTMLElement> {
  await screen.findByText(figuresLine);
  await screen.findAllByRole('group', { name: 'Knockdown' });
  const title = screen.getByRole('heading', { level: 2, name });
  return title.closest('li') ?? expect.unreachable(`a row for ${name}`);
}

describe('HeroCountersPage', () => {
  it('opens from the Paige page and goes back to it', async () => {
    await renderAt('/paige');

    fireEvent.click(await screen.findByRole('link', { name: 'Counter each hero' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Counter each hero' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Paige' })).toHaveAttribute('href', '/paige');
  });

  it('shows the item bought more against a hero with its figures, then the advised one', async () => {
    await renderAt('/paige/counters');

    const vindicta = await findHero('Vindicta');
    expect(vindicta).toHaveTextContent('Flies and finishes targets from very far with a rifle.');
    const items = within(vindicta).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Knockdown');
    expect(items[0]).toHaveTextContent('Stuns, for longer on a target in the air');
    expect(items[0]).toHaveTextContent('Bought in 81% of matches, 36% usually');
    expect(items.at(-1)).toHaveTextContent('Slowing Hex');
    expect(items.at(-1)).toHaveTextContent('Advised');
  });

  it('lists the heroes by name, without Paige', async () => {
    await renderAt('/paige/counters');
    await findHero('Vindicta');

    const names = screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent);
    expect(names).toEqual(names.toSorted((a, b) => a.localeCompare(b, 'en')));
    expect(names).not.toContain('Paige');
  });

  it('narrows the list to the name searched for', async () => {
    await renderAt('/paige/counters');
    await findHero('Vindicta');

    const search = screen.getByRole('searchbox', { name: 'Search for a hero' });
    fireEvent.change(search, { target: { value: ' vind' } });
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(1);
    fireEvent.change(search, { target: { value: 'nobody' } });
    expect(screen.getByText('No hero has that name.')).toBeInTheDocument();
  });

  it('says that it loads until the heroes, the items and the figures are there', async () => {
    const test = createTestServices({ now: () => NOW });
    const { counters } = test.services;
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const getStats = counters.getStats.bind(counters);
    vi.spyOn(counters, 'getStats').mockImplementation(async () => {
      await released;
      return getStats();
    });
    await renderAt('/paige/counters', test);

    expect(await screen.findByText('Loading the heroes and the advice…')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull();

    release();
    expect(await findHero('Vindicta')).toHaveTextContent('81% of matches');
  });

  it('offers to try again when the items cannot be read', async () => {
    const test = createTestServices({ now: () => NOW });
    const read = vi
      .spyOn(test.services.builds, 'getItemData')
      .mockRejectedValueOnce(new AppError('network', 'Offline'));
    await renderAt('/paige/threats', test);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'Cancel your control' })).toBeInTheDocument();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps the advice when the figures cannot be had', async () => {
    const test = createTestServices({ now: () => NOW });
    vi.spyOn(test.services.counters, 'getStats').mockRejectedValue(
      new AppError('service_unavailable', 'deadlock-api is down'),
    );
    await renderAt('/paige/counters', test);

    const vindicta = await findHero(
      'Vindicta',
      'The figures are not available right now. The advice still holds.',
    );
    expect(within(vindicta).getAllByText('Advised')).toHaveLength(2);
    expect(within(vindicta).queryByText(/usually/)).toBeNull();
  });

  it('speaks French, the names of the heroes, items and ranks staying in English', async () => {
    await renderAt('/paige/counters', undefined, 'fr');

    const vindicta = await findHero(
      'Vindicta',
      'Chiffres des parties de Paige à partir du rang Oracle, 30 derniers jours.',
    );
    expect(vindicta).toHaveTextContent('Vole et achève de très loin avec son fusil.');
    expect(vindicta).toHaveTextContent('Knockdown');
    expect(vindicta).toHaveTextContent('Conseillé');
  });
});

describe('PaigeThreatsPage', () => {
  it('shows each family with its items, their figures and how to adapt', async () => {
    await renderAt('/paige/threats');
    await screen.findByText(FIGURES_LINE);
    await screen.findAllByRole('group', { name: 'Indomitable' });

    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(PAIGE_THREATS.length);
    const control = screen.getByRole('region', { name: 'Cancel your control' });
    const [dispel, , indomitable] = within(control).getAllByRole('group');
    expect(dispel?.closest('li')).toHaveTextContent('Bought by 25% of your opponents');
    expect(indomitable?.closest('li')).toHaveTextContent('A joker');
    const tips = within(control).getByRole('list', { name: 'How to adapt' });
    expect(within(tips).getAllByRole('listitem')).toHaveLength(3);
    // The items the owner named each have their place.
    expect(
      within(screen.getByRole('region', { name: 'Shut you down' })).getByText('Cursed Relic'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Soak your abilities' })).getByText('Spellbreaker'),
    ).toBeInTheDocument();
  });

  it('writes every tip and every item, in both languages', async () => {
    for (const language of ['en', 'fr'] as const) {
      const i18n = await createI18n(language);
      for (const { family, items, tips } of PAIGE_THREATS) {
        for (let number = 1; number <= tips; number += 1) {
          expect(i18n.exists(`threats.family.${family}.tip${String(number)}`)).toBe(true);
        }
        for (const className of items) {
          expect(i18n.exists(`threats.item.${className}`)).toBe(true);
        }
      }
    }
  });
});
