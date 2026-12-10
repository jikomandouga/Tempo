import { expect, type Page, test } from '@playwright/test';

// The pet (DESIGN.md 3.6): focus grows it, too much game time costs XP and its mood.

/** Start a timer and wait until it is stored, so its start time is set before the clock jumps. */
async function start(page: Page, button: string, label = button) {
  await page.getByRole('button', { name: button, exact: true }).click();
  await expect(page.getByRole('region', { name: '並列タイマー' }).getByRole('listitem', { name: label })).toBeVisible();
}

test('the egg hatches after 30 minutes of focus; naming it from the toast', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  const card = page.getByRole('region', { name: 'ペット' });
  await expect(card).toContainText('ちくたま');
  await expect(card).toContainText('たまご');

  await start(page, '50分', '50分タイマー');
  await page.clock.fastForward('31:00'); // counted in whole minutes
  const toasts = page.locator('.toasts');
  await expect(toasts).toContainText('たまごがかえりました');
  await toasts.getByRole('button', { name: '名前をつける' }).click();

  const dlg = page.getByRole('dialog'); // named after the pet, so its name changes below
  await expect(dlg).toHaveAccessibleName('ちくたま');
  await expect(dlg).toContainText('名前をつけてあげましょう');
  const name = dlg.getByLabel('名前', { exact: true });
  await expect(name).toBeFocused();
  await name.fill('モチ');
  await dlg.getByRole('button', { name: '名前を保存' }).click();
  await expect(dlg.getByRole('status')).toContainText('名前を「モチ」にしました');
  await dlg.getByRole('button', { name: '閉じる' }).click();
  await expect(card).toContainText('モチ');
  await expect(card).toContainText('ちびっこ');
});

test('game overtime costs XP and makes the pet sad, but it never shrinks', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  const card = page.getByRole('region', { name: 'ペット' });

  await start(page, '50分', '50分タイマー');
  await page.clock.fastForward('50:30');
  await expect(card).toContainText('50 XP');

  // 60 minutes allowed, then 20 more on purpose: 20 min over × 2 XP.
  await start(page, '🎮 ゲーム', 'ゲーム');
  await page.clock.fastForward('01:00:30');
  await page.locator('.toasts').getByRole('button', { name: '延長する(ペットが悲しむ)' }).click();
  await page.clock.fastForward('20:00');
  await page.getByRole('region', { name: '並列タイマー' }).getByRole('listitem', { name: 'ゲーム(延長)' }).getByRole('button', { name: 'リセット' }).click();

  await expect(card).toContainText('10 XP');
  await expect(card).toContainText('しょんぼり');
  await expect(card).toContainText('ちびっこ'); // the stage it reached stays
  await expect(card).toContainText('成長ストップ中(あと20XPで回復)');
  await expect(card.locator('.pet-over')).toContainText('1時間20分 / 1時間');

  // The 7-day ledger explains the day.
  await card.getByRole('button', { name: /のようすを見る/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('ゲーム超過 −40');
  await expect(dlg.getByRole('row', { name: /今日/ })).toContainText('(超過 20分)');
  await dlg.getByRole('button', { name: '閉じる' }).click();

  // The evening look-back says how the pet's day went.
  await page.keyboard.press('Control+K');
  await page.getByRole('combobox').fill('1日の終わり');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: '1日の終わりに' })).toContainText('今日のちくたま:+10 XP(集中 50分・ゲーム 1時間20分 / 上限 1時間)');
});

test('record game time afterwards; delete and 元に戻す stay inside the dialog', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T21:00:00+09:00') });
  await page.goto('/');
  await page.getByRole('region', { name: 'ペット' }).getByRole('button', { name: /のようすを見る/ }).click();
  const dlg = page.getByRole('dialog');
  const status = dlg.getByRole('status');
  const records = dlg.getByRole('list', { name: '今日のゲーム記録' });

  await dlg.getByLabel('記録するゲーム時間(分)').fill('45');
  await dlg.getByRole('button', { name: '記録', exact: true }).click();
  await expect(status).toContainText('ゲーム時間 45分 を記録しました');
  await expect(records).toContainText('20:15〜21:00・45分(手入力)');
  await expect(dlg).toContainText('今日の残り 15分');

  await status.getByRole('button', { name: '元に戻す' }).click();
  await expect(status).toContainText('元に戻しました');
  await expect(records).toHaveCount(0);

  await dlg.getByRole('button', { name: '記録', exact: true }).click();
  await records.getByRole('button', { name: /20:15からのゲーム記録/ }).click();
  await expect(status).toContainText('20:15からのゲーム記録を削除しました');
  await expect(dlg.getByLabel('記録するゲーム時間(分)')).toBeFocused();
  await status.getByRole('button', { name: '元に戻す' }).click();
  await expect(records).toContainText('45分');
});

