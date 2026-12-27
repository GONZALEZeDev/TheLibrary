/**
 * The Paige page: everything about the hero the app is built around, laid out like the game's hero
 * card.
 *
 * From back to front: the backdrop of her selection screen, her artwork on the full height of the
 * page (anchored to the right, faded into the backdrop), a veil that keeps the left side readable,
 * then her stylised name, her keywords, her stat panels and the buttons to the counter pages on the left, and her four abilities in
 * spheres, centred at the bottom.
 *
 * The page fills the whole page area: it cancels the margins of `<main>` rather than asking the
 * shell for a special layout.
 *
 * The page shows the game, not a player: it works whether a Steam account is linked or not.
 *
 * @packageDocumentation
 */
import { Link } from '@tanstack/react-router';
import { RotateCw, ShieldAlert, Swords, type LucideIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/Button';
import { PageHeader } from '../../components/PageHeader';
import { LoadingGate } from '../../components/LoadingGate';
import { StatusLine } from '../../components/StatusLine';
import type { PaigePageView } from '../../../services/paige-page.service';
import { AbilityDialog } from './AbilityDialog';
import { AbilityOrbs } from './AbilityOrbs';
import { PaigeArtwork } from './PaigeArtwork';
import { StatPanels } from './StatPanels';
import { usePaigePage } from './use-paige-page';

/** The veil over the left side of the page, from the backdrop colour to transparent. */
const VEIL_STYLE = {
  background:
    'linear-gradient(90deg, color-mix(in srgb, var(--color-bg) 95%, transparent) 0%, color-mix(in srgb, var(--color-bg) 85%, transparent) 45%, transparent 58%)',
};

/** Props of {@link CounterLink}. */
interface CounterLinkProps {
  /** The page it opens. */
  readonly to: '/paige/counters' | '/paige/threats';
  /** The icon of the page. */
  readonly icon: LucideIcon;
  /** The name of the page. */
  readonly title: string;
  /** What the page holds, in a few words. */
  readonly hint: string;
}

/**
 * One large button to a counter page.
 *
 * @returns The link, named by its title and described by its hint.
 */
function CounterLink({ to, icon: Icon, title, hint }: CounterLinkProps) {
  const hintId = useId();
  return (
    <Link
      to={to}
      aria-label={title}
      aria-describedby={hintId}
      className="group flex items-center gap-4 rounded-xl border border-accent-bright/50 bg-surface/85 px-5 py-4 transition-colors hover:border-accent-bright hover:bg-accent/40"
    >
      <Icon aria-hidden="true" className="size-9 shrink-0 text-accent-bright" />
      <span className="min-w-0">
        <span className="block font-title text-lg leading-tight font-bold">{title}</span>
        <span id={hintId} className="mt-1 block text-sm leading-snug text-fg-muted">
          {hint}
        </span>
      </span>
    </Link>
  );
}

/**
 * The two buttons to the counter pages: what helps against each hero, and what counters Paige. They
 * sit under the stat panels, as wide as them, so that they cover no more of the artwork.
 *
 * @returns The links.
 */
function CounterLinks() {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('paige.counterLinks')} className="mt-4 grid grid-cols-2 gap-3">
      <CounterLink
        to="/paige/counters"
        icon={Swords}
        title={t('paige.heroCounters')}
        hint={t('paige.heroCountersHint')}
      />
      <CounterLink
        to="/paige/threats"
        icon={ShieldAlert}
        title={t('paige.threats')}
        hint={t('paige.threatsHint')}
      />
    </nav>
  );
}

/** Props of {@link PaigeCard}. */
interface PaigeCardProps {
  readonly page: PaigePageView;
}

/**
 * The page itself, once its data is known.
 *
 * @returns The card: backdrop, artwork, name, keywords, stats and abilities.
 */
function PaigeCard({ page }: PaigeCardProps) {
  const { t } = useTranslation();
  const { hero, stats, abilities } = page;
  // The ability whose window is open, by index; `null` while none is.
  const [selected, setSelected] = useState<number | null>(null);
  return (
    <div className="relative -mx-10 -my-8 flex min-h-screen flex-col overflow-hidden bg-bg">
      {hero.backgroundImageUrl !== null && (
        <img
          src={hero.backgroundImageUrl}
          alt=""
          className="pointer-events-none absolute inset-0 size-full object-cover"
        />
      )}
      <PaigeArtwork fallbackUrl={hero.cardImageUrl} />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={VEIL_STYLE} />
      <div className="relative flex flex-1 flex-col gap-6 px-8 pt-6 pb-6">
        <div className="w-[58%] max-w-[48rem] min-w-[34rem]">
          <h1 className="sr-only">{t('paige.title')}</h1>
          {hero.nameImageUrl !== null ? (
            <img src={hero.nameImageUrl} alt="" className="h-20 w-auto" />
          ) : (
            <p aria-hidden="true" className="font-title text-5xl font-extrabold">
              {hero.name}
            </p>
          )}
          <ul className="mt-3 mb-4 flex flex-wrap gap-2">
            {hero.tags.map((tag) => (
              <li
                key={tag}
                className="rounded bg-accent px-2.5 py-0.5 text-sm font-bold tracking-wide text-white uppercase"
              >
                {tag}
              </li>
            ))}
          </ul>
          <StatPanels stats={stats} />
          <CounterLinks />
        </div>
        <div className="mt-auto">
          <AbilityOrbs abilities={abilities} onSelect={setSelected} />
        </div>
        <AbilityDialog
          ability={selected === null ? null : (abilities[selected] ?? null)}
          open={selected !== null}

          onClose={() => {
            setSelected(null);
          }}
        />
      </div>
    </div>
  );
}

/**
 * The Paige page.
 *
 * @returns The loading line, the error with a button to try again, or the page.
 */
export function PaigePage() {
  const { t } = useTranslation();
  const page = usePaigePage();
  if (page.isPending) {
    return (
      <>
        <PageHeader title={t('paige.title')} />
        <LoadingGate text={t('paige.loading')} />
      </>
    );
  }
  if (page.data === undefined || page.data === null) {
    return (
      <>
        <PageHeader title={t('paige.title')} />
        {/* A failed query explains its error; a page the cache rules gave no data for (which
            should not happen, as the page does not wait for an account) says it could not load. */}
        {page.data === undefined ? (
          <StatusLine kind="error" error={page.error} />
        ) : (
          <StatusLine kind="alert" text={t('paige.error')} />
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
            {t('paige.retry')}
          </Button>
        </div>
      </>
    );
  }
  return <PaigeCard page={page.data} />;
}
