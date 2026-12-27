/**
 * The page of what counters Paige: the items her opponents answer her with, grouped by what they take
 * from her, each with what it does to her and how many opponents buy it, then how to adapt.
 *
 * @packageDocumentation
 */
import { Lightbulb } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { PAIGE_THREATS } from '../../../core/counters/paige-threats';
import { Panel } from '../../components/Panel';
import { formatPercent } from '../../format/number';
import { useItemData } from '../builds/item-data-context';
import { CounterPageGate, type CounterPageData } from './CounterPageGate';
import { CounterItem, CounterPageHeader, FiguresLine } from './CounterPageParts';

/** The numbers of the tips of a family, by how many it has: `tip1`, `tip2`… in the catalogues. */
const TIP_NUMBERS = { 2: [1, 2], 3: [1, 2, 3] } as const;

/**
 * One family of items.
 *
 * @param props - The props.
 * @param props.threat - The family, its items and its tips.
 * @param props.rates - How often the opponents buy each item, by item id.
 * @returns The section: what the items take from Paige, the items, and how to adapt.
 */
function ThreatSection({
  threat,
  rates,
}: {
  readonly threat: (typeof PAIGE_THREATS)[number];
  readonly rates: ReadonlyMap<number, number>;
}) {
  const { t, i18n } = useTranslation();
  const { itemsByClassName } = useItemData();
  const titleId = useId();
  const adaptId = useId();
  const { family } = threat;
  return (
    <Panel padding="normal" aria-labelledby={titleId}>
      <h2 id={titleId} className="font-title text-xl font-bold">
        {t(`threats.family.${family}.title`)}
      </h2>
      <p className="mt-1 text-sm text-fg-muted">{t(`threats.family.${family}.effect`)}</p>
      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <ul className="space-y-3">
          {threat.items.map((className) => {
            const item = itemsByClassName.get(className);
            // The catalogue is on its way, or the game dropped the item.
            if (item === undefined) {
              return null;
            }
            const rate = rates.get(item.id);
            return (
              <li key={className}>
                <CounterItem item={item}>
                  <p className="text-fg-muted">{t(`threats.item.${className}`)}</p>
                  {rate !== undefined && (
                    <p className="text-xs font-semibold tabular-nums">
                      {t('threats.rate', { rate: formatPercent(rate, i18n.language) })}
                    </p>
                  )}
                </CounterItem>
              </li>
            );
          })}
        </ul>
        <div className="self-start rounded-lg border border-accent-bright/30 bg-accent-bright/10 px-4 py-3">
          <h3
            id={adaptId}
            className="flex items-center gap-2 text-sm font-semibold text-accent-bright"
          >
            <Lightbulb aria-hidden="true" className="size-4" />
            {t('threats.adapt')}
          </h3>
          <ul
            aria-labelledby={adaptId}
            className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-snug"
          >
            {TIP_NUMBERS[threat.tips].map((number) => (
              <li key={number}>
                {t(
                  `threats.family.${family}.tip${String(number)}` as `threats.family.control.tip1`,
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Panel>
  );
}

/**
 * The families, with the figures when they are there.
 *
 * @param props - The props.
 * @param props.stats - The query of the figures.
 * @returns The line on the figures, then one section per family.
 */
function ThreatList({ stats }: Pick<CounterPageData, 'stats'>) {
  const rates = new Map((stats.data?.opponents ?? []).map(({ itemId, rate }) => [itemId, rate]));
  return (
    <>
      <FiguresLine stats={stats} />
      <div className="space-y-5">
        {PAIGE_THREATS.map((threat) => (
          <ThreatSection key={threat.family} threat={threat} rates={rates} />
        ))}
      </div>
    </>
  );
}

/**
 * The page.
 *
 * @returns The header and the families, whose items show the game's card on hover.
 */
export function PaigeThreatsPage() {
  const { t } = useTranslation();
  return (
    <>
      <CounterPageHeader title={t('threats.title')} intro={t('threats.intro')} />
      <CounterPageGate page="threats" loadingText={t('threats.loading')}>
        {({ stats }) => <ThreatList stats={stats} />}
      </CounterPageGate>
    </>
  );
}
