import { expect, test } from '@playwright/test';

// The task editor reaches every field the planner uses (DESIGN.md 3.3); one save = one undo.
test('edit a task: estimate, deadline, energy; undo restores it', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  await page.locator('#quickadd').fill('資料作成 45分');
  await page.locator('#quickadd').press('Enter');
  const inbox = page.getByRole('complementary', { name: 'Inbox' });
  await inbox.getByRole('button', { name: '資料作成', exact: true }).click();

  const form = page.getByRole('form', { name: '「資料作成」を編集' });
  await form.getByLabel('見積もり(分)').fill('50');
  await form.locator('input[type=datetime-local]').fill('2026-12-03T18:00');
  await form.getByRole('radiogroup', { name: /集中力/ }).getByRole('radio', { name: '高' }).click();
  await form.getByRole('button', { name: '保存' }).click();

  const item = inbox.getByRole('listitem').filter({ hasText: '資料作成' });
  await expect(item).toContainText('50分');
  await expect(item).toContainText('締切 12/3 18:00');
  await expect(item.locator('.tag--due')).toBeVisible(); // due within a day
  await expect(item).toContainText('集中 高');

  await page.keyboard.press('Control+z');
  await expect(item).toContainText('45分');
  await expect(item).not.toContainText('締切');
});

test('place a task into today without dragging (touch-friendly)', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T10:02:00+09:00') });
  await page.goto('/');
  await page.locator('#quickadd').fill('請求書の確認 30分');
  await page.locator('#quickadd').press('Enter');
  await page.getByRole('button', { name: '請求書の確認 を今日の空き時間に配置' }).click();
  await expect(page.getByRole('listitem', { name: /10:05〜10:35 請求書の確認/ })).toBeVisible();
  await expect(page.locator('.toasts')).toContainText('10:05〜10:35 に配置しました');
});
