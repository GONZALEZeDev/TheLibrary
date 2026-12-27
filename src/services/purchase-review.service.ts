/**
 * The purchase review of a match: the view of its Purchases tab.
 *
 * It reads the archive of the match (the snapshots, kills and items of the twelve players, the damage
 * matrix), the references of the tier above the player's rank in that match
 * (`purchase-benchmark.service`) and the item catalogue (for the shop tiers), and runs the rules of
 * `core/analysis/purchases`:
 * - the enemies who weighed on the match (`findThreats`), each with the counters Paige players buy
 *   against his hero and what the player did about them (`counterAdvice`), and the healing the
 *   player prevented on him;
 * - the signature of the build and the key items of its style (`buildSignature`, `keyItemAdvice`),
 *   compared with the players of the tier above who built the same way, or with all of them when the
 *   build has no signature or its players are too few;
 * - the personal choices, the purchase timeline, and the leads and nice calls in order.
 *
 * The counters start with those of the counter page of the Paige tab (`core/counters`, with the
 * figures of `counters.service`), so that a match and the page give the same advice against a hero.
 *
 * The references are downloaded when missing or a day old, but the tab never waits for them longer
 * than {@link REFERENCE_BUDGET_MS}: past it, the tab shows the player's own facts (the threats found
 * without hero averages, the timeline) and says the comparison is not there, and the download goes on
 * and is used at the next opening. The match page waits for this read behind its loading gate, so
 * within one opening the tab never changes once shown.
 *
 * @packageDocumentation
 */
import { tierAboveComparedWith, tierAboveRank, type ComparedWith } from '../core/analysis/cohort';
import { readableSourceName } from '../core/analysis/damage-breakdown';
import { buildMatchContext, type MatchContext } from '../core/analysis/match-context';
import {
  buildSignature,
  keyItemAdvice,
  personalChoices,
  type KeyItemAdvice,
} from '../core/analysis/purchases/build-style';
import { counterAdvice, type ProfileItems } from '../core/analysis/purchases/counter-items';
import {
  PROFILE_ITEM_CLASS_NAMES,
  type ProfileNeed,
} from '../core/analysis/purchases/purchase-rules';
import { findThreats } from '../core/analysis/purchases/enemy-threats';
import { readMatrixFacts, type MatrixFacts } from '../core/analysis/purchases/matrix-facts';
import {
  orderLeads,
  type PurchaseLead,
  type ThreatCounters,
} from '../core/analysis/purchases/purchase-leads';
import type {
  PurchaseReference,
  StyleReference,
} from '../core/analysis/purchases/purchase-reference';
import { SIGNATURE_MIN_MATCHES } from '../core/analysis/purchases/purchase-rules';
import { heroCounterItems } from '../core/counters/counter-rows';
import type { MeasuredHero } from '../core/counters/counter-stats';
import { counterRoleOf, type CounterRole } from '../core/counters/hero-counters';
import type { ItemSlot } from '../core/deadlock-api/assets.schema';
import type { AccountId } from '../core/domain/account';
import type { HeroAsset } from '../core/domain/hero';
import type { MatchId } from '../core/domain/match';
import { isAppError } from '../core/errors/app-error';
import {
  readPlayerItems,
  withComponents,
  type ItemEntry,
} from '../core/match-detail/tracked-items';
import type { AccountSource } from '../ports/account-source.port';
import type { Logger } from '../ports/logger.port';
import { archivedAccountOf } from './analysis-subject';
import type { ArchiveReaderService } from './archive-reader.service';
import type { CohortRefresh } from './analytics-cache';
import type { CountersService } from './counters.service';
import type { GameAssetService, ItemCatalogue } from './game-asset.service';
import type { HeroCatalogService } from './hero-catalog.service';
import type { LinkedAccountRepository } from './linked-account.repository';
import type { MatchDetailRepository } from './match-detail.repository';
import type { PurchaseBenchmarkService } from './purchase-benchmark.service';

/** The longest the tab waits for the references to download, in milliseconds. */
export const REFERENCE_BUDGET_MS = 6_000;

