import { expect, test, type Page } from '@playwright/test';

/** Controls without an accessible name (no text, aria-label, labelledby, title or <label>). */
const unnamed = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = [];
    const visible = (el: Element) => !!(el as HTMLElement).offsetParent || getComputedStyle(el).position === 'fixed';
    for (const el of document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button]')) {
      if (!visible(el)) continue;
      const h = el as HTMLElement;
      const name =
        h.getAttribute('aria-label') ||
        h.getAttribute('aria-labelledby') ||
        h.getAttribute('title') ||
        (h as HTMLInputElement).labels?.length ||
        (h.tagName !== 'INPUT' && h.textContent?.trim());
      if (!name) bad.push(h.outerHTML.slice(0, 120));
    }
    return bad;
  });

const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const view of ['Today', 'Week', 'Focus', 'Insights']) {
  test(`${view}: every control is named and nothing overflows at 375px`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '5分', exact: true }).click(); // some timer UI to check
    if (view !== 'Today') await page.getByRole('button', { name: view }).first().click();
    expect(await unnamed(page)).toEqual([]);
    expect(await page.getByRole('main').count()).toBeGreaterThan(0);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(300);
    expect(await overflowX(page)).toBeLessThanOrEqual(0);
    expect(await unnamed(page)).toEqual([]);
  });
}

test('pet dialog: every control is named and nothing overflows at 375px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await page.getByRole('region', { name: 'ペット' }).getByRole('button', { name: /のようすを見る/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: '記録', exact: true }).click(); // a record row with its delete button
  await expect(dlg.getByRole('list', { name: '今日のゲーム記録' })).toBeVisible();
  expect(await unnamed(page)).toEqual([]);
  expect(await dlg.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0);
  expect(await overflowX(page)).toBeLessThanOrEqual(0);
});
