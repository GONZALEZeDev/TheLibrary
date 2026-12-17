/**
 * The Purchases tab of one match, read through TanStack Query: the enemies who weighed on the match,
 * their counters and the key items of the build's style (see `PurchaseReviewService`).
 *
 * The read may download the purchase references of the tier above, but never waits for them longer
 * than the service's budget, so the loading gate of the page, which waits for this read like for
 * the other tabs, always opens in time. A download that outlasts the budget goes on (deadlock-api can
 * take half a minute to compute a reference the first time): while the review says one is on its
 * way, the tab is read again every few seconds, which waits on the same download rather than
 * starting another, until it has arrived. The query sits under the details of the match, like the
 * other tabs, so that it is read again when the match's detail changes.
 *
 * @packageDocumentation
 */
import { useQuery } from '@tanstack/react-query';
import type { MatchId } from '../../../core/domain/match';
import type { PurchasesTabView } from '../../../services/purchase-review.service';
import { useServices } from '../../app/ServicesContext';
import { BREAKDOWN_QUERY_KEY_OF, TAB_STALE_TIME_MS } from './use-match-breakdown';

/**
 * The query key of the Purchases tab of a match.
 *
 * @param matchId - The match.
 * @returns The key.
 */
export function purchasesQueryKeyOf(matchId: MatchId) {
  return [...BREAKDOWN_QUERY_KEY_OF(matchId), 'purchases'] as const;
}

/** How often the tab is read again while a download of the references is on its way. */
const PENDING_REFETCH_MS = 4_000;

/**
 * When to read the tab again.
 *
 * @param view - The tab as last read, or `undefined` before the first answer.
 * @returns The delay before the next reading (`PENDING_REFETCH_MS`) while a download is on its
 *   way, `false` otherwise.
 */
export function refetchWhilePending(view: PurchasesTabView | undefined): number | false {
  return view?.kind === 'ready' && view.review.pending ? PENDING_REFETCH_MS : false;
}

/**
 * The Purchases tab of one match.
 *
 * @param matchId - The match.
 * @param options - How the tab is asked for.
 * @param options.enabled - Whether to read it now; `true` by default.
 * @param options.poll - Whether this caller shows the tab, and so reads it again every
 *   `PENDING_REFETCH_MS` while a download of the references is on its way; `true` by default. The
 *   loading gate of the match page reads the tab without showing it, and passes `false`: each reading
 *   reads the archive and the catalogues again, which is wasted while the player looks at another tab.
 * @returns The TanStack Query result holding the view of the tab: `ready`, `not_archived` or
 *   `unreadable`.
 */
export function usePurchasesTab(
  matchId: MatchId,
  options: { readonly enabled?: boolean; readonly poll?: boolean } = {},
) {
  const poll = options.poll ?? true;
  const { purchases } = useServices();
  return useQuery({
    queryKey: purchasesQueryKeyOf(matchId),
    queryFn: () => purchases.getPurchasesTab(matchId),
    enabled: options.enabled ?? true,
    staleTime: TAB_STALE_TIME_MS,
    // TanStack Query polls a query while one of its observers asks to: the ones that show the tab.
    refetchInterval: (query) => (poll ? refetchWhilePending(query.state.data) : false),
    // A failed read is an answer the tab shows; the next opening asks again.
    retry: false,
  });
}
