import { expect, test } from '@playwright/test';

// P5: badges, skins, real rewards bought with coins, and the pet's charts in Insights.

test('focus earns coins and badges; a reward is taken, and 元に戻す gives the coins back', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  await page.getByRole('button', { name: '50分', exact: true }).click();
  await expect(page.getByRole('region', { name: '並列タイマー' }).getByRole('listitem', { name: '50分タイマー' })).toBeVisible();
  await page.clock.fastForward('51:00');
  await expect(page.locator('.toasts')).toContainText('バッジ');

  await page.getByRole('region', { name: 'ペット' }).getByRole('button', { name: /のようすを見る/ }).click();
  const dlg = page.getByRole('dialog');
  const status = dlg.getByRole('status');
  const rewards = dlg.getByRole('region', { name: 'ごほうび' });
  await expect(rewards).toContainText('🪙 5 コイン');

  const badges = dlg.getByRole('region', { name: /バッジ/ });
  await expect(badges).toContainText('はじめの一歩(獲得)');
  await expect(badges).toContainText('たまごがかえった(獲得)');
  await expect(badges).toContainText('目標達成 10日(まだ)');

  await rewards.getByLabel('新しいごほうびの名前').fill('ケーキ');
  await rewards.getByLabel('新しいごほうびに必要なコイン').fill('5');
  await rewards.getByRole('button', { name: 'ごほうびを追加' }).click();
  await expect(status).toContainText('ごほうび「ケーキ」(5コイン)を追加しました');

  const take = rewards.getByRole('button', { name: '「ケーキ」と交換(5コイン)' });
  await take.click();
  await expect(status).toContainText('「ケーキ」と交換しました(−5コイン)');
  await expect(rewards).toContainText('🪙 0 コイン');
  await expect(rewards).toContainText('今日の交換:ケーキ(−5)');
  await expect(take).toBeDisabled();

  await status.getByRole('button', { name: '元に戻す' }).click();
  await expect(rewards).toContainText('🪙 5 コイン');
  await expect(take).toBeEnabled();
});

test('skins stay locked until the pet grows; the arrows skip them', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  await page.getByRole('button', { name: '50分', exact: true }).click();
  await expect(page.getByRole('region', { name: '並列タイマー' }).getByRole('listitem', { name: '50分タイマー' })).toBeVisible();
  await page.clock.fastForward('31:00'); // hatched: skins are offered, all but the default locked
  await page.getByRole('region', { name: 'ペット' }).getByRole('button', { name: /のようすを見る/ }).click();
  const skins = page.getByRole('dialog').getByRole('radiogroup', { name: 'きせかえ' });
  const sakura = skins.getByRole('radio', { name: /さくら/ });
  await expect(sakura).toHaveAttribute('aria-disabled', 'true');
  await expect(sakura).toContainText('こども」に育つと着られます');
  await sakura.click({ force: true });
  await expect(skins.getByRole('radio', { name: 'いつもの' })).toHaveAttribute('aria-checked', 'true');
  await skins.getByRole('radio', { name: 'いつもの' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(skins.getByRole('radio', { name: 'いつもの' })).toHaveAttribute('aria-checked', 'true');
  await expect(skins.getByRole('radio', { name: 'いつもの' })).toBeFocused();
});

test('Insights shows game time per day (over the limit said in words) and the XP trend', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T21:00:00+09:00') });
  await page.goto('/');
  await page.getByRole('region', { name: 'ペット' }).getByRole('button', { name: /のようすを見る/ }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('記録するゲーム時間(分)').fill('80');
  await dlg.getByRole('button', { name: '記録', exact: true }).click();
  await expect(dlg.getByRole('status')).toContainText('を記録しました');
  await dlg.getByRole('button', { name: '閉じる' }).click();

  await page.getByRole('button', { name: 'Insights' }).click();
  const game = page.locator('section', { has: page.getByRole('heading', { name: '日ごとのゲーム時間' }) });
  await expect(game).toContainText('上限を超えた日:1日');
  await game.getByText('表で見る').click();
  await expect(game.getByRole('table')).toContainText('1時間20分 / 上限 1時間・⚠ 上限超過 20分');
  await expect(game.getByRole('table')).toContainText('まだ生まれていません');
  await expect(page.getByRole('heading', { name: 'ちくたまの XP の推移' })).toBeVisible();
});