/** The scope of the log lines of this service. */
const LOG_SCOPE = 'purchases';

/** A threat of the match with its counters and the healing the player prevented on him. */
export interface ThreatView extends ThreatCounters {
  /** The healing the tracked player prevented on him over the match, or `null` without a matrix. */
  readonly healPrevented: number | null;
}

/** How the tab shows an item: its English name, picture and shop slot. */
export interface PurchaseItemView {
  /** The English name (item names are never translated). */
  readonly name: string;
  /** The picture on the asset bucket, or `null`. */
  readonly imageUrl: string | null;
  /** The shop slot, or `null` when unknown. */
  readonly slot: ItemSlot | null;
  /** What it brings against a hero, as the counter page says it; `null` for any other item. */
  readonly role: CounterRole | null;
}

/** How the tab shows a hero: his name and portrait. */
export interface PurchaseHeroView {
  /** The name, or `null` when the hero catalogue lacks it. */
  readonly name: string | null;
  /** The small portrait, or `null`. */
  readonly imageUrl: string | null;
}

/** What the tab compares the purchases with. */
export interface PurchaseReferenceView {
  /** How the cohort relates to the player's rank in the match. */
  readonly comparedWith: ComparedWith;
  /** The tier of the cohort that was used, or `null` for every rank. */
  readonly tier: number | null;
  /** The signature of the build, or `null` when it has none. */
  readonly signatureItemId: number | null;
  /** How many matches the style reference holds. */
  readonly styleMatches: number;
  /** `true` when the signature's players were too few and every player of the tier is used. */
  readonly fellBack: boolean;
  /** `true` when the tier asked for held too few matches and every rank is used instead. */
  readonly rankFellBack: boolean;
  /**
   * `true` while the players who also bought the signature are still downloading: the purchases are
   * compared with every player of the tier until they arrive.
   */
  readonly stylePending: boolean;
}

/** The purchase review of a match. */
export interface PurchaseReview {
  /** What the purchases are compared with, or `null` when the references are not available. */
  readonly reference: PurchaseReferenceView | null;
  /** The enemies who weighed on the match, the strongest first, with their counters. */
  readonly threats: readonly ThreatView[];
  /** What to say of the key items of the build's style. */
  readonly keyItems: readonly KeyItemAdvice[];
  /** The items of the build that few players of its style buy, in the order they were bought. */
  readonly personalChoices: readonly number[];
  /** The tracked player's shop purchases, each item at its first purchase, in time order. */
  readonly timeline: readonly { readonly itemId: number; readonly boughtAtS: number }[];
  /** The leads to consider, most useful first. */
  readonly leads: readonly PurchaseLead[];
  /** The nice calls. */
  readonly niceCalls: readonly PurchaseLead[];
  /** The length of the match, in seconds. */
  readonly durationS: number;
  /**
   * `true` when a download of the references outlasted the budget and goes on: the review is
   * complete without it, and reading the tab again once it has arrived compares more.
   */
  readonly pending: boolean;
  /** How to show every item the review names, by item id (an item the catalogue lacks is absent). */
  readonly items: ReadonlyMap<number, PurchaseItemView>;
  /** How to show every hero the review names (the threats, the allies), by hero id. */
  readonly heroes: ReadonlyMap<number, PurchaseHeroView>;
}

/** What the Purchases tab shows of a match. */
export type PurchasesTabView =
  /** No account, or the match is not archived. */
  | { readonly kind: 'not_archived' }
  /** The archive cannot be read, or lacks what the review needs. */
  | { readonly kind: 'unreadable' }
  /** The review. */
  | { readonly kind: 'ready'; readonly review: PurchaseReview };

