/**
 * Match detail screen: the match in a header, then its tabs, or why there is no detail.
 *
 * Every match the history holds has a header under the title (`MatchHeader`: the hero, the date, the
 * type, the result, the duration, the K/D/A and the souls), read from its row of the history, so it
 * is the same whatever the state of the detail. It is part of the title block of the page, close
 * under the title it describes. A match with no row has no header.
 *
 * An archived match then shows four tabs, and only the open one is built:
 * - the analysis (`AnalysisSection`): the strengths and weaknesses, the phase table and the metrics
 *   by family, then one line about the archive of the match;
 * - the timeline (`TimelineTab`): the souls of the player over the match with their deaths, kills and
 *   purchases, and the list of their deaths, with the ones that were avoidable;
 * - the damage and build (`DamageTab`): the damage by source compared with the player's habits, and
 *   the final build;
 * - the players (`PlayersTab`): the twelve players of the match and the player's places among them.
 *
 * The open tab is kept in the address of the page (`?tab=`): the analysis when the address names no
 * tab, or one the page does not have. Opening another tab replaces the address instead of adding one
 * to the history, so that going back leaves the match rather than walking back through its tabs.
 *
 * Any other match says why it has no archive, and has no tabs: the app does not archive it, it waits
 * for its first or its next attempt, deadlock-api could not give its detail, the detail cannot be
 * read, or the archive file is gone (the match is then downloaded again, or, past the 90 days,
 * never). An archive file removed to free space is the same: inside the 90 days the page starts the
 * download itself when it opens, with no button. A match that failed for good has a "Retry"
 * button. A failure to read the archive file or to decompress it is not an explanation of the match
 * but an error of the page, shown like any other.
 *
 * Every archived match is analysed after each synchronisation, so the page usually finds the analysis
 * made. A match still not analysed (opened before the end of the synchronisation that archived it, or
 * after a new version of the metrics) is analysed when its page opens, as a fallback, whatever tab is
 * open: the run (`AnalysisRun`) sits above the tabs, with the sentence and the dialog that say how it
 * goes, and the damage tab, which has nothing to show until the analysis is stored, is read again
 * when it is.
 *
 * Under the header, the page first shows a loading gate ("Analysing the match…"): until the view of
 * the match is read, and for an archived match its analysis and the data of all its tabs too
 * (`useMatchTabsReady`: the timeline and its replay, the damage, the players, the comparison with the
 * community when it is due), so that no tab fills in after the gate opens; and for a short minimum
 * every time another match opens, even one already read, so that the player sees the app look at the
 * match they picked. Opening another tab of the same match shows no gate (its data is read already),
 * and a match returned to through the browser history (back, forward) skips the minimum, so that it
 * comes back where the player left it.
 *
 * Above the title of every state of the page is a link back to the match list: a step back in the
 * browser history when the match was opened from the list (the filters and the scroll of the list
 * come back with it), a visit of the list otherwise.
 *
 * @packageDocumentation
 */
import { getRouteApi, Link, useLocation, useRouter } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { ArrowLeft, RotateCw, UserRound } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { MatchId } from '../../../core/domain/match';
import type { ArchiveFacts } from '../../../core/match-detail/archive-facts';
import type { MatchDetailView } from '../../../services/match-detail.service';
import { useReturnedThroughHistory, wasOpenedFromHistory } from '../../app/history-return';
import type { MatchTab } from '../../app/router';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { LoadingGate, useMinimumLoading } from '../../components/LoadingGate';
import { PageHeader } from '../../components/PageHeader';
import { Panel } from '../../components/Panel';
import { StatusLine } from '../../components/StatusLine';
import { Tabs } from '../../components/Tabs';
import { formatShortDateTimeMs } from '../../format/date';
import { formatDecimal } from '../../format/number';
import { LinkAccountButton } from '../account/LinkAccountButton';
import {
  useHeroAssets,
  useMatchSummary,
  useRefreshOnSync,
  useSyncRunning,
} from '../matches/use-matches';
import { AnalysisRun } from './AnalysisRun';
import { AnalysisSection } from './AnalysisSection';
import { DamageTab } from './DamageTab';
import { MatchHeader } from './MatchHeader';
import { PurchasesTab } from './PurchasesTab';
import { PlayersTab } from './PlayersTab';
import { TimelineTab } from './TimelineTab';
import { useMatchAnalysis } from './use-match-analysis';
import { useMatchDetail, useRetryDetail } from './use-match-detail';
import { useMatchTabsReady } from './use-match-tabs-ready';

