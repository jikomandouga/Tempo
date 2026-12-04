import { expect, test } from '@playwright/test';

test('segmented choices: one Tab stop, arrows move and select', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Insights' }).click();
  const group = page.getByRole('radiogroup', { name: '期間' });
  const r7 = group.getByRole('radio', { name: '7日' });
  const r30 = group.getByRole('radio', { name: '30日' });
  await expect(r7).toHaveAttribute('tabindex', '0');
  await expect(r30).toHaveAttribute('tabindex', '-1');
  await r7.focus();
  await page.keyboard.press('ArrowRight');
  await expect(r30).toHaveAttribute('aria-checked', 'true');
  await expect(r30).toBeFocused();
  await expect(r30).toHaveAttribute('tabindex', '0');
});

test('deleting a block hands focus to its neighbor, then to the timeline', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  const q = page.locator('#quickadd');
  await q.fill('会議A 13時 30分');
  await q.press('Enter');
  await q.fill('会議B 15時 30分');
  await q.press('Enter');
  const tl = page.getByRole('region', { name: 'タイムライン' });
  const a = tl.getByRole('listitem').filter({ hasText: '会議A' });
  const b = tl.getByRole('listitem').filter({ hasText: '会議B' });
  await a.click();
  await a.focus();
  await page.keyboard.press('Delete');
  await expect(a).toHaveCount(0);
  await expect(b).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(b).toHaveCount(0);
  await expect(tl.locator('.timeline__grid')).toBeFocused();
});

test('Settings reopens without a stale restore confirmation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '設定', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: '設定' });
  await dlg.locator('input[type=file][accept*=json]').setInputFiles({
    name: 'tempo-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ app: 'tempo', version: 1, exportedAt: Date.now(), tables: { tasks: [], blocks: [], recurrences: [], sessions: [], presets: [], settings: [] } })),
  });
  await expect(dlg.getByRole('alertdialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole('alertdialog')).toHaveCount(0);
});

test('deleting an Inbox task focuses the next task, then the input', async ({ page }) => {
  await page.goto('/');
  const q = page.locator('#quickadd');
  await q.fill('タスクA');
  await q.press('Enter');
  await q.fill('タスクB');
  await q.press('Enter');
  const inbox = page.getByRole('complementary', { name: 'Inbox' });
  const first = inbox.getByRole('listitem').first();
  const firstName = (await first.locator('.task__title--btn').textContent())!;
  const otherName = firstName === 'タスクA' ? 'タスクB' : 'タスクA';
  await first.getByRole('button', { name: `${firstName} を削除` }).focus();
  await page.keyboard.press('Enter');
  await expect(inbox.getByRole('button', { name: otherName, exact: true })).toBeFocused();
  await inbox.getByRole('button', { name: `${otherName} を削除` }).focus();
  await page.keyboard.press('Enter');
  await expect(q).toBeFocused();
});

test('Inbox ▶ pauses and resumes the task timer instead of starting another', async ({ page }) => {
  await page.goto('/');
  await page.locator('#quickadd').fill('資料作成 30分');
  await page.locator('#quickadd').press('Enter');
  const inbox = page.getByRole('complementary', { name: 'Inbox' });
  await inbox.getByRole('button', { name: '資料作成 のタイマーを開始' }).click();
  const pause = inbox.getByRole('button', { name: '資料作成 のタイマーを一時停止' });
  await expect(pause).toBeVisible();
  await pause.click();
  await expect(inbox.getByRole('button', { name: '資料作成 のタイマーを開始' })).toBeVisible();
  const list = page.getByRole('region', { name: '並列タイマー' });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await inbox.getByRole('button', { name: '資料作成 のタイマーを開始' }).click();
  await expect(pause).toBeVisible();
  await expect(list.getByRole('listitem')).toHaveCount(1);
});

test('Week: the lock button toggles 固定', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  await page.locator('#quickadd').fill('会議 13時 30分');
  await page.locator('#quickadd').press('Enter');
  await page.getByRole('button', { name: /^Week/ }).click();
  const blk = page.locator('.block--week').filter({ hasText: '会議' });
  await blk.click();
  const lock = blk.getByRole('button', { name: '固定にする (H)' });
  await lock.click();
  await expect(blk).toHaveClass(/block--hard/);
  const unlock = blk.getByRole('button', { name: '固定を解除 (H)' });
  await expect(unlock).toHaveAttribute('aria-pressed', 'true');
  await unlock.click();
  await expect(blk).not.toHaveClass(/block--hard/);
});

test('deleting a saved timer focuses the next one', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '25分', exact: true }).click();
  await page.getByRole('button', { name: '5分', exact: true }).click();
  const list = page.getByRole('region', { name: '並列タイマー' });
  await list.getByRole('button', { name: '25分タイマー を保存', exact: true }).click();
  await list.getByRole('button', { name: '5分タイマー を保存', exact: true }).click();
  const presets = page.getByRole('region', { name: '保存したタイマー' });
  await expect(presets.getByRole('listitem')).toHaveCount(2);
  const del = presets.getByRole('button', { name: /を削除$/ }).first();
  await del.focus();
  await page.keyboard.press('Enter');
  await expect(presets.getByRole('listitem')).toHaveCount(1);
  await expect(presets.getByRole('button', { name: /の名前を変更$/ })).toBeFocused();
});
