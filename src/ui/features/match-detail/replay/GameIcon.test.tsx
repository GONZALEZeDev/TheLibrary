/**
 * Tests of the game icon: the picture of the asset bucket while it loads, and the drawn shape that
 * takes its place when it fails, in the same box so that nothing around it moves.
 *
 * @packageDocumentation
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GAME_ICONS } from '../../../../core/match-map/game-icons';
import { GameIcon } from './GameIcon';

afterEach(cleanup);

/**
 * The picture inside the mask of a tinted icon.
 *
 * @param icon - The tinted icon.
 * @returns Its `<image>` element.
 */
function maskedPicture(icon: Element): Element {
  return icon.querySelector('mask image') ?? expect.unreachable('No masked picture');
}

describe('GameIcon', () => {
  it('shows the picture of the icon, named by its label, in a box of the given size', () => {
    render(<GameIcon icon="walker" label="Walker" size={20} fallback="square" />);

    const img = screen.getByRole('img', { name: 'Walker' });
    expect(img.tagName).toBe('IMG');
    expect(img.getAttribute('src')).toBe(GAME_ICONS.walker);
    expect(img.getAttribute('width')).toBe('20');
    expect(img.getAttribute('height')).toBe('20');
  });

  it('enlarges the drawing of the Mid Boss inside an unchanged box, and not another icon', () => {
    const { rerender } = render(
      <GameIcon icon="mid_boss" label="Icon" size={16} fallback="circle" />,
    );
    const boss = screen.getByRole('img', { name: 'Icon' });
    expect(boss.style.transform).toBe('scale(1.7)');
    expect(boss.getAttribute('width')).toBe('16');

    rerender(<GameIcon icon="walker" label="Icon" size={16} fallback="circle" />);
    expect(screen.getByRole('img', { name: 'Icon' }).style.transform).toBe('');
  });

  it('enlarges the masked picture of a tinted Mid Boss around its centre, and not another icon', () => {
    const { rerender } = render(
      <GameIcon icon="mid_boss" label="Icon" size={16} fallback="circle" tint="neutral" />,
    );
    const boss = screen.getByRole('img', { name: 'Icon' });
    expect(boss.getAttribute('width')).toBe('16');
    // 24 × 1.7 = 40.8, centred in the 24-unit box.
    expect(Number(maskedPicture(boss).getAttribute('width'))).toBeCloseTo(40.8);
    expect(Number(maskedPicture(boss).getAttribute('x'))).toBeCloseTo(-8.4);

    rerender(<GameIcon icon="walker" label="Icon" size={16} fallback="circle" tint="neutral" />);
    const walker = screen.getByRole('img', { name: 'Icon' });
    expect(maskedPicture(walker).getAttribute('width')).toBe('24');
    expect(maskedPicture(walker).getAttribute('x')).toBe('0');
  });

  it.each(['circle', 'diamond', 'square'] as const)(
    'falls back to the drawn %s when the image fails, in the same box',
    (fallback) => {
      render(<GameIcon icon="guardian" label="Guardian" size={20} fallback={fallback} />);

      fireEvent.error(screen.getByRole('img', { name: 'Guardian' }));

      const drawn = screen.getByRole('img', { name: 'Guardian' });
      expect(drawn.tagName.toLowerCase()).toBe('svg');
      expect(drawn.getAttribute('width')).toBe('20');
      expect(drawn.getAttribute('height')).toBe('20');
      // The shape is filled with the text colour, so the parent tints it.
      expect(drawn.querySelector('[fill="currentColor"]')).not.toBeNull();
    },
  );

  it('tries the new picture again when the icon changes', () => {
    const { rerender } = render(
      <GameIcon icon="guardian" label="Icon" size={16} fallback="circle" />,
    );
    fireEvent.error(screen.getByRole('img', { name: 'Icon' }));
    expect(screen.getByRole('img', { name: 'Icon' }).tagName.toLowerCase()).toBe('svg');

    rerender(<GameIcon icon="walker" label="Icon" size={16} fallback="circle" />);

    expect(screen.getByRole('img', { name: 'Icon' }).tagName).toBe('IMG');
  });

  it('hides a decorative icon from readers, picture and fallback alike', () => {
    render(<GameIcon icon="guardian" label="Guardian" size={20} fallback="circle" decorative />);
    expect(screen.queryByRole('img')).toBeNull();

    fireEvent.error(document.querySelector('img') ?? expect.unreachable('No picture'));

    expect(screen.queryByRole('img')).toBeNull();
    expect(document.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  describe('tinted', () => {
    it('masks a square of the team colour with the picture, in an SVG of the box size', () => {
      render(
        <GameIcon icon="death" label="Death" size={14} fallback="circle" tint="hidden_king" />,
      );

      const icon = screen.getByRole('img', { name: 'Death' });
      expect(icon.tagName.toLowerCase()).toBe('svg');
      expect(icon.getAttribute('class')).toContain('text-team-hidden-king');
      expect(icon.getAttribute('width')).toBe('14');
      expect(icon.getAttribute('height')).toBe('14');
      // Drawn like the markers of the map: an SVG <image> in a <mask>, never a CSS mask, which
      // would fetch the picture in CORS mode.
      const mask = icon.querySelector('mask') ?? expect.unreachable('No mask');
      expect(maskedPicture(icon).getAttribute('href')).toBe(GAME_ICONS.death);
      const square = icon.querySelector('rect') ?? expect.unreachable('No square');
      expect(square.getAttribute('fill')).toBe('currentColor');
      expect(square.getAttribute('mask')).toBe(`url(#${mask.id})`);
    });

    it('gives each icon its own mask', () => {
      render(
        <>
          <GameIcon icon="guardian" label="A" size={14} fallback="circle" tint="neutral" />
          <GameIcon icon="walker" label="B" size={14} fallback="circle" tint="neutral" />
        </>,
      );

      const ids = [...document.querySelectorAll('mask')].map((mask) => mask.id);
      expect(new Set(ids).size).toBe(2);
    });

    it('uses the muted foreground for a neutral tint', () => {
      render(<GameIcon icon="death" label="Death" size={14} fallback="circle" tint="neutral" />);

      expect(screen.getByRole('img', { name: 'Death' }).getAttribute('class')).toContain(
        'text-fg-muted',
      );
    });

    it('hides a decorative tinted icon from readers', () => {
      render(
        <GameIcon
          icon="death"
          label="Death"
          size={14}
          fallback="circle"
          tint="archmother"
          decorative
        />,
      );

      expect(screen.queryByRole('img')).toBeNull();
      expect(document.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    });

    it('falls back to the drawn shape, tinted by the team text colour, when the load fails', () => {
      render(
        <GameIcon
          icon="guardian"
          label="Guardian"
          size={14}
          fallback="diamond"
          tint="archmother"
        />,
      );

      fireEvent.error(maskedPicture(screen.getByRole('img', { name: 'Guardian' })));

      const drawn = screen.getByRole('img', { name: 'Guardian' });
      expect(drawn.querySelector('mask')).toBeNull();
      expect(drawn.getAttribute('class')).toContain('text-team-archmother');
      expect(drawn.getAttribute('width')).toBe('14');
      expect(drawn.querySelector('[fill="currentColor"]')).not.toBeNull();
    });

    it('gives the new picture a fresh try when the icon changes', () => {
      const { rerender } = render(
        <GameIcon icon="guardian" label="Icon" size={14} fallback="circle" tint="neutral" />,
      );
      fireEvent.error(maskedPicture(screen.getByRole('img', { name: 'Icon' })));
      expect(screen.getByRole('img', { name: 'Icon' }).querySelector('mask')).toBeNull();

      rerender(<GameIcon icon="walker" label="Icon" size={14} fallback="circle" tint="neutral" />);

      expect(maskedPicture(screen.getByRole('img', { name: 'Icon' })).getAttribute('href')).toBe(
        GAME_ICONS.walker,
      );
    });
  });
});
