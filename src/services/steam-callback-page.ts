/**
 * The page the loopback listener of the Steam sign-in answers with, with the fonts of the app.
 *
 * The page carries its fonts in `data:` URLs, about 75 KB together (see `buildCallbackPage`), so
 * that it loads nothing from anywhere. They are imported when a sign-in first needs the page, not
 * when the app starts: the bundler puts them in a chunk of their own, which a player who never links
 * an account never loads. The page is built once per launch and kept.
 *
 * @packageDocumentation
 */
import { buildCallbackPage } from '../core/steam/callback-page';

/** The page of this launch, once asked for; `null` again if building it failed. */
let page: Promise<string> | null = null;

/**
 * The page the loopback listener answers with.
 *
 * @returns The page, built at the first call and kept for the next ones.
 * @throws Whatever the import of a font rejects with (its chunk could not be loaded); the next call
 *   tries again.
 */
export function loadCallbackPage(): Promise<string> {
  page ??= Promise.all([
    import('@fontsource/alegreya-sc/files/alegreya-sc-latin-800-normal.woff2?inline'),
    import('@fontsource/alegreya-sans/files/alegreya-sans-latin-500-normal.woff2?inline'),
  ]).then(
    ([title, text]) => buildCallbackPage({ title: title.default, text: text.default }),
    (error: unknown) => {
      page = null;
      throw error;
    },
  );
  return page;
}
