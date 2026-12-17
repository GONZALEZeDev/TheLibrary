/**
 * Tests of the arrow of a strength or a weakness: the game's zigzag arrow turned to point right,
 * rising or falling, in the colour of its side, and the triangle of the side when it fails.
 *
 * @packageDocumentation
 */
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GAME_ICONS } from '../../../core/match-map/game-icons';
import { InsightArrow } from './InsightArrow';

afterEach(cleanup);

/**
 * The arrow drawn in the test.
 *
 * @returns Its element.
 */
function theArrow(): Element {
  return document.querySelector('[data-insight-arrow]') ?? expect.unreachable('No arrow');
}

describe('InsightArrow', () => {
  it.each([
    // The file points up and to the left: mirrored left to right, its tip points up and right.
    ['strength', 'text-win', 'translate(24 0) scale(-1 1)'],
    // Half a turn: its tip points down and right.
    ['weakness', 'text-loss', 'translate(24 24) scale(-1 -1)'],
  ] as const)(
    'draws the %s as the zigzag of the game, turned, in its colour',
    (side, colour, turn) => {
      render(<InsightArrow side={side} />);

      const arrow = theArrow();
      expect(arrow.tagName.toLowerCase()).toBe('svg');
      expect(arrow).toHaveAttribute('data-insight-arrow', side);
      expect(arrow).toHaveAttribute('aria-hidden', 'true');
      expect(arrow.getAttribute('class')).toContain(colour);
      const picture = arrow.querySelector('mask image') ?? expect.unreachable('No picture');
      expect(picture).toHaveAttribute('href', GAME_ICONS.trend);
      expect(picture).toHaveAttribute('transform', turn);
      // The colour shows through the picture, as a stencil.
      const square = arrow.querySelector('rect') ?? expect.unreachable('No square');
      expect(square).toHaveAttribute('fill', 'currentColor');
      expect(square).toHaveAttribute('mask', `url(#${arrow.querySelector('mask')?.id ?? ''})`);
    },
  );

  it('keeps the layout classes it is given', () => {
    render(<InsightArrow side="strength" className="mr-1.5" />);

    expect(theArrow().getAttribute('class')).toContain('mr-1.5');
  });

  it.each([
    ['strength', '▲', 'text-win'],
    ['weakness', '▼', 'text-loss'],
  ] as const)('shows the triangle of the %s when the picture fails', (side, triangle, colour) => {
    render(<InsightArrow side={side} />);

    fireEvent.error(theArrow().querySelector('mask image') ?? expect.unreachable('No picture'));

    const fallback = theArrow();
    expect(fallback.tagName).toBe('SPAN');
    expect(fallback).toHaveTextContent(triangle);
    expect(fallback).toHaveClass(colour);
    expect(fallback).toHaveAttribute('aria-hidden', 'true');
  });
});
