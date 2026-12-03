import { describe, expect, it } from 'vitest';
import type { Block, Task } from '../../db/types';
import { DEFAULT_SETTINGS } from '../../db/settings';
import { addDays, atMinute, HOUR, MIN } from '../../lib/time';
import { planSchedule, pushDown, subtract } from './planner';
import { computeFactors, factorFor } from './estimate';

// A Monday.
const MON = new Date(2027, 0, 4).getTime();
const at = (d: number, h: number) => atMinute(d, h * 60);

const task = (id: string, p: Partial<Task> = {}): Task => ({
  id,
  title: id,
  tags: [],
  importance: 2,
  energy: 'mid',
  estimateMin: 60,
  minChunkMin: 30,
  status: 'inbox',
  createdAt: 0,
  updatedAt: 0,
  ...p,
});
const block = (id: string, s: number, e: number, p: Partial<Block> = {}): Block => ({ id, title: id, start: s, end: e, tz: 'x', kind: 'flex', source: 'user', ...p });

const base = {
  now: at(MON, 8),
  from: MON,
  to: addDays(MON, 1),
  work: DEFAULT_SETTINGS.workHours,
  energy: DEFAULT_SETTINGS.energyProfile,
  factor: () => 1,
};

describe('planner', () => {
  it('subtracts busy intervals', () => {
    expect(subtract([{ s: 0, e: 100 * MIN }], [{ s: 30 * MIN, e: 60 * MIN }])).toEqual([
      { s: 0, e: 30 * MIN },
      { s: 60 * MIN, e: 100 * MIN },
    ]);
  });

  it('places tasks in work hours around hard blocks, high priority first', () => {
    const r = planSchedule({
      ...base,
      blocks: [block('mtg', at(MON, 9), at(MON, 10), { kind: 'hard' })],
      tasks: [task('low', { importance: 1 }), task('high', { importance: 3, energy: 'high' })],
    });
    const high = r.changes.find((c) => c.taskId === 'high')!;
    expect(high.start).toBe(at(MON, 10)); // first free high-energy slot
    for (const c of r.changes) expect(c.start >= at(MON, 9) && c.end <= at(MON, 18)).toBe(true);
    expect(r.overflow).toEqual([]);
  });

  it('keeps non-conflicting flex blocks and moves colliding ones', () => {
    const r = planSchedule({
      ...base,
      blocks: [block('hard', at(MON, 13), at(MON, 14), { kind: 'hard' }), block('ok', at(MON, 10), at(MON, 11)), block('clash', at(MON, 13), at(MON, 13.5))],
      tasks: [],
    });
    expect(r.changes.map((c) => (c.kind === 'move' ? c.blockId : c.key))).toEqual(['clash']);
    const mv = r.changes[0];
    expect(mv.start).toBe(at(MON, 12.5)); // nearest free spot to its original 13:00
  });

  it('a displaced block never snaps back into a hard block that ends off the grid', () => {
    const r = planSchedule({
      ...base,
      blocks: [
        block('mtg', at(MON, 9), at(MON, 10) + 5 * MIN, { kind: 'hard' }),
        block('hard2', at(MON, 10) + 44 * MIN, at(MON, 18), { kind: 'hard' }),
        // Collides with hard2; the only room is 10:05-10:44.
        block('flex', at(MON, 10) + 10 * MIN, at(MON, 10) + 45 * MIN),
      ],
      tasks: [],
    });
    const mv = r.changes.find((c) => c.kind === 'move')!;
    expect(mv.start).toBeGreaterThanOrEqual(at(MON, 10) + 5 * MIN);
    expect(mv.end).toBeLessThanOrEqual(at(MON, 10) + 44 * MIN);
  });

  it('splits by min chunk and reports overflow', () => {
    const r = planSchedule({
      ...base,
      now: at(MON, 16),
      blocks: [block('h', at(MON, 17), at(MON, 17.5), { kind: 'hard' })],
      tasks: [task('big', { estimateMin: 180, minChunkMin: 30 })],
    });
    const parts = r.changes.filter((c) => c.taskId === 'big');
    expect(parts.map((p) => [p.start, p.end])).toEqual([
      [at(MON, 16), at(MON, 17)],
      [at(MON, 17.5), at(MON, 18)],
    ]);
    expect(r.overflow[0]).toMatchObject({ taskId: 'big', minutes: 90 });
  });

  it('never leaves a remainder smaller than min chunk', () => {
    const r = planSchedule({ ...base, now: at(MON, 17.25), tasks: [task('t', { estimateMin: 60, minChunkMin: 30 })], blocks: [] });
    // 45 min free: placing 45 would leave 15 < 30, so only 30 is placed.
    expect(r.changes[0].end - r.changes[0].start).toBe(30 * MIN);
    expect(r.overflow[0].minutes).toBe(30);
  });

  it('skips tasks already scheduled in the future and warns about deadlines', () => {
    const r = planSchedule({
      ...base,
      now: at(MON, 17),
      blocks: [block('b', addDays(MON, 3), addDays(MON, 3) + HOUR, { taskId: 'sched' })],
      tasks: [task('sched', { status: 'planned' }), task('due', { estimateMin: 120, deadline: at(MON, 18) })],
    });
    expect(r.changes.some((c) => c.taskId === 'sched')).toBe(false);
    expect(r.warnings.map((w) => w.taskId)).toEqual(['due']);
  });

  it('a task scheduled between now and the planned range is not duplicated', () => {
    const tue = addDays(MON, 1);
    const r = planSchedule({
      ...base,
      now: at(MON, 8),
      from: tue,
      to: addDays(tue, 1),
      blocks: [block('today', at(MON, 15), at(MON, 16), { taskId: 'x' })],
      tasks: [task('x', { status: 'planned' })],
    });
    expect(r.changes).toEqual([]);
  });

  it('applies the estimate factor', () => {
    const r = planSchedule({ ...base, factor: () => 1.5, tasks: [task('t', { estimateMin: 40 })], blocks: [] });
    expect(r.changes[0].end - r.changes[0].start).toBe(60 * MIN); // 40×1.5 = 60
  });
});

