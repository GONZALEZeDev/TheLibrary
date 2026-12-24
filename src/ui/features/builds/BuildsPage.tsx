/**
 * The Builds tab: Paige's popular items and her five most played builds, as deadlock-api reports
 * them for the last days.
 *
 * From top to bottom: the title and a notice (the builds are the most played, not the best; the
 * popular items stand apart, as a reminder), the popular items laid out like the game's page, the
 * builds collapsed to the items they end a match with, each opening its detail, and a reminder that
 * Deadlock is a MOBA, where every match calls for its own adaptations.
 *
 * @packageDocumentation
 */
import type { TFunction } from 'i18next';
import { Link } from '@tanstack/react-router';
import { RotateCw, TriangleAlert } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BUILDS_PERIOD_DAYS, POPULAR_ITEM_MIN_PICK_RATE } from '../../../core/builds/build-rules';
import type { BuildsPageView, BuildView } from '../../../services/builds-page.service';
import { Button } from '../../components/Button';
import { LoadingGate, useMinimumLoading } from '../../components/LoadingGate';
import { PageHeader } from '../../components/PageHeader';
import { Panel } from '../../components/Panel';
import { StatusLine } from '../../components/StatusLine';
import { formatNumber, formatPercent } from '../../format/number';
import { ItemCard } from './ItemCard';
import { PopularItemsGrid } from './PopularItemsGrid';
import { ItemDataContext } from './item-data-context';
import { useBuildsPage, useGameDataStatus } from './use-builds-page';

/** Props of {@link BuildsQueryGate}. */
export interface BuildsQueryGateProps {
  /** The title of the page, shown while it loads or when it fails. */
  readonly title: string;
  /** What the page shows once the Builds page is there. */
  readonly children: (page: BuildsPageView) => ReactNode;
}

/**
 * What the two pages of the tab share: the loading gate, then the error with its retry button, or
 * the page itself.
 *
 * @returns The gate, the error, or what `children` makes of the page.
 */
export function BuildsQueryGate({ title, children }: BuildsQueryGateProps) {
  const { t } = useTranslation();
  const page = useBuildsPage();
  const status = useGameDataStatus();
  // The gate stays closed until the query answered, and for a short minimum (see `LoadingGate`).
  const gated = useMinimumLoading(page.data !== undefined || page.isError, 'builds');
  if (gated) {
    // A game update came out since the item data was kept: the wait is the download of the new data.
    const { latestVersion = null, outdated = false } = status.data ?? {};
    return (
      <>
        <PageHeader title={title} />
        <LoadingGate
          text={
            outdated && latestVersion !== null
              ? t('builds.versionUpdate', { version: latestVersion })
              : t('builds.loading')
          }
        />
      </>
    );
  }
  if (page.data === undefined || page.data === null) {
    return (
      <>
        <PageHeader title={title} />
        {/* A failed query explains its error; a page the cache rules gave no data for (which
            should not happen, as the page does not wait for an account) says it could not load. */}
        {page.data === undefined ? (
          <StatusLine kind="error" error={page.error} />
        ) : (
          <StatusLine kind="alert" text={t('builds.error')} />
        )}
        <div className="mt-3">
          <Button
            look="subtle"
            icon={RotateCw}
            spinning={page.isFetching}
            disabled={page.isFetching}
            onClick={() => {
              void page.refetch();
            }}
          >
            {t('builds.retry')}
          </Button>
        </div>
      </>
    );
  }
  // The page itself holds the item data, and TanStack Query keeps it the same object while it does
  // not change: every item tile reads the context, so a new object at each render would redraw them
  // all.
  return <ItemDataContext value={page.data}>{children(page.data)}</ItemDataContext>;
}

/**
 * The line of the matches and win rate of a build.
 *
 * @param build - The build.
 * @param language - The UI language.
 * @param t - The translation function.
 * @returns The line, e.g. `26,738 matches · 58% won`.
 */
