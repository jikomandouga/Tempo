/** Write operations. UI calls these; reads go through useLiveQuery. */
import { db } from './db';
import type { Block, Task, Timer, TimerPreset, TimerSpec } from './types';
import { newId } from '../lib/id';
import { addDays, atMinute, dayStart, localTz, MIN } from '../lib/time';
import type { Parsed } from '../lib/nlparse';
import { type CompletedStep, isLoggable } from '../features/timer/engine';

// ---------- tasks ----------

export async function createTask(init: Partial<Task> & { title: string }): Promise<Task> {
  const now = Date.now();
  const task: Task = {
    id: newId(),
    tags: [],
    importance: 2,
    energy: 'mid',
    estimateMin: 30,
    minChunkMin: 15,
    status: 'inbox',
    createdAt: now,
    updatedAt: now,
    ...init,
  };
  await db.tasks.add(task);
  return task;
}

export async function updateTask(id: string, patch: Partial<Task>) {
  await db.tasks.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deleteTask(id: string) {
  await db.transaction('rw', db.tasks, db.blocks, async () => {
    await db.blocks.where('taskId').equals(id).modify({ taskId: undefined });
    await db.tasks.delete(id);
  });
}

export async function toggleTaskDone(task: Task) {
  // Re-read inside the transaction so a stale UI copy never decides the new status.
  await db.transaction('rw', db.tasks, db.blocks, async () => {
    const cur = await db.tasks.get(task.id);
    if (!cur) return;
    let status: Task['status'] = 'done';
    if (cur.status === 'done') {
      const planned = await db.blocks.where('taskId').equals(cur.id).count();
      status = planned ? 'planned' : 'inbox';
    }
    await db.tasks.update(cur.id, { status, updatedAt: Date.now() });
  });
}

// ---------- blocks ----------

export async function createBlock(init: Omit<Block, 'id' | 'tz' | 'source' | 'kind'> & Partial<Block>): Promise<Block> {
  const block: Block = { id: newId(), tz: localTz(), source: 'user', kind: 'flex', ...init };
  await db.transaction('rw', db.blocks, db.tasks, async () => {
    await db.blocks.add(block);
    if (block.taskId) {
      const task = await db.tasks.get(block.taskId);
      if (task && task.status === 'inbox') await db.tasks.update(task.id, { status: 'planned', updatedAt: Date.now() });
    }
  });
  return block;
}

export async function updateBlock(id: string, patch: Partial<Block>) {
  await db.blocks.update(id, patch);
}

/**
 * Move/resize relative to the *stored* block (not possibly-stale UI state),
 * so rapid key repeats compose correctly. End never goes below start + minMs.
 */
export async function nudgeBlock(id: string, dStart: number, dEnd: number, minMs = 15 * MIN) {
  await db.transaction('rw', db.blocks, async () => {
    const b = await db.blocks.get(id);
    if (!b) return;
    const start = b.start + dStart;
    const end = Math.max(start + minMs, b.end + dEnd);
    await db.blocks.update(id, { start, end });
  });
}

export async function toggleBlockKind(id: string) {
  await db.transaction('rw', db.blocks, async () => {
    const b = await db.blocks.get(id);
    if (b) await db.blocks.update(id, { kind: b.kind === 'hard' ? 'flex' : 'hard' });
  });
}

export async function deleteBlock(id: string) {
  await db.transaction('rw', db.blocks, db.tasks, async () => {
    const block = await db.blocks.get(id);
    await db.blocks.delete(id);
    if (block?.taskId) {
      const rest = await db.blocks.where('taskId').equals(block.taskId).count();
      const task = await db.tasks.get(block.taskId);
      if (!rest && task?.status === 'planned') await db.tasks.update(task.id, { status: 'inbox', updatedAt: Date.now() });
    }
  });
}

/** Schedule a task on the timeline at the given time. */
export async function scheduleTask(task: Task, start: number) {
  return createBlock({ title: task.title, taskId: task.id, start, end: start + task.estimateMin * MIN });
}

// ---------- quick input ----------

export function resolveDay(p: Parsed, viewDay: number, now = Date.now()): number {
  if (p.date) {
    if (p.date.year) return new Date(p.date.year, p.date.month - 1, p.date.day).getTime();
    // No year: this year, or next year if that date is more than ~30 days in the past.
    const y = new Date(now).getFullYear();
    let d = new Date(y, p.date.month - 1, p.date.day).getTime();
    if (d < addDays(dayStart(now), -30)) d = new Date(y + 1, p.date.month - 1, p.date.day).getTime();
    return d;
  }
  if (p.dayOffset != null) return addDays(dayStart(now), p.dayOffset);
  return viewDay;
}

export type QuickResult = { kind: 'block'; block: Block } | { kind: 'task'; task: Task };

/** Time given → block on the timeline. Otherwise → task in the inbox. */
export async function createFromParsed(p: Parsed, viewDay: number): Promise<QuickResult | null> {
  if (p.startMin != null) {
    const day = resolveDay(p, viewDay);
    const start = atMinute(day, p.startMin); // wall-clock time the user typed
    let end = p.endMin != null ? atMinute(day, p.endMin) : start + (p.durationMin ?? 30) * MIN;
    // A DST jump can make the wall-clock end land before start: fall back to the intended length.
    if (end <= start) end = start + Math.max(15, p.endMin != null ? p.endMin - p.startMin : (p.durationMin ?? 30)) * MIN;
    const block = await createBlock({ title: p.title || '予定', start, end, kind: p.hard ? 'hard' : 'flex' });
    return { kind: 'block', block };
  }
  if (!p.title) return null;
  const task = await createTask({
    title: p.title,
    tags: p.tags,
    importance: p.importance ?? 2,
    estimateMin: p.durationMin ?? 30,
  });
  return { kind: 'task', task };
}

// ---------- timers ----------

export async function addTimer(t: Timer) {
  await db.timers.add(t);
}

/** Add several timers atomically (a set starts all-or-nothing). */
export async function addTimers(ts: Timer[]) {
  await db.timers.bulkAdd(ts);
}

// ---------- saved timers ----------

export async function createPreset(name: string, items: TimerSpec[]): Promise<TimerPreset> {
  const now = Date.now();
  const preset: TimerPreset = { id: newId(), name: name.trim() || '保存したタイマー', items, order: now, createdAt: now };
  await db.presets.add(preset);
  return preset;
}

/**
 * Save unless an equivalent preset exists (same timers, in any order).
 * Check + insert run in one transaction, so double clicks or other tabs can't create duplicates.
 */
export async function createPresetUnique(
  name: string,
  items: TimerSpec[],
  keyOf: (s: TimerSpec) => string,
): Promise<{ preset: TimerPreset; duplicate: boolean }> {
  const sig = items.map(keyOf).sort().join('\n');
  return db.transaction('rw', db.presets, async () => {
    const all = await db.presets.toArray();
    const dup = all.find((p) => p.items.length === items.length && p.items.map(keyOf).sort().join('\n') === sig);
    if (dup) return { preset: dup, duplicate: true };
    return { preset: await createPreset(name, items), duplicate: false };
  });
}

export async function restorePreset(p: TimerPreset) {
  await db.presets.put(p);
}

export async function renamePreset(id: string, name: string) {
  const n = name.trim();
  if (n) await db.presets.update(id, { name: n });
}

export async function deletePreset(id: string) {
  await db.presets.delete(id);
}

export async function touchPreset(id: string) {
  await db.presets.update(id, { lastUsedAt: Date.now() });
}

export async function removeTimer(id: string) {
  await db.timers.delete(id);
}

/** Log completed steps as TimerSessions. Must run inside a transaction covering sessions + tasks. */
export async function logSteps(t: Timer, steps: CompletedStep[]) {
  const loggable = steps.filter(isLoggable);
  if (!loggable.length) return;
  const task = t.taskId ? await db.tasks.get(t.taskId) : undefined;
  await db.sessions.bulkAdd(
    loggable.map((c) => ({
      id: newId(),
      timerId: t.id,
      taskId: t.taskId,
      label: t.label,
      tags: task?.tags ?? [],
      start: c.start,
      end: c.end,
      activeMs: c.activeMs,
      idleMs: 0,
      estimateMin: task?.estimateMin,
    })),
  );
}

/**
 * Apply a pure engine transition atomically. The function receives the latest
 * stored timer (so concurrent tabs never overwrite each other with stale state).
 */
export async function mutateTimer(
  id: string,
  fn: (t: Timer, now: number) => Timer | { timer: Timer; partial?: CompletedStep },
): Promise<Timer | undefined> {
  return db.transaction('rw', db.timers, db.sessions, db.tasks, async () => {
    const t = await db.timers.get(id);
    if (!t) return undefined;
    const r = fn(t, Date.now());
    const next = 'timer' in r ? r.timer : r;
    await db.timers.put(next);
    if ('timer' in r && r.partial) await logSteps(next, [r.partial]);
    return next;
  });
}
