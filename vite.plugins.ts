// Build-time plugins: home-page header preloads, <head> metadata, sitemap.
import fs from 'node:fs'
import path from 'node:path'
import { transformWithEsbuild, type Plugin } from 'vite'
import { aboutMeContent, HEADER_SIZES, HEADER_TILE, HEADER_HIGH_PRIORITY_MEDIA, headerSrcSet, parallaxLayers } from './src/data/content'
import {
  GITHUB_URL, HOME_DESCRIPTION, LINKEDIN_URL, PAPR_PATH, RESUME_GENERATOR_PATH, HOME_TITLE, OG_IMAGE, SHARE_DESCRIPTION, SHARE_TITLE, SITE_NAME, SITE_URL, absoluteUrl,
} from './src/data/site'

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Inlines src/boot.js (retries for dropped connections) at the top of <head>. */
export function bootScript(): Plugin {
  return {
    name: 'boot-script',
    async transformIndexHtml(html) {
      const { code } = await transformWithEsbuild(fs.readFileSync('src/boot.js', 'utf8'), 'boot.js', { minify: true, target: 'es2019' })
      return html.replace('<!-- boot-script -->', () => `<script>${code.trim()}</script>`)
    },
  }
}

/**
 * The introduction as plain HTML, so it can be read before the app's script
 * arrives. Same markup as AboutMe.tsx, which replaces it in place.
 */
export function bootAbout(): Plugin {
  const { title, description, logsImage, tentImage } = aboutMeContent
  const about = `<div class="main-content home"><section class="about-section">
          <div class="gradient-layer"></div>
          <div class="about-content">
            <h1 class="about-title">${escapeHtml(title)}</h1>
            <div class="about-description">${description.split('\n\n').map((p) => `<p class="about-paragraph">${escapeHtml(p)}</p>`).join('')}</div>
          </div>
          <div class="about-image-responsive" aria-hidden="true">
            <div class="campfire-group"><img src="${logsImage}" alt="" width="527" height="473" fetchpriority="low" class="logs-img" /></div>
            <img src="${tentImage}" alt="" width="872" height="872" fetchpriority="low" class="tent-img" />
          </div>
        </section></div>`
  return { name: 'boot-about', transformIndexHtml: (html) => html.replace('<!-- boot-about -->', () => about) }
}

/**
 * dist/_headers: how long browsers keep each file (Cloudflare's default is to
 * ask about every file again on every visit).
 * - build/ files have a hash in their name: kept for good.
 * - pictures and recordings: used straight from the browser's copy for a
 *   week, and refreshed behind the scenes. Rename a file when its content
 *   changes, or returning visitors see the old one once more.
 */
export function cacheHeaders(): Plugin {
  return {
    name: 'cache-headers',
    apply: 'build',
    writeBundle({ dir }) {
      const soft = 'public, max-age=600, stale-while-revalidate=604800'
      const rules = [
        ['/assets/build/*', 'public, max-age=31536000, immutable'],
        ...['webp', 'png', 'svg', 'jpg', 'mp4'].map((ext) => [`/assets/*.${ext}`, soft]),
      ]
      fs.writeFileSync(path.join(dir!, '_headers'), rules.map(([p, v]) => `${p}\n  Cache-Control: ${v}\n`).join(''))
    },
  }
}

/**
 * Preload the parallax header (high priority on desktop), but only on the home page
 * (a static <link rel=preload> would also fire, unused, on other routes).
 * Also flags the home route so index.html's pre-app header frame shows.
 * Injected at the marker, ahead of the stylesheets, so it doesn't wait on CSS.
 */
