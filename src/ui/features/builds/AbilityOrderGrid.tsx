/**
 * The order the abilities are unlocked and upgraded in, laid out as the game does: one row per
 * ability, one column per ability point. A padlock marks the unlock of the ability, then 1 to 3 its
 * upgrades.
 *
 * The detail of a build shows the order its author wrote, each column headed by the number of the
 * point, and the detail of a match the order the player took, each column headed by the time the
 * point was spent. Ability names stay in English, as everywhere.
 *
 * @packageDocumentation
 */
import { LockOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { abilityOrderRows } from '../../../core/builds/ability-order';
import { GamePicture } from '../../components/GamePicture';

/** What the grid shows of an ability: a part of its catalogue entry. */
export interface OrderedAbility {
  /** Its English name, or `null` when the catalogue has none. */
  readonly name: string | null;
  /** Its icon, or `null` when it has none. */
  readonly imageUrl: string | null;
}

/** Props of {@link AbilityOrderGrid}. */
export interface AbilityOrderGridProps {
  /** The ability of each point, in order. */
  readonly order: readonly number[];
  /** The heading of each column (the time of the point, say); the number of the point by default. */
  readonly columns?: readonly string[];
  /** The abilities by id; one it does not hold is named by its id. */
  readonly abilities: ReadonlyMap<number, OrderedAbility>;
  /** The id of the title of the grid, which names the table. */
  readonly labelledBy: string;
}

/** The classes of a spent point: the last upgrade, the strongest, stands out from the others. */
const LEVEL_CLASSES = [
  'border border-border bg-surface-raised text-fg-muted',
  'bg-accent/45 text-fg',
  'bg-accent/70 text-fg',
  'bg-accent-bright text-bg',
] as const;

/**
 * One ability point, or the empty place of a point spent on another ability.
 *
 * @param props - The props.
 * @param props.level - `null` for another ability's point, `0` for the unlock, else the upgrade.
 * @returns The content of the cell.
 */
function PointCell({ level }: { readonly level: number | null }) {
  const { t } = useTranslation();
  if (level === null) {
    return <span aria-hidden="true" className="mx-auto block size-7 rounded bg-bg/40" />;
  }
  return (
    <span
      className={`mx-auto flex size-7 items-center justify-center rounded text-sm font-bold tabular-nums ${LEVEL_CLASSES[level] ?? LEVEL_CLASSES[3]}`}
    >
      {level === 0 ? (
        <>
          <LockOpen aria-hidden="true" className="size-3.5" />
          <span className="sr-only">{t('abilityOrder.unlock')}</span>
        </>
      ) : (
        <>
          <span className="sr-only">{t('abilityOrder.upgrade')} </span>
          {level}
        </>
      )}
    </span>
  );
}

/**
 * The grid of an ability order.
 *
 * @returns The table, which scrolls sideways on its own when the page is too narrow for it.
 */
export function AbilityOrderGrid({
  order,
  columns = order.map((_, index) => String(index + 1)),
  abilities,
  labelledBy,
}: AbilityOrderGridProps) {
  const { t } = useTranslation();
  return (
    <div className="overflow-x-auto">
      <table aria-labelledby={labelledBy} className="border-separate border-spacing-x-1">
        <thead>
          <tr>
            <td />
            {columns.map((column, index) => (
              // A point has no identity but its place in the order.
              <th
                key={index}
                scope="col"
                className="min-w-9 pb-1 text-center text-xs font-normal text-fg-muted tabular-nums"
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {abilityOrderRows(order).map(({ abilityId, levels }) => {
            const ability = abilities.get(abilityId);
            return (
              <tr key={abilityId}>
                <th scope="row" className="py-0.5 pr-3 text-left text-sm font-semibold">
                  <span className="flex items-center gap-2 whitespace-nowrap">
                    <GamePicture
                      src={ability?.imageUrl ?? null}
                      size="small"
                      fit="contain"
                      fallback="square"
                    />
                    {ability?.name ?? `#${String(abilityId)}`}
                  </span>
                </th>
                {levels.map((level, index) => (
                  <td key={index} className="py-0.5">
                    <PointCell level={level} />
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-fg-muted">
        <LockOpen aria-hidden="true" className="size-3" />
        {t('abilityOrder.legend')}
      </p>
    </div>
  );
}
