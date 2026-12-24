/**
 * The card of an item, as the game shows it on hover: its English name, soul cost and tier in a
 * header tinted by its slot; its innate bonuses; then each passive or active section with its
 * cooldown, description, values and highlighted boxes; the items it is built from. Under it, in a
 * light green that ties them to the build rather than to the game, the ability the author chose to
 * imbue (or, for a popular item, the abilities players imbue most) and the author's note.
 *
 * The texts of the sections come in the language of the UI; the names of the item, of the items it
 * is built from and of the ability stay in English, as everywhere in the app.
 *
 * @packageDocumentation
 */
import { Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ImbueChoice } from '../../../core/builds/build-rules';
import type { CatalogueItem, ItemSlot } from '../../../core/deadlock-api/assets.schema';
import type {
  ItemTooltip,
  TooltipSection,
  TooltipValue,
} from '../../../core/deadlock-api/item-tooltip.schema';
import { DescriptionText } from '../../components/DescriptionText';
import { GamePicture } from '../../components/GamePicture';
import { formatPercent } from '../../format/number';
import { itemName } from './item-name';
import { SoulsAmount } from './SoulsAmount';

/** The classes of the header of a card by slot. Each is a complete literal for Tailwind. */
const HEADER_CLASSES = {
  weapon: 'bg-stat-weapon/25',
  vitality: 'bg-stat-vitality/25',
  spirit: 'bg-stat-spirit/25',
} as const satisfies Record<ItemSlot, string>;

/** The Roman numerals of the tiers, as the game writes them (index 0 is tier 1). */
const TIER_NUMERALS = ['I', 'II', 'III', 'IV', 'V'] as const;

/** The classes of the build notes under a card: a light green, quiet on the dark card. */
const BUILD_NOTE_CLASSES = 'border-t border-accent-bright/30 bg-accent-bright/10 px-3 py-2';

/** Props of {@link ItemHoverCard}. */
export interface ItemHoverCardProps {
  /** The item, from the item catalogue (its English name, cost, tier and slot). */
  readonly item: CatalogueItem;
  /** Its card in the language of the UI, or `null` when none could be read. */
  readonly tooltip: ItemTooltip | null;
  /** The items it is built from, as the catalogue knows them. */
  readonly components: readonly CatalogueItem[];
  /** The ability the author chose to imbue with it, if any. */
  readonly imbueTarget: CatalogueItem | null;
  /** The abilities players imbue it into, the most common first; none when it is not known. */
  readonly imbues: readonly ImbueChoice[];
  /** The author's note on it, if any. */
  readonly note: string | null;
}

/**
 * One value as a line: the value, then its label.
 *
 * @param props - The props.
 * @param props.value - The value.
 * @param props.strong - Whether the game puts it forward.
 * @returns The line.
 */
function ValueLine({ value, strong }: { readonly value: TooltipValue; readonly strong: boolean }) {
  return (
    <p className="flex items-baseline gap-1.5">
      <span className={strong ? 'font-bold text-accent-bright' : 'font-semibold'}>
        {value.value}
      </span>
      {value.label !== null && <span className="text-fg-muted">{value.label}</span>}
    </p>
  );
}

/**
 * One section of the card: the innate bonuses as lines, or a passive or active effect with its
 * header, description, values and boxes.
 *
 * @param props - The props.
 * @param props.section - The section.
 * @returns The section.
 */
