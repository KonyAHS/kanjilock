import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png', 'icons/icon.svg'],
      manifest: {
        name: 'KanjiLock',
        short_name: 'KanjiLock',
        description: 'Kanji writing practice that earns screen time.',
        lang: 'ja',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#F4EFE6',
        theme_color: '#F4EFE6',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Push reminders (public/push-sw.js).
        importScripts: ['push-sw.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,json,wasm}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallbackDenylist: [/\/api\//, /\.shortcut$/],
        runtimeCaching: [
          {
            // Anki recordings: file names change when the audio does, so cache them for good.
            urlPattern: /\/api\/media\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'anki-media',
              expiration: { maxEntries: 1000 },
              cacheableResponse: { statuses: [200] },
              rangeRequests: true,
            },
          },
        ],
      },
    }),
  ],
});
