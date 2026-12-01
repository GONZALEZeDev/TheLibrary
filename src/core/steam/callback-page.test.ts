/**
 * Tests of the page the browser shows once Steam has sent the player back to the app.
 *
 * @packageDocumentation
 */
import { describe, expect, it } from 'vitest';
import { buildCallbackPage } from './callback-page';

/** Two stand-ins for the fonts: data URLs of WOFF2 files, as the page requires. */
const FONTS = {
  title: 'data:font/woff2;base64,VElUTEU=',
  text: 'data:font/woff2;base64,VEVYVA==',
};

/** The page built with the stand-in fonts. */
const PAGE = buildCallbackPage(FONTS);

describe('buildCallbackPage', () => {
  it('is a self-contained UTF-8 page that clears the address bar', () => {
    // The plugin inserts its script right after `<head>`: the tag must be there, exactly.
    expect(PAGE).toContain('<head>');
    expect(PAGE).toContain('<meta charset="utf-8">');
    expect(PAGE).toContain("<script>history.replaceState(null, '', '/callback');</script>");
    // No external resource, link or address: the fonts are the ones given, in the page itself.
    expect(PAGE).not.toContain('src=');
    expect(PAGE).not.toContain('href=');
    expect(PAGE).not.toContain('http');
    expect(PAGE).toContain(`url(${FONTS.title})`);
    expect(PAGE).toContain(`url(${FONTS.text})`);
  });

  it('is one line of markup, without any whitespace between the tags', () => {
    expect(PAGE).not.toContain('\n');
    expect(PAGE).not.toMatch(/>\s+</);
  });

  it('wears the look of the app: its background, its card, its fonts, its logo', () => {
    expect(PAGE).toContain('background:#0b1210');
    expect(PAGE).toContain('background:#111b17');
    expect(PAGE).toContain("font-family:'Alegreya SC'");
    expect(PAGE).toContain("font-family:'Alegreya Sans'");
    expect(PAGE).toContain('<svg viewBox="0 0 1024 1024" aria-hidden="true">');
    // Centred on the page, and the text in the middle of the card.
    expect(PAGE).toContain('align-items:center;justify-content:center');
    expect(PAGE).toContain('text-align:center');
  });

  it('tells the player in English and in French to go back to the app', () => {
    expect(PAGE).toContain('<h1>Back from Steam</h1>');
    expect(PAGE).toContain('<p>You can close this tab and go back to TheLibrary.</p>');
    expect(PAGE).toContain('<div lang="fr"><h2>De retour de Steam</h2>');
    expect(PAGE).toContain('<p>Tu peux fermer cet onglet et revenir à TheLibrary.</p>');
  });

  it('refuses a font that is not carried in the page', () => {
    expect(() =>
      buildCallbackPage({ ...FONTS, text: 'https://fonts.example/alegreya.woff2' }),
    ).toThrow('data: URLs of WOFF2 files');
    expect(() => buildCallbackPage({ ...FONTS, title: 'data:font/ttf;base64,AAAA' })).toThrow();
  });
});
