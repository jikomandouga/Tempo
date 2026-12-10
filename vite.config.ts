import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH='/repo-name/' for a sub-path host such as GitHub Pages; '/' otherwise.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      // TempoWatch.exe (served next to the app by CI) must download, not open the app.
      workbox: { navigateFallbackDenylist: [/\.exe$/] },
      manifest: {
        name: 'Tempo — タイマー&スケジューラ',
        short_name: 'Tempo',
        description: '計画・集中・振り返りをひとつにするタイマー兼スケジューラ',
        lang: 'ja',
        theme_color: '#4F46E5',
        background_color: '#0D0F13',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'companion/**/*.test.mjs'] },
});
