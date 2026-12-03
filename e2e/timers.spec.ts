import { expect, test } from '@playwright/test';

// New timers join the parallel list; reset shows the set length, finished shows 0:00; time is editable.
test('parallel by default, reset vs finished, edit time, show large', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  const list = page.getByRole('region', { name: '並列タイマー' });
  const card = list.getByRole('listitem', { name: '25分タイマー' });

  await page.getByRole('button', { name: '25分', exact: true }).click();
  await expect(card).toBeVisible();
  await expect(page.getByRole('region', { name: '大きく表示中のタイマー' })).toHaveCount(0);

  // Reset: the original length comes back.
  await card.getByRole('button', { name: 'リセット' }).click();
  await expect(card).toContainText('・リセット');
  await expect(card.locator('.mini__time')).toHaveText('25:00');

  // Edit the length of the reset timer, then start it.
  await card.locator('.mini__time').click();
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  const ten = list.getByRole('listitem', { name: '10分タイマー' });
  await expect(ten.locator('.mini__time')).toHaveText('10:00');
  await ten.getByRole('button', { name: '開始' }).click();

  // Edit while running: remaining time changes.
  await ten.locator('.mini__time').click();
  await page.keyboard.type('2:00');
  await page.keyboard.press('Enter');
  await expect(ten.locator('.mini__time')).toHaveText(/^(2:00|1:59)$/);

  // Run to the end: 0:00.
  await page.clock.fastForward('02:30');
  await expect(ten).toContainText('・終了');
  await expect(ten.locator('.mini__time')).toHaveText('0:00');

  // Show it large, then back to small.
  await ten.getByRole('button', { name: '10分タイマー を大きく表示' }).click();
  const big = page.getByRole('region', { name: '大きく表示中のタイマー' });
  await expect(big).toContainText('10分タイマー');
  await expect(ten).toContainText('大きく表示中'); // still listed with the others
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await big.getByRole('button', { name: /小さく表示/ }).click();
  await expect(big).toHaveCount(0);
  await expect(ten).toBeVisible();
});

test('rename a timer inline; empty name returns to the automatic one', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '5分', exact: true }).click();
  const list = page.getByRole('region', { name: '並列タイマー' });
  await list.getByRole('button', { name: /^5分タイマー。クリックで名前を変更/ }).click();
  await page.keyboard.type('お湯');
  await page.keyboard.press('Enter');
  await expect(list.getByRole('listitem', { name: 'お湯' })).toBeVisible();
  await list.getByRole('button', { name: /^お湯。クリックで名前を変更/ }).click();
  await page.keyboard.press('Delete');
  await page.keyboard.press('Enter');
  await expect(list.getByRole('listitem', { name: '5分タイマー' })).toBeVisible();
});
