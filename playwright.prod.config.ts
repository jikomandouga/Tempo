import { defineConfig } from '@playwright/test';

// Production checks (built app + service worker): `npm run e2e:prod`.
export default defineConfig({
  testDir: 'e2e/prod',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:4173',
    channel: 'msedge',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
