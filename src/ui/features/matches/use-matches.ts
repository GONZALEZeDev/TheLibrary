/**
 * TanStack Query hooks of the match history screen, the dashboard and the header of the match page:
 * the whole history under a filter, one match of the history, the latest matches of a hero, the hero
 * names and assets and the state of the synchronisation.
 *
 * Every query goes through a service and reads local data, except the hero names and assets,
 * downloaded only when their weekly cache is stale: they work offline. Query keys never contain an
 * account id: the services resolve the account themselves, and keys are logged when a query fails.
 *
 * @packageDocumentation
 */
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import type { Hero, HeroId } from '../../../core/domain/hero';
import type { MatchId } from '../../../core/domain/match';
import type { HistoryFilter } from '../../../services/matches.service';
import type { AppServices } from '../../../services/app-services';
import { useServices } from '../../app/ServicesContext';

/** Prefix of every query about stored matches. */
export const MATCHES_QUERY_KEY = ['matches'] as const;

/**
 * Prefix of every query about the match details: their summary ({@link DETAILS_SUMMARY_QUERY_KEY}),
 * the detail of one match (read by the match detail page, under `['details', 'match', matchId]`),
 * its analysis (under `[...DETAILS_QUERY_KEY, 'analysis', matchId]`, see `useMatchAnalysis`) and the
 * damage and players tabs (under `[...DETAILS_QUERY_KEY, 'breakdown', matchId]`, see
 * `useDamageTab`).
 */
export const DETAILS_QUERY_KEY = ['details'] as const;

/** Key of the query that counts the match details by status, shown by the synchronisation banner. */
export const DETAILS_SUMMARY_QUERY_KEY = [...DETAILS_QUERY_KEY, 'summary'] as const;

/** Prefix of every query about the synchronisation. */
export const SYNC_QUERY_KEY = ['sync'] as const;

/**
 * Key of the query that reads the hero catalogue, and prefix of the queries about it: the names
 * ({@link useHeroNames}, under this very key) and the assets ({@link useHeroAssets}, under
 * `[...HEROES_QUERY_KEY, 'assets']`). Without an account the catalogue is empty (the app contacts
 * nobody), so an account change must read it again: see `resetAccountData`, which resets every
 * query under this prefix.
 */
export const HEROES_QUERY_KEY = ['heroes'] as const;

/**
 * How long a read of the hero catalogue is kept before a screen asks again: an hour. The service
 * caches the catalogue for a week, so asking it again within the hour is pointless. Shared by the
 * names and the assets, which read the same catalogue.
 */
const HERO_CATALOGUE_STALE_TIME_MS = 60 * 60_000;

/**
 * How long the read of a history stays in the cache once no screen shows it: an hour. The list is
 * left for a match, and the player can read it for a long time (its timeline, its players); when
 * they go back, the list must be drawn at once from the cache, at its full height, for the router to
 * give the scroll position back (it sets it right when the page is drawn, and would find a list
 * still loading, too short to scroll). The default of five minutes is shorter than a visit. The
 * cache holds one entry for each filter picked, and an account change resets them all.
 */
const HISTORY_GC_TIME_MS = 60 * 60_000;

/**
 * Shortest time between two refreshes caused by the progress of the detail queue. The queue
 * reports each match it records, and it can record several in a second: refreshing the list of
 * matches and the counts at every one would read the database far more often than a person can
 * see the change.
 */
const DETAIL_REFRESH_INTERVAL_MS = 1000;

/**
 * The whole history of the linked account under a filter, newest first, for the match list.
 *
 * The key holds the filter and sits under {@link MATCHES_QUERY_KEY}, so each filter keeps its own
 * cache entry, and whatever refreshes the matches (a synchronisation, the detail queue, an account
 * change) refreshes every one of them.
 *
 * A filter that has not been read yet shows the list of the previous filter until its own read ends
 * (`placeholderData: keepPreviousData`, flagged by `isPlaceholderData`): the screen never falls back
 * to its loading state between two filters, so the filters stay on screen and the radio just picked
 * keeps the focus. An account change resets these queries, which leaves no previous list to show.
 *
 * @param filter - The hero and the result to keep.
 * @returns The TanStack Query result holding `no_account`, or the matches that fit the filter and
 *   the unfiltered number of matches of the account.
 */
