import { expect, test } from '@playwright/test';

// Keyboard users keep their place: closing a dialog or the task editor returns focus to its opener.
test('focus returns to the opener after Settings and the task editor close', async ({ page }) => {
  await page.goto('/');
  const gear = page.getByRole('button', { name: '設定', exact: true });
  await gear.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(gear).toBeFocused();

  await page.locator('#quickadd').fill('資料作成 30分');
  await page.locator('#quickadd').press('Enter');
  const title = page.getByRole('button', { name: '資料作成', exact: true });
  await title.click();
  await page.keyboard.press('Escape');
  await expect(title).toBeFocused();
});

test('focus returns to the time and name buttons after Enter/Esc in their editors', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '25分', exact: true }).click();
  const card = page.getByRole('region', { name: '並列タイマー' }).getByRole('listitem').first();
  const time = card.locator('button.timeedit');
  await time.click();
  await page.keyboard.press('Escape');
  await expect(time).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  await expect(card.locator('button.timeedit')).toBeFocused();
  await expect(card.locator('button.timeedit')).toHaveText(/^(10:00|9:5\d)/);
  const name = card.locator('button.labeledit');
  await name.click();
  await page.keyboard.type('集中');
  await page.keyboard.press('Enter');
  await expect(card.locator('button.labeledit')).toBeFocused();
  await expect(card.locator('button.labeledit')).toHaveText('集中');
});
