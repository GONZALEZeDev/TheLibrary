/**
 * What every panel that opens over a wrapper on hover and on keyboard focus shares: where it stands
 * on screen ({@link placePanel}), what decides whether it is open ({@link nextPanelState}), and the
 * hook that ties both to a wrapper ({@link useHoverPanel}). The panel of evidence of the match page
 * and the item cards of the Builds tab are built on it.
 *
 * The panel is fixed to the window, under its wrapper or above it when the window has no room under
 * it, and always inside the window: placed in the page, it would be cut by what holds the wrapper
 * (columns, tables, scrolling boxes). It stays a child of the wrapper all the same, so that the
 * pointer over the panel is still over the wrapper and the style sheet keeps it open.
 *
 * @packageDocumentation
 */
import { useLayoutEffect, useReducer, useRef, type KeyboardEvent, type RefObject } from 'react';

/** Which edge of the wrapper the panel is anchored to. */
export type PanelPlacement = 'start' | 'end';

/** The room, in pixels, the panel keeps from the edges of the window. */
const WINDOW_MARGIN = 8;

/** A box on screen, in pixels from the top left corner of the window. */
export interface ScreenBox {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

/** A size on screen, in pixels. */
export interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Keep a position inside a range, the start winning when the range is too small.
 *
 * @param value - The position wanted.
 * @param min - The lowest position allowed.
 * @param max - The highest position allowed.
 * @returns The position, moved into the range.
 */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

/**
 * Work out where the panel stands on screen.
 *
 * @param anchor - The box of the wrapper.
 * @param panel - The size of the panel.
 * @param viewport - The size of the window.
 * @param placement - Which edge of the wrapper the panel lines up with.
 * @returns The top left corner of the panel. It is under the wrapper when it fits there, above it
 *   when it fits there instead, and otherwise on the side with the more room. It lines up with the
 *   left edge of the wrapper (`start`) or its right edge (`end`). Either way it is then moved, as
 *   little as needed, to stay {@link WINDOW_MARGIN} pixels inside the window; a panel larger than
 *   the window keeps its top left corner inside.
 */
export function placePanel(
  anchor: ScreenBox,
  panel: ScreenSize,
  viewport: ScreenSize,
  placement: PanelPlacement,
): { readonly top: number; readonly left: number } {
  const below = anchor.top + anchor.height;
  const above = anchor.top - panel.height;
  const fitsBelow = below + panel.height <= viewport.height - WINDOW_MARGIN;
  const fitsAbove = above >= WINDOW_MARGIN;
  const roomBelow = viewport.height - below;
  const wantedTop = fitsBelow || (!fitsAbove && roomBelow >= anchor.top) ? below : above;
  const wantedLeft = placement === 'start' ? anchor.left : anchor.left + anchor.width - panel.width;
  return {
    top: clamp(wantedTop, WINDOW_MARGIN, viewport.height - WINDOW_MARGIN - panel.height),
    left: clamp(wantedLeft, WINDOW_MARGIN, viewport.width - WINDOW_MARGIN - panel.width),
  };
}

/**
 * What decides whether the panel is on screen: where the pointer and the focus are, and whether the
 * Escape key closed the panel since either came.
 */
export interface PanelState {
  /** Whether the pointer is over the wrapper (or its panel). */
  readonly hovered: boolean;
  /** Whether the focus is on the wrapper. */
  readonly focused: boolean;
  /** Whether Escape closed the panel, which stays closed until neither the pointer nor the focus is there. */
  readonly dismissed: boolean;
}

/** What happens to the panel: the pointer and the focus coming and leaving, and the Escape key. */
export type PanelEvent = 'pointer_enter' | 'pointer_leave' | 'focus' | 'blur' | 'escape';

/** The state of a panel nobody has reached. */
export const PANEL_CLOSED: PanelState = { hovered: false, focused: false, dismissed: false };

/**
 * Work out the state of the panel after something happened to it.
 *
 * The state is one value changed by a reducer, and not three flags, because the pointer and the
 * focus can leave one just after the other: each change must be read against the latest state, not
 * against the one a handler saw when it was made.
 *
 * @param state - The state before.
 * @param event - What happened.
 * @returns The state after. An Escape that closed the panel holds while the pointer or the focus is
 *   still there, and is forgotten when both have left, so that the panel opens again when either
 *   comes back.
 */
export function nextPanelState(state: PanelState, event: PanelEvent): PanelState {
  switch (event) {
    case 'pointer_enter':
      return { ...state, hovered: true };
    case 'pointer_leave':
      return { ...state, hovered: false, dismissed: state.dismissed && state.focused };
    case 'focus':
      return { ...state, focused: true };
    case 'blur':
      return { ...state, focused: false, dismissed: state.dismissed && state.hovered };
    case 'escape':
      return { ...state, dismissed: true };
  }
}

/** What {@link useHoverPanel} gives the component that draws the wrapper and its panel. */
export interface HoverPanel {
  /** To put on the wrapper: the panel is placed against it. */
  readonly wrapperRef: RefObject<HTMLDivElement | null>;
  /** To put on the panel: it is measured and placed on screen. */
  readonly panelRef: RefObject<HTMLDivElement | null>;
  /**
   * Whether the panel is open: the pointer or the focus is on the wrapper, and Escape did not close
   * it. A panel heavy to draw can render its content only then.
   */
  readonly open: boolean;
  /** Whether Escape closed the panel: the style sheet then hides it. */
  readonly dismissed: boolean;
  /** The handlers of the wrapper: the pointer, the focus and the Escape key. */
  readonly handlers: {
    readonly onMouseEnter: () => void;
    readonly onMouseLeave: () => void;
    readonly onFocus: () => void;
    readonly onBlur: () => void;
    readonly onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  };
}

/**
 * The behaviour of a panel that opens over a wrapper on hover and on keyboard focus: its state, its
 * place on screen and the handlers of the wrapper. Showing and hiding stay with the style sheet of
 * the caller (`group-hover`, `group-focus-visible`), which also hides the panel when `dismissed`.
 *
 * @param placement - Which edge of the wrapper the panel lines up with.
 * @param contentKey - A value that changes when what the panel says changes: it is placed again.
 * @returns The refs, the state and the handlers.
 */
export function useHoverPanel(placement: PanelPlacement, contentKey: unknown): HoverPanel {
  const [panel, send] = useReducer(nextPanelState, PANEL_CLOSED);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { hovered, focused, dismissed } = panel;

  // While the pointer or the focus is on the wrapper, the panel is placed before the page is drawn,
  // then again whenever the page scrolls (any scrolling element, hence the capture) or the window
  // changes size, so that it follows its wrapper. The effect runs again on each coming and leaving
  // of the pointer and of the focus, so that the panel is measured as the style sheet shows it then.
  // The position is written on the element itself: it changes nothing React renders.
  //
  // The panel stays invisible until it is placed (`data-placed`): a row that comes under a pointer
  // that does not move is hovered for the style sheet before any event says so, and its panel would
  // otherwise show in the corner of the window. It is not placed while the style sheet hides it (a
  // focus given by a click is not a keyboard focus), since a hidden panel has no size to place by,
  // nor while its wrapper is out of the window, where it would float over other rows.
  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const element = panelRef.current;
    if (!(hovered || focused) || dismissed || wrapper === null || element === null) {
      return undefined;
    }
    const place = () => {
      const { clientWidth, clientHeight } = document.documentElement;
      const anchor = wrapper.getBoundingClientRect();
      const outOfWindow = anchor.top + anchor.height < 0 || anchor.top > clientHeight;
      if (element.getClientRects().length === 0 || outOfWindow) {
        delete element.dataset.placed;
        return;
      }
      const { top, left } = placePanel(
        anchor,
        element.getBoundingClientRect(),
        { width: clientWidth, height: clientHeight },
        placement,
      );
      element.style.top = `${String(top)}px`;
      element.style.left = `${String(left)}px`;
      element.dataset.placed = '';
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      delete element.dataset.placed;
    };
  }, [hovered, focused, dismissed, placement, contentKey]);

  return {
    wrapperRef,
    panelRef,
    open: (hovered || focused) && !dismissed,
    dismissed,
    handlers: {
      onMouseEnter: () => {
        send('pointer_enter');
      },
      onMouseLeave: () => {
        send('pointer_leave');
      },
      onFocus: () => {
        send('focus');
      },
      onBlur: () => {
        send('blur');
      },
      onKeyDown: (event) => {
        if (event.key === 'Escape') {
          send('escape');
        }
      },
    },
  };
}
