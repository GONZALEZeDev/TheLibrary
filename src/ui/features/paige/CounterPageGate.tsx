/**
 * The loading of the two counter pages of the Paige tab: the page shows whole, or says that it loads.
 *
 * It waits for the item catalogue, the heroes and the figures, then for the pictures of the page. The
 * figures are five requests to deadlock-api the first time in a week, so they are not waited for
 * longer than {@link FIGURES_WAIT_MS}: past it the page shows with its advice, says that the figures
 * are on their way, and they join it. Without the item catalogue there is nothing to show: the page
 * says so and offers to try again.
 *
 * @packageDocumentation
 */
import { RotateCw } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { counterRows, type CounterRow } from '../../../core/counters/counter-rows';
import { PAIGE_THREATS } from '../../../core/counters/paige-threats';
import { Button } from '../../components/Button';
import { LoadingGate, useMinimumLoading } from '../../components/LoadingGate';
import { StatusLine } from '../../components/StatusLine';
import { useImagesLoaded } from '../../components/use-images-loaded';
import { ItemDataContext } from '../builds/item-data-context';
import { useItemDataQuery } from '../builds/use-builds-page';
import { useCounterHeroes, useCounterStats } from './use-counters';

/** The longest the pages wait for the figures, in milliseconds. */
export const FIGURES_WAIT_MS = 20_000;

/** What a counter page shows once it is loaded. */
export interface CounterPageData {
  /** The heroes with their items, for the page of what counters each hero. */
  readonly rows: readonly CounterRow[];
  /** The query of the figures, for the line that says where they come from. */
  readonly stats: ReturnType<typeof useCounterStats>;
}

/** Props of {@link CounterPageGate}. */
export interface CounterPageGateProps {
  /** Which page it is, which tells the pictures to wait for. */
  readonly page: 'heroes' | 'threats';
  /** What the gate says while the page loads. */
  readonly loadingText: string;
  /** The content, once everything is there. */
  readonly children: (data: CounterPageData) => ReactNode;
}

/**
 * Whether a time has passed since the component was mounted.
 *
 * @param ms - The time, in milliseconds.
 * @returns `true` once it has.
 */
function useElapsed(ms: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setElapsed(true);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [ms]);
  return elapsed;
}

/**
 * The gate of a counter page.
 *
 * @returns The loading panel, the error of the item catalogue with a retry button, or the content
 *   with the item data around it (its items then show the game's card on hover).
 */
export function CounterPageGate({ page, loadingText, children }: CounterPageGateProps) {
  const { t } = useTranslation();
  const items = useItemDataQuery();
  const heroes = useCounterHeroes();
  const stats = useCounterStats();
  const waitedForFigures = useElapsed(FIGURES_WAIT_MS);
  const itemData = items.data;
  const known =
    itemData !== undefined && !heroes.isPending && (!stats.isPending || waitedForFigures);
  const rows =
    itemData === undefined
      ? []
      : counterRows({
          heroes: heroes.data ?? [],
          measured: stats.data?.heroes ?? [],
          itemsById: itemData.itemsById,
          itemsByClassName: itemData.itemsByClassName,
        });
  const shownItems =
    page === 'heroes'
      ? rows.flatMap((row) => row.items.map(({ item }) => item))
      : PAIGE_THREATS.flatMap((threat) =>
          threat.items.map((className) => itemData?.itemsByClassName.get(className)),
        );
  const pictures = [
    ...(page === 'heroes' ? rows.map((row) => row.imageUrl) : []),
    ...shownItems.map((item) => item?.imageUrl ?? null),
  ].filter((url) => url !== null);
  const picturesLoaded = useImagesLoaded(known ? pictures : null);
  if (useMinimumLoading((known && picturesLoaded) || items.isError, page)) {
    return <LoadingGate text={loadingText} />;
  }
  if (itemData === undefined) {
    return (
      <>
        <StatusLine kind="alert" text={t('counters.error')} />
        <div className="mt-3">
          <Button
            look="subtle"
            icon={RotateCw}
            spinning={items.isFetching}
            disabled={items.isFetching}
            onClick={() => {
              void items.refetch();
            }}
          >
            {t('counters.retry')}
          </Button>
        </div>
      </>
    );
  }
  return <ItemDataContext value={itemData}>{children({ rows, stats })}</ItemDataContext>;
}
