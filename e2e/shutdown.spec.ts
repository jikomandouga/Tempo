import { expect, test } from '@playwright/test';

// The end-of-day dialog is modal: its result and undo are shown inside it.
test('shutdown: やめる can be undone inside the dialog', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  await page.locator('#quickadd').fill('資料作成 30分');
  await page.locator('#quickadd').press('Enter');
  await page.getByRole('button', { name: '資料作成 を今日の空き時間に配置' }).click();
  await page.getByRole('button', { name: /1日の終わりに/ }).first().click();
  const dlg = page.getByRole('dialog', { name: /1日の終わりに/ });
  await dlg.getByRole('button', { name: 'やめる' }).click();
  await expect(dlg.getByRole('status')).toContainText('「資料作成」をやめました');
  await dlg.getByRole('button', { name: '元に戻す' }).click();
  await expect(dlg.getByRole('status')).toContainText('元に戻しました');
  await expect(dlg.getByRole('button', { name: 'やめる' })).toBeVisible();
});

test('shutdown: 完了 can be undone inside the dialog', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  await page.locator('#quickadd').fill('資料作成 30分');
  await page.locator('#quickadd').press('Enter');
  await page.getByRole('button', { name: '資料作成 を今日の空き時間に配置' }).click();
  await page.getByRole('button', { name: /1日の終わりに/ }).first().click();
  const dlg = page.getByRole('dialog', { name: /1日の終わりに/ });
  await dlg.getByRole('button', { name: '完了' }).click();
  await expect(dlg.getByRole('status')).toContainText('「資料作成」を完了にしました');
  await expect(dlg.getByRole('button', { name: 'やめる' })).toHaveCount(0);
  await dlg.getByRole('button', { name: '元に戻す' }).click();
  await expect(dlg.getByRole('button', { name: 'やめる' })).toBeVisible();
});

test('shutdown: Inbox-completed tasks count; a later-today task sent to tomorrow stays listed', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T18:02:00+09:00') });
  await page.goto('/');
  const q = page.locator('#quickadd');
  await q.fill('メール返信 10分');
  await q.press('Enter');
  await page.getByRole('complementary', { name: 'Inbox' }).getByRole('listitem').filter({ hasText: 'メール返信' }).getByRole('button', { name: '完了にする' }).click();
  await q.fill('資料作成 30分');
  await q.press('Enter');
  await page.getByRole('button', { name: '資料作成 を今日の空き時間に配置' }).click();

  await page.getByRole('button', { name: /1日の終わりに/ }).first().click();
  const dlg = page.getByRole('dialog', { name: /1日の終わりに/ });
  await expect(dlg.locator('.shutdown__stats')).toContainText('1 件完了');
  await dlg.getByRole('button', { name: '明日へ' }).click();
  await expect(dlg).toContainText('予定済み');
  await expect(dlg).toContainText('残りのタスクの行き先が決まりました');
});

test('shutdown: 明日へ → 元に戻す → Inboxへ leaves the list', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T18:02:00+09:00') });
  await page.goto('/');
  await page.locator('#quickadd').fill('資料作成 30分');
  await page.locator('#quickadd').press('Enter');
  await page.getByRole('button', { name: '資料作成 を今日の空き時間に配置' }).click();
  await page.getByRole('button', { name: /1日の終わりに/ }).first().click();
  const dlg = page.getByRole('dialog', { name: /1日の終わりに/ });
  await dlg.getByRole('button', { name: '明日へ' }).click();
  await dlg.getByRole('button', { name: '元に戻す' }).click();
  await dlg.getByRole('button', { name: 'Inboxへ' }).click();
  await expect(dlg.getByRole('button', { name: 'Inboxへ' })).toHaveCount(0);
  await expect(dlg).not.toContainText('予定済み');
});
