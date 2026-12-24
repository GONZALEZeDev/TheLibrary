/**
 * The detail of one of Paige's most played builds, as the game's build view shows it: the build's
 * name, its author (by the Steam name deadlock-api knows, when it knows one), its matches, the
 * author's description, the order the author spends the ability points in, then each category with its title, its optional tag,
 * its short description and its item cards. An imbue item names the ability the author chose, and an
 * item the author commented carries the note.
 *
 * The authors' texts (name, description, category titles, notes) are shown as written, as plain
 * text. The game's own category titles (`#Citadel_HeroBuilds_EarlyGame`…) are translated.
 *
 * @packageDocumentation
 */
import { getRouteApi, Link } from '@tanstack/react-router';
import { ArrowLeft, SearchX } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { categoryTitle } from '../../../core/builds/build-rules';
import type { CatalogueItem } from '../../../core/deadlock-api/assets.schema';
import type { HeroBuildCategory } from '../../../core/deadlock-api/hero-build.schema';
import type { BuildView } from '../../../services/builds-page.service';
import { EmptyState } from '../../components/EmptyState';
import { PageHeader } from '../../components/PageHeader';
import { Panel } from '../../components/Panel';
import { formatMediumDate } from '../../format/date';
import { AbilityOrderGrid } from './AbilityOrderGrid';
import { BuildsQueryGate, buildStatsLine } from './BuildsPage';
import { ItemCard } from './ItemCard';

/** The route of the page, for its typed parameters. */
const buildDetailRoute = getRouteApi('/builds/$buildId');

/**
 * The link back to the list of builds.
 *
 * @returns The link.
 */
function BackLink() {
  const { t } = useTranslation();
  return (
    <Link
      to="/builds"
      className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      {t('builds.detail.back')}
    </Link>
  );
}

/**
 * One category of the build: its title, optional tag, description and item cards.
 *
 * @param props - The props.
 * @param props.category - The category.
 * @param props.itemsById - The item catalogue, by id.
 * @returns The section.
 */
function CategorySection({
  category,
  itemsById,
}: {
  readonly category: HeroBuildCategory;
  readonly itemsById: ReadonlyMap<number, CatalogueItem>;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const title = categoryTitle(category.name);
  // Only the items the catalogue knows can be drawn: an unknown one (a newer patch) is left out.
  const mods = category.mods.flatMap((mod) => {
    const item = itemsById.get(mod.itemId);
    if (item === undefined) {
      return [];
    }
    const target = mod.imbueTargetId === null ? undefined : itemsById.get(mod.imbueTargetId);
    return [{ mod, item, imbueTarget: target ?? null }];
  });
  return (
    <Panel padding="normal" aria-labelledby={headingId} className="mt-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 id={headingId} className="font-title text-xl font-bold break-words">
          {title.kind === 'phase' ? t(`builds.phase.${title.phase}`) : title.text}
        </h2>
        {category.optional && (
          <span className="rounded-sm bg-secondary/20 px-1.5 py-0.5 text-xs font-bold tracking-wide text-secondary uppercase">
            {t('builds.optional')}
          </span>
        )}
      </div>
      {/* The author's words on the category: in italics, after the words that say whose they are,
          as the notes on the items are. */}
      {category.description !== null && (
        <p className="mt-1 text-sm whitespace-pre-line break-words text-fg-muted italic">
          <span className="font-semibold text-accent-bright">{t('builds.card.note')}</span>{' '}
          {category.description}
        </p>
      )}
      <ul className="mt-3 flex flex-wrap gap-2">
        {mods.map(({ mod, item, imbueTarget }, index) => (
          // An item may appear twice in a category: its place makes the key unique.
          <li key={`${String(item.id)}-${String(index)}`}>
            <ItemCard item={item} size="card" note={mod.note} imbueTarget={imbueTarget} />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/**
 * The order the author of the build spends the ability points in.
 *
 * @param props - The props.
 * @param props.build - The build.
 * @param props.itemsById - The item catalogue, by id: it names the abilities too.
 * @returns The section, or nothing when the author gave no order.
 */
function AbilityOrderSection({
  build,
  itemsById,
}: {
  readonly build: BuildView['build'];
  readonly itemsById: ReadonlyMap<number, CatalogueItem>;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  if (build.abilityOrder.length === 0) {
    return null;
  }
  return (
    <Panel padding="normal" aria-labelledby={headingId} className="mt-4">
      <h2 id={headingId} className="font-title text-xl font-bold">
        {t('abilityOrder.title')}
      </h2>
      <p className="mt-1 mb-3 text-sm text-fg-muted">{t('abilityOrder.buildCaption')}</p>
      <AbilityOrderGrid order={build.abilityOrder} abilities={itemsById} labelledBy={headingId} />
    </Panel>
  );
}

/**
 * The detail of a build, once it is found among the builds of the page.
 *
 * @param props - The props.
 * @param props.view - The build.
 * @param props.itemsById - The item catalogue, by id.
 * @returns The content.
 */
function BuildDetail({
  view,
  itemsById,
}: {
  readonly view: BuildView;
  readonly itemsById: ReadonlyMap<number, CatalogueItem>;
}) {
  const { t, i18n } = useTranslation();
  const { build } = view;
  return (
    <>
      <BackLink />
      <header className="mt-3 mb-2">
        <h1 className="font-title text-3xl font-bold break-words">{build.name}</h1>
        {/* The author, under the name of the build and smaller, when deadlock-api knows the name. */}
        {build.authorName !== null && (
          <p className="mt-0.5 text-lg font-semibold break-words text-accent-bright">
            {t('builds.detail.author', { name: build.authorName })}
          </p>
        )}
        <p className="mt-1 text-sm text-fg-muted">
          {t('builds.list.rank', { rank: view.rank })} · {buildStatsLine(build, i18n.language, t)}
          {build.lastUpdatedUnixS !== null &&
            ` · ${t('builds.detail.updated', {
              date: formatMediumDate(build.lastUpdatedUnixS, i18n.language),
            })}`}
        </p>
      </header>
      {/* The author's description, a little larger than the small print around it and on a raised
          panel, so that it stands out from the background. */}
      {build.description !== null && (
        <p className="max-w-3xl rounded-lg border border-border bg-surface-raised px-4 py-3 text-[0.9375rem] leading-relaxed whitespace-pre-line break-words text-fg">
          {build.description}
        </p>
      )}
      <AbilityOrderSection build={build} itemsById={itemsById} />
      {build.categories.map((category, index) => (
        // Two categories may share a title: their place makes the key unique.
        <CategorySection
          key={`${category.name}-${String(index)}`}
          category={category}
          itemsById={itemsById}
        />
      ))}
    </>
  );
}

/**
 * The detail of one build.
 *
 * @returns The page.
 */
export function BuildDetailPage() {
  const { t } = useTranslation();
  const { buildId } = buildDetailRoute.useParams();
  return (
    <BuildsQueryGate title={t('builds.title')}>
      {(page) => {
        const view = page.builds.find((candidate) => candidate.build.buildId === buildId);
        if (view === undefined) {
          // A link kept from another day: the build left the most played since.
          return (
            <>
              <PageHeader title={t('builds.title')} />
              <EmptyState
                icon={SearchX}
                title={t('builds.detail.notFound')}
                description={t('builds.detail.notFoundHint')}
              >
                <BackLink />
              </EmptyState>
            </>
          );
        }
        return <BuildDetail view={view} itemsById={page.itemsById} />;
      }}
    </BuildsQueryGate>
  );
}
