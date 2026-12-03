import { expect, test } from '@playwright/test';

// Offline-first (DESIGN.md 5): once the service worker is installed, the app opens without network.
test('opens offline after the first visit', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload(); // now controlled by the service worker
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('complementary', { name: 'Inbox' })).toBeVisible();
  await page.locator('#quickadd').fill('オフラインのタスク');
  await page.locator('#quickadd').press('Enter');
  await expect(page.getByText('オフラインのタスク', { exact: true })).toBeVisible();
  const manifest = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
  expect(manifest.icons.some((i: { sizes: string; type: string }) => i.sizes === '512x512' && i.type === 'image/png')).toBe(true);
});
