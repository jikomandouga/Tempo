import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

// Phones: the day scrolls under a finger; a tap on empty time creates a block, a tap on a block selects it.
test('touch: tap creates a block, tap selects; the grid lets the page pan vertically', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await page.goto('/');
  const grid = page.locator('.timeline__grid');
  expect(await grid.evaluate((el) => getComputedStyle(el).touchAction)).toBe('pan-y');

  // A spot inside the visible part of the scrolled day.
  const view = (await page.locator(".timeline .timeline__scroll").boundingBox())!;
  const box = (await grid.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, view.y + 60);
  const editor = page.locator('.timeline__grid input');
  await expect(editor).toBeVisible();
  await editor.fill('打ち合わせ');
  await editor.press('Enter');
  const block = page.getByRole('listitem', { name: /打ち合わせ/ });
  await expect(block).toBeVisible();

  await page.locator('#quickadd').focus(); // move selection away
  await page.keyboard.press('Escape');
  const bb = (await block.boundingBox())!;
  await page.touchscreen.tap(bb.x + 20, bb.y + bb.height / 2);
  await expect(block).toHaveClass(/block--selected/);
  expect(await block.evaluate((el) => getComputedStyle(el).touchAction)).toBe('none');
});
