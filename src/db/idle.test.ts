import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { excludeIdle, idleImpactMs, mergeSpans, revertIdle, runningPart } from './idle';
import { logSteps } from './actions';
import type { Timer, TimerSession } from './types';

const MIN = 60_000;
const T0 = new Date(2026, 11, 3, 10).getTime();

const timer = (over: Partial<Timer> = {}): Timer => ({
  id: 'tm',
  type: 'stopwatch',
  label: '作業',
  state: 'running',
  createdAt: T0,
  steps: [{ label: '計測', durationMs: 0, kind: 'work' }],
  stepIndex: 0,
  autoAdvance: false,
  stepStartedAt: T0,
  resumedAt: T0,
  elapsedMs: 0,
  laps: [],
  ...over,
});
const session = (over: Partial<TimerSession> = {}): TimerSession => ({
  id: 's1',
  timerId: 'old',
  label: '前の作業',
  tags: [],
  start: T0 - 30 * MIN,
  end: T0 + 10 * MIN,
  activeMs: 40 * MIN,
  idleMs: 0,
  ...over,
});

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('idle spans', () => {
  it('merges overlapping spans and clips to the running part (paused time is not idle)', () => {
    expect(mergeSpans([[5, 9], [1, 3], [2, 6]])).toEqual([[1, 9]]);
    expect(runningPart(timer({ resumedAt: T0 + 20 * MIN }), [T0, T0 + 30 * MIN])).toEqual([T0 + 20 * MIN, T0 + 30 * MIN]);
    expect(runningPart(timer({ state: 'paused' }), [T0, T0 + 30 * MIN])).toBeNull();
  });
});

describe('breaks', () => {
  it('being away during a Pomodoro break is not idle; work steps and stopwatches still are', () => {
    const steps = [
      { label: '集中', durationMs: 25 * MIN, kind: 'work' as const },
      { label: '休憩', durationMs: 15 * MIN, kind: 'break' as const },
    ];
    const span: [number, number] = [T0, T0 + 20 * MIN];
    expect(runningPart(timer({ type: 'pomodoro', steps, stepIndex: 1 }), span)).toBeNull();
    expect(runningPart(timer({ type: 'pomodoro', steps, stepIndex: 0 }), span)).toEqual(span);
    expect(runningPart(timer(), span)).toEqual(span);
  });
});

describe('excludeIdle', () => {
  it('subtracts from a session that ended during the idle span and from the running step when logged; undo restores both', async () => {
    await db.sessions.add(session());
    await db.timers.add(timer());
    const span: [number, number] = [T0 + 5 * MIN, T0 + 25 * MIN];
    expect(await idleImpactMs(span)).toBe(20 * MIN);

    const applied = await excludeIdle(span);
    expect((await db.sessions.get('s1'))?.idleMs).toBe(5 * MIN);

    // The running stopwatch is logged later: its step gets the remembered span.
    const t = (await db.timers.get('tm'))!;
    await db.transaction('rw', db.sessions, db.tasks, () =>
      logSteps(t, [{ step: t.steps[0], stepIndex: 0, start: T0, end: T0 + 40 * MIN, activeMs: 40 * MIN }]),
    );
    const logged = (await db.sessions.where('timerId').equals('tm').first())!;
    expect(logged.idleMs).toBe(20 * MIN);

    await revertIdle(applied);
    expect((await db.sessions.get('s1'))?.idleMs).toBe(0);
    expect((await db.sessions.get(logged.id))?.idleMs).toBe(0);
    expect((await db.timers.get('tm'))?.idleSpans).toEqual([]);
  });

  it('never subtracts more than the active time', async () => {
    await db.sessions.add(session({ activeMs: 3 * MIN }));
    await excludeIdle([T0 - 30 * MIN, T0 + 10 * MIN]);
    expect((await db.sessions.get('s1'))?.idleMs).toBe(3 * MIN);
  });
});