/**
 * Typed access to the parameters and the search parameters of the `/matches/$matchId` route (see
 * `ui/app/router.ts`).
 */
const matchDetailRoute = getRouteApi('/matches/$matchId');

/** The view of an archived match, the one that has tabs. */
type ReadyView = Extract<MatchDetailView, { kind: 'ready' }>;

/** The tabs of an archived match: the one open, and how to open another. */
interface TabsControl {
  /** The tab open, from the address of the page. */
  readonly selected: MatchTab;
  /** Opens a tab, by writing it in the address of the page. */
  readonly onSelect: (tab: MatchTab) => void;
}

/** How the page writes dates and sizes, in the language of the interface. */
interface Formatters {
  /** Writes a Unix ms time as a short date and short time, like the match list and the banner. */
  readonly dateTime: (time: number) => string;
  /** Writes a size in kilobytes, with one decimal at most. */
  readonly kilobytes: (kilobytes: number) => string;
}

/** The "Retry" button of a match whose detail failed. */
interface RetryAction {
  /** Whether the button cannot be used now: a synchronisation is running, or the retry is. */
  readonly disabled: boolean;
  /** Called when the button is clicked. */
  readonly onRetry: () => void;
}

/**
 * The "Retry" button, drawn with the same look as the "Sync now" button of the matches page. Its
 * icon turns while the button is disabled, that is while a synchronisation or the retry runs.
 *
 * @param t - Translation function.
 * @param retry - What the button does and whether it can be used.
 * @returns The button.
 */
function renderRetryButton(t: TFunction, retry: RetryAction) {
  return (
    <Button
      look="subtle"
      icon={RotateCw}
      spinning={retry.disabled}
      onClick={retry.onRetry}
      disabled={retry.disabled}
    >
      {t('matchDetail.retry')}
    </Button>
  );
}

/**
 * The link back to the match list, above the title of the page.
 *
 * A match opened from the history list goes one step back in the browser history: the entry of the
 * list is the one before, so the list returns with the filters of its address and the scroll the
 * router saved when the player left it. Any other match (opened from the dashboard or the review, or
 * from a typed address) has no list to return to, and the link goes to the list as the sidebar does,
 * with the default filters.
 *
 * It is a real link either way, to `/matches`: the keyboard, a screen reader and a click that opens
 * a new window (a middle click, or a modifier key) work as they do on any link, and only a plain
 * click on a match opened from the history takes the step back instead of a new visit.
 *
 * @param t - Translation function.
 * @param goBack - Takes the step back in the browser history, when the match was opened from the
 *   history list; `undefined` otherwise.
 * @returns The link.
 */
function renderBackLink(t: TFunction, goBack: (() => void) | undefined) {
  return (
    <Link
      to="/matches"
      onClick={(event) => {
        // The same click the router's own handler takes for a navigation: keep the two checks alike.
        const plainClick =
          event.button === 0 && !(event.metaKey || event.altKey || event.ctrlKey || event.shiftKey);
        if (goBack !== undefined && plainClick) {
          // The router's own handler, which would navigate to the list again, then does nothing.
          event.preventDefault();
          goBack();
        }
      }}
      className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent-bright underline-offset-4 hover:underline"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      {t('matchDetail.back')}
    </Link>
  );
}

/**
 * A block saying why a match has no archive, and what can be done about it.
 *
 * @param sentences - What there is to say, in reading order.
 * @param action - What the player can do about it, if anything.
 * @returns The block.
 */
