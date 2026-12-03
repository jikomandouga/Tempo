import { expect, test } from '@playwright/test';

// Quick input → schedule → timer → end notice → recorded focus time (DESIGN.md 5.6).
test('plan, run a timer to the end, and see it recorded', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');

  // 1. Quick-add a task to the Inbox.
  await page.locator('#quickadd').fill('資料作成 25分 #資料');
  await page.locator('#quickadd').press('Enter');
  await expect(page.getByRole('complementary', { name: 'Inbox' }).getByText('資料作成', { exact: true })).toBeVisible();

  // 2. Add a block from the command palette with natural language.
  await page.keyboard.press('Control+K');
  await page.getByRole('combobox').fill('会議 10時 30分');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listitem', { name: /10:00〜10:30 会議/ })).toBeVisible();

  // 3. Start the task's timer.
  await page.getByRole('button', { name: '資料作成 のタイマーを開始' }).click();
  await expect(page.getByRole('region', { name: '実行中のタイマー' })).toContainText('資料作成');

  // 4. Jump past the end: the end notice appears.
  await page.clock.fastForward('25:30');
  await expect(page.locator('.toasts')).toContainText('資料作成 終了');

  // 5. The session is recorded and shows up in Insights.
  await page.getByRole('button', { name: 'Insights' }).first().click();
  await expect(page.locator('.tile').first()).toContainText('25分');
});
