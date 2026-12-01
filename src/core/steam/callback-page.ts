/**
 * The page the system browser shows once Steam has sent the player back to the app.
 *
 * @packageDocumentation
 */

/**
 * The two fonts of the page, as `data:` URLs of WOFF2 files: the fonts of the app (Alegreya SC for
 * the titles, Alegreya Sans for the text), carried by the page itself.
 */
export interface CallbackPageFonts {
  /** Alegreya SC, weight 800, Latin subset. */
  readonly title: string;
  /** Alegreya Sans, weight 500, Latin subset. */
  readonly text: string;
}

/** The only kind of font URL the page accepts: a WOFF2 file carried in the URL itself. */
const FONT_DATA_URL_PREFIX = 'data:font/woff2;base64,';

/** The colours of the app (`src/ui/theme/theme.css`): backgrounds, border, text and accent. */
const COLOURS = {
  bg: '#0b1210',
  surface: '#111b17',
  border: '#23332c',
  fg: '#e4ede8',
  fgMuted: '#93a79c',
  accent: '#258f63',
  accentBright: '#3fbf86',
} as const;

/** The book of the app icon (`assets/app-icon.svg`), on its dark rounded square. */
const LOGO_SVG = [
  '<svg viewBox="0 0 1024 1024" aria-hidden="true">',
  `<rect width="1024" height="1024" rx="224" fill="${COLOURS.bg}"/>`,
  `<path d="M176 300V752C304 740 424 758 512 810C600 758 720 740 848 752V300" fill="none" stroke="${COLOURS.accent}" stroke-width="32" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>`,
  `<path d="M494 330C420 280 318 262 216 272V714C318 704 420 722 494 772Z" fill="${COLOURS.accent}"/>`,
  `<path d="M530 330C604 280 706 262 808 272V714C706 704 604 722 530 772Z" fill="${COLOURS.accent}"/>`,
  '</svg>',
].join('');

/**
 * The style sheet of the page: the dark background of the app, and a card centred on the page
 * that holds the logo, the name of the app and the two messages, with the text centred too.
 *
 * @param fonts - The two fonts, as `data:` URLs.
 * @returns The CSS.
 */
function styleSheet(fonts: CallbackPageFonts): string {
  const titleFont = `800 1em/1.25 'Alegreya SC',ui-serif,serif`;
  return [
    `@font-face{font-family:'Alegreya SC';font-weight:800;src:url(${fonts.title}) format('woff2')}`,
    `@font-face{font-family:'Alegreya Sans';font-weight:500;src:url(${fonts.text}) format('woff2')}`,
    'html,body{height:100%;margin:0}',
    `body{box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:24px;background:${COLOURS.bg};color:${COLOURS.fg};font:500 17px/1.55 'Alegreya Sans',ui-sans-serif,system-ui,sans-serif;text-align:center}`,
    `main{box-sizing:border-box;width:100%;max-width:480px;padding:40px 32px;background:${COLOURS.surface};border:1px solid ${COLOURS.border};border-radius:16px}`,
    'svg{display:block;width:72px;height:72px;margin:0 auto}',
    `.name{margin:16px 0 28px;font:${titleFont};font-size:28px;color:${COLOURS.fg}}`,
    `h1,h2{margin:0 0 8px;font:${titleFont};font-size:21px;color:${COLOURS.accentBright}}`,
    `p{margin:0;color:${COLOURS.fgMuted}}`,
    `hr{margin:24px auto;width:48px;border:0;border-top:1px solid ${COLOURS.border}}`,
  ].join('');
}

/**
 * The HTML the loopback listener answers with: the look of the app (its background, card, logo,
 * fonts and colours), the text centred on the page, in English then in French, since the page
 * cannot know the language of the app. It does not say the account is linked: the app still checks
 * Steam's answer when the page shows, so it says that the link is being finished.
 *
 * Three facts about the listener (the `tauri-plugin-oauth` plugin) shape this page:
 *
 * - The plugin inserts its own script right after `<head>`. That script reads the full URL of the
 *   page, query included, and hands it to the app, so it runs before the script of the body. The
 *   body's script then replaces the address with `/callback` (`history.replaceState`): the URL
 *   carries the nonce and the player's Steam assertion, and should not stay in the address bar or
 *   in the tab's history entry. The browser's global history may still hold the original URL; what
 *   it holds is an assertion Steam has already consumed, which `check_authentication` accepts only
 *   once, so it cannot be replayed.
 * - The plugin sends no `Content-Type` header, so the browser cannot learn the encoding from the
 *   response. The `<meta charset>` is what makes the French accents display correctly.
 * - The page loads no external resource (no stylesheet, font, image or script file, and no link):
 *   its style is inline, its logo is drawn in the page, and its fonts are carried in `data:` URLs.
 *   Showing it sends nothing to any server and never waits on the network.
 *
 * @param fonts - The two fonts of the app, as `data:` URLs of WOFF2 files.
 * @returns The page, as one line of markup.
 * @throws Error when a font is not a `data:` URL of a WOFF2 file: the page would load it from
 *   elsewhere.
 */
export function buildCallbackPage(fonts: CallbackPageFonts): string {
  for (const url of [fonts.title, fonts.text]) {
    if (!url.startsWith(FONT_DATA_URL_PREFIX)) {
      throw new Error('The fonts of the callback page must be data: URLs of WOFF2 files');
    }
  }
  return [
    '<!doctype html><html lang="en">',
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>TheLibrary</title>',
    `<style>${styleSheet(fonts)}</style>`,
    '</head>',
    '<body><main>',
    LOGO_SVG,
    '<p class="name">TheLibrary</p>',
    '<h1>Back from Steam</h1>',
    '<p>TheLibrary is finishing the link of your account.</p>',
    '<p>You can close this tab and go back to TheLibrary.</p>',
    '<hr>',
    '<div lang="fr">',
    '<h2>De retour de Steam</h2>',
    '<p>TheLibrary termine la liaison de ton compte.</p>',
    '<p>Tu peux fermer cet onglet et revenir à TheLibrary.</p>',
    '</div>',
    '</main>',
    "<script>history.replaceState(null, '', '/callback');</script>",
    '</body></html>',
  ].join('');
}