describe('pushDown', () => {
  it('cascades flex blocks and jumps over hard ones', () => {
    const bs = [
      block('cur', at(MON, 9), at(MON, 10)),
      block('a', at(MON, 10), at(MON, 10.5)),
      block('hard', at(MON, 11), at(MON, 12), { kind: 'hard' }),
      block('b', at(MON, 12), at(MON, 12.5)),
      block('far', at(MON, 15), at(MON, 16)),
    ];
    const r = pushDown(bs, 'cur', at(MON, 10.75), addDays(MON, 1));
    expect(r.moves).toEqual([
      { id: 'a', start: at(MON, 12), end: at(MON, 12.5) },
      { id: 'b', start: at(MON, 12.5), end: at(MON, 13) },
    ]);
    expect(r.hitsHard).toBe(false);
    expect(pushDown(bs, 'cur', at(MON, 11.5), addDays(MON, 1)).hitsHard).toBe(true);
  });

  it('respects a fixed block that started before the extended one', () => {
    const bs = [
      block('hard', at(MON, 8.5), at(MON, 10.5), { kind: 'hard' }),
      block('cur', at(MON, 9), at(MON, 10)), // overlapping a fixed one already
      block('a', at(MON, 10), at(MON, 10.5)),
    ];
    const r = pushDown(bs, 'cur', at(MON, 10.25), addDays(MON, 1));
    expect(r.hitsHard).toBe(true);
    expect(r.moves).toEqual([{ id: 'a', start: at(MON, 10.5), end: at(MON, 11) }]);
  });

  it('does not push past the end of the day', () => {
    const bs = [block('cur', at(MON, 22), at(MON, 23)), block('late', at(MON, 23), at(MON, 23.75))];
    const r = pushDown(bs, 'cur', at(MON, 23.5), addDays(MON, 1));
    expect(r.moves).toEqual([]);
    expect(r.overflow).toEqual(['late']);
  });

  it('low-energy tasks can start at an energy boundary inside a long gap', () => {
    const r = planSchedule({ ...base, tasks: [task('dull', { energy: 'low', estimateMin: 60 })], blocks: [] });
    expect(r.changes[0].start).toBe(at(MON, 12));
  });
});

describe('estimate factors', () => {
  it('uses tag factors only with enough samples, taking the max', () => {
    const tasks: Task[] = [];
    const sessions = [];
    for (let i = 0; i < 5; i++) {
      tasks.push(task(`d${i}`, { status: 'done', tags: ['doc'], estimateMin: 60, updatedAt: i }));
      sessions.push({ id: `s${i}`, timerId: 'x', taskId: `d${i}`, label: '', tags: ['doc'], start: 0, end: 0, activeMs: 90 * MIN, idleMs: 0 });
    }
    const f = computeFactors(tasks, sessions);
    expect(factorFor(f, { tags: ['doc'] })).toBeCloseTo(1.5);
    expect(factorFor(f, { tags: ['other'] })).toBeCloseTo(1.5); // global (5 samples)
    const few = computeFactors(tasks.slice(0, 2), sessions.slice(0, 2));
    expect(factorFor(few, { tags: ['doc'] })).toBe(1);
  });

  it('one outlier moves the factor but does not peg it', () => {
    const tasks: Task[] = [];
    const sessions = [];
    for (let i = 0; i < 6; i++) {
      tasks.push(task(`d${i}`, { status: 'done', estimateMin: 60 }));
      // five on-estimate tasks, then one with a forgotten 16-hour timer
      sessions.push({ id: `s${i}`, timerId: 'x', taskId: `d${i}`, label: '', tags: [], start: i, end: i, activeMs: (i < 5 ? 60 : 960) * MIN, idleMs: 0 });
    }
    expect(computeFactors(tasks, sessions).global.ratio).toBeCloseTo(1.3);
  });
});
