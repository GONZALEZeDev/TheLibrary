/**
 * The set of services available to the UI.
 *
 * `create-app-services.ts` builds this object from the adapters of the current environment; the UI
 * receives it through React context (`ui/app/ServicesContext.tsx`) and never builds services or
 * adapters itself. Every service the UI needs is a member of this object.
 *
 * @packageDocumentation
 */
import type { Diagnostics } from '../ports/diagnostics.port';
import type { Logger } from '../ports/logger.port';
import type { AccountService } from './account.service';
import type { AnalysisService } from './analysis.service';
import type { BuildsPageService } from './builds-page.service';
import type { CountersService } from './counters.service';
import type { HeroCatalogService } from './hero-catalog.service';
import type { MatchBreakdownService } from './match-breakdown.service';
import type { MatchDetailService } from './match-detail.service';
import type { MatchReplayService } from './match-replay.service';
import type { MatchTimelineService } from './match-timeline.service';
import type { MatchesService } from './matches.service';
import type { PaigePageService } from './paige-page.service';
import type { PurchaseReviewService } from './purchase-review.service';
import type { ReviewService } from './review.service';
import type { SettingsService } from './settings.service';
import type { StorageService } from './storage.service';
import type { SyncService } from './sync.service';
import type { UpdateService } from './update.service';

/** Services available to the UI. */
export interface AppServices {
  /** User settings (language…). */
  readonly settings: SettingsService;
  /** Structured logger. */
  readonly logger: Logger;
  /** Match history of the linked account. */
  readonly matches: MatchesService;
  /** Hero names. */
  readonly heroes: HeroCatalogService;
  /** The Paige page: her stats, weapon and abilities, in the UI language. */
  readonly paige: PaigePageService;
  /** The Builds page: Paige's most played builds and her popular items. */
  readonly builds: BuildsPageService;
  /** The counter pages of the Paige tab: the figures and the heroes behind their advice. */
  readonly counters: CountersService;
  /** Detail of the Paige matches: download, archive, and what the match page shows of it. */
  readonly details: MatchDetailService;
  /** Synchronisation of the match history with deadlock-api. */
  readonly sync: SyncService;
  /** The linked Steam account: link, switch, unlink, and the upkeep of the link. */
  readonly account: AccountService;
  /** Analysis of the Paige matches: the comparison with the community and with the player's habits. */
  readonly analysis: AnalysisService;
  /** Breakdown of the Paige matches: the damage by source with its build, read from the archive. */
  readonly breakdown: MatchBreakdownService;
  /**
   * Timeline of the Paige matches: the souls against the lane opponents, the kills, the purchases
   * and the deaths with who was near, read from the archive.
   */
  readonly timeline: MatchTimelineService;
  /** Replay of the Paige matches on the minimap: the players, the objectives and the mid boss. */
  readonly replay: MatchReplayService;
  /** Review of the last Paige matches: the comparison with the tier above and with the matches before. */
  readonly review: ReviewService;
  /**
   * Purchase review of the Paige matches: the enemies who weighed on a match, their counters, the
   * key items of the build's style, against the tier above.
   */
  readonly purchases: PurchaseReviewService;
  /** Size of the archive folder: what the archives take, and the limit the player chose. */
  readonly storage: StorageService;
  /** The detailed log switch and the log folder, for the diagnostics of the settings page. */
  readonly diagnostics: Diagnostics;
  /** Updates of the app: the check at startup, the check of the settings, the installation. */
  readonly updates: UpdateService;
}