function renderExplanation(sentences: readonly string[], action?: ReactNode) {
  return (
    <Panel padding="normal" className="space-y-4 text-sm">
      <div className="space-y-1">
        {sentences.map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
      </div>
      {action}
    </Panel>
  );
}

/**
 * The line about the archive of a match: how many stat snapshots and items bought it holds, how
 * big the file is and when it was downloaded.
 *
 * @param facts - What the archive holds about the tracked player.
 * @param archivedBytes - Size of the archive file.
 * @param t - Translation function.
 * @param format - How to write dates and sizes.
 * @returns The line.
 */
function renderArchiveLine(
  facts: ArchiveFacts,
  archivedBytes: number,
  t: TFunction,
  format: Formatters,
) {
  return (
    <p className="text-sm text-fg-muted">
      {t('matchDetail.archiveLine', {
        snapshots: facts.snapshots,
        items: facts.itemsBought,
        size: format.kilobytes(archivedBytes / 1024),
        date: format.dateTime(facts.fetchedAt),
      })}
    </p>
  );
}

/** What the panel of a tab of an archived match is drawn from. */
interface TabPanelContext {
  /** What the services say of the archived match. */
  readonly view: ReadyView;
  /** The match. */
  readonly matchId: MatchId;
  /** Translation function. */
  readonly t: TFunction;
  /** How to write dates and sizes. */
  readonly format: Formatters;
}

/** A tab of an archived match: the translation key of its name, and how its panel is drawn. */
interface MatchTabDefinition {
  readonly labelKey: string;
  readonly render: (context: TabPanelContext) => ReactNode;
}

/**
 * Every tab of an archived match, in display order: the analysis (then the archive line), the
 * purchases, the timeline, the damage and build, the players.
 *
 * This is the one place a tab of the page is described. The router owns the ids, since it validates
 * the `tab` of the address (`MATCH_TABS` in `ui/app/router.ts`, which imports this page, so the ids
 * are not read from it here); the `satisfies` clause makes the compiler reject this table as soon as
 * a tab is added there without a name and a panel here, or one is described here that the router
 * does not know. Adding a tab is then: its id in the router, its entry here, its name in the locales.
 */
const MATCH_TAB_DEFINITIONS = {
  analysis: {
    labelKey: 'matchDetail.tabs.analysis',
    render: ({ view, matchId, t, format }) => (
      <div className="space-y-6">
        <AnalysisSection matchId={matchId} />
        {renderArchiveLine(view.facts, view.archivedBytes, t, format)}
      </div>
    ),
  },
  purchases: {
    labelKey: 'matchDetail.tabs.purchases',
    render: ({ matchId }) => <PurchasesTab matchId={matchId} />,
  },
  timeline: {
    labelKey: 'matchDetail.tabs.timeline',
    render: ({ matchId }) => <TimelineTab matchId={matchId} />,
  },
  damage: {
    labelKey: 'matchDetail.tabs.damage',
    render: ({ matchId }) => <DamageTab matchId={matchId} />,
  },
  players: {
    labelKey: 'matchDetail.tabs.players',
    render: ({ matchId }) => <PlayersTab matchId={matchId} />,
  },
} as const satisfies Readonly<Record<MatchTab, MatchTabDefinition>>;

/**
 * The tabs of an archived match, in display order: the keys of {@link MATCH_TAB_DEFINITIONS}, which
 * are exactly the tabs (its `satisfies` clause), in the order they are written there.
 */
const TAB_IDS = Object.keys(MATCH_TAB_DEFINITIONS) as readonly MatchTab[];

/**
 * What the page shows of a match under its header, depending on what the services say of it.
 *
 * @param view - What the services say of the match.
 * @param matchId - The match.
 * @param t - Translation function.
 * @param format - How to write dates and sizes.
 * @param retry - The "Retry" button, shown for the matches that failed.
 * @param tabs - The tabs of an archived match: the open one, and how to open another.
 * @returns The tabs of an archived match under the run of its analysis, or the explanation of why
 *   there is no detail.
 */
function renderView(
  view: MatchDetailView,
  matchId: MatchId,
  t: TFunction,
  format: Formatters,
  retry: RetryAction,
  tabs: TabsControl,
) {
  switch (view.kind) {
    case 'ready':
      // The tabs, and the analysis that runs above them, are only for an archived match: the others
      // have nothing to analyse nor to break down. The run is keyed by the match, so that moving from
      // one match to another does not carry the state of the first one's analysis (a failure, a
      // dialog the player closed, the analysis the analysis tab keeps) over to the second.
      return (
        <AnalysisRun key={matchId} matchId={matchId}>
          <Tabs
            label={t('matchDetail.tabs.label')}
            tabs={TAB_IDS.map((id) => ({ id, label: t(MATCH_TAB_DEFINITIONS[id].labelKey) }))}
            selected={tabs.selected}
            onSelect={tabs.onSelect}
          >
            {MATCH_TAB_DEFINITIONS[tabs.selected].render({ view, matchId, t, format })}
          </Tabs>
        </AnalysisRun>
      );
    case 'no_account':
      // Said like the matches page says it: there is no match without an account. The player can
      // link one from here, as from the matches page.
      return (
        <EmptyState
          icon={UserRound}
          title={t('matches.noAccount.title')}
          description={t('matches.noAccount.description')}
        >
          <LinkAccountButton />
        </EmptyState>
      );
    case 'not_eligible':
      return renderExplanation([t('matchDetail.notEligible')]);
    case 'waiting':
      // A match never tried has no date yet.
      return renderExplanation(
        view.nextAttemptAt === null
          ? [t('matchDetail.waiting')]
          : [
              t('matchDetail.waiting'),
              t('matchDetail.nextAttempt', { time: format.dateTime(view.nextAttemptAt) }),
            ],
      );
    case 'unavailable':
      return renderExplanation([t('matchDetail.unavailable')], renderRetryButton(t, retry));
    case 'invalid':
      return renderExplanation([t('matchDetail.invalid')], renderRetryButton(t, retry));
    case 'missing':
      return renderExplanation([t('matchDetail.missing')]);
    case 'evicted':
      // No button: the page starts the download itself (see `MatchDetailPage`).
      return renderExplanation([t('matchDetail.evicted')]);
    case 'evicted_lost':
      // Nothing to retry: the match is past the 90 days the queue downloads.
      return renderExplanation([t('matchDetail.evictedLost')]);
    case 'damaged':
      // Nothing to retry either: the file is kept for a later version of the app.
      return renderExplanation([t('matchDetail.damaged')]);
  }
}

/**
 * Match detail screen.
 *
 * @returns The match detail page.
 */
export function MatchDetailPage() {
  const { t, i18n } = useTranslation();
  const { matchId } = matchDetailRoute.useParams();
  // The search parameters are validated by the route: `tab` is always one of the tabs.
  const { tab } = matchDetailRoute.useSearch();
  const navigate = matchDetailRoute.useNavigate();
  // The way back: a step back in the browser history when the history list opened this match (its
  // list is the entry before this one), see `renderBackLink`.
  const router = useRouter();
  const openedFromHistory = useLocation({
    select: (location) => wasOpenedFromHistory(location.state),
  });
  const detail = useMatchDetail(matchId);
  const retry = useRetryDetail(matchId);
  const viewKind = detail.data?.kind;
  // The loading gate: the page shows it until it knows what to show of the match, and for a short
  // minimum each time another match opens, even from the cache (see `components/LoadingGate`). For
  // an archived match, that is once its analysis and every one of its tabs are read too (the replay
  // of the timeline built, the community data downloaded when it is due): no tab ever opens on data
  // still loading. They are read here for that, the same queries as the run of the analysis and the
  // tabs read under the gate.
  const archived = viewKind === 'ready';
  const analysis = useMatchAnalysis(matchId, { enabled: archived });
  const tabsReady = useMatchTabsReady(matchId, archived, analysis.data);
  const detailAnswered = detail.data !== undefined || detail.isError;
  const analysisAnswered = analysis.data !== undefined || analysis.isError;
  // A match returned to through the browser history shows as soon as it is read, so that the router
  // finds it whole when it gives its scroll back.
  const returned = useReturnedThroughHistory();
  const gated = useMinimumLoading(
    detailAnswered && (!archived || (analysisAnswered && tabsReady)),
    matchId,
    { skipMinimum: returned },
  );
  // An evicted match (its archive file was removed to free space, and the match is inside the 90
  // days) was put back in the queue when the service read it, but nothing starts the queue for it:
  // the next scheduled synchronisation would take it, which can be a long wait for a page the player
  // is looking at. So the page starts the detail run of the match itself, with the same hook as the
  // "Retry" button, once per match: the ref stops a re-render, or the replayed effect of the strict
  // mode, from starting it again (the view turns `waiting` as soon as the match is read again).
  const downloadStartedFor = useRef<MatchId | null>(null);
  const { mutate: retryDownload } = retry;
  useEffect(() => {
    if (viewKind !== 'evicted' || downloadStartedFor.current === matchId) {
      return;
    }
    downloadStartedFor.current = matchId;
    retryDownload();
  }, [matchId, viewKind, retryDownload]);
  const syncRunning = useSyncRunning();
  // A synchronisation changes what the page shows (the queue archives a waiting match, a retry
  // changes the state of the match): the page reads the match again whenever one runs or advances.
  useRefreshOnSync();
  const format: Formatters = {
    dateTime: (time) => formatShortDateTimeMs(time, i18n.language),
    kilobytes: (kilobytes) => formatDecimal(kilobytes, i18n.language, 1),
  };
  // The row of the match in the history: `null` is an answer (the account has no such match, or no
  // account is linked), `undefined` means the row is still being read. The header needs the row
  // alone, so it does not wait for the detail; and it does not wait for the hero catalogue either
  // (the hero is named by its id until the catalogue is there). The catalogue is only asked for
  // when there is a match to show a hero for: without a row, the page contacts nobody.
  const match = useMatchSummary(matchId).data ?? null;
  const heroes = useHeroAssets(match !== null);
  const hero =
    match === null ? undefined : heroes.data?.find((candidate) => candidate.id === match.heroId);

  let body: ReactNode = null;
  if (gated) {
    body = <LoadingGate text={t('matchDetail.loading')} />;
  } else if (detail.data !== undefined) {
    // A failed refresh keeps the view already shown: the error only replaces an empty screen.
    body = renderView(
      detail.data,
      matchId,
      t,
      format,
      {
        // The queue is alone to download details, so a retry waits for the run in progress to end.
        disabled: syncRunning || retry.isPending,
        onRetry: () => {
          retry.mutate();
        },
      },
      {
        selected: tab,
        onSelect: (next) => {
          // `replace`: the tabs of a match are one entry of the history (see the header of this
          // file), which keeps the mark of an entry opened from the history list (`state: true`):
          // the way back is a step back from any tab. The tabs never ask for the tab already open,
          // so no navigation is for nothing.
          void navigate({
            to: '/matches/$matchId',
            params: { matchId },
            search: { tab: next },
            replace: true,
            state: true,
            // The page stays where it is: the router would send `<main>` to the top, as it does
            // for a page opened for the first time.
            resetScroll: false,
          });
        },
      },
    );
  } else if (detail.isError) {
    body = <StatusLine kind="error" error={detail.error} />;
  }

  return (
    <>
      {renderBackLink(
        t,
        openedFromHistory
          ? () => {
              router.history.back();
            }
          : undefined,
      )}
      {/* The facts of the match are the content of the title block: close under the title they
          describe, with the space of the block below them. */}
      <PageHeader title={t('matchDetail.title', { matchId })}>
        {match === null ? undefined : <MatchHeader match={match} hero={hero} />}
      </PageHeader>
      {body}
    </>
  );
}
