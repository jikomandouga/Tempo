/**
 * Dev-only demo data for visual checks: open `/?demo` (optionally `&view=week|focus|insights`
 * and `&theme=dark|light`). It REPLACES the local database, so it only runs in `vite dev`.
 */
import { db } from '../db/db';
import { updateSettings } from '../db/settings';
import { addTimers } from '../db/actions';
import type { Block, PlaySession, Task, TimerSession } from '../db/types';
import { dateKey } from '../lib/recurrence';
import { DEFAULT_SETTINGS } from '../db/settings';
import { useUI, type View } from '../store/ui';
import { timerFromSpec } from '../features/timer/engine';

export async function seedDemo(params: URLSearchParams) {
  await Promise.all(db.tables.map((t) => t.clear()));
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const day = d.getTime();
  const H = 3_600_000;
  const now = Date.now();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const blocks: Block[] = (
    [
      ['朝会', 9, 9.25, 'hard'],
      ['企画書ドラフト', 9.5, 11, 'flex'],
      ['ランチ', 12, 13, 'hard'],
      ['デザインレビュー', 14, 15, 'hard'],
      ['メール返信', 15.5, 16, 'flex'],
      ['コードレビュー', 16, 17.5, 'flex'],
    ] as const
  ).flatMap(([title, s, e, kind], i) =>
    [0, 1, 2, 3].map((k) => ({ id: `demo-b${i}-${k}`, title, start: day + k * 24 * H + s * H, end: day + k * 24 * H + e * H, kind, tz }) as Block),
  );
  const tasks: Task[] = (
    [
      ['見積もり資料を作る', 45, ['資料'], 3],
      ['請求書の確認', 15, ['事務'], 2],
      ['ブログ記事の下書き', 90, ['執筆'], 1],
      ['旅行の予約', 20, [], 2],
    ] as const
  ).map(([title, est, tags, imp], i) => ({
    id: `demo-t${i}`,
    title,
    estimateMin: est,
    tags: [...tags],
    importance: imp,
    energy: 'mid',
    minChunkMin: 15,
    status: 'inbox',
    createdAt: now - i,
    updatedAt: now - i,
  }));
  const sessions: TimerSession[] = [];
  for (let i = 1; i <= 20; i++) {
    const s = day - Math.ceil(i / 2) * 24 * H + (i % 2 ? 9.5 : 14) * H;
    const min = 25 + ((i * 7) % 40);
    sessions.push({ id: `demo-s${i}`, timerId: 'demo', label: '作業', tags: ['資料'], start: s, end: s + min * 60_000, activeMs: min * 60_000, idleMs: 0 });
  }
  await db.blocks.bulkPut(blocks);
  await db.tasks.bulkPut(tasks);
  await db.sessions.bulkPut(sessions);
  // The pet (DESIGN.md 3.6): born with the first demo session; one evening over the game limit.
  const plays: PlaySession[] = [
    { id: 'demo-p1', start: day - 24 * H + 20 * H, end: day - 24 * H + 21.5 * H, activeMs: 90 * 60_000, source: 'timer' },
    { id: 'demo-p2', start: day + 12.5 * H, end: day + 12.5 * H + 20 * 60_000, activeMs: 20 * 60_000, source: 'manual' },
  ];
  await db.plays.bulkPut(plays);
  await db.rewards.bulkPut([
    { id: 'demo-r1', name: 'コンビニのケーキ', cost: 20, order: 1 },
    { id: 'demo-r2', name: '映画を観に行く', cost: 120, order: 2 },
  ]);
  await updateSettings({ pet: { ...DEFAULT_SETTINGS.pet, born: dateKey(day - 10 * 24 * H), seenStage: 2 } });

  const pomo = timerFromSpec({ type: 'pomodoro', label: '企画書ドラフト' }, now - 9 * 60_000 - 23_000, DEFAULT_SETTINGS.pomodoro, {});
  const cd = timerFromSpec({ type: 'countdown', label: 'お湯', minutes: 4 }, now - 60_000, DEFAULT_SETTINGS.pomodoro, {});
  await addTimers([pomo, { ...cd, createdAt: cd.createdAt + 1 }]);

  const theme = params.get('theme');
  if (theme === 'dark' || theme === 'light') await updateSettings({ theme });
  const view = params.get('view') as View | null;
  if (view) useUI.getState().setView(view);
  useUI.getState().setFocusTimer(pomo.id);
}
