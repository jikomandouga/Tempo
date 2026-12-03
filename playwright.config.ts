import { defineConfig } from '@playwright/test';

// E2E for the core flow (DESIGN.md 5.6). Uses the installed Microsoft Edge (no browser download).
export default defineConfig({
  testDir: 'e2e',
  testIgnore: 'prod/**',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:5173',
    channel: 'msedge',
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
  },
});
