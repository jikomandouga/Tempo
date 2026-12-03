import { expect, test } from '@playwright/test';

// Calm notification tiers (DESIGN.md 3.5): a gentle nudge 5 minutes before, a strong call at a fixed start.
test('reminds before a block and at a fixed block start', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:50:00+09:00') });
  await page.goto('/');
  await page.keyboard.press('Control+K');
  await page.getByRole('combobox').fill('会議 10時 30分 !固定');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listitem', { name: /10:00〜10:30 会議/ })).toBeVisible();

  await page.clock.fastForward('05:30'); // 09:55:30
  await expect(page.locator('.toasts')).toContainText('5分後: 会議');
  await page.clock.fastForward('04:45'); // 10:00:15
  await expect(page.locator('.toasts')).toContainText('会議 の時間です');
});