export function buildStatsLine(build: BuildView['build'], language: string, t: TFunction): string {
  return t('builds.list.stats', {
    matches: formatNumber(build.matches, language),
    winRate: formatPercent(build.matches === 0 ? 0 : build.wins / build.matches, language),
  });
}

/**
 * One collapsed build: its rank, name and matches as a link to its detail, then the items it ends a
 * match with, each with its card on hover (outside the link, as a link holds nothing that takes the
 * focus).
 *
 * @param props - The props.
 * @param props.view - The build.
 * @returns The build.
 */
function CollapsedBuild({ view }: { readonly view: BuildView }) {
  const { t, i18n } = useTranslation();
  const { build } = view;
  const headingId = useId();
  return (
    <article
      aria-labelledby={headingId}
      className="rounded-lg border border-border bg-surface p-4 transition-colors hover:border-accent"
    >
      <h3 id={headingId}>
        <Link
          to="/builds/$buildId"
          params={{ buildId: build.buildId }}
          aria-label={t('builds.list.open', { name: build.name })}
          className="flex items-baseline gap-3 rounded hover:text-accent-bright"
        >
          <span className="font-title text-xl font-bold text-accent-bright">
            {t('builds.list.rank', { rank: view.rank })}
          </span>
          <span className="min-w-0 flex-1 font-semibold break-words">{build.name}</span>
          <span className="shrink-0 text-sm font-normal text-fg-muted">
            {buildStatsLine(build, i18n.language, t)}
          </span>
        </Link>
      </h3>
      <ul aria-label={t('builds.endgame')} className="mt-3 flex flex-wrap gap-1.5">
        {view.endgame.map((item) => (
          <li key={item.id}>
            <ItemCard item={item} size="icon" />
          </li>
        ))}
      </ul>
    </article>
  );
}

/**
 * The content of the tab, once the page is there.
 *
 * @param props - The props.
 * @param props.page - The Builds page.
 * @returns The content.
 */
function BuildsContent({ page }: { readonly page: BuildsPageView }) {
  const { t, i18n } = useTranslation();
  return (
    <>
      <PageHeader title={t('builds.title')} />
      <Panel as="div" padding="normal" className="text-sm leading-relaxed text-fg-muted">
        {t('builds.notice', { days: BUILDS_PERIOD_DAYS })}
      </Panel>

      <section aria-labelledby="builds-popular" className="mt-10">
        <h2 id="builds-popular" className="font-title text-2xl font-bold">
          {t('builds.popular.title')}
        </h2>
        <p className="mt-1 mb-4 text-sm text-fg-muted">
          {t('builds.popular.caption', {
            percent: formatPercent(POPULAR_ITEM_MIN_PICK_RATE, i18n.language),
            days: BUILDS_PERIOD_DAYS,
          })}
          <span className="block">{t('builds.popular.imbueLegend')}</span>
        </p>
        {page.popularRows.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('builds.popular.empty')}</p>
        ) : (
          // A raised block, lighter than the panels of the page, sets the table apart from the
          // background.
          <div className="rounded-lg border border-border bg-surface-raised px-4 py-3 shadow-md">
            <PopularItemsGrid rows={page.popularRows} />
          </div>
        )}
      </section>

      <section aria-labelledby="builds-list" className="mt-14">
        <h2 id="builds-list" className="mb-4 font-title text-2xl font-bold">
          {t('builds.list.title')}
        </h2>
        {page.builds.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('builds.list.empty')}</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {page.builds.map((view) => (
              <li key={view.build.buildId}>
                <CollapsedBuild view={view} />
              </li>
            ))}
          </ol>
        )}
      </section>

      <Panel as="div" padding="normal" className="mt-8 flex items-start gap-3 text-sm">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-stat-weapon" />
        <p>{t('builds.reminder')}</p>
      </Panel>
    </>
  );
}

/**
 * The Builds tab.
 *
 * @returns The page.
 */
export function BuildsPage() {
  const { t } = useTranslation();
  return (
    <BuildsQueryGate title={t('builds.title')}>
      {(page) => <BuildsContent page={page} />}
    </BuildsQueryGate>
  );
}
