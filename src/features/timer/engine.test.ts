import { describe, expect, it } from 'vitest';
import {
  advance, countdown, elapsedMs, extend, interval, isDue, isLoggable, lap, pause, pomodoro, progress,
  displayRemainingMs, remainingMs, restart, resume, sameSpec, sanitizeSpec, skip, specOfTimer, specSummary, stop, stopwatch, timerFromSpec,
} from './engine';

const T0 = 1_700_000_000_000;
const cfg = { workMin: 25, shortMin: 5, longMin: 15, setsBeforeLong: 4, autoAdvance: true };

describe('countdown', () => {
  it('computes remaining from endAt regardless of ticks', () => {
    const t = countdown('x', 60_000, T0);
    expect(remainingMs(t, T0 + 10_000)).toBe(50_000);
    expect(remainingMs(t, T0 + 99_000)).toBe(0);
    expect(isDue(t, T0 + 60_000)).toBe(true);
  });

  it('pause keeps remaining, resume re-anchors endAt', () => {
    let t = countdown('x', 60_000, T0);
    t = pause(t, T0 + 20_000);
    expect(t.state).toBe('paused');
    expect(remainingMs(t, T0 + 500_000)).toBe(40_000);
    t = resume(t, T0 + 100_000);
    expect(t.endAt).toBe(T0 + 140_000);
    expect(elapsedMs(t, T0 + 110_000)).toBe(30_000);
    expect(progress(t, T0 + 110_000)).toBeCloseTo(0.5);
  });

  it('finishes and records the active step', () => {
    const t = countdown('x', 120_000, T0);
    const { timer, completed } = advance(t, T0 + 125_000);
    expect(timer.state).toBe('done');
    expect(timer.firedAt).toBe(T0 + 125_000);
    expect(completed).toHaveLength(1);
    expect(completed[0].activeMs).toBe(120_000);
    expect(isLoggable(completed[0])).toBe(true);
  });

  it('extend re-arms a finished timer and clears firedAt', () => {
    const done = advance(countdown('x', 1000, T0), T0 + 2000).timer;
    const t = extend(done, 5 * 60_000, T0 + 3000);
    expect(t.state).toBe('running');
    expect(t.endAt).toBe(T0 + 3000 + 300_000);
    expect(t.firedAt).toBeUndefined();
  });

  it('re-armed timer logs only the new segment (no double count)', () => {
    const done = advance(countdown('x', 120_000, T0), T0 + 120_000).timer;
    const again = extend(done, 60_000, T0 + 200_000);
    const { completed } = advance(again, T0 + 260_000);
    expect(completed[0].activeMs).toBe(60_000);
    expect(completed[0].start).toBe(T0 + 200_000);
  });

  it('advance is a no-op when not due', () => {
    const t = countdown('x', 60_000, T0);
    const r = advance(t, T0 + 1000);
    expect(r.timer).toBe(t);
    expect(r.completed).toHaveLength(0);
  });
});

describe('pomodoro', () => {
  it('builds work/break steps with a long break at the end', () => {
    const t = pomodoro('p', cfg, T0);
    expect(t.steps).toHaveLength(8);
    expect(t.steps[7].label).toBe('長い休憩');
  });

  it('auto-advance chains from previous endAt without drift', () => {
    const t = pomodoro('p', cfg, T0);
    const late = T0 + 25 * 60_000 + 7_000; // woke up 7s late
    const { timer, completed } = advance(t, late);
    expect(completed).toHaveLength(1);
    expect(timer.stepIndex).toBe(1);
    expect(timer.endAt).toBe(T0 + 30 * 60_000);
    expect(timer.firedAt).toBeUndefined();
  });

  it('catches up across several steps after sleep', () => {
    const t = pomodoro('p', cfg, T0);
    const { timer, completed } = advance(t, T0 + 61 * 60_000);
    // 0-25 work, 25-30 break, 30-55 work, 55-60 break, 60-85 work
    expect(completed.map((c) => c.stepIndex)).toEqual([0, 1, 2, 3]);
    expect(timer.stepIndex).toBe(4);
    expect(timer.endAt).toBe(T0 + 85 * 60_000);
  });

  it('without auto-advance pauses at the next step', () => {
    const t = pomodoro('p', { ...cfg, autoAdvance: false }, T0);
    const { timer } = advance(t, T0 + 25 * 60_000);
    expect(timer.state).toBe('paused');
    expect(timer.stepIndex).toBe(1);
    expect(remainingMs(timer, T0 + 99 * 60_000)).toBe(5 * 60_000);
  });

  it('skip logs the partial work and starts the next step now', () => {
    const t = pomodoro('p', cfg, T0);
    const { timer, partial } = skip(t, T0 + 10 * 60_000);
    expect(partial?.activeMs).toBe(10 * 60_000);
    expect(timer.stepIndex).toBe(1);
    expect(timer.endAt).toBe(T0 + 15 * 60_000);
  });

  it('restart keeps id', () => {
    const t = pomodoro('p', cfg, T0);
    const r = restart(advance(t, T0 + 30 * 60_000).timer, T0 + 40 * 60_000);
    expect(r.id).toBe(t.id);
    expect(r.stepIndex).toBe(0);
  });
});