/** What the service needs: only the methods it calls, so that the tests can stand in for them. */
export interface PurchaseReviewServiceDependencies {
  /** The linked account. */
  readonly accountSource: AccountSource;
  /** Where the detail state of the matches is kept: only an archived match has a review. */
  readonly details: Pick<MatchDetailRepository, 'getDetail'>;
  /** Reads the archive of a match. */
  readonly reader: Pick<ArchiveReaderService, 'readArchive'>;
  /** The rank the linked account has now. */
  readonly accounts: Pick<LinkedAccountRepository, 'getRank'>;
  /** The references of the review. */
  readonly purchases: Pick<
    PurchaseBenchmarkService,
    'read' | 'readStyle' | 'refresh' | 'refreshStyle'
  >;
  /** The figures of the counter page: what is measured against each hero. */
  readonly counters: Pick<CountersService, 'getStats'>;
  /** The item catalogue, for the shop tiers and the names and pictures of the items. */
  readonly assets: Pick<GameAssetService, 'getItemCatalogue'>;
  /** The hero catalogue, for the names and portraits of the heroes. */
  readonly heroes: Pick<HeroCatalogService, 'getHeroAssets'>;
  /** Structured logger. */
  readonly logger: Logger;
  /** Waits for a number of milliseconds; a timer by default. */
  readonly sleep?: (ms: number) => Promise<void>;
  /** Current time (Unix ms); `Date.now` by default. */
  readonly now?: () => number;
}

/** Builds the Purchases tab of a match. */
export class PurchaseReviewService {
  readonly #deps: PurchaseReviewServiceDependencies;
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #now: () => number;

  /**
   * @param dependencies - See {@link PurchaseReviewServiceDependencies}.
   */
  constructor(dependencies: PurchaseReviewServiceDependencies) {
    this.#deps = dependencies;
    this.#sleep =
      dependencies.sleep ??
      ((ms) =>
        new Promise((resolve) => {
          setTimeout(resolve, ms);
        }));
    this.#now = dependencies.now ?? Date.now;
  }

