/**
 * TanStack Query hooks of the two counter pages of the Paige tab.
 *
 * The heroes and the figures are two queries on purpose: the figures may take several seconds the
 * first time (five requests to deadlock-api), and the pages are written by hand first, so they show
 * at once and the figures join them when they are there (see `CountersService`).
 *
 * @packageDocumentation
 */
import { useQuery } from '@tanstack/react-query';
import { useServices } from '../../app/ServicesContext';

/** Key prefix of the counter pages in the TanStack Query cache; they depend on no account. */
export const COUNTERS_QUERY_KEY = ['paige-counters'] as const;

/**
 * The hero catalogue, for the names and portraits of the counter page.
 *
 * The answer is not kept for the launch: it is empty while no account is linked, and the page opened
 * again after the link shows the portraits.
 *
 * @returns The TanStack Query result holding the heroes, none without a catalogue.
 */
export function useCounterHeroes() {
  const { counters } = useServices();
  return useQuery({
    queryKey: [...COUNTERS_QUERY_KEY, 'heroes'],
    queryFn: () => counters.getHeroes(),
    staleTime: 0,
  });
}

/**
 * The figures of the counter pages, read once for the launch: the service keeps them for a week.
 *
 * @returns The TanStack Query result holding the figures.
 */
export function useCounterStats() {
  const { counters } = useServices();
  return useQuery({
    queryKey: [...COUNTERS_QUERY_KEY, 'stats'],
    queryFn: () => counters.getStats(),
    staleTime: Number.POSITIVE_INFINITY,
    // A refusal of deadlock-api is not worth insisting on: the page says so and goes without.
    retry: false,
  });
}
