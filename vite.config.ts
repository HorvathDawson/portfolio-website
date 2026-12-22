import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { bootAbout, bootScript, cacheHeaders, fontPreload, headerPreload, siteMeta, sitemap } from './vite.plugins'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), bootScript(), bootAbout(), headerPreload(), fontPreload(), siteMeta(), sitemap(), cacheHeaders()],
  build: {
    // Hashed files get a folder of their own, so they can be cached for good (cacheHeaders).
    assetsDir: 'assets/build',
    // Inline the header placeholder so it paints with the first frame.
    assetsInlineLimit: (file) => (file.endsWith('header-placeholder.webp') ? true : undefined),
  },
})
