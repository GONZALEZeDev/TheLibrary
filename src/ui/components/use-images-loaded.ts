/**
 * Whether the pictures a page is about to show are loaded, so that the page appears whole and not
 * with empty squares that fill one after the other.
 *
 * The pictures are asked for ahead of the page, which then finds them in the browser's cache. A
 * picture that fails counts as loaded (the page has its own stand-in for it), and the wait never
 * lasts longer than {@link IMAGES_WAIT_MS}: a slow picture must not keep the text from the player.
 *
 * @packageDocumentation
 */
import { useEffect, useState } from 'react';

/** The longest a page waits for its pictures, in milliseconds. */
export const IMAGES_WAIT_MS = 6_000;

/**
 * Load one picture ahead.
 *
 * @param url - The picture.
 * @returns A promise settled when the picture is ready to draw or has failed; it never rejects.
 */
async function preload(url: string): Promise<void> {
  const image = new Image();
  image.src = url;
  // An environment that draws nothing (the tests) has no `decode`: there is nothing to wait for.
  if (typeof (image as Partial<HTMLImageElement>).decode !== 'function') {
    return;
  }
  try {
    await image.decode();
  } catch {
    // A missing picture has a stand-in on the page.
  }
}

/**
 * Load the pictures of a page ahead of it.
 *
 * @param urls - The pictures, or `null` while the page does not know them yet. The list is compared
 *   by its content, so it may be a new array at each render.
 * @returns `true` once they are all loaded or failed, or once the wait has lasted long enough;
 *   `false` while `urls` is `null`.
 */
export function useImagesLoaded(urls: readonly string[] | null): boolean {
  const key = urls === null ? null : [...new Set(urls)].toSorted().join('\n');
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  useEffect(() => {
    if (key === null) {
      return;
    }
    let current = true;
    const done = () => {
      if (current) {
        setLoadedKey(key);
      }
    };
    const timer = setTimeout(done, IMAGES_WAIT_MS);
    void Promise.all(key === '' ? [] : key.split('\n').map(preload)).then(done);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key]);
  return key !== null && loadedKey === key;
}
