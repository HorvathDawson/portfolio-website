import { GITHUB_URL, LINKEDIN_URL } from './site';

export type ContactLink =
  | { label: string; icon: 'github' | 'linkedin'; href: string }
  | {
      label: string;
      icon: 'email';
      /**
       * [user, domain], each reversed then base64-encoded. ContactLinks joins
       * them only when clicked, so the address never appears in the HTML or
       * bundle for scrapers to find.
       */
      email: [string, string];
    };

/** Shown under About and beside the contact form. */
export const contactLinks: ContactLink[] = [
  { label: 'GitHub', icon: 'github', href: GITHUB_URL },
  { label: 'LinkedIn', icon: 'linkedin', href: LINKEDIN_URL },
  { label: 'Email', icon: 'email', email: ['bm9zd2FkLmh0YXZyb2g=', 'bW9jLmxpYW1n'] },
];

export interface AboutMeContent {
  title: string;
  description: string;
  tentImage: string;
  logsImage: string;
}

/**
 * Parallax header art: 3000x2000 layers (back to front) with 1500w copies
 * for smaller screens, both written by scripts/make-header-images.py. Every
 * screen picks by the header's drawn width (3:2, no taller than the viewport,
 * at most 3000px) times its pixel density, so a 1x desktop monitor gets the
 * 1500w art and retina screens and phones the full 3000w.
 */
export const HEADER_SIZES = 'min(100vw, 150vh, 3000px)';

/**
 * Screens where the header art loads at high priority. On desktop the header is the biggest
 * thing on screen, so it loads first. On phones the intro text is, so the
 * art (still preloaded, under the placeholder) waits behind the page's
 * script and styles instead of competing with them.
 */
export const HEADER_HIGH_PRIORITY_MEDIA = '(min-width: 992px)';

export const headerSrcSet = (src: string) =>
  `${src.replace(/\.webp$/, '-1500.webp')} 1500w, ${src} 3000w`;

export const HEADER_TILE = '/assets/header/foreground-tile.webp';

export const parallaxLayers = [
  '/assets/header/layer-0.webp',
  '/assets/header/layer-1.webp',
  '/assets/header/layer-2.webp',
  '/assets/header/layer-3.webp',
  '/assets/header/layer-4.webp',
  '/assets/header/layer-5.webp',
];

export const aboutMeContent: AboutMeContent = {
  title: "Hi, I'm Dawson Horvath!",
  description: `I grew up working in a mechanics shop, so I was pulling things apart and putting them back together long before I got into engineering. I studied Engineering Physics at UBC, which covers everything from quantum mechanics to control systems to machine design. Between the shop and the degree, I ended up as a generalist comfortable with a wrench or a compiler. Professionally I do mechatronics and software: robots, imaging pipelines, embedded systems, web apps.

I spend most of my free time outside. I'm a TDI tech diver, and I mountain bike, paraglide, mountaineer, and fish whenever I can. Emperor Ridge on Mount Robson is the standout so far.`,
  tentImage: '/assets/about/tent.webp',
  logsImage: '/assets/about/logs.webp'
};