export function headerPreload(): Plugin {
  const links = [
    ...parallaxLayers.map((src) => ({ imageSrcset: headerSrcSet(src), imageSizes: HEADER_SIZES })),
    { href: HEADER_TILE },
  ]
  const script = `if (location.pathname === '/') {
  document.documentElement.dataset.bootRoute = 'home';
  const fetchPriority = matchMedia(${JSON.stringify(HEADER_HIGH_PRIORITY_MEDIA)}).matches ? 'high' : 'low';
  for (const attrs of ${JSON.stringify(links)}) {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'preload', as: 'image', fetchPriority }, attrs));
  }
}`
  return {
    name: 'header-preload',
    transformIndexHtml: (html) => html.replace('<!-- header-preload -->', `<script>${script}</script>`),
  }
}

/**
 * Preload the self-hosted Space Mono files the first screen needs (latin,
 * upright 400 and 700), so text paints in its real font without waiting for
 * the stylesheet to be parsed first. The files are hashed, so the names are
 * read from the bundle; in dev the marker is just removed.
 */
export function fontPreload(): Plugin {
  const wanted = /space-mono-latin-(400|700)-normal-[^/]*\.woff2$/
  return {
    name: 'font-preload',
    transformIndexHtml: {
      order: 'post',
      handler: (html, ctx) => {
        const files = Object.keys(ctx.bundle ?? {}).filter((f) => wanted.test(f)).sort()
        const links = files.map((f) => `<link rel="preload" href="/${f}" as="font" type="font/woff2" crossorigin />`)
        return html.replace('<!-- font-preload -->', links.join('\n    '))
      },
    },
  }
}

/**
 * Home-page <head> metadata from src/data/site.ts. Link-preview bots don't
 * run JS, so this static copy is what they see on every route; usePageMeta
 * updates it per route for browsers and search engines that render JS.
 */
export function siteMeta(): Plugin {
  const meta = (attr: 'name' | 'property', key: string, content: string | number) =>
    `<meta ${attr}="${key}" content="${escapeHtml(String(content))}" />`
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, url: `${SITE_URL}/`, name: SITE_NAME },
      {
        '@type': 'Person',
        '@id': `${SITE_URL}/#person`,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        sameAs: [GITHUB_URL, LINKEDIN_URL],
        alumniOf: { '@type': 'CollegeOrUniversity', name: 'University of British Columbia' },
      },
    ],
  }
  const tags = [
    `<title>${escapeHtml(HOME_TITLE)}</title>`,
    meta('name', 'description', HOME_DESCRIPTION),
    `<link rel="canonical" href="${SITE_URL}/" />`,
    meta('property', 'og:type', 'website'),
    meta('property', 'og:site_name', SITE_NAME),
    meta('property', 'og:url', `${SITE_URL}/`),
    meta('property', 'og:title', SHARE_TITLE),
    meta('property', 'og:description', SHARE_DESCRIPTION),
    meta('property', 'og:image', absoluteUrl(OG_IMAGE.path)),
    meta('property', 'og:image:width', OG_IMAGE.width),
    meta('property', 'og:image:height', OG_IMAGE.height),
    meta('property', 'og:image:alt', OG_IMAGE.alt),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', SHARE_TITLE),
    meta('name', 'twitter:description', SHARE_DESCRIPTION),
    meta('name', 'twitter:image', absoluteUrl(OG_IMAGE.path)),
    `<script type="application/ld+json">${JSON.stringify(schema)}</script>`,
  ]
  return {
    name: 'site-meta',
    transformIndexHtml: (html) => html.replace('<!-- site-meta -->', tags.join('\n    ')),
  }
}

/** Emit sitemap.xml: the home page and the sub-apps on their own Workers (the garage lists its pages in /garage/sitemap.xml). */
export function sitemap(): Plugin {
  return {
    name: 'sitemap',
    apply: 'build',
    generateBundle() {
      const urls: { path: string; lastmod?: string }[] = [{ path: '/' }, { path: RESUME_GENERATOR_PATH }, { path: PAPR_PATH }, { path: '/garage' }]
      const body = urls
        .map((u) =>
          `  <url><loc>${absoluteUrl(u.path)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`)
        .join('\n')
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`,
      })
    },
  }
}
