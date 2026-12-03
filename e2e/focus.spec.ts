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
