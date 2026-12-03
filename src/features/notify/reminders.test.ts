import { describe, expect, it } from 'vitest';
import type { Block, Timer } from '../../db/types';
import { dueReminders, inQuietHours, STRONG_WINDOW_MS } from './reminders';

const MIN = 60_000;
const at = (h: number, m = 0) => new Date(2026, 11, 3, h, m).getTime();
const prefs = { timer5: true, blockSoon: true, hardStart: true };

const timer = (over: Partial<Timer> = {}): Timer => ({
  id: 't1',
  type: 'countdown',
  label: '資料',
  state: 'running',
  createdAt: 0,
  steps: [{ label: '作業', durationMs: 25 * MIN, kind: 'work' }],
  stepIndex: 0,
  autoAdvance: false,
  stepStartedAt: at(10),
  endAt: at(10, 25),
  resumedAt: at(10),
  elapsedMs: 0,
  laps: [],
  ...over,
});
const block = (over: Partial<Block> = {}): Block => ({ id: 'b1', title: '会議', start: at(15), end: at(16), tz: 'UTC', kind: 'hard', source: 'user', ...over });

describe('dueReminders', () => {
  it('fires 5-minutes-left once when the moment is crossed', () => {
    const inp = { timers: [timer()], blocks: [], prefs, focusMode: false };
    expect(dueReminders(inp, at(10, 19), at(10, 19) + 30_000)).toHaveLength(0);
    const r = dueReminders(inp, at(10, 19) + 30_000, at(10, 20) + 10_000);
    expect(r.map((x) => x.tier)).toEqual(['gentle']);
    expect(dueReminders(inp, at(10, 20) + 10_000, at(10, 21))).toHaveLength(0);
  });

  it('skips short steps, breaks and stopwatches', () => {
    const short = timer({ steps: [{ label: '作業', durationMs: 10 * MIN, kind: 'work' }], endAt: at(10, 10) });
    const brk = timer({ steps: [{ label: '休憩', durationMs: 20 * MIN, kind: 'break' }], endAt: at(10, 20) });
    const inp = { timers: [short, brk], blocks: [], prefs, focusMode: false };
    expect(dueReminders(inp, at(10, 4), at(10, 16))).toHaveLength(0);
  });

  it('nudges before a block and calls out a fixed block start (strong)', () => {
    const inp = { timers: [], blocks: [block()], prefs, focusMode: false };
    expect(dueReminders(inp, at(14, 54), at(14, 55)).map((r) => r.key)).toEqual([`b5:b1:${at(15)}`]);
    expect(dueReminders(inp, at(14, 59), at(15)).map((r) => r.tier)).toEqual(['strong']);
  });

  it('Focus mutes the gentle tier only; quiet hours mute everything', () => {
    const inp = { timers: [], blocks: [block()], prefs, focusMode: true };
    expect(dueReminders(inp, at(14, 54), at(14, 55))).toHaveLength(0);
    expect(dueReminders(inp, at(14, 59), at(15))).toHaveLength(1);
    expect(dueReminders({ ...inp, quiet: { fromMin: 14 * 60, toMin: 16 * 60 } }, at(14, 59), at(15))).toHaveLength(0);
  });

  it('does not replay old moments after a long gap (sleep, reload)', () => {
    const inp = { timers: [], blocks: [block()], prefs, focusMode: false };
    expect(dueReminders(inp, at(9), at(15) + STRONG_WINDOW_MS + 1)).toHaveLength(0);
    // ...but a throttled background tab (one check a minute) still gets the fixed-block start.
    expect(dueReminders(inp, at(14, 57), at(15, 3)).map((r) => r.tier)).toEqual(['strong']);
  });

  it('extending a timer re-arms the 5-minute warning', () => {
    const t = timer();
    const extended = { ...t, endAt: at(10, 30) };
    const inp = (x: Timer) => ({ timers: [x], blocks: [], prefs, focusMode: false });
    const a = dueReminders(inp(t), at(10, 19), at(10, 20) + 1);
    const b = dueReminders(inp(extended), at(10, 24), at(10, 25) + 1);
    expect(a[0].key).not.toBe(b[0].key);
  });

  it('a block with its own running timer gets no reminder', () => {
    const inp = { timers: [timer({ blockId: 'b1', endAt: at(15, 30) })], blocks: [block()], prefs, focusMode: false };
    expect(dueReminders(inp, at(14, 59), at(15))).toHaveLength(0);
  });
});

describe('inQuietHours', () => {
  it('handles ranges that wrap past midnight', () => {
    const q = { fromMin: 22 * 60, toMin: 7 * 60 };
    expect(inQuietHours(q, at(23))).toBe(true);
    expect(inQuietHours(q, at(6, 59))).toBe(true);
    expect(inQuietHours(q, at(7))).toBe(false);
    expect(inQuietHours(undefined, at(23))).toBe(false);
  });
});
