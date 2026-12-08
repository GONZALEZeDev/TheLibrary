/**
 * The panel of evidence of the match page: a row or a cell with the lines of text it is built from
 * behind it.
 *
 * The page shows a gauge, a bar and a gap; the panel gives the figures they come from. It does not
 * know what it is about: whoever uses it (the metrics of the analysis through `Evidence`, the damage
 * sources of the damage tab) gives the name of what it describes and the lines to say. The panel opens
 * when the pointer is over the wrapper and when the keyboard focus is on it, so that it is not for the
 * mouse alone. The Escape key closes it until the pointer and the focus have both left.
 *
 * Showing and hiding is left to the style sheet (the `group-hover` and `group-focus-visible`
 * variants): the panel is always in the page, so that it is the description of the wrapper for
 * assistive technologies whether it is on screen or not. The wrapper is named after what it describes.
 * The wrapper itself takes the focus, so `focus-visible` is what a keyboard gives it and a click does
 * not: a click on a row no longer pins its panel over the rows below. A row may hold a link (the
 * summary of the review links each point to its tab); the link is reached after the wrapper, and
 * focusing it neither opens nor pins the panel, which follows the wrapper's own `focus-visible`.
 *
 * Where the panel stands is worked out on screen ({@link placePanel}), not in the page: the panel is
 * fixed to the window, under the wrapper, or above it when the window has no room under it, and
 * always inside the window. Placed in the page, it was cut by what holds the rows: the families of
 * the match page flow in two columns, and the end of the panel of a row at the bottom of the first
 * column was sent to the top of the second. It stays a child of the wrapper all the same, so that
 * the pointer over the panel is still over the wrapper and the style sheet keeps it open.
 *
 * @packageDocumentation
 */
import { useId, type ReactNode } from 'react';
import { useHoverPanel, type PanelPlacement } from '../../components/hover-panel';

/** Re-exported for the callers that name the placement of their panel. */
export type { PanelPlacement };

/** Props of {@link EvidencePanel}. */
export interface EvidencePanelProps {
  /** The name of what the panel is about, which names the wrapper for assistive technologies. */
  readonly label: string;
  /**
   * What the panel says, one line each, in reading order. A line is also the key of its paragraph, so
   * two lines of one panel are never the same text.
   */
  readonly lines: readonly string[];
  /** What the panel is about: the row or the cell that shows the figures. */
  readonly children: ReactNode;
  /**
   * Which edge of the wrapper the panel is anchored to: `start` (the default) lines it up with the
   * left edge of the wrapper, `end` with its right edge. A row of a list uses `end`, so that the
   * panel, which hangs over the rows below, leaves their names free: a pointer going down the names
   * then reaches the next row instead of staying on the panel of the one above.
   */
  readonly placement?: PanelPlacement;
}

/**
 * A row or a cell of the match page, with the panel of the evidence behind it.
 *
 * @returns A wrapper that takes the keyboard focus, named after what it describes, holding what it is
 *   given and the panel, which describes the wrapper.
 */
export function EvidencePanel({ label, lines, children, placement = 'start' }: EvidencePanelProps) {
  const panelId = useId();
  // The text of the panel, one value for its lines: the lines are a new array on each render of the
  // row, and the panel is placed again only when what it says changes.
  const text = lines.join('\n');
  const { wrapperRef, panelRef, dismissed, handlers } = useHoverPanel(placement, text);

  return (
    // A row of figures is no control, but the keyboard has to reach it for the panel to open without
    // a pointer, and Escape has to close the panel from there. The rule disabled below is for the
    // cases where focus means "something to press", which this is not.
    <div
      ref={wrapperRef}
      role="group"
      aria-label={label}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      aria-describedby={panelId}
      {...handlers}
      className="group relative rounded-lg"
    >
      {children}
      <div
        ref={panelRef}
        id={panelId}
        role="tooltip"
        // Which edge the panel lines up with, written on it so that the page says how it is placed.
        data-placement={placement}
        className={`invisible fixed top-0 left-0 z-50 w-max data-placed:visible max-w-72 space-y-1 rounded-lg border border-border bg-surface-raised p-3 text-xs leading-normal shadow-lg ${
          dismissed ? 'hidden' : 'hidden group-focus-visible:block group-hover:block'
        }`}
      >
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </div>
  );
}
