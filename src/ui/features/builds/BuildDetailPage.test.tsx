/**
 * Tests of the detail of a build: its categories in order with their titles, optional flags and
 * descriptions, the item cards with their tags, imbue targets and notes, the authors' texts shown as
 * written, the French labels, and a build that is no longer among the most played. The page is
 * rendered in the whole app, on the fixture API.
 *
 * @packageDocumentation
 */
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Language } from '../../../core/settings/language';
import type { BuildsPageView } from '../../../services/builds-page.service';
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

/** The build of the owner's screenshot, in the fixtures. */
const HEAL_AND_STUN = 900_001;

/** The build with the game's own category titles, in the fixtures. */
const DRAGON_SUPPORT = 900_003;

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
 * The card of an item, found by its name among the cards of a category.
 *
 * @param category - The section of the category.
 * @param name - The item's name.
 * @returns The list item of the card.
 */
function cardOf(category: HTMLElement, name: string): HTMLElement {
  // The name is on the tile and again in its hover card: the first one is the tile's.
  const [label] = within(category).getAllByText(name);
  return label?.closest('li') ?? expect.unreachable(`a card for ${name}`);
}

/**
 * The hover card of an item tile: always in the page (the style sheet shows it), so it is found
 * among the hidden elements.
 *
 * @param card - The list item of the tile.
 * @returns The hover card.
 */
function hoverCardOf(card: HTMLElement): HTMLElement {
  return within(card).getByRole('tooltip', { hidden: true });
}

