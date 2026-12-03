import { expect, test } from '@playwright/test';

// Left open overnight, Today follows the calendar (unless another day was chosen).
test('Today advances at midnight', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T23:59:00+09:00') });
  await page.goto('/');
  await expect(page.getByText('12月3日(木)')).toBeVisible();
  await page.clock.fastForward('02:00');
  await page.clock.fastForward('00:31'); // the idle clock ticks every 30 s
  await expect(page.getByText('12月4日(金)')).toBeVisible();
});