  /**
   * Build the Purchases tab of a match.
   *
   * @param matchId - The match.
   * @returns The view; never waits more than {@link REFERENCE_BUDGET_MS} for the references.
   * @throws The errors of the database (reading the detail state or the rank): they are not about
   *   the match, and the page shows them.
   */
  async getPurchasesTab(matchId: MatchId): Promise<PurchasesTabView> {
    const accountId = await archivedAccountOf(this.#deps, matchId);
    if (accountId === null) {
      return { kind: 'not_archived' };
    }
    const archive = await this.#deps.reader.readArchive(accountId, matchId);
    if (archive.kind === 'unreadable') {
      return { kind: 'unreadable' };
    }
    let context: MatchContext;
    let items: ReadonlyMap<number, readonly ItemEntry[]>;
    try {
      context = buildMatchContext(archive.envelope);
      items = readPlayerItems(archive.envelope);
    } catch (error) {
      // Only an archive that lacks what the review reads is a verdict on the match; anything else
      // is a bug, which must be seen as one.
      if (!isAppError(error) || error.kind !== 'invalid_payload') {
        throw error;
      }
      this.#deps.logger.log('info', LOG_SCOPE, 'The purchases of a match could not be read', {
        matchId,
      });
      return { kind: 'unreadable' };
    }
    const matrix = this.#matrixOf(archive.envelope);
    const review = await this.#review(accountId, context, items, matrix);
    return { kind: 'ready', review };
  }

  /**
   * Read the facts of the damage matrix, which are context only: none when they cannot be read.
   *
   * @param envelope - The archive.
   * @returns The facts, or `null`.
   */
  #matrixOf(envelope: Parameters<typeof readMatrixFacts>[0]): MatrixFacts | null {
    try {
      return readMatrixFacts(envelope);
    } catch {
      return null;
    }
  }

  async #review(
    accountId: AccountId,
    context: MatchContext,
    items: ReadonlyMap<number, readonly ItemEntry[]>,
    matrix: MatrixFacts | null,
  ): Promise<PurchaseReview> {
    const deadline = this.#now() + REFERENCE_BUDGET_MS;
    const currentBadge = (await this.#deps.accounts.getRank(accountId))?.badge ?? null;
    const rank = tierAboveRank(context.trackedBadge, currentBadge);
    const referenceRunning = await this.#withinBudget(
      this.#deps.purchases.refresh(accountId, rank),
      deadline,
    );
    const read = await this.#deps.purchases.read(rank);

    const tracked = items.get(context.tracked.slot) ?? [];
    const timeline = timelineOf(tracked);
    const [catalogue, heroes] = await Promise.all([this.#itemCatalogue(), this.#heroCatalogue()]);
    if (read.kind !== 'ready') {
      // No comparison: the threats measured on the match alone, and nothing to advise.
      const facts = {
        reference: null,
        threats: findThreats(context, matrix, null).map((threat) => ({
          threat,
          counters: [],
          healPrevented: matrix?.healPreventedOn.get(threat.slot) ?? null,
        })),
        keyItems: [],
        personalChoices: [],
        timeline,
        leads: [],
        niceCalls: [],
        durationS: context.durationS,
        // Still downloading: the comparison is on its way rather than unavailable.
        pending: read.kind === 'missing' && referenceRunning,
      };
      return withDisplay(facts, catalogue, heroes);
    }

    const { reference } = read;
    // Every tier unknown without the catalogue: the signature and the key items then say nothing.
    const tierOf = (itemId: number): number | null => catalogue?.byId.get(itemId)?.tier ?? null;
    const signature = buildSignature(tracked, tierOf, reference.baseline);
    const { style, pending: stylePending } = await this.#styleOf(
      accountId,
      rank,
      signature,
      reference,
      deadline,
    );
    const { measured, pending: measuredPending } = await this.#measuredCounters(deadline);
    const known = {
      measured,
      itemsById: catalogue?.byId ?? new Map(),
      itemsByClassName: catalogue?.byClassName ?? new Map(),
    };
    // Without the catalogue nothing tells what an item does: the counters stay as they are.
    const isCounter = (itemId: number): boolean => {
      const item = catalogue?.byId.get(itemId);
      return item === undefined || counterRoleOf(item.className) !== null;
    };

    // What each player owned, the components of their upgrades included: the verdicts judge that,
    // while the timeline, the signature and the personal choices keep what was bought.
    const componentsOf = componentsIn(catalogue);
    const owned = new Map(
      [...items].map(([slot, entries]) => [slot, withComponents(entries, componentsOf)]),
    );
    // The items of each threat profile's needs, found in the catalogue by class name, chosen from
    // what the players of the build's style buy.
    const profileItems: ProfileItems = {
      idsByNeed: profileItemIds(catalogue),
      styleRates: style.rates,
      trackedDamage: matrix?.trackedDamageByKind ?? null,
    };
    const threats: ThreatView[] = findThreats(context, matrix, reference.heroAverages).map(
      (threat) => ({
        threat,
        counters: counterAdvice(threat, reference, context, owned, profileItems, {
          itemIds: heroCounterItems(threat.heroId, known).map(({ item }) => item.id),
          isCounter,
        }),
        healPrevented: matrix?.healPreventedOn.get(threat.slot) ?? null,
      }),
    );
    // The counters judged against a threat; one due after the end of the match was not judged, so
    // it may still be a key item or a personal choice.
    const counterIds = new Set(
      threats.flatMap((entry) =>
        entry.counters
          .filter((counter) => counter.verdict.kind !== 'after_end')
          .map((counter) => counter.itemId),
      ),
    );
    const keyItems = keyItemAdvice(
      style,
      owned.get(context.tracked.slot) ?? [],
      context.durationS,
      counterIds,
      tierOf,
    );
    const { leads, niceCalls } = orderLeads(threats, keyItems);
    const review = {
      reference: {
        comparedWith: tierAboveComparedWith(context.trackedBadge, currentBadge),
        tier: read.rank.kind === 'tier' ? read.rank.tier : null,
        signatureItemId: style.signatureItemId,
        styleMatches: style.rates.matches,
        fellBack: style.fellBack,
        stylePending,
        rankFellBack: rank.kind === 'tier' && read.rank.kind === 'all',
      },
      threats,
      keyItems,
      personalChoices: personalChoices(style, tracked, counterIds, tierOf),
      timeline,
      leads,
      niceCalls,
      durationS: context.durationS,
      pending: stylePending || measuredPending,
    };
    return withDisplay(review, catalogue, heroes);
  }

  /**
   * The reference of the build's style: the players who also bought its signature, or every player
   * of the tier when the build has none, or when they are too few or could not be downloaded.
   *
   * @param accountId - The account that asks.
   * @param rank - The rank of the reference.
   * @param signature - The signature of the build, or `null`.
   * @param reference - The reference of the rank.
   * @param deadline - When the wait for the downloads ends (Unix ms).
   * @returns The style reference, and whether its players are still downloading (the tier's
   *   players stand in for them meanwhile, without being called a fallback).
   */
  async #styleOf(
    accountId: AccountId,
    rank: Parameters<PurchaseBenchmarkService['read']>[0],
    signature: number | null,
    reference: PurchaseReference,
    deadline: number,
  ): Promise<{ readonly style: StyleReference; readonly pending: boolean }> {
    if (signature === null) {
      return {
        style: { signatureItemId: null, rates: reference.baseline, fellBack: false },
        pending: false,
      };
    }
    const running = await this.#withinBudget(
      this.#deps.purchases.refreshStyle(accountId, rank, signature),
      deadline,
    );
    const read = await this.#deps.purchases.readStyle(rank, signature);
    if (read.kind === 'ready' && read.rates.matches >= SIGNATURE_MIN_MATCHES) {
      return {
        style: { signatureItemId: signature, rates: read.rates, fellBack: false },
        pending: false,
      };
    }
    // Too few players of the signature, or not downloaded: the tier's players. Only a download
    // that ended makes it a fallback; one that goes on is on its way.
    const pending = running && read.kind === 'missing';
    return {
      style: { signatureItemId: signature, rates: reference.baseline, fellBack: !pending },
      pending,
    };
  }

  /**
   * What the counter page measures against each hero, without waiting past the deadline.
   *
   * @param deadline - When the wait ends (Unix ms).
   * @returns The heroes, and whether the download goes on. None when it does or when it failed (the
   *   service logged why): the counters written by hand are advised all the same.
   */
  async #measuredCounters(
    deadline: number,
  ): Promise<{ readonly measured: readonly MeasuredHero[]; readonly pending: boolean }> {
    const read = this.#deps.counters.getStats().then(
      ({ heroes }) => ({ measured: heroes, pending: false }),
      () => ({ measured: [], pending: false }),
    );
    const left = Math.max(0, deadline - this.#now());
    return Promise.race([read, this.#sleep(left).then(() => ({ measured: [], pending: true }))]);
  }

  /**
   * The item catalogue, or `null` when it cannot be read: every tier is then unknown (the signature
   * and the key items say nothing, the counters still do) and the items are shown without names.
   *
   * @returns The catalogue, or `null`.
   */
  async #itemCatalogue(): Promise<ItemCatalogue | null> {
    try {
      return await this.#deps.assets.getItemCatalogue();
    } catch {
      this.#deps.logger.log('info', LOG_SCOPE, 'The item catalogue could not be read');
      return null;
    }
  }

  /**
   * The hero catalogue, or `null` when it cannot be read (the heroes are then shown without names).
   *
   * @returns The heroes, or `null`.
   */
  async #heroCatalogue(): Promise<readonly HeroAsset[] | null> {
    try {
      return await this.#deps.heroes.getHeroAssets();
    } catch {
      this.#deps.logger.log('info', LOG_SCOPE, 'The hero catalogue could not be read');
      return null;
    }
  }

  /**
   * Wait for a refresh, but not past the deadline: the refresh goes on after it, and its result is
   * read at the next reading of the tab.
   *
   * @param refresh - The refresh.
   * @param deadline - When the wait ends (Unix ms).
   * @returns `true` when the refresh was still running at the deadline, `false` once it ended.
   */
  async #withinBudget(refresh: Promise<CohortRefresh>, deadline: number): Promise<boolean> {
    const ended = refresh.then(
      () => true,
      () => true,
    );
    const left = deadline - this.#now();
    const timedOut = left <= 0 ? Promise.resolve(false) : this.#sleep(left).then(() => false);
    return !(await Promise.race([ended, timedOut]));
  }
}

