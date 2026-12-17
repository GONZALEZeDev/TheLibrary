/**
 * The analysis of a match on its page, in the analysis tab: what stood out in it, the phase table and
 * the metrics by family, each compared with the players of the same rank and with the habits of the
 * player.
 *
 * The section reads the analysis from the local database (`useMatchAnalysis`), which is quick, and
 * shows it at once. The comparison with the community is asked for by the page, behind its loading
 * gate (`useCommunityRefresh`, from `useMatchTabsReady`), and the analysis is read again when the
 * data is in (or when the cache already held it): the section opens with it. A match analysed after
 * the gate opened (the run above the tabs, for a match not analysed yet) has its data asked for then:
 * the section watches that download (`useCommunityFetching`), and until it ends the line above the
 * metrics says that the comparison is loading. When the data cannot come
 * (no network, a cohort too small, a refresh that failed) that line says there is no comparison
 * with the rank for now; the section never turns that into an error, since the comparison with the
 * habits stands by itself.
 *
 * What the section shows depends on the state of the analysis:
 * - `ready`: the summary, the phase table and the families, in a section whose title (hidden, for
 *   assistive technologies) heads them;
 * - `pending`: nothing. The match waits for its analysis, which the page runs above the tabs
 *   (`AnalysisRun`), with the sentence and the dialog that say how it goes;
 * - `failed`: a sentence saying so (the analysis lacks what it needs in the archive of the match);
 * - `not_analysed`: nothing, the detail of the match above already says why there is no analysis.
 *
 * A view read as `pending` after the run of the page has answered with the analysis means that the
 * habits are still incomplete: an earlier match could not be analysed (its file could not be read,
 * say), or the synchronisation has archived one since. The section shows the last analysis read
 * during this opening of the page, which the run keeps for it (even while another tab is open), and
 * the next opening of the page analyses the habits again. An account change resets the queries, and
 * the run forgets that analysis, of the account linked before.
 *
 * @packageDocumentation
 */
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { MatchId } from '../../../core/domain/match';
import { Panel } from '../../components/Panel';
import { StatusLine } from '../../components/StatusLine';
import { useAnalysisRun } from './AnalysisRun';
import { InsightSummary } from './InsightSummary';
import { MetricFamilies } from './MetricFamilies';
import { PhaseTable } from './PhaseTable';
import { PurchaseHighlights } from './PurchaseHighlights';
import { SupportBlock } from './SupportBlock';
import { useCommunityFetching, useMatchAnalysis } from './use-match-analysis';

/** Props of {@link AnalysisSection}. */
export interface AnalysisSectionProps {
  /**
   * The match whose analysis the section shows. The section sits under the run of the analysis of
   * the page (`AnalysisRun`), which the page keys by the match: moving from one match to another
   * mounts both again, without what they kept of the first one.
   */
  readonly matchId: MatchId;
}

/**
 * The analysis of one match.
 *
 * @returns The analysis, or the sentence of an analysis that cannot be made, or nothing for a match
 *   that waits for its analysis or has nothing to analyse in.
 */
export function AnalysisSection({ matchId }: AnalysisSectionProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const analysis = useMatchAnalysis(matchId);
  const read = analysis.data;
  // The last analysis read is kept by the run of the page, which outlives this section: the section
  // is unmounted while another tab is open.
  const { analysedReady, lastAnalysis } = useAnalysisRun();
  // What the section shows: what was read, except a `pending` read once the run of this opening has
  // answered with the analysis. Its habits are still incomplete then (an earlier match could not be
  // analysed, or one was archived since), which only the next opening analyses again: the section
  // shows the last analysis read instead of an analysis to wait for that would never come, since this
  // opening does not start the analysis again. The run says nothing above the tabs then.
  const view =
    read?.kind === 'pending' && analysedReady && lastAnalysis !== null ? lastAnalysis : read;

  // The page asks for the community data (`useMatchTabsReady`): behind its loading gate, or once the
  // run above the tabs has analysed a match that was not analysed yet. The section only watches.
  const communityFetching = useCommunityFetching(matchId);

  if (view === undefined) {
    // While the analysis is read (from the local database, so in a blink) nothing is shown. A failed
    // refresh keeps the view already shown: the error only replaces an empty section.
    return analysis.isError ? <StatusLine kind="error" error={analysis.error} /> : null;
  }
  switch (view.kind) {
    case 'not_analysed':
      return null;
    case 'pending':
      // The run above the tabs says that the analysis is under way, or that it failed.
      return null;
    case 'failed':
      return <p className="text-sm text-fg-muted">{t('analysis.failed')}</p>;
    case 'ready':
      return (
        <section aria-labelledby={titleId}>
          {/* The title sits between the title of the page and the titles of the families, so that
              the headings go down one level at a time. It is for assistive technologies: the
              layouts show nothing above the summary, and the phase table has its own caption. */}
          <h2 id={titleId} className="sr-only">
            {t('analysis.title')}
          </h2>
          <div className="space-y-6">
            {/* The two lines of the summary in one panel, set apart from the blocks under it; a rule
                separates the purchases line when there is one. */}
            <Panel
              as="div"
              padding="normal"
              className="divide-y divide-border [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0"
            >
              <InsightSummary
                strengths={view.analysis.strengths}
                weaknesses={view.analysis.weaknesses}
              />
              <PurchaseHighlights matchId={matchId} />
            </Panel>
            <SupportBlock
              block={view.analysis.support}
              communityLoading={
                view.analysis.support.community.kind === 'missing' && communityFetching
              }
            />
            <PhaseTable phases={view.analysis.phases} />
            <MetricFamilies
              families={view.analysis.families}
              community={view.analysis.community}
              // A download under way makes the missing comparisons "loading", when the data was
              // never downloaded: a cohort that is known to be too small is not coming. A refresh
              // that failed is no longer fetching: the line says there is no comparison for now.
              communityLoading={view.analysis.community.kind === 'missing' && communityFetching}
            />
          </div>
        </section>
      );
  }
}