export function useHistory(filter: HistoryFilter) {
  const { matches } = useServices();
  return useQuery({
    queryKey: [...MATCHES_QUERY_KEY, 'history', filter.hero, filter.result],
    queryFn: () => matches.listHistory(filter),
    placeholderData: keepPreviousData,
    gcTime: HISTORY_GC_TIME_MS,
  });
}

/**
 * One match of the linked account, as the history lists it: what the header of the match page shows
 * (the hero, the result, the type and the date of the match) and where its detail stands.
 *
 * The key sits under {@link MATCHES_QUERY_KEY}, so whatever refreshes the matches (a
 * synchronisation, the detail queue, an account change) refreshes the header too.
 *
 * @param matchId - The match.
 * @returns The TanStack Query result holding the match, or `null` when no account is linked or the
 *   account has no such match.
 */
export function useMatchSummary(matchId: MatchId) {
  const { matches } = useServices();
  return useQuery({
    queryKey: [...MATCHES_QUERY_KEY, 'one', matchId],
    queryFn: () => matches.getMatch(matchId),
  });
}

/**
 * The latest normal-mode matches of a hero, with their figures, for the dashboard.
 *
 * The key sits under {@link MATCHES_QUERY_KEY}, so whatever refreshes the matches (a
 * synchronisation, the detail queue, an account change) refreshes the dashboard too.
 *
 * @param heroId - The hero.
 * @param limit - Maximum number of matches.
 * @returns The TanStack Query result holding `no_account`, or the matches and their figures.
 */
export function useLatestMatches(heroId: HeroId, limit: number) {
  const { matches } = useServices();
  return useQuery({
    queryKey: [...MATCHES_QUERY_KEY, 'latest', heroId, limit],
    queryFn: () => matches.listLatest(heroId, limit),
  });
}

/**
 * Index the hero catalogue by hero id. A module-level function, so that TanStack Query runs it
 * again only when the catalogue changes, and the map keeps its identity between renders.
 *
 * @param heroes - The hero catalogue.
 * @returns The English name of each hero, by id.
 */
function namesById(heroes: readonly Hero[]): ReadonlyMap<HeroId, string> {
  return new Map(heroes.map((hero) => [hero.id, hero.name]));
}

/**
 * The English names of the heroes, by hero id.
 *
 * @param enabled - Whether the names are needed now. The catalogue may have to be downloaded, so
 *   it is only asked for when there are matches to name: without an account, the app contacts
 *   nobody.
 * @returns The TanStack Query result holding a map from hero id to name.
 */
export function useHeroNames(enabled: boolean) {
  const { heroes } = useServices();
  return useQuery({
    queryKey: HEROES_QUERY_KEY,
    queryFn: () => heroes.getHeroes(),
    enabled,
    select: namesById,
    staleTime: HERO_CATALOGUE_STALE_TIME_MS,
  });
}

/**
 * The heroes of the catalogue with their English names, their portraits and their loadouts, for the
 * screens that show a hero's image (the header of the match page).
 *
 * It is a query of its own, under `[...HEROES_QUERY_KEY, 'assets']`, and not the one of
 * {@link useHeroNames}: the two read the same catalogue but keep different shapes (the names are the
 * bare heroes, indexed by a `select`), and two shapes must never share one cache entry. The key sits
 * under {@link HEROES_QUERY_KEY}, so an account change resets both together.
 *
 * @param enabled - Whether the assets are needed now. The catalogue may have to be downloaded, so it
 *   is only asked for when a screen shows heroes: without an account, the app contacts nobody.
 * @returns The TanStack Query result holding the heroes with their assets.
 */
export function useHeroAssets(enabled: boolean) {
  const { heroes } = useServices();
  return useQuery({
    queryKey: [...HEROES_QUERY_KEY, 'assets'],
    queryFn: () => heroes.getHeroAssets(),
    enabled,
    staleTime: HERO_CATALOGUE_STALE_TIME_MS,
  });
}