describe('interval', () => {
  it('omits the trailing rest and marks rests as breaks', () => {
    const t = interval('hiit', 40, 20, 3, T0);
    expect(t.steps.map((s) => s.kind)).toEqual(['work', 'break', 'work', 'break', 'work']);
  });

  it('short work steps are not logged as sessions', () => {
    const { completed } = advance(interval('hiit', 40, 20, 1, T0), T0 + 40_000);
    expect(isLoggable(completed[0])).toBe(false);
  });
});

describe('saved timers (specs)', () => {
  it('timers of a set share the same start instant and keep their spec', () => {
    const specs = [
      { type: 'countdown', label: 'パスタ', minutes: 9 },
      { type: 'countdown', label: '', minutes: 3 },
      { type: 'stopwatch', label: '' },
    ] as const;
    const ts = specs.map((s) => timerFromSpec(s, T0, cfg));
    expect(ts.map((t) => t.createdAt)).toEqual([T0, T0, T0]);
    expect(ts[0].endAt).toBe(T0 + 9 * 60_000);
    expect(ts[1].label).toBe('3分タイマー');
    expect(ts[2].label).toBe('ストップウォッチ');
    expect(new Set(ts.map((t) => t.id)).size).toBe(3);
    expect(ts[0].spec).toEqual(specs[0]);
  });

  it('restart keeps the spec', () => {
    const t = timerFromSpec({ type: 'countdown', label: 'x', minutes: 1 }, T0, cfg);
    expect(restart(t, T0 + 1).spec).toEqual(t.spec);
  });

  it('recovers specs from timers without one', () => {
    expect(specOfTimer(countdown('茶', 3 * 60_000, T0))).toEqual({ type: 'countdown', label: '茶', minutes: 3 });
    expect(specOfTimer(interval('hiit', 40, 20, 8, T0))).toEqual({ type: 'interval', label: 'hiit', workSec: 40, restSec: 20, rounds: 8 });
    expect(specOfTimer(pomodoro('p', cfg, T0))).toEqual({ type: 'pomodoro', label: 'p' });
  });

  it('sameSpec ignores property order and default labels', () => {
    expect(sameSpec({ type: 'countdown', label: '', minutes: 5 }, { minutes: 5, label: '5分タイマー', type: 'countdown' } as never)).toBe(true);
    expect(sameSpec({ type: 'countdown', label: '', minutes: 5 }, { type: 'countdown', label: '', minutes: 6 })).toBe(false);
  });

  it('clamps absurd specs so starting never hangs', () => {
    const t = timerFromSpec({ type: 'interval', label: '', workSec: 10, restSec: 5, rounds: 1e9 }, T0, cfg);
    expect(t.steps.filter((s) => s.kind === 'work')).toHaveLength(99);
    expect(sanitizeSpec({ type: 'countdown', label: '', minutes: NaN })).toMatchObject({ minutes: 5 });
  });

  it('summaries', () => {
    expect(specSummary({ type: 'countdown', label: '', minutes: 120 })).toBe('2時間');
    expect(specSummary({ type: 'interval', label: '', workSec: 40, restSec: 20, rounds: 8 })).toBe('40秒/20秒×8');
  });
});

describe('stopwatch', () => {
  it('accumulates across pauses and records laps', () => {
    let t = stopwatch('sw', T0);
    t = pause(t, T0 + 5000);
    t = resume(t, T0 + 10_000);
    t = lap(t, T0 + 12_000);
    expect(t.laps).toEqual([7000]);
    expect(isDue(t, T0 + 1e9)).toBe(false);
    const { timer, partial } = stop(t, T0 + 15_000);
    expect(timer.state).toBe('done');
    expect(partial?.activeMs).toBe(10_000);
  });
});

describe('displayRemainingMs', () => {
  it('shows the set length of a stopped countdown instead of 0:00', () => {
    const t = countdown('資料', 25 * 60_000, 1_000);
    expect(displayRemainingMs(stop(t, 61_000).timer, 61_000)).toBe(25 * 60_000);
    expect(displayRemainingMs(t, 61_000)).toBe(24 * 60_000);
  });
});
