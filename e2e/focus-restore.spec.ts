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
