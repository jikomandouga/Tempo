import { expect, test } from '@playwright/test';

test('quick add: a bare length starts a timer; a date becomes a deadline', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  const q = page.locator('#quickadd');
  await q.fill('10分');
  await expect(page.locator('.parsed')).toContainText('タイマー');
  await q.press('Enter');
  await expect(q).toHaveValue('');
  await expect(page.getByRole('region', { name: '並列タイマー' }).getByRole('listitem', { name: '10分タイマー' })).toBeVisible();

  await q.fill('請求書 明日');
  await expect(page.locator('.parsed')).toContainText('締切');
  await q.press('Enter');
  const item = page.getByRole('complementary', { name: 'Inbox' }).getByRole('listitem').filter({ hasText: '請求書' });
  await expect(item).toContainText('締切 12/4 23:59');
});

test('おまかせ配置 with nothing to do shows a message, not an empty panel', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  await page.getByRole('button', { name: 'おまかせ配置' }).first().click();
  await expect(page.getByText('動かす予定も、配置するタスクもありません')).toBeVisible();
  await expect(page.getByRole('button', { name: /件を確定/ })).toHaveCount(0);
});

test('Week shows the running-timer pulse and done tasks like Today', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T10:02:00+09:00') });
  await page.goto('/');
  await page.locator('#quickadd').fill('資料作成 30分');
  await page.locator('#quickadd').press('Enter');
  await page.getByRole('button', { name: '資料作成 を今日の空き時間に配置' }).click();
  const tl = page.getByRole('region', { name: 'タイムライン' });
  await tl.getByRole('listitem').filter({ hasText: '資料作成' }).click();
  await page.keyboard.press(' ');
  await expect(tl.locator('.pulse')).toBeVisible();
  await page.keyboard.press('w');
  const wk = page.locator('.block--week').filter({ hasText: '資料作成' });
  await expect(wk.locator('.pulse')).toBeVisible();
  await page.keyboard.press('w');
  await page.getByRole('complementary', { name: 'Inbox' }).getByRole('button', { name: '完了にする' }).click();
  await page.keyboard.press('w');
  await expect(wk).toHaveClass(/block--done/);
});
