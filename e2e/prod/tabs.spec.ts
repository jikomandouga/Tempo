import { expect, test } from '@playwright/test';

// Two tabs (DESIGN.md 5.2): both show the same timers, and the end alarm is announced once.
test('two tabs stay in sync and only one announces the end', async ({ context }) => {
  const a = await context.newPage();
  const b = await context.newPage();
  for (const p of [a, b]) await p.clock.install({ time: new Date('2026-12-03T09:00:00+09:00') });
  await a.goto('/');
  await b.goto('/');
  await a.getByRole('button', { name: '5分', exact: true }).click();
  await expect(b.getByRole('region', { name: '並列タイマー' })).toContainText('5分タイマー');

  await Promise.all([a.clock.fastForward('05:30'), b.clock.fastForward('05:30')]);
  for (const p of [a, b]) await expect(p.getByRole('region', { name: '並列タイマー' })).toContainText('・終了');
  await a.waitForTimeout(500);
  // Fake clocks drift between pages, so the announcing tab may word it as a late end.
  const end = /5分タイマー.*終了/;
  const announced = (await a.locator('.toasts').getByText(end).count()) + (await b.locator('.toasts').getByText(end).count());
  expect(announced).toBe(1);
});
