import { expect, test } from '@playwright/test';

// Focus lists every timer like Today's parallel list; the centered one is marked.
test('Focus lists all timers including the centered one', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '5分', exact: true }).click();
  await page.getByRole('button', { name: '15分', exact: true }).click();
  await page.getByRole('button', { name: 'Focus' }).first().click();
  const list = page.getByRole('region', { name: '並列タイマー' });
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.locator('[aria-current="true"]')).toHaveCount(1);
  const center = (await page.locator('.focus__label').textContent())!;
  const other = center === '5分タイマー' ? '15分タイマー' : '5分タイマー';
  await list.getByRole('button', { name: new RegExp(`^${other}.*を中央に表示`) }).click();
  await expect(page.locator('.focus__label')).toHaveText(other);
  await expect(list.getByRole('listitem')).toHaveCount(2);
});

// Space toggles the centered timer only when nothing else owns the keyboard; stopwatch laps show in Focus.
test('Focus: Space is ignored while Settings is open; laps and paused caption', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '⏱ ストップウォッチ' }).click();
  await page.getByRole('button', { name: 'Focus' }).first().click();
  const step = page.locator('.focus__step');
  await expect(step).toHaveText('計測中');

  await page.getByRole('button', { name: '設定', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.locator('dialog h2').first().click();
  await page.keyboard.press(' ');
  await page.keyboard.press('Escape');
  await expect(step).toHaveText('計測中');

  await page.getByRole('button', { name: 'ラップ' }).click();
  await page.getByRole('button', { name: 'ラップ' }).click();
  const laps = page.getByRole('list', { name: 'ラップ' });
  await expect(laps).toContainText('#1');
  await expect(laps).toContainText('#2');

  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press(' ');
  await expect(step).toHaveText('一時停止中');
});
