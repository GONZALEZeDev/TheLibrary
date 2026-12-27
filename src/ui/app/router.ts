/**
 * Application routes, declared in code (no file-based code generation).
 *
 * Search parameters are validated with Zod: `.default()` keeps them optional in links and
 * `.catch()` replaces an invalid value with the default instead of failing, so any URL is safe.
 * Path parameters are validated too: a match id that is not a positive integer shows the
 * not-found page.
 *
 * @packageDocumentation
 */
import {
  createRootRoute,
  createRoute,
  createRouter,
  notFound,
  redirect,
  type RouterHistory,
} from '@tanstack/react-router';
import { z } from 'zod';
import { PAIGE_HERO_ID } from '../../core/domain/hero';
import { parseMatchId } from '../../core/domain/match';
import { BuildDetailPage } from '../features/builds/BuildDetailPage';
import { BuildsPage } from '../features/builds/BuildsPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { MatchDetailPage } from '../features/match-detail/MatchDetailPage';
import { MatchesPage } from '../features/matches/MatchesPage';
import { HeroCountersPage } from '../features/paige/HeroCountersPage';
import { PaigePage } from '../features/paige/PaigePage';
import { PaigeThreatsPage } from '../features/paige/PaigeThreatsPage';
import { ReviewPage } from '../features/review/ReviewPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { ThanksPage } from '../features/thanks/ThanksPage';
import { AppShell } from './AppShell';
import { MAIN_SCROLL_SELECTOR, trackHistoryMoves } from './history-return';
import { NotFoundPage } from './NotFoundPage';
import { RouteErrorFallback } from './RouteErrorFallback';

/**
 * Hero filter of the match history: every hero (`all`) or one hero by its id, Paige unless the URL
 * says otherwise. Anything else (a missing value, text, zero, a negative or fractional number)
 * reads as Paige. The id is not checked against the hero catalogue, which a router cannot read: an
 * id no match carries just gives an empty list.
 */
const heroSearchParam = z
  .union([z.literal('all'), z.int().positive()])
  .default(PAIGE_HERO_ID)
  .catch(PAIGE_HERO_ID);

/** Search parameters of `/matches`, e.g. `/matches?hero=67&result=win`. */
export const matchesSearchSchema = z.object({
  hero: heroSearchParam,
  result: z.enum(['all', 'win', 'loss']).default('all').catch('all'),
});

/**
 * The tabs the match route accepts: the `tab` of the URL is one of these ids. The page decides their
 * order and their names (`MatchDetailPage`).
 */
export const MATCH_TABS = ['analysis', 'purchases', 'timeline', 'damage', 'players'] as const;

/** The id of a tab of the match page. */
export type MatchTab = (typeof MATCH_TABS)[number];

/** Search parameters of `/matches/$matchId`, e.g. `/matches/100000001?tab=damage`. */
export const matchDetailSearchSchema = z.object({
  tab: z.enum(MATCH_TABS).default('analysis').catch('analysis'),
});

/**
 * The tabs the review route accepts: the `tab` of the URL is one of these ids. The page decides their
 * order and their names (`ReviewPage`).
 */
export const REVIEW_TABS = ['summary', 'stats', 'deaths', 'damage', 'players'] as const;

/** The id of a tab of the review page. */
export type ReviewTab = (typeof REVIEW_TABS)[number];

/** Search parameters of `/review`, e.g. `/review?tab=deaths`. */
export const reviewSearchSchema = z.object({
  tab: z.enum(REVIEW_TABS).default('summary').catch('summary'),
});

// Root layout: the application shell renders the matched child route in its <Outlet />.
const rootRoute = createRootRoute({ component: AppShell });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  // The dashboard is the home screen.
  beforeLoad: () => {
    throw redirect({ to: '/dashboard' });
  },
});

const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/dashboard',
  component: DashboardPage,
});

// Paige's own page: her stats, weapon and abilities.
const paigeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/paige',
  component: PaigePage,
});

// The items that help Paige against each hero.
const heroCountersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/paige/counters',
  component: HeroCountersPage,
});

// The items that counter Paige, and how to adapt.
const paigeThreatsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/paige/threats',
  component: PaigeThreatsPage,
});

// Paige's most played builds and her popular items.
const buildsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/builds',
  component: BuildsPage,
});

// The detail of one of those builds, by its id (a build id is unique for Paige).
const buildDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/builds/$buildId',
  // The page receives a whole positive number; anything else is not a build.
  params: {
    parse: ({ buildId }) => {
      const parsed = Number(buildId);
      if (!/^\d+$/.test(buildId) || !Number.isSafeInteger(parsed) || parsed <= 0) {
        throw notFound();
      }
      return { buildId: parsed };
    },
    stringify: ({ buildId }) => ({ buildId: String(buildId) }),
  },
  component: BuildDetailPage,
});

const matchesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/matches',
  validateSearch: matchesSearchSchema,
  component: MatchesPage,
});

const matchDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/matches/$matchId',
  // The page receives a `MatchId`, the branded number `parseMatchId` makes; links pass one too
  // (`params={{ matchId: match.matchId }}`): a plain number does not compile.
  params: {
    parse: ({ matchId }) => {
      const parsed = parseMatchId(matchId);
      if (parsed === null) {
        throw notFound();
      }
      return { matchId: parsed };
    },
    stringify: ({ matchId }) => ({ matchId: String(matchId) }),
  },
  // The open tab lives in the URL; links that do not name one open the analysis.
  validateSearch: matchDetailSearchSchema,
  component: MatchDetailPage,
});

const reviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/review',
  // The open tab lives in the URL; links that do not name one open the summary.
  validateSearch: reviewSearchSchema,
  component: ReviewPage,
});

// The players who helped the project.
const thanksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/thanks',
  component: ThanksPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  dashboardRoute,
  paigeRoute,
  heroCountersRoute,
  paigeThreatsRoute,
  buildsRoute,
  buildDetailRoute,
  matchesRoute,
  matchDetailRoute,
  reviewRoute,
  thanksRoute,
  settingsRoute,
]);

/**
 * Build the application router.
 *
 * @param history - Navigation history; browser history by default, `createMemoryHistory()` in tests.
 * @returns A router bound to the application route tree.
 */
export function createAppRouter(history?: RouterHistory) {
  const router = createRouter({
    routeTree,
    ...(history ? { history } : {}),
    // A failing or unknown page renders inside the shell, so the navigation stays usable.
    defaultErrorComponent: RouteErrorFallback,
    defaultNotFoundComponent: NotFoundPage,
    // The pages scroll inside the `<main>` of the shell, not the window. The router saves the scroll
    // of the elements that scrolled (here `<main>`, found through its `data-scroll-restoration-id`,
    // see `AppShell`) when it leaves a page, and gives it back when the page is returned to: going
    // back from a match lands on the history list where the player left it. A page opened for the
    // first time starts at the top: `<main>` is the same element for every page, so it would
    // otherwise keep the scroll of the page before.
    scrollRestoration: true,
    scrollToTopSelectors: [MAIN_SCROLL_SELECTOR],
  });
  // The pages that wait before they show their content skip the wait when they are returned to, so
  // that the router finds them whole when it gives their scroll back (see `history-return`).
  trackHistoryMoves(router.history);
  return router;
}

declare module '@tanstack/react-router' {
  /** Registers the route tree so that links, params and search are type-checked everywhere. */
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