/**
 * The shop purchases of a player for the timeline: each item at its first purchase, in time order.
 *
 * @param items - The player's entries.
 * @returns The purchases.
 */
function timelineOf(items: readonly ItemEntry[]): { itemId: number; boughtAtS: number }[] {
  const seen = new Set<number>();
  const timeline: { itemId: number; boughtAtS: number }[] = [];
  for (const item of items) {
    if (item.isShopItem && !seen.has(item.itemId)) {
      seen.add(item.itemId);
      timeline.push({ itemId: item.itemId, boughtAtS: item.timeS });
    }
  }
  return timeline;
}

/**
 * The items of each need of a threat's profile, found in the catalogue by class name.
 *
 * @param catalogue - The item catalogue, or `null` when it could not be read.
 * @returns The ids of each need's items the catalogue knows; none without the catalogue.
 */
function profileItemIds(
  catalogue: ItemCatalogue | null,
): ReadonlyMap<ProfileNeed, readonly number[]> {
  const ids = new Map<ProfileNeed, readonly number[]>();
  for (const [need, classNames] of Object.entries(PROFILE_ITEM_CLASS_NAMES) as [
    ProfileNeed,
    readonly string[],
  ][]) {
    ids.set(
      need,
      classNames.flatMap((className) => {
        const item = catalogue?.byClassName.get(className);
        return item === undefined ? [] : [item.id];
      }),
    );
  }
  return ids;
}