function CardSection({ section }: { readonly section: TooltipSection }) {
  const { t } = useTranslation();
  if (section.kind === 'innate') {
    return (
      <div className="space-y-0.5 px-3 py-2">
        {section.stats.map((value) => (
          <ValueLine key={value.key} value={value} strong={false} />
        ))}
        {section.highlights.map((value) => (
          <ValueLine key={value.key} value={value} strong />
        ))}
      </div>
    );
  }
  const heading =
    section.kind === 'passive' || section.kind === 'active'
      ? t(`builds.card.${section.kind}`)
      : null;
  return (
    <div className="border-t border-border">
      {(heading !== null || section.cooldown !== null) && (
        <div className="flex items-center justify-between bg-bg/60 px-3 py-1 text-xs">
          <span className="font-semibold text-fg-muted italic">{heading}</span>
          {section.cooldown !== null && (
            <span className="flex items-center gap-1 font-bold">
              <Clock aria-hidden="true" className="size-3.5" />
              {section.cooldown.value}
            </span>
          )}
        </div>
      )}
      <div className="space-y-2 px-3 py-2">
        {section.description !== null && (
          <p className="leading-snug">
            <DescriptionText markup={section.description} />
          </p>
        )}
        {section.stats.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
            {section.stats.map((value) => (
              <ValueLine key={value.key} value={value} strong={false} />
            ))}
          </div>
        )}
        {section.highlights.length > 0 && (
          <div className="grid grid-cols-2 gap-1.5">
            {section.highlights.map((value) => (
              <div key={value.key} className="rounded border border-border bg-bg/40 px-2 py-1">
                <p className="text-base leading-tight font-bold">{value.value}</p>
                {value.label !== null && <p className="text-xs text-fg-muted">{value.label}</p>}
                {value.conditional && (
                  <p className="text-[0.6875rem] text-fg-muted italic">
                    {t('builds.card.conditional')}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
        {section.statuses.length > 0 && (
          <div className="flex flex-wrap gap-1.5 text-xs">
            {section.statuses.map((status) => (
              <span
                key={status.label}
                className="flex items-center gap-1 rounded bg-bg/60 px-1.5 py-0.5"
              >
                <GamePicture src={status.iconUrl} size="small" fit="contain" fallback="none" />
                {status.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The card of an item.
 *
 * @returns The card's content; the panel around it belongs to the tile.
 */
export function ItemHoverCard({
  item,
  tooltip,
  components,
  imbueTarget,
  imbues,
  note,
}: ItemHoverCardProps) {
  const { t, i18n } = useTranslation();
  const header = item.slot === null ? 'bg-surface' : HEADER_CLASSES[item.slot];
  const numeral = item.tier === null ? undefined : TIER_NUMERALS[item.tier - 1];
  return (
    <div className="text-sm">
      <div className={`flex items-start justify-between gap-3 px-3 py-2 ${header}`}>
        <p className="font-title text-lg leading-tight font-bold">{itemName(item)}</p>
        <div className="shrink-0 text-right text-xs">
          {item.cost !== null && (
            <p>
              <SoulsAmount amount={item.cost} className="text-base font-bold text-accent-bright" />
            </p>
          )}
          {/* The tier in the title font, like the name: the text font is too thin that small. */}
          {numeral !== undefined && (
            <p className="font-title text-sm font-bold text-fg">
              {t('builds.card.tier', { tier: numeral })}
            </p>
          )}
        </div>
      </div>
      {tooltip === null ? (
        <p className="px-3 py-2 text-xs text-fg-muted">{t('builds.card.noDetails')}</p>
      ) : (
        tooltip.sections.map((section, index) => (
          // The sections of a card never change order: their place is a stable key.
          <CardSection key={`${section.kind}-${String(index)}`} section={section} />
        ))
      )}
      {components.length > 0 && (
        <div className="border-t border-border px-3 py-2 text-xs">
          <p className="mb-1 font-semibold text-fg-muted uppercase">
            {t('builds.card.upgradesFrom')}
          </p>
          {components.map((component) => (
            <p key={component.id} className="flex items-center gap-1.5">
              <GamePicture src={component.imageUrl} size="small" fit="contain" fallback="square" />
              {itemName(component)}
            </p>
          ))}
        </div>
      )}
      {imbueTarget !== null && (
        <div className={BUILD_NOTE_CLASSES}>
          <p className="text-xs font-semibold text-accent-bright uppercase">
            {t('builds.card.imbue')}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 font-semibold">
            <GamePicture src={imbueTarget.imageUrl} size="small" fit="contain" fallback="none" />
            {itemName(imbueTarget)}
          </p>
        </div>
      )}
      {imbues.length > 0 && (
        <div className={BUILD_NOTE_CLASSES}>
          <p className="text-xs font-semibold text-accent-bright uppercase">
            {t('builds.card.usualImbues')}
          </p>
          <ul className="mt-0.5 space-y-0.5">
            {imbues.map(({ ability, share }) => (
              <li key={ability.id} className="flex items-center gap-1.5">
                <GamePicture src={ability.imageUrl} size="small" fit="contain" fallback="none" />
                <span className="font-semibold">{itemName(ability)}</span>
                <span className="ml-auto text-fg-muted tabular-nums">
                  {formatPercent(share, i18n.language)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {note !== null && (
        <div className={BUILD_NOTE_CLASSES}>
          {/* The note is the author's words: in italics, after the words that say whose they are. */}
          <p className="leading-snug whitespace-pre-line break-words italic">
            <span className="font-semibold text-accent-bright">{t('builds.card.note')}</span> {note}
          </p>
        </div>
      )}
    </div>
  );
}
