/**
 * Tests of the objectives history card, rendered on its own with a replay built by hand: complete
 * from the start, greyed until the objective falls, seeking on a click, and the empty sentence.
 *
 * @packageDocumentation
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayViewObjective } from '../../../../services/match-replay-view';
import { createI18n } from '../../../i18n/i18n';
import { ObjectivesHistory } from './ObjectivesHistory';
import type { ReplayData } from './replay-model';

afterEach(cleanup);

/** An objective of the replay. */
function objective(overrides: Partial<ReplayViewObjective>): ReplayViewObjective {
  return {
    side: 'enemy',
    team: 'archmother',
    identity: { kind: 'walker', lane: 1, index: null },
    position: null,
    destroyedAtS: null,
    ...overrides,
  };
}

/** A replay of 100 seconds with the given objectives. */
function testView(objectives: readonly ReplayViewObjective[]): ReplayData {
  return {
    kind: 'replay',
    durationS: 100,
    trackedTeam: 'hidden_king',
    coverage: 'all',
    map: null,
    players: [],
    objectives,
    midBossKills: [],
    midBossReturnsS: [],
  };
}

/** The test objectives: a walker (30 s), a shrine (60 s) and a guardian that never falls. */
const OBJECTIVES = [
  objective({ destroyedAtS: 60, identity: { kind: 'shrine', lane: null, index: 1 } }),
  objective({ destroyedAtS: 30 }),
  objective({
    side: 'ally',
    team: 'hidden_king',
    identity: { kind: 'guardian', lane: 3, index: null },
  }),
];

/** Render the card, in English unless a language is given. */
async function renderHistory(
  view: ReplayData,
  timeS: number,
  onSeek: (timeS: number) => void = vi.fn(),
  language: 'en' | 'fr' = 'en',
): Promise<void> {
  const i18n = await createI18n(language);
  render(
    <I18nextProvider i18n={i18n}>
      <ObjectivesHistory view={view} timeS={timeS} onSeek={onSeek} />
    </I18nextProvider>,
  );
}

describe('ObjectivesHistory', () => {
  it('the history is complete from the start and greys what has not fallen yet', async () => {
    await renderHistory(testView(OBJECTIVES), 40);

    // Only destroyed objectives, oldest first: the standing guardian is not listed.
    const lines = screen.getAllByRole('button');
    expect(lines).toHaveLength(2);
    expect(lines[0]?.textContent).toBe('0:30YellowWalkerArchmother');
    expect(lines[1]?.textContent).toBe('1:00ShrineArchmothernot fallen yet');
    // The walker has fallen by 40 s; the shrine has not, so it is greyed (but still clickable).
    expect(lines[0]?.getAttribute('data-pending')).toBeNull();
    expect(lines[1]?.getAttribute('data-pending')).toBe('true');
    expect(lines[1]?.hasAttribute('aria-disabled')).toBe(false);
    // The owner team is in its colour, and the walker names the colour of its lane in that colour.
    expect(screen.getAllByText('Archmother')[0]?.className).toContain('text-team-archmother');
    expect(screen.getByText('Yellow').className).toContain('text-lane-1');
    // The shrine has no lane: its colour column stays, empty, so the names line up.
    const shrineColour = lines[1]?.querySelector<HTMLElement>('span.w-12');
    expect(shrineColour?.textContent).toBe('');
    expect(shrineColour?.className).not.toContain('text-lane-');
  });

  it('writes the colour of each lane in the language of the app, in that colour', async () => {
    const view = testView([
      ...OBJECTIVES,
      objective({
        destroyedAtS: 20,
        team: 'hidden_king',
        identity: { kind: 'walker', lane: 4, index: null },
      }),
      objective({
        destroyedAtS: 25,
        team: 'archmother',
        identity: { kind: 'guardian', lane: 3, index: null },
      }),
    ]);
    await renderHistory(view, 40, vi.fn(), 'fr');

    // The colour of each lane is a token of the theme (`--color-lane-<id>`), named by its class.
    expect(screen.getByText('Vert').className).toContain('text-lane-4');
    expect(screen.getByText('Bleu').className).toContain('text-lane-3');
    expect(screen.getByText('Jaune').className).toContain('text-lane-1');
  });

  it('a match without destroyed objective shows the empty sentence', async () => {
    await renderHistory(testView(OBJECTIVES.filter((entry) => entry.destroyedAtS === null)), 40);

    expect(screen.getByText('No objective has been destroyed in this match.')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('clicking a history line seeks to its time', async () => {
    const onSeek = vi.fn();
    await renderHistory(testView(OBJECTIVES), 0, onSeek);

    const [, shrine] = screen.getAllByRole('button');
    if (shrine === undefined) throw new Error('no history line');
    fireEvent.click(shrine);

    expect(onSeek).toHaveBeenCalledExactlyOnceWith(60);
  });
});