/**
 * The items an item is built from, as the catalogue says.
 *
 * @param catalogue - The item catalogue, or `null` when it could not be read.
 * @returns A function giving the components of an item: none for an item the catalogue lacks, for
 *   a component it cannot name, and for every item without the catalogue.
 */
function componentsIn(catalogue: ItemCatalogue | null): (itemId: number) => readonly number[] {
  return (itemId) =>
    (catalogue?.byId.get(itemId)?.componentClassNames ?? []).flatMap((className) => {
      const component = catalogue?.byClassName.get(className);
      return component === undefined ? [] : [component.id];
    });
}

/**
 * Add to a review how to show the items and the heroes it names.
 *
 * @param review - The review without them.
 * @param catalogue - The item catalogue, or `null` when it could not be read.
 * @param heroes - The hero catalogue, or `null` when it could not be read.
 * @returns The review with its items and heroes.
 */
function withDisplay(
  review: Omit<PurchaseReview, 'items' | 'heroes'>,
  catalogue: ItemCatalogue | null,
  heroes: readonly HeroAsset[] | null,
): PurchaseReview {
  const signature = review.reference?.signatureItemId ?? null;
  const itemIds = new Set<number>([
    ...review.timeline.map((entry) => entry.itemId),
    ...review.personalChoices,
    ...review.keyItems.map((entry) => entry.itemId),
    ...review.threats.flatMap((entry) => entry.counters.map((counter) => counter.itemId)),
    ...(signature === null ? [] : [signature]),
  ]);
  const items = new Map<number, PurchaseItemView>();
  for (const itemId of itemIds) {
    const item = catalogue?.byId.get(itemId);
    if (item !== undefined) {
      // The catalogue's English name, or its class name made readable when it has none.
      items.set(itemId, {
        name: item.name ?? readableSourceName(item.className),
        imageUrl: item.imageUrl,
        slot: item.slot,
        role: counterRoleOf(item.className),
      });
    }
  }
  const heroIds = new Set<number>(
    review.threats.flatMap((entry) => [
      entry.threat.heroId,
      ...entry.counters.flatMap((counter) =>
        counter.verdict.kind === 'ally' ? [counter.verdict.allyHeroId] : [],
      ),
    ]),
  );
  const heroViews = new Map<number, PurchaseHeroView>();
  for (const heroId of heroIds) {
    const hero = heroes?.find((candidate) => candidate.id === heroId);
    heroViews.set(heroId, { name: hero?.name ?? null, imageUrl: hero?.imageUrl ?? null });
  }
  return { ...review, items, heroes: heroViews };
}
