/**
 * The items of the players of an archived match, the build the tracked player ended with and the
 * order they spent their ability points in.
 *
 * A player's `items[]` lists everything they bought or unlocked: the shop items, the unlocks of
 * their hero's abilities and the upgrades of those abilities, in no guaranteed order. This module
 * reads that list for the tracked player ({@link readTrackedItems}) and, for the purchase review,
 * for every player ({@link readPlayerItems}: the teammates' items tell whether one of them already
 * had a counter item), with a narrow schema that names the few fields it needs, so that an archive stays readable as the
 * API evolves, and an older archive that lacks a field (or the whole list) is still read.
 *
 * Like every reader of an archive, it never puts a value of the payload in an error: the payload
 * belongs to players (account ids), and the errors end up in the logs.
 *
 * @packageDocumentation
 */
import { z } from 'zod';
import type { AbilityOrderStep } from '../builds/ability-order';
import type { ArchiveEnvelope } from './archive-envelope';
import { archiveCount, readArchiveFields } from './archive-fields';
import { findTrackedPlayer } from './pruning';

/**
 * The `upgrade_id` of a shop item. Any other value is an entry for one of the hero's abilities:
 * `0` is the unlock of an ability, anything else an upgrade of it (such a value is never an asset
 * id).
 */
export const SHOP_ITEM_UPGRADE_ID = 1;

/** One entry of the tracked player's `items[]`: a purchase, an ability unlock or an ability upgrade. */
export interface ItemEntry {
  /** The asset id of the item, or of the ability for an unlock or an upgrade. */
  readonly itemId: number;
  /** When it was bought, unlocked or upgraded, in seconds since the start of the match. */
  readonly timeS: number;
  /**
   * When the item left the inventory (sold for souls, or consumed by the upgrade built from it), in
   * seconds since the start of the match; `null` for an entry that was kept to the end.
   */
  readonly soldAtS: number | null;
  /** `true` for a shop item, `false` for an ability unlock or upgrade. */
  readonly isShopItem: boolean;
  /** The id of the ability the item was imbued into, or `null` when it was not imbued. */
  readonly imbuedAbilityId: number | null;
  /**
   * `true` when the item left the inventory because it was consumed by the upgrade built from it
   * (`flags` 1, at {@link soldAtS}); `false` when it was kept, sold for souls, or is an ability
   * entry. The upgrade carries the component's effect on, so a consumed item still counts as owned.
   */
  readonly consumedByUpgrade: boolean;
}

/** One item of the build the tracked player ended the match with. */
export interface FinalBuildEntry {
  /** The asset id of the item. */
  readonly itemId: number;
  /** When it was bought, in seconds since the start of the match. */
  readonly boughtAtS: number;
  /** The id of the ability the item was imbued into, or `null` when it was not imbued. */
  readonly imbuedAbilityId: number | null;
}

/**
 * One entry of `items[]`. The object is loose: every other field is ignored, and so is not
 * checked, such as `upgrade_info` (the mask of an ability's level) and `flags` (which tells a sale
 * for souls from a consumption by an upgrade: both end with a sale time, which is all that is read).
 *
 * An older archive may lack the last two fields, and the API sends `null` for what does not apply,
 * so they accept both.
 */
const itemSchema = z.looseObject({
  item_id: archiveCount,
  game_time_s: archiveCount,
  upgrade_id: archiveCount,
  // `0` means the entry was kept to the end of the match.
  sold_time_s: archiveCount.nullish(),
  // `0` means the item was not imbued into an ability.
  imbued_ability_id: archiveCount.nullish(),
  // `1` means the item was consumed by an upgrade; anything else (a sale for souls, a value the app
  // does not know) is no consumption. Read as anything, so an odd value never makes the list
  // unreadable.
  flags: z.unknown().optional(),
});

/** The value of `flags` for an item consumed by the upgrade built from it. */
const CONSUMED_BY_UPGRADE_FLAG = 1;

/**
 * The part of a player's entry that holds their items. `items` may be absent (an older archive, a
 * player who bought nothing): an absent list counts as empty.
 */
const playerItemsSchema = z.looseObject({ items: z.array(itemSchema).nullish() });

/**
 * Order entries by time, then by id, so that the order never depends on the payload's.
 *
 * @param first - An entry.
 * @param second - Another entry.
 * @returns A negative number when `first` comes first, a positive one when `second` does.
 */
function byTimeThenItem(
  first: Pick<ItemEntry, 'itemId' | 'timeS'>,
  second: Pick<ItemEntry, 'itemId' | 'timeS'>,
): number {
  return first.timeS - second.timeS || first.itemId - second.itemId;
}