describe('BuildDetailPage', () => {
  it('shows the categories in order, the optional one tagged as such', async () => {
    await renderAt(`/builds/${String(HEAL_AND_STUN)}`, createTestServices({ now: () => NOW }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Heal & Stun Paige - Dead Unlocked' }),
    ).toBeInTheDocument();
    const titles = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(titles).toEqual(['Early Game', 'Mid Game', 'Testing']);
    const sections = screen.getAllByRole('region');
    expect(sections.map((section) => within(section).queryByText('Optional') !== null)).toEqual([
      false,
      false,
      true,
    ]);
    const description = within(sections[1] ?? expect.unreachable('a second category')).getByText(
      'Left to right, adapt the order to the fight',
    );
    // An author's text may hold a long unbroken word (a link): it wraps instead of overflowing.
    expect(description).toHaveClass('whitespace-pre-line', 'break-words');
  });

  it('tags the ACTIVE and IMBUE items, with the ability to imbue on the tile itself', async () => {
    await renderAt(`/builds/${String(HEAL_AND_STUN)}`, createTestServices({ now: () => NOW }));

    const [early] = await screen.findAllByRole('region');
    const section = early ?? expect.unreachable('a category');
    expect(within(cardOf(section, 'Healing Rite')).getAllByText('ACTIVE')[0]).toBeInTheDocument();
    const mystic = cardOf(section, 'Mystic Expansion');
    expect(within(mystic).getAllByText('IMBUE')[0]).toBeInTheDocument();
    // The ability to imbue is part of the tile, not only of its hover card.
    const tile = mystic.querySelector('[data-item-tile]') ?? expect.unreachable('a tile');
    expect(tile).toHaveTextContent('Captivating Read');
    // No tier mark on the tiles, and no delayed browser tooltip for the note.
    expect(within(tile as HTMLElement).queryByText(/^(I|II|III|IV|V)$/)).toBeNull();
    expect(mystic.querySelector('[title]')).toBeNull();
  });

  it('describes an item on hover: cost, tier, effect, ability to imbue and the note', async () => {
    await renderAt(`/builds/${String(HEAL_AND_STUN)}`, createTestServices({ now: () => NOW }));

    const [early] = await screen.findAllByRole('region');
    const card = hoverCardOf(cardOf(early ?? expect.unreachable('a category'), 'Mystic Expansion'));
    expect(card).toHaveTextContent('Mystic Expansion');
    expect(card).toHaveTextContent('800');
    // The souls glyph of the game stands before the cost.
    expect(card.querySelector('[data-souls-icon]')).not.toBeNull();
    expect(card).toHaveTextContent('Tier I');
    expect(card).toHaveTextContent('+4Spirit Power');
    expect(card).toHaveTextContent('Passive');
    expect(card).toHaveTextContent('Imbues an ability to improve it.');
    expect(card).toHaveTextContent('Ability to imbueCaptivating Read');
    expect(card).toHaveTextContent("Author's noteBigger circle, harder to walk out of");
  });

  it('names on the card the items an item is built from', async () => {
    await renderAt(`/builds/${String(HEAL_AND_STUN)}`, createTestServices({ now: () => NOW }));

    const [, mid] = await screen.findAllByRole('region');
    const card = hoverCardOf(cardOf(mid ?? expect.unreachable('a category'), 'Superior Duration'));
    expect(card).toHaveTextContent('Upgrades fromDuration Extender');
  });

  it('describes an item in French, its name and the ability staying in English', async () => {
    await renderAt(
      `/builds/${String(HEAL_AND_STUN)}`,
      createTestServices({ now: () => NOW }),
      'fr',
    );

    const [early] = await screen.findAllByRole('region');
    const card = hoverCardOf(cardOf(early ?? expect.unreachable('a category'), 'Mystic Expansion'));
    expect(card).toHaveTextContent('Mystic Expansion');
    expect(card).toHaveTextContent('Passif');
    expect(card).toHaveTextContent('Imprègne une capacité pour l’améliorer.');
    expect(card).toHaveTextContent('Capacité à imprégnerCaptivating Read');
    expect(card).toHaveTextContent('Note de l’auteur');
  });

  it('shows the description as written: markup as text, line breaks kept', async () => {
    await renderAt(`/builds/${String(DRAGON_SUPPORT)}`, createTestServices({ now: () => NOW }));

    const description = await screen.findByText(/The <b>not bold<\/b> part stays as typed\./);
    expect(description).toHaveClass('whitespace-pre-line');
    expect(description.textContent).toContain('\n');
    expect(description.querySelector('b')).toBeNull();
  });

  it('translates the game titles of the categories and the tags in French', async () => {
    await renderAt(
      `/builds/${String(DRAGON_SUPPORT)}`,
      createTestServices({ now: () => NOW }),
      'fr',
    );

    await screen.findByRole('heading', { level: 1, name: 'PAIGE DRAGON SUPPORT [60% WR]' });
    const titles = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(titles).toEqual(['Début de partie', 'Milieu de partie', 'Fin de partie', 'Counters']);
    const [early] = screen.getAllByRole('region');
    const mystic = cardOf(early ?? expect.unreachable('a category'), 'Mystic Expansion');
    expect(within(mystic).getAllByText('IMPRÉGNEZ')[0]).toBeInTheDocument();
    expect(screen.getAllByText('Optionnel')[0]).toBeInTheDocument();
  });

  it('leaves out an item and an imbue target the catalogue does not know', async () => {
    const test = createTestServices({ now: () => NOW });
    const page = (await test.services.builds.getBuildsPage('en')) ?? expect.unreachable('a page');
    const [first] = page.builds;
    const view = first ?? expect.unreachable('a build');
    const [early, ...rest] = view.build.categories;
    const category = early ?? expect.unreachable('a category');
    const changed: BuildsPageView = {
      ...page,
      builds: [
        {
          ...view,
          build: {
            ...view.build,
            categories: [
              {
                ...category,
                mods: [
                  // A known imbue item, its target unknown to the catalogue.
                  { ...(category.mods[4] ?? expect.unreachable('a mod')), imbueTargetId: 1 },
                  // An item unknown to the catalogue.
                  { itemId: 2, note: 'Unknown item', imbueTargetId: null },
                ],
              },
              ...rest,
            ],
          },
        },
      ],
    };
    vi.spyOn(test.services.builds, 'getBuildsPage').mockResolvedValue(changed);
    await renderAt(`/builds/${String(HEAL_AND_STUN)}`, test);

    const [section] = await screen.findAllByRole('region');
    const items = within(section ?? expect.unreachable('a category')).getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('Mystic Expansion');
    const tile =
      items[0]?.querySelector('[data-item-tile]') ?? expect.unreachable('the tile of the item');
    expect(tile).not.toHaveTextContent('Captivating Read');
  });

  it('says when the build is no longer among the most played, with a way back', async () => {
    await renderAt('/builds/12345', createTestServices({ now: () => NOW }));

    expect(
      await screen.findByText('This build is no longer among the most played builds.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the builds' })).toHaveAttribute(
      'href',
      '/builds',
    );
  });
});
