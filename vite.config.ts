import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  // MapLibre is ~1 MB on its own; it's already split out and only loads on the trip page.
  build: { chunkSizeWarningLimit: 1200 },
  plugins: [
    react(),
    // Caches the app shell with a service worker so Sonderway opens with no connection.
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Sonderway',
        short_name: 'Sonderway',
        description: 'Plan trips that keep working when the signal drops.',
        theme_color: '#1f4e4a',
        background_color: '#f6f1e7',
        display: 'standalone',
        start_url: '/',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        // The map library and its worker are over Workbox's 2 MB default; precache them so maps load offline.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        globPatterns: ['**/*.{js,mjs,css,html,svg}'],
        runtimeCaching: [
          {
            // Map style, tiles, fonts and icons from OpenFreeMap: keep what's been viewed so it shows offline.
            urlPattern: ({ url }) => url.hostname === 'tiles.openfreemap.org',
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'map-tiles',
              // Room for a few saved trip areas (see src/offlineMap.ts); kept for 90 days.
              expiration: { maxEntries: 12000, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
})
