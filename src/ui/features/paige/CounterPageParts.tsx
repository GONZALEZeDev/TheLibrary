/**
 * What the two counter pages of the Paige tab share: their header with the way back, the line that
 * says where the figures come from, and the item with its name and what is said about it.
 *
 * @packageDocumentation
 */
import { Link } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { RANK_TIER_NAMES } from '../../../core/domain/rank';
import { COUNTER_MIN_TIER } from '../../../core/counters/counter-stats';
import type { CatalogueItem } from '../../../core/deadlock-api/assets.schema';
import { ItemCard } from '../builds/ItemCard';
import { itemName } from '../builds/item-name';
import type { useCounterStats } from './use-counters';

/** Props of {@link CounterPageHeader}. */
export interface CounterPageHeaderProps {
  /** The title of the page. */
  readonly title: string;
  /** What the page is about, in a sentence or two. */
  readonly intro: string;
}

/**
 * The top of a counter page.
 *
 * @returns The link back to the Paige page, the title and the introduction.
 */
export function CounterPageHeader({ title, intro }: CounterPageHeaderProps) {
  const { t } = useTranslation();
  return (
    <>
      <Link
        to="/paige"
        className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t('counters.back')}
      </Link>
      <header className="mt-3 mb-6 max-w-3xl">
        <h1 className="font-title text-3xl font-bold">{title}</h1>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-fg-muted">{intro}</p>
      </header>
    </>
  );
}

/**
 * The line that says where the figures come from, that they are on their way, or that the page goes
 * without them.
 *
 * @param props - The props.
 * @param props.stats - The query of the figures.
 * @returns The line, read out when it changes.
 */
export function FiguresLine({ stats }: { readonly stats: ReturnType<typeof useCounterStats> }) {
  const { t } = useTranslation();
  let text = t('counters.figures.loading');
  if (stats.data !== undefined) {
    // The names of the ranks stay in English, like the game's, in both languages.
    text = t('counters.figures.source', { tier: RANK_TIER_NAMES[COUNTER_MIN_TIER] });
  } else if (stats.isError) {
    text = t('counters.figures.unavailable');
  }
  return (
    <p role="status" className="mb-4 text-sm text-fg-muted">
      {text}
    </p>
  );
}

/** Props of {@link CounterItem}. */
export interface CounterItemProps {
  /** The item. */
  readonly item: CatalogueItem;
  /** The lines beside its picture, under its name. */
  readonly children?: ReactNode;
}

/**
 * An item with its name and what is said about it, its game card on hover.
 *
 * @returns The item.
 */
export function CounterItem({ item, children }: CounterItemProps) {
  return (
    <div className="flex items-start gap-3">
      <ItemCard item={item} size="icon" nameBeside />
      <div className="min-w-0 text-sm leading-snug">
        <p className="font-semibold">{itemName(item)}</p>
        {children}
      </div>
    </div>
  );
}
