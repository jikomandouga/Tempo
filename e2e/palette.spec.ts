import { expect, test } from '@playwright/test';

test('palette: keyboard selection stays in view; a date ranks task creation first', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  await page.keyboard.press('Control+k');
  const list = page.locator('.palette__list');
  await expect(list).toBeVisible();
  for (let i = 0; i < 15; i++) await page.keyboard.press('ArrowDown');
  const active = page.locator('.palette__item.is-active');
  expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  const [lb, ab] = [await list.boundingBox(), await active.boundingBox()];
  expect(ab!.y).toBeGreaterThanOrEqual(lb!.y - 1);
  expect(ab!.y + ab!.height).toBeLessThanOrEqual(lb!.y + lb!.height + 1);

  await page.keyboard.type('設定見直し 明日');
  await expect(page.locator('[role=option][aria-selected=true]')).toContainText('設定見直し');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: /設定/ })).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Inbox' }).getByRole('listitem').filter({ hasText: '設定見直し' })).toContainText('締切 12/4 23:59');
});

test('time editor accepts m:s with a full keyboard; Focus laps stay narrow', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '25分', exact: true }).click();
  const card = page.getByRole('region', { name: '並列タイマー' }).getByRole('listitem').first();
  await card.locator('button.timeedit').click();
  const input = page.locator('input.timeedit--input');
  await expect(input).not.toHaveAttribute('inputmode', 'numeric');

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '⏱ ストップウォッチ' }).click();
  await page.getByRole('button', { name: 'Focus' }).first().click();
  // Center the stopwatch.
  await page.getByRole('button', { name: /ストップウォッチ.*を中央に表示/ }).click();
  await page.getByRole('button', { name: 'ラップ' }).click();
  const laps = page.locator('.focus__center .laps');
  await expect(laps).toBeVisible();
  expect((await laps.boundingBox())!.width).toBeLessThanOrEqual(320);
});