/**
 * What the interface shows about the synchronisation (last outcome, pause…).
 *
 * @returns The TanStack Query result holding the synchronisation status.
 */
export function useSyncStatus() {
  const { sync } = useServices();
  return useQuery({ queryKey: [...SYNC_QUERY_KEY, 'status'], queryFn: () => sync.getStatus() });
}

/**
 * How many match details are archived, waiting, unavailable or invalid. Kept up to date by
 * {@link useRefreshOnSync}.
 *
 * @returns The TanStack Query result holding the counts, or `null` when no account is linked.
 */
export function useDetailSummary() {
  const { details } = useServices();
  return useQuery({
    queryKey: DETAILS_SUMMARY_QUERY_KEY,
    queryFn: () => details.getSummary(),
  });
}

/**
 * Whether a synchronisation is running, updated as soon as one starts or ends.
 *
 * @returns `true` while a synchronisation runs.
 */
export function useSyncRunning(): boolean {
  const { sync } = useServices();
  return useSyncExternalStore(sync.subscribe, sync.isRunning);
}

/**
 * Start a synchronisation requested by the user (or join the one running).
 *
 * @returns The TanStack Query mutation; call `mutate()`. It never fails: the outcome of the
 *   synchronisation is part of its status.
 */
export function useSyncNow() {
  const { sync } = useServices();
  return useMutation({
    mutationKey: [...SYNC_QUERY_KEY, 'now'],
    mutationFn: () => sync.syncNow('manual'),
  });
}

/** A function that runs an action at most once per interval, see {@link createThrottle}. */
export interface Throttle {
  /** Ask for the action: it runs at once, or when the current interval ends. */
  readonly trigger: () => void;
  /** Forget the call that waits, and stop the interval. The next `trigger` runs at once. */
  readonly cancel: () => void;
}

/**
 * Make an action run at most once per interval, without losing the last call of a burst.
 *
 * The first call runs at once (the leading call), so the screen reacts to the first change without
 * delay. The calls that come while the interval runs are merged into one that runs when it ends
 * (the trailing call): the last change of a burst is always applied, even if the burst stops
 * between two ticks and nothing else follows. A call that ends the interval starts the next one.
 * The interval is a timer, not a comparison of clocks, so it follows the (fake) timers of a test.
 *
 * Exported for its tests; the hooks of this file are its only users.
 *
 * @param action - What to run.
 * @param intervalMs - The shortest time between two runs, in milliseconds.
 * @returns The throttle. Call `cancel` when the action is no longer wanted (an unmounted
 *   component): a trailing call left behind would run an action nobody waits for.
 */
export function createThrottle(action: () => void, intervalMs: number): Throttle {
  // Set while an interval runs: a call that comes now has to wait for its end.
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Whether a call came while the interval ran.
  let waiting = false;

  /** Run the action, and keep the next runs at a distance for one interval. */
  const run = (): void => {
    action();
    timer = setTimeout(() => {
      timer = undefined;
      if (waiting) {
        waiting = false;
        run();
      }
    }, intervalMs);
  };

  return {
    trigger: () => {
      if (timer === undefined) {
        run();
      } else {
        waiting = true;
      }
    },
    cancel: () => {
      clearTimeout(timer);
      timer = undefined;
      waiting = false;
    },
  };
}

/**
 * The branches under {@link DETAILS_QUERY_KEY} that the ticks of the detail queue do not read again
 * (the second element of their key):
 * - `breakdown`: the tabs of an open match (its replay, timeline, damage, players and purchases),
 *   built by `BREAKDOWN_QUERY_KEY_OF` in `../match-detail/use-match-breakdown`. They are read from the
 *   match's archive and projection, which the queue does not change while it runs: read again at
 *   each tick, the archive would be read up to once a second for nothing;
 * - `review`: the review of the last matches (`REVIEW_QUERY_KEY` in `../review/use-review`). It sums
 *   up projected matches, which the synchronisation projects after the queue, so a tick has nothing
 *   new to show it; read again at each tick, its long read (twenty matches, the cohorts, the
 *   catalogues) would be cancelled and started again before it could ever end.
 * Both are read again when the synchronisation starts and ends.
 */
