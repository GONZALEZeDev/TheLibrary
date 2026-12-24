/**
 * The popular items of the Builds tab, laid out like the game's own "Popular items" page: one
 * column per slot (Weapon, Spirit, Vitality) and one row per soul cost, the cheapest first.
 *
 * It is a table: a screen reader reads each item with the cost of its row and the slot of its
 * column. An item that imbues an ability names, at its foot, the one players choose most; its card on
 * hover lists the others.
 *
 * @packageDocumentation
 */
import { useTranslation } from 'react-i18next';
import { POPULAR_ITEM_COLUMNS, type PopularItemRow } from '../../../core/builds/build-rules';
import { ItemCard } from './ItemCard';
import { SoulsAmount } from './SoulsAmount';

/** The classes of the heading of each column, in the colour of its slot. */
const COLUMN_HEADER_CLASSES = {
  weapon: 'text-stat-weapon',
  spirit: 'text-stat-spirit',
  vitality: 'text-stat-vitality',
} as const satisfies Record<(typeof POPULAR_ITEM_COLUMNS)[number], string>;

/** Props of {@link PopularItemsGrid}. */
export interface PopularItemsGridProps {
  /** The rows, the cheapest first. */
  readonly rows: readonly PopularItemRow[];
}

/**
 * The table of the popular items.
 *
 * @returns The table.
 */
export function PopularItemsGrid({ rows }: PopularItemsGridProps) {
  const { t } = useTranslation();
  return (
    <table className="w-full table-fixed border-collapse">
      <thead>
        <tr>
          {/* The column of the costs has no title: its values say what they are. */}
          <td className="w-16" />
          {POPULAR_ITEM_COLUMNS.map((slot) => (
            <th
              key={slot}
              scope="col"
              className={`pb-2 text-left font-title text-lg font-bold ${COLUMN_HEADER_CLASSES[slot]}`}
            >
              {t(`builds.columns.${slot}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.cost} className="border-t border-border align-top">
            <th scope="row" className="py-3 pr-2 text-left text-sm font-bold text-fg-muted">
              <SoulsAmount amount={row.cost} />
            </th>
            {POPULAR_ITEM_COLUMNS.map((slot) => (
              <td key={slot} className="py-3 pr-2">
                <ul className="flex flex-wrap gap-2">
                  {row.cells[slot].map(({ item, pickRate, imbues }) => (
                    <li key={item.id}>
                      <ItemCard item={item} size="card" pickRate={pickRate} imbues={imbues} />
                    </li>
                  ))}
                </ul>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
