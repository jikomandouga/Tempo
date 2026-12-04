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
