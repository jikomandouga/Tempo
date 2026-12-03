import { expect, test } from '@playwright/test';

// Number fields can be cleared and retyped without stray digits.
test('settings and new-timer number fields accept a cleared-and-retyped value', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '設定', exact: true }).click();
  const work = page.getByRole('spinbutton', { name: '作業(分)' });
  await work.click();
  await work.press('Control+a');
  await work.press('Backspace');
  await expect(work).toHaveValue('');
  await work.pressSequentially('30');
  await work.press('Tab');
  await expect(work).toHaveValue('30');
  // Cleared and left empty: the saved value comes back.
  await work.press('Control+a');
  await work.press('Backspace');
  await work.press('Tab');
  await expect(work).toHaveValue('30');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'カスタム…' }).click();
  const min = page.getByRole('spinbutton', { name: '分', exact: true });
  await min.press('Control+a');
  await min.press('Backspace');
  await min.pressSequentially('15');
  await expect(min).toHaveValue('15');
  await min.press('Enter');
  await expect(page.getByRole('region', { name: '並列タイマー' }).getByRole('listitem', { name: '15分タイマー' })).toBeVisible();

  // The new Pomodoro uses the saved 30 minutes.
  await page.getByRole('button', { name: '🍅 ポモドーロ' }).click();
  await expect(page.getByRole('region', { name: '並列タイマー' })).toContainText(/30:00|29:5\d/);
});