/**
 * Turn the payload's way of saying "none" into `null`.
 *
 * @param value - A field that is `0` when it does not apply (a sale time, an ability id), or absent.
 * @returns `null` for `0`, `null` and an absent field; the value otherwise.
 */
function nonZeroOrNull(value: number | null | undefined): number | null {
  return value === undefined || value === 0 ? null : value;
}

/**
 * Read the items of the tracked player of an archive.
 *
 * The tracked player is the one the archive was pruned for. They are found by account id exactly
 * like the pruning does, so an archive that would not have been written (no such player, several of
 * them, not playing Paige) is not read either. The list of the payload is not always sorted by
 * time, so the entries are: by time, then by item id.
 *
 * @param envelope - The decoded archive; it is not modified.
 * @returns Every entry of the tracked player (shop items and ability entries), sorted; none when
 *   the archive holds no `items` for them.
 * @throws AppError of kind `invalid_payload` when the tracked player is missing or an entry is not
 *   what is expected. The context `issue` is one of `findTrackedPlayer`'s
 *   (`tracked_player_missing`…), or `players.<index>.items.<position>.<field>: <code>` (`<index>`
 *   being the position of the player in `match_info.players`, `<position>` that of the entry in
 *   their `items`; `players.<index>.items: <code>` when the list itself is not one); never a value
 *   of the payload.
 */
export function readTrackedItems(envelope: ArchiveEnvelope): readonly ItemEntry[] {
  const { payload, prunedForAccountId } = envelope;
  // Lookup and checks first: past this point, exactly one player has the tracked account id.
  findTrackedPlayer(payload, prunedForAccountId);
  const players = payload.match_info.players;
  const index = players.findIndex((player) => player.account_id === prunedForAccountId);
  const player = readArchiveFields(playerItemsSchema, players[index], `players.${String(index)}`);
  return entriesOf(player.items);
}

/**
 * Turn the validated `items` of a player into entries, sorted by time then by item id.
 *
 * @param items - The player's validated list; absent or `null` counts as empty.
 * @returns Their entries, sorted.
 */
function entriesOf(items: readonly z.infer<typeof itemSchema>[] | null | undefined): ItemEntry[] {
  return (items ?? [])
    .map((item): ItemEntry => ({
      itemId: item.item_id,
      timeS: item.game_time_s,
      // The payload says `0` for an entry that was never sold, and so does an absent time.
      soldAtS: nonZeroOrNull(item.sold_time_s),
      isShopItem: item.upgrade_id === SHOP_ITEM_UPGRADE_ID,
      imbuedAbilityId: nonZeroOrNull(item.imbued_ability_id),
      consumedByUpgrade: item.flags === CONSUMED_BY_UPGRADE_FLAG,
    }))
    .toSorted(byTimeThenItem);
}

/**
 * Read the items of every player of an archive, by slot.
 *
 * The archive keeps every player's `items[]` whole (the pruning only drops damage), so the items of
 * the teammates and the enemies are as reliable as the tracked player's. Unlike
 * {@link readTrackedItems}, a player whose list cannot be read is not an error: the purchase review
 * only uses the others' items as context, so that player counts as holding none and the rest of the
 * match is still read.
 *
 * @param envelope - The decoded archive; it is not modified.
 * @returns The entries of each player (sorted like {@link readTrackedItems}), keyed by their slot.
 *   A player whose slot is not a whole number is left out, as no other part of the match could
 *   refer to them.
 */
export function readPlayerItems(
  envelope: ArchiveEnvelope,
): ReadonlyMap<number, readonly ItemEntry[]> {
  const items = new Map<number, readonly ItemEntry[]>();
  for (const player of envelope.payload.match_info.players) {
    const slot: unknown = player.player_slot;
    if (typeof slot !== 'number' || !Number.isInteger(slot)) {
      continue;
    }
    const read = playerItemsSchema.safeParse(player);
    items.set(slot, read.success ? entriesOf(read.data.items) : []);
  }
  return items;
}

/**
 * When a shop item was first bought.
 *
 * @param items - A player's entries.
 * @param itemId - The asset id of the item.
 * @returns The time of its first purchase, in seconds since the start of the match; `null` when the
 *   player never bought it (an ability entry with the same id does not count).
 */
export function firstPurchaseS(items: readonly ItemEntry[], itemId: number): number | null {
  let first: number | null = null;
  for (const item of items) {
    if (item.isShopItem && item.itemId === itemId && (first === null || item.timeS < first)) {
      first = item.timeS;
    }
  }
  return first;
}

