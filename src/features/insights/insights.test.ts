import { describe, expect, it } from 'vitest';
import type { Task, TimerSession } from '../../db/types';
import { DEFAULT_SETTINGS } from '../../db/settings';
import { addDays, atMinute, MIN } from '../../lib/time';
import { dailyFocus, estimateRows, hourlyFocus, learnEnergy } from './insights';

const D = new Date(2027, 0, 4).getTime();
const sess = (id: string, start: number, min: number, p: Partial<TimerSession> = {}): TimerSession => ({ id, timerId: 't', label: '', tags: [], start, end: start + min * MIN, activeMs: min * MIN, idleMs: 0, ...p });

describe('insights', () => {
  it('splits a session across hours', () => {
    const h = hourlyFocus([sess('a', atMinute(D, 9 * 60 + 30), 60)]);
    expect(h[9]).toBeCloseTo(30);
    expect(h[10]).toBeCloseTo(30);
  });

  it('sums focus per day, excluding idle time', () => {
    const d = dailyFocus([sess('a', atMinute(D, 600), 30), sess('b', atMinute(addDays(D, 1), 600), 30, { idleMs: 10 * MIN })], D, 3);
    expect(d.map((x) => Math.round(x.min))).toEqual([30, 20, 0]);
  });

  it('compares estimate and actual per done task', () => {
    const t: Task = { id: 'x', title: 'x', tags: [], importance: 2, energy: 'mid', estimateMin: 30, minChunkMin: 15, status: 'done', createdAt: 0, updatedAt: 0 };
    const r = estimateRows([t], [sess('a', D, 25, { taskId: 'x' }), sess('b', D + 3600_000, 20, { taskId: 'x' })]);
    expect(r[0].ratio).toBeCloseTo(1.5);
  });

  it('learns energy only with enough data, and ranks hours', () => {
    const now = addDays(D, 7);
    expect('need' in learnEnergy([sess('a', D, 30)], DEFAULT_SETTINGS.workHours, now)).toBe(true);
    const s: TimerSession[] = [];
    for (let i = 0; i < 6; i++) {
      const d = addDays(D, i);
      s.push(sess(`m${i}`, atMinute(d, 9 * 60), 60), sess(`n${i}`, atMinute(d, 10 * 60), 60), sess(`p${i}`, atMinute(d, 16 * 60), 20));
    }
    const r = learnEnergy(s, DEFAULT_SETTINGS.workHours, now);
    if ('need' in r) throw new Error('expected a profile');
    const at = (h: number) => r.profile.find((p) => h * 60 >= p.fromMin && h * 60 < p.toMin)!.level;
    expect(at(9)).toBe('high');
    expect(at(10)).toBe('high');
    expect(at(13)).toBe('low');
    expect(at(20)).toBe('mid'); // outside work hours
    expect(r.profile[0].fromMin).toBe(0);
    expect(r.profile.at(-1)!.toMin).toBe(1440);
  });
});
