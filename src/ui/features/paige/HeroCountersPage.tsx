/**
 * The page of what counters each hero: every hero of the game by name, with what the hero does and
 * the items that help Paige against them. A search field narrows the list.
 *
 * An item good Paige players buy more against the hero comes first, with how often they buy it there
 * and usually; the items advised by hand follow, marked as advice. Each item says in a few words what
 * it brings.
 *
 * @packageDocumentation
 */
import { Search } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  counterRows,
  type CounterRow,
  type CounterRowItem,
} from '../../../core/counters/counter-rows';
import { GamePicture } from '../../components/GamePicture';
import { Panel } from '../../components/Panel';
import { formatPercent } from '../../format/number';
import { ItemDataProvider } from '../builds/ItemDataProvider';
import { useItemData } from '../builds/item-data-context';
import { CounterItem, CounterPageHeader, FiguresLine } from './CounterPageParts';
import { useCounterHeroes, useCounterStats } from './use-counters';

/**
 * One item of a hero.
 *
 * @param props - The props.
 * @param props.entry - The item, what it brings and how often it is bought.
 * @returns The item with its lines.
 */
function HeroItem({ entry }: { readonly entry: CounterRowItem }) {
  const { t, i18n } = useTranslation();
  const { item, role, measured } = entry;
  return (
    <CounterItem item={item}>
      <p className="text-fg-muted">{t(`counters.role.${role}`)}</p>
      {measured === null ? (
        <p className="text-xs text-fg-muted italic">{t('counters.heroes.advised')}</p>
      ) : (
        <p className="text-xs font-semibold text-accent-bright tabular-nums">
          {t('counters.heroes.measured', {
            rate: formatPercent(measured.rate, i18n.language),
            usual: formatPercent(measured.usualRate, i18n.language),
          })}
        </p>
      )}
    </CounterItem>
  );
}

/**
 * One hero of the list.
 *
 * @param props - The props.
 * @param props.row - The hero.
 * @returns The hero on the left, the items on the right.
 */
function HeroRow({ row }: { readonly row: CounterRow }) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <li
      aria-labelledby={titleId}
      className="grid gap-x-6 gap-y-3 border-t border-border px-4 py-4 first:border-t-0 xl:grid-cols-[20rem_1fr]"
    >
      <div className="flex items-start gap-3">
        <GamePicture src={row.imageUrl} size="large" fit="cover" fallback="square" />
        <div className="min-w-0">
          <h2 id={titleId} className="font-title text-lg leading-tight font-bold">
            {row.name}
          </h2>
          {row.key !== null && (
            <p className="mt-0.5 text-sm leading-snug text-fg-muted">
              {t(`counters.hero.${row.key}`)}
            </p>
          )}
        </div>
      </div>
      {row.items.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('counters.heroes.none')}</p>
      ) : (
        <ul className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          {row.items.map((entry) => (
            <li key={entry.item.id}>
              <HeroItem entry={entry} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The search field and the list of the heroes.
 *
 * @returns The list, or a sentence when no hero has the name searched for.
 */
function HeroList() {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const { itemsById, itemsByClassName } = useItemData();
  const heroes = useCounterHeroes();
  const stats = useCounterStats();
  const rows = useMemo(
    () =>
      counterRows({
        heroes: heroes.data ?? [],
        measured: stats.data?.heroes ?? [],
        itemsById,
        itemsByClassName,
      }),
    [heroes.data, stats.data, itemsById, itemsByClassName],
  );
  const wanted = search.trim().toLowerCase();
  const found = rows.filter((row) => row.name.toLowerCase().includes(wanted));
  return (
    <>
      <FiguresLine stats={stats} />
      <label className="mb-4 flex max-w-sm items-center gap-2 rounded-md border border-border bg-surface-raised px-3 py-2 text-sm focus-within:border-accent-bright">
        <Search aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
        <span className="sr-only">{t('counters.heroes.search')}</span>
        <input
          type="search"
          value={search}
          placeholder={t('counters.heroes.search')}
          onChange={(event) => {
            setSearch(event.target.value);
          }}
          className="w-full bg-transparent outline-none placeholder:text-fg-muted"
        />
      </label>
      {found.length === 0 ? (
        <p className="text-sm text-fg-muted">{t('counters.heroes.notFound')}</p>
      ) : (
        <Panel as="div" padding="tight">
          <ul>
            {found.map((row) => (
              <HeroRow key={row.heroId} row={row} />
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

/**
 * The page.
 *
 * @returns The header and the list, whose items show the game's card on hover.
 */
export function HeroCountersPage() {
  const { t } = useTranslation();
  return (
    <>
      <CounterPageHeader title={t('counters.heroes.title')} intro={t('counters.heroes.intro')} />
      <ItemDataProvider>
        <HeroList />
      </ItemDataProvider>
    </>
  );
}