/**
 * Whether a player owned a shop item at some time of a window of the match, and since when.
 *
 * An entry is owned from its purchase to its sale. An item consumed by an upgrade counts as owned
 * to the end of the match, since the upgrade built from it carries its effect on; an item sold for
 * souls stops at its sale.
 *
 * @param items - A player's entries.
 * @param itemId - The asset id of the item.
 * @param fromS - The start of the window, in seconds since the start of the match.
 * @param toS - The end of the window (included).
 * @param durationS - The length of the match: an item still owned is owned until then.
 * @returns The purchase time of the first entry owned within the window; `null` when none was.
 */
export function ownedDuring(
  items: readonly ItemEntry[],
  itemId: number,
  fromS: number,
  toS: number,
  durationS: number,
): number | null {
  for (const item of items) {
    if (!item.isShopItem || item.itemId !== itemId || item.timeS > toS) {
      continue;
    }
    const ownedUntilS = item.soldAtS === null || item.consumedByUpgrade ? durationS : item.soldAtS;
    if (ownedUntilS >= fromS) {
      // The entries are sorted by time, so the first one that fits is the earliest purchase.
      return item.timeS;
    }
  }
  return null;
}

/**
 * A player's entries, plus the components of every upgrade they bought.
 *
 * Buying an upgrade gives the effect of the items it is built from, even when the player bought it
 * outright without ever owning them. So that the review never says such a component was missing,
 * each one (and the components of the components) is added as an entry bought with the upgrade and
 * consumed into it at once: owned from the purchase of the upgrade to the end of the match, like a
 * real component (see {@link ownedDuring}). An earlier purchase of the component is kept as it is.
 *
 * The added entries are for judging what a player owned; they are not purchases to show.
 *
 * @param items - A player's entries.
 * @param componentsOf - The items an item is built from, as the catalogue says (none for an item it
 *   does not know).
 * @returns The entries and the added components, sorted by time then by item id.
 */
export function withComponents(
  items: readonly ItemEntry[],
  componentsOf: (itemId: number) => readonly number[],
): readonly ItemEntry[] {
  const added: ItemEntry[] = [];
  for (const item of items) {
    if (!item.isShopItem) {
      continue;
    }
    // Walk the tree of components; the set stops a catalogue whose components loop.
    const seen = new Set<number>([item.itemId]);
    const pending = [...componentsOf(item.itemId)];
    for (let componentId = pending.pop(); componentId !== undefined; componentId = pending.pop()) {
      if (seen.has(componentId)) {
        continue;
      }
      seen.add(componentId);
      added.push({
        itemId: componentId,
        timeS: item.timeS,
        soldAtS: item.timeS,
        isShopItem: true,
        imbuedAbilityId: null,
        consumedByUpgrade: true,
      });
      pending.push(...componentsOf(componentId));
    }
  }
  return [...items, ...added].toSorted(byTimeThenItem);
}

/**
 * The order a player unlocked and upgraded their abilities in.
 *
 * @param items - The entries of the player, in any order, see {@link readTrackedItems}.
 * @param abilityIds - The signature abilities of the hero: an entry for anything else (an innate
 *   ability, say) is no ability point and is left out.
 * @returns One step per ability point, in the order they were spent.
 */
export function playedAbilityOrder(
  items: readonly ItemEntry[],
  abilityIds: ReadonlySet<number>,
): readonly AbilityOrderStep[] {
  return items
    .filter((item) => !item.isShopItem && abilityIds.has(item.itemId))
    .toSorted(byTimeThenItem)
    .map((item) => ({ abilityId: item.itemId, timeS: item.timeS }));
}

/**
 * The build a player ended the match with.
 *
 * It is made of the shop items that were still in the inventory at the end: the ones sold for
 * souls or consumed by an upgrade are left out, and so are the ability unlocks and upgrades. Each
 * purchase is an entry of its own, so an item that was bought, sold and bought again appears once,
 * with the time of the purchase that was kept.
 *
 * @param items - The entries of the player, in any order, see {@link readTrackedItems}.
 * @returns The items owned at the end, in the order they were bought.
 */
export function finalBuildOf(items: readonly ItemEntry[]): readonly FinalBuildEntry[] {
  return items
    .filter((item) => item.isShopItem && item.soldAtS === null)
    .toSorted(byTimeThenItem)
    .map((item) => ({
      itemId: item.itemId,
      boughtAtS: item.timeS,
      imbuedAbilityId: item.imbuedAbilityId,
    }));
}