test('turning the pet off hides it and every game control', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'ペット' })).toBeVisible();
  await page.getByRole('button', { name: '設定' }).click();
  // Settings are saved, then shown: click, then wait for the stored state.
  await page.getByRole('checkbox', { name: /ペットを育てる/ }).click();
  await expect(page.getByRole('checkbox', { name: /ペットを育てる/ })).not.toBeChecked();
  await page.getByRole('dialog', { name: '設定' }).getByRole('button', { name: '閉じる' }).click();

  await expect(page.getByRole('region', { name: 'ペット' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '🎮 ゲーム', exact: true })).toHaveCount(0);
  await page.keyboard.press('Control+K');
  await page.getByRole('combobox').fill('ゲーム');
  await expect(page.getByRole('option', { name: /ゲームを始める/ })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Back on: everything returns.
  await page.getByRole('button', { name: '設定' }).click();
  await page.getByRole('checkbox', { name: /ペットを育てる/ }).click();
  await expect(page.getByRole('checkbox', { name: /ペットを育てる/ })).toBeChecked();
  await page.getByRole('dialog', { name: '設定' }).getByRole('button', { name: '閉じる' }).click();
  await expect(page.getByRole('region', { name: 'ペット' })).toBeVisible();
});

test('the look: the round creature or the girl, chosen in the dialog or the settings', async ({ page }) => {
  await page.goto('/');
  const card = page.getByRole('region', { name: 'ペット' });
  await expect(card).toContainText('ちくたま');
  await card.getByRole('button', { name: /のようすを見る/ }).click();
  const dlg = page.getByRole('dialog');
  const looks = dlg.getByRole('radiogroup', { name: '見た目' });
  await expect(looks.getByRole('radio', { name: 'いきもの' })).toHaveAttribute('aria-checked', 'true');
  await looks.getByRole('radio', { name: '女の子' }).click();
  await expect(dlg.getByRole('status')).toContainText('見た目を「女の子」にしました');
  await expect(dlg).toHaveAccessibleName('こよみ'); // the default name follows the look
  await expect(looks.getByRole('radio', { name: '女の子' })).toBeFocused();
  await dlg.getByRole('button', { name: '閉じる' }).click();
  await expect(card).toContainText('こよみ');
  await expect(card.locator('svg.pet--girl')).toHaveCount(1);

  // Kept after a reload; the settings show and change the same choice.
  await page.reload();
  await expect(card).toContainText('こよみ');
  await page.getByRole('button', { name: '設定' }).click();
  const settings = page.getByRole('dialog', { name: '設定' });
  const setLooks = settings.getByRole('radiogroup', { name: '見た目' });
  await expect(setLooks.getByRole('radio', { name: '女の子' })).toHaveAttribute('aria-checked', 'true');
  await expect(settings.getByRole('textbox', { name: '名前' })).toHaveAttribute('placeholder', 'こよみ');
  await setLooks.getByRole('radio', { name: 'いきもの' }).click();
  await expect(setLooks.getByRole('radio', { name: 'いきもの' })).toHaveAttribute('aria-checked', 'true');
  await settings.getByRole('button', { name: '閉じる' }).click();
  await expect(card).toContainText('ちくたま');
  await expect(card.locator('svg.pet--tama')).toHaveCount(1);
});

test('育て方 opens the settings; closing them returns to the pet card', async ({ page }) => {
  await page.goto('/');
  const open = page.getByRole('region', { name: 'ペット' }).getByRole('button', { name: /のようすを見る/ });
  await open.click();
  const dlg = page.getByRole('dialog');
  await dlg.getByText('育て方').click();
  await dlg.getByRole('button', { name: '目標とゲームの上限を設定で変える' }).click();
  const settings = page.getByRole('dialog', { name: '設定' });
  await expect(settings.getByRole('checkbox', { name: /ペットを育てる/ })).toBeVisible();
  await settings.getByRole('button', { name: '閉じる' }).click();
  await expect(open).toBeFocused();
});

test('Focus: the pet keeps you company while working, not while playing', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  await page.getByRole('button', { name: '25分', exact: true }).click();
  await page.getByRole('button', { name: /^Focus F/ }).click();
  await expect(page.locator('.focus__pet')).toContainText('ちくたまもいっしょにがんばっています');
  // It works hard with one of the loops, and another takes over after a while.
  const sprite = page.locator('.focus__pet svg.pet--work');
  await expect(sprite).toHaveCount(1);
  const first = await sprite.getAttribute('class');
  await page.clock.runFor(46_000);
  await expect(sprite).not.toHaveAttribute('class', first!);

  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await page.getByRole('button', { name: '🎮 ゲーム', exact: true }).click();
  await page.getByRole('region', { name: '並列タイマー' }).getByRole('button', { name: 'ゲーム を大きく表示' }).click();
  await page.getByRole('button', { name: /^Focus F/ }).click();
  await expect(page.locator('.focus__step')).toHaveText('今日のゲーム残り');
  await expect(page.locator('.focus__pet')).toHaveCount(0);
});

test('Today progress counts the running timer the same way as the pet', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  await start(page, '25分', '25分タイマー');
  await page.clock.fastForward('10:30');
  // Whole minutes on the clock's minute (the timer started a moment after 9:00), nothing logged yet.
  await expect(page.getByRole('region', { name: 'ペット' }).locator('dd').first()).toHaveText('9分 / 2時間');
  await expect(page.getByRole('region', { name: '今日の進捗' }).locator('dd').nth(1)).toHaveText('9分');
});
