import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fontPreload, headerPreload, siteMeta, sitemap } from './vite.plugins'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), headerPreload(), fontPreload(), siteMeta(), sitemap()],
  build: {
    // Inline the header placeholder so it paints with the first frame.
    assetsInlineLimit: (file) => (file.endsWith('header-placeholder.webp') ? true : undefined),
  },
})