const BRANCHES_SKIPPED_BY_QUEUE_TICKS: ReadonlySet<unknown> = new Set(['breakdown', 'review']);

/**
 * Whether a query key belongs to a branch the ticks of the detail queue leave alone (see
 * {@link BRANCHES_SKIPPED_BY_QUEUE_TICKS}).
 *
 * @param queryKey - The key of a query.
 * @returns `true` for a key under {@link DETAILS_QUERY_KEY} in one of those branches.
 */
function isSkippedByQueueTicks(queryKey: readonly unknown[]): boolean {
  return queryKey[0] === DETAILS_QUERY_KEY[0] && BRANCHES_SKIPPED_BY_QUEUE_TICKS.has(queryKey[1]);
}

/**
 * The background refresh of each query client: one subscription to the synchronisation and the
 * detail queue, and how many mounted components ask for it.
 *
 * Several components of one screen call {@link useRefreshOnSync} (the dashboard's blocks and its
 * synchronisation banner, say). Each with its own subscription, every event would read the same
 * queries again once per component; they share one instead, made by the first component that
 * mounts and ended by the last one that unmounts. The services of an app never change for the life
 * of its query client, so the client alone identifies the subscription.
 */
const refreshSubscriptions = new WeakMap<
  QueryClient,
  { holders: number; readonly unsubscribe: () => void }
>();

/**
 * Subscribe a query client to the events that change what the screen shows (see
 * {@link useRefreshOnSync} for what each event reads again).
 *
 * @param sync - The synchronisation service.
 * @param details - The match detail service, whose queue records matches one by one.
 * @param queryClient - The query client whose queries are read again.
 * @returns A function that ends the subscription.
 */
function subscribeToBackgroundChanges(
  sync: AppServices['sync'],
  details: AppServices['details'],
  queryClient: QueryClient,
): () => void {
  const unsubscribeSync = sync.subscribe(() => {
    void queryClient.invalidateQueries({ queryKey: SYNC_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: MATCHES_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: DETAILS_QUERY_KEY });
  });
  const refresh = createThrottle(() => {
    void queryClient.invalidateQueries({
      queryKey: DETAILS_QUERY_KEY,
      predicate: (query) => !isSkippedByQueueTicks(query.queryKey),
    });
    void queryClient.invalidateQueries({ queryKey: MATCHES_QUERY_KEY });
  }, DETAIL_REFRESH_INTERVAL_MS);
  const unsubscribeDetails = details.subscribe(refresh.trigger);
  return () => {
    unsubscribeSync();
    unsubscribeDetails();
    // A refresh that waits for the end of the interval has no one left to refresh.
    refresh.cancel();
  };
}

/**
 * Keep the screen up to date with what happens in the background, while the component that calls
 * it is shown:
 * - whenever a synchronisation starts or ends, whatever started it (the schedule, another
 *   screen…), the synchronisation status, the matches and the details are read again;
 * - while the detail queue runs, each match it records changes the counts of the details and the
 *   detail column of the list, so those are read again too, at most once a second
 *   ({@link DETAIL_REFRESH_INTERVAL_MS}), but not the tabs of an open match nor the review (see
 *   {@link BRANCHES_SKIPPED_BY_QUEUE_TICKS}). The last match of a burst is always taken into account.
 *
 * However many components of the screen call it, the queries are read again once per event (see
 * {@link refreshSubscriptions}).
 */
export function useRefreshOnSync(): void {
  const { sync, details } = useServices();
  const queryClient = useQueryClient();
  useEffect(() => {
    const held = refreshSubscriptions.get(queryClient);
    if (held === undefined) {
      refreshSubscriptions.set(queryClient, {
        holders: 1,
        unsubscribe: subscribeToBackgroundChanges(sync, details, queryClient),
      });
    } else {
      held.holders += 1;
    }
    return () => {
      const current = refreshSubscriptions.get(queryClient);
      if (current === undefined) {
        return;
      }
      current.holders -= 1;
      if (current.holders === 0) {
        current.unsubscribe();
        refreshSubscriptions.delete(queryClient);
      }
    };
  }, [sync, details, queryClient]);
}
