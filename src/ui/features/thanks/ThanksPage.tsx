/**
 * The Thanks page: the players who helped the project with their advice, their ideas or a review of
 * the app, all in one panel, beside Paige's delighted portrait.
 *
 * It fills the whole page area, like the Paige page: the backdrop of her selection screen, a veil
 * that keeps the left side readable, the title, the text and the names on the left, and the portrait
 * standing on the bottom edge of the page on the right, so that the edge cuts her book as the picture
 * does.
 *
 * The two pictures come from the asset bucket of deadlock-api at their fixed addresses, like every
 * picture of the game. The page waits for them behind the loading gate so that it shows whole; one
 * that cannot be loaded is left out.
 *
 * @packageDocumentation
 */
import { Heart } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ASSET_IMAGE_ORIGIN } from '../../../core/deadlock-api/assets.schema';
import { LoadingGate, useMinimumLoading } from '../../components/LoadingGate';
import { PageHeader } from '../../components/PageHeader';
import { useImagesLoaded } from '../../components/use-images-loaded';
import { CONTRIBUTORS } from './contributors';

/** The folder of the hero pictures in the asset bucket. */
const HERO_IMAGES = `${ASSET_IMAGE_ORIGIN}assets-api-res/images/heroes`;

/** Paige's "gloat" hero card, on a transparent background (280 × 380 pixels). */
export const GLOAT_PORTRAIT_URL = `${HERO_IMAGES}/bookworm_card_gloat.webp`;

/** The backdrop of Paige's selection screen. */
const BACKDROP_URL = `${HERO_IMAGES}/backgrounds/patience_bg.webp`;

/** The pictures the page waits for. */
const PICTURES = [GLOAT_PORTRAIT_URL, BACKDROP_URL];

/** The veil over the backdrop: nearly opaque under the text, lighter behind the portrait. */
const VEIL_STYLE = {
  background:
    'linear-gradient(90deg, color-mix(in srgb, var(--color-bg) 94%, transparent) 0%, color-mix(in srgb, var(--color-bg) 88%, transparent) 50%, color-mix(in srgb, var(--color-bg) 45%, transparent) 100%)',
};

/** Props of {@link DecorativePicture}. */
interface DecorativePictureProps {
  /** The address of the picture. */
  readonly src: string;
  /** Its classes. */
  readonly className: string;
}

/**
 * A picture that says nothing the text does not.
 *
 * @returns The picture; or nothing when it cannot be loaded, rather than a broken image.
 */
function DecorativePicture({ src, className }: DecorativePictureProps) {
  const [failed, setFailed] = useState(false);
  return failed ? null : (
    <img
      src={src}
      alt=""
      onError={() => {
        setFailed(true);
      }}
      className={`pointer-events-none ${className}`}
    />
  );
}

/**
 * The panel of the names, closed by the thanks to everyone else. The names take two or three columns
 * and grow with the width of the panel (container queries), so that they fill it at any window size.
 *
 * @returns The panel.
 */
function NamesPanel() {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="@container rounded-2xl border border-accent-bright/30 bg-surface/80 shadow-lg"
    >
      <h2
        id={titleId}
        className="flex items-center gap-4 px-6 pt-5 font-title text-xl @md:px-8 @md:pt-7 @3xl:text-2xl font-extrabold text-accent-bright after:h-px after:flex-1 after:bg-accent-bright/30"
      >
        {t('thanks.list')}
      </h2>
      <ul
        aria-labelledby={titleId}
        className="grid grid-cols-2 gap-x-6 gap-y-3 px-6 py-5 text-lg font-bold @md:gap-y-6 @md:px-8 @md:py-7 @md:text-2xl @3xl:grid-cols-3 @3xl:gap-y-10 @3xl:py-10 @3xl:text-3xl"
      >
        {CONTRIBUTORS.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <p className="flex items-start gap-3 border-t border-accent-bright/20 px-6 py-4 text-sm leading-relaxed text-fg-muted @md:px-8 @md:py-5 @md:text-base">
        <Heart aria-hidden="true" className="mt-1 size-5 shrink-0 text-accent-bright" />
        {t('thanks.everyone')}
      </p>
    </section>
  );
}

/**
 * The Thanks page.
 *
 * @returns The loading panel until the pictures are there, then the page.
 */
export function ThanksPage() {
  const { t } = useTranslation();
  const gated = useMinimumLoading(useImagesLoaded(PICTURES), 'thanks');
  if (gated) {
    return (
      <>
        <PageHeader title={t('thanks.title')} />
        <LoadingGate text={t('thanks.loading')} />
      </>
    );
  }
  return (
    // The margins of `<main>` are cancelled, as on the Paige page, for the backdrop to fill the page.
    <div className="relative -mx-10 -my-8 flex min-h-screen overflow-hidden bg-bg">
      <DecorativePicture src={BACKDROP_URL} className="absolute inset-0 size-full object-cover" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={VEIL_STYLE} />
      <div className="relative flex min-w-0 flex-1 flex-col justify-center gap-6 py-8 pr-6 xl:gap-10 pl-10 xl:pl-16">
        <div className="max-w-4xl">
          <h1 className="font-title text-4xl font-extrabold xl:text-6xl">{t('thanks.title')}</h1>
          <p className="mt-5 text-base leading-relaxed xl:text-xl xl:leading-relaxed">
            {t('thanks.intro')}
          </p>
        </div>
        <NamesPanel />
      </div>
      {/* As large as the page allows, by its width and by its height, up to twice the picture. */}
      <div className="relative flex w-[min(40%,36rem,70vh)] shrink-0 items-end">
        <DecorativePicture
          src={GLOAT_PORTRAIT_URL}
          className="h-auto w-full mask-l-from-88% [clip-path:inset(2px_0_0_2px)]"
        />
      </div>
    </div>
  );
}
