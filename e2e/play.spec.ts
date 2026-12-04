import { expect, test } from '@playwright/test';

// Game time (DESIGN.md 3.6): a countdown for today's allowance, overtime only on purpose, never focus.
test('game timer: allowance countdown, recorded overtime, not counted as focus', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T20:00:00+09:00') });
  await page.goto('/');
  const list = page.getByRole('region', { name: '並列タイマー' });

  await page.getByRole('button', { name: '🎮 ゲーム', exact: true }).click();
  const game = list.getByRole('listitem', { name: 'ゲーム', exact: true });
  await expect(game).toContainText('🎮 ゲーム');
  await expect(game.locator('.mini__time')).toHaveText(/^(1:00:00|59:5\d)$/);
  // No +5分, no saving, no typed time: game time only grows as recorded overtime.
  await expect(game.getByRole('button', { name: '5分延長' })).toHaveCount(0);
  await expect(game.getByRole('button', { name: /を保存/ })).toHaveCount(0);
  await expect(game.locator('button.mini__time')).toHaveCount(0);

  // 🎮 again pauses and resumes the same timer.
  await page.getByRole('button', { name: '🎮 ゲームを一時停止' }).click();
  await expect(game).toHaveClass(/mini--paused/);
  await page.getByRole('button', { name: '🎮 ゲームを再開' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);

  // The + shortcut does not extend it either.
  await page.keyboard.press('+');
  await expect(page.locator('.toasts')).toContainText('+5分 はありません');

  // Time's up: the notice offers overtime instead of +5分.
  await page.clock.fastForward('01:00:30');
  const toasts = page.locator('.toasts');
  await expect(toasts).toContainText('ゲームの時間が終わりました');
  await toasts.getByRole('button', { name: /^延長する/ }).click();
  const over = list.getByRole('listitem', { name: 'ゲーム(延長)' });
  await expect(over).toBeVisible();
  await expect(list.getByRole('listitem')).toHaveCount(1); // the finished countdown made way

  await page.clock.fastForward('10:00');
  await over.getByRole('button', { name: 'リセット' }).click();
  await expect(over).toContainText('・リセット');
  await expect(over.locator('.mini__time')).toHaveText(/^10:\d\d\.\d$/);

  // Nothing left now: 🎮 starts recording overtime straight away.
  await over.getByRole('button', { name: '閉じる' }).click();
  await page.getByRole('button', { name: '🎮 ゲーム', exact: true }).click();
  await expect(toasts).toContainText('超過として記録します');
  await expect(list.getByRole('listitem', { name: 'ゲーム(延長)' })).toBeVisible();

  // Game time is not focus.
  await page.getByRole('button', { name: 'Insights' }).first().click();
  await expect(page.locator('.tile').first()).toContainText('0分');
});
