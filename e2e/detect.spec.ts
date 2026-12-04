import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

// Automatic game time from Tempo Watch (DESIGN.md 3.6), against the real server in its fake mode
// (detection is driven from the test instead of watching this PC).

const PORT = 47690;
const URL = `http://127.0.0.1:${PORT}`;
let watch: ChildProcess;
let dir: string;

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tempo-watch-'));
  watch = spawn(process.execPath, ['companion/tempo-watch.mjs', '--fake', '--port', String(PORT), '--data-dir', dir, '--origins', 'http://localhost:5173'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${URL}/status`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Tempo Watch (fake) did not start');
});
test.afterAll(() => {
  watch?.kill();
  rmSync(dir, { recursive: true, force: true });
});

const fake = (body: unknown) => fetch(`${URL}/_fake`, { method: 'POST', body: JSON.stringify(body) });

async function turnOnDetection(page: Page, url = URL) {
  await page.addInitScript((u) => localStorage.setItem('tempo.watchUrl', u), url);
  await page.goto('/');
  await page.getByRole('button', { name: '設定' }).click();
  const settings = page.getByRole('dialog', { name: '設定' });
  await settings.getByRole('checkbox', { name: /PC のゲームを自動で検出する/ }).click();
  await expect(settings.getByRole('checkbox', { name: /PC のゲームを自動で検出する/ })).toBeChecked();
  return settings;
}

test('a detected game counts as game time, alarms at the limit, and becomes a record', async ({ page }) => {
  const T = new Date('2026-12-03T21:00:00+09:00').getTime();
  await page.clock.install({ time: T });
  await fake({ playing: null });
  const settings = await turnOnDetection(page);
  await expect(settings.getByRole('status').filter({ hasText: 'Tempo Watch' })).toContainText('Tempo Watch とつながっています(ゲームは起動していません)');
  await settings.getByRole('button', { name: '閉じる' }).click();

  // Started 50 minutes ago: 10 of today's 60 minutes are left.
  await fake({ playing: { id: 'e1', name: 'Hades', start: T - 50 * 60_000 } });
  const card = page.getByRole('region', { name: 'ペット' });
  await expect(card).toContainText('🎮 プレイ中:Hades・残り 10分');
  await expect(page.locator('.toasts')).toContainText('「Hades」を記録しています。今日の残り 10分');
  // The 🎮 timer would count it twice: it says so instead.
  await page.getByRole('button', { name: '🎮 ゲーム', exact: true }).click();
  await expect(page.locator('.toasts')).toContainText('自動で記録しています');
  await expect(page.getByRole('region', { name: '並列タイマー' })).toHaveCount(0);

  await page.clock.fastForward('11:00');
  await expect(page.locator('.toasts')).toContainText('ゲームの時間を超えました');
  await expect(card).toContainText('1分 超過');

  // The game ends: Tempo Watch's record replaces the live time (not counted twice).
  await fake({ playing: null, ended: [{ id: 'e1', name: 'Hades', start: T - 50 * 60_000, end: T + 11 * 60_000 }] });
  await expect(card).not.toContainText('プレイ中');
  await expect(card.locator('.pet-over')).toContainText('1時間1分 / 1時間');
  await card.getByRole('button', { name: /のようすを見る/ }).click();
  const dlg = page.getByRole('dialog');
  const records = dlg.getByRole('list', { name: '今日のゲーム記録' });
  await expect(records).toContainText('20:10〜21:11・1時間1分(自動:Hades)');

  // Deleted stays deleted (the next sync does not bring it back), and 元に戻す puts it back.
  await records.getByRole('button', { name: /20:10からのゲーム記録/ }).click();
  await expect(records).toHaveCount(0);
  await page.clock.fastForward('01:05');
  await expect(records).toHaveCount(0);
  await dlg.getByRole('status').getByRole('button', { name: '元に戻す' }).click();
  await expect(records).toContainText('自動:Hades');
});

test('without Tempo Watch, the settings explain how to install it', async ({ page }) => {
  const settings = await turnOnDetection(page, 'http://127.0.0.1:47691');
  await expect(settings.getByRole('status').filter({ hasText: 'Tempo Watch' })).toContainText('Tempo Watch が見つかりません');
  await expect(settings).toContainText('npm run watch:install');
});
