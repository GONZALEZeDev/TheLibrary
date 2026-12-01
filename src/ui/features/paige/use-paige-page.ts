/**
 * TanStack Query hook of the Paige page.
 *
 * It goes through `PaigePageService`: at the first opening of the tab in a launch of the app, the
 * page is downloaded again, and the tab shows its loading line until the values of this launch are
 * in, so that the player never sees the values of before a game patch. The openings that follow,
 * in the same launch, read the page kept by the service, at once. The API is asked once per launch
 * and language at most.
 *
 * The language is part of the query key: the page of each language is its own cache entry, so a
 * change of language reads (or downloads) the page of the new one, and never shows the other.
 *
 * @packageDocumentation
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FALLBACK_LANGUAGE, isLanguage } from '../../../core/settings/language';
import { useServices } from '../../app/ServicesContext';

/**
 * Key prefix of the Paige page in the TanStack Query cache. The page does not depend on the linked
 * account, so an account change leaves it as it is.
 */
export const PAIGE_PAGE_QUERY_KEY = ['paige-page'] as const;

/**
 * The Paige page in the UI language, as of this launch of the app.
 *
 * @returns The TanStack Query result holding the page.
 */
export function usePaigePage() {
  const { paige } = useServices();
  const { i18n } = useTranslation();
  const language = isLanguage(i18n.language) ? i18n.language : FALLBACK_LANGUAGE;
  return useQuery({
    queryKey: [...PAIGE_PAGE_QUERY_KEY, language],
    queryFn: () => paige.getPaigePage(language),
  });
}
