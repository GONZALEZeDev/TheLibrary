/**
 * TanStack Query hook of the Builds page.
 *
 * It goes through `BuildsPageService`, which keeps the page for the current UTC day and downloads it
 * again at the first read of a new day. The builds are the same in every language (the texts of the
 * builds are their authors', the item and ability names are English), but the cards of the items
 * are in the language of the UI: the language is part of the key, and a change of language reads the
 * cards of the new one.
 *
 * A second hook, {@link useGameDataStatus}, tells while the page loads whether a game update came out
 * since the item data was kept: the tab then says that it fetches the data of the new version.
 *
 * The page read is kept fresh in memory until the next UTC midnight, when the service would download
 * a new one: moving between the list and a build, or coming back to the tab, reads nothing again. A
 * refresh that failed (the page of the day before is then served) is not tried again at each move
 * either, which would spend the budgets of deadlock-api for nothing.
 *
 * @packageDocumentation
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FALLBACK_LANGUAGE, isLanguage, type Language } from '../../../core/settings/language';
import { useServices } from '../../app/ServicesContext';

/** One day, in milliseconds. */
const DAY_MS = 86_400_000;

/**
 * How long a page read now stays fresh in memory: until the next UTC midnight, when the service
 * starts a new day of the page.
 *
 * @returns The time left until the next UTC midnight, in milliseconds.
 */
function untilNextUtcMidnight(): number {
  const now = Date.now();
  return (Math.floor(now / DAY_MS) + 1) * DAY_MS - now;
}

/**
 * Key of the Builds page in the TanStack Query cache. The page does not depend on the linked
 * account, so an account change leaves it as it is.
 */
export const BUILDS_PAGE_QUERY_KEY = ['builds-page'] as const;

/**
 * The Builds page: Paige's most played builds and her popular items.
 *
 * @returns The TanStack Query result holding the page.
 */
export function useBuildsPage() {
  const { builds } = useServices();
  const language = useUiLanguage();
  return useQuery({
    queryKey: [...BUILDS_PAGE_QUERY_KEY, language],
    queryFn: () => builds.getBuildsPage(language),
    staleTime: untilNextUtcMidnight,
  });
}

/** Key of the status of the item data in the TanStack Query cache. */
export const GAME_DATA_STATUS_QUERY_KEY = ['builds-game-data-status'] as const;

/**
 * Whether a game update came out since the item data of the UI language was kept: read once when the
 * tab opens, and never again for the rest of the launch (the page then holds the new data).
 *
 * @returns The TanStack Query result holding the latest game version and whether the data is outdated.
 */
export function useGameDataStatus() {
  const { builds } = useServices();
  const language = useUiLanguage();
  return useQuery({
    queryKey: [...GAME_DATA_STATUS_QUERY_KEY, language],
    queryFn: () => builds.getGameDataStatus(language),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** Key of the item data of the match pages in the TanStack Query cache (the language follows). */
export const ITEM_DATA_QUERY_KEY = ['item-data'] as const;

/**
 * The item data the match pages show their item cards with: the catalogue and the cards in the
 * language of the UI (see `BuildsPageService.getItemData`). It changes with a game update only, so
 * it is read once per language for the launch.
 *
 * @returns The TanStack Query result holding the item data.
 */
export function useItemDataQuery() {
  const { builds } = useServices();
  const language = useUiLanguage();
  return useQuery({
    queryKey: [...ITEM_DATA_QUERY_KEY, language],
    queryFn: () => builds.getItemData(language),
    staleTime: Number.POSITIVE_INFINITY,
    // Without it, the items show as before, without their cards.
    retry: false,
  });
}

/**
 * The language the UI is shown in, as the services name it.
 *
 * @returns The language; the fallback one when i18next holds another.
 */
function useUiLanguage(): Language {
  const { i18n } = useTranslation();
  return isLanguage(i18n.language) ? i18n.language : FALLBACK_LANGUAGE;
}
