/** Write operations. UI calls these; reads go through useLiveQuery. */
import { db } from './db';
import { idleWithin } from './idle';
import { undoable, undoableEntry } from './history';
import type { Block, PlaySession, Task, Timer, TimerPreset, TimerSpec } from './types';
import { newId } from '../lib/id';
import { addDays, atMinute, dayStart, localTz, MIN } from '../lib/time';
import type { Parsed } from '../lib/nlparse';
import { type CompletedStep, isLoggable } from '../features/timer/engine';
import { dismissAutoPlay, isAutoPlayId, undismissAutoPlay } from '../features/pet/detectStore';

// Schedule writes (tasks / blocks / recurrences) are recorded for global Undo via `undoable`.
// Functions return the undo entry where the UI offers a "元に戻す" toast for that exact step.

// ---------- tasks ----------

export async function createTask(init: Partial<Task> & { title: string }): Promise<Task> {
  const now = Date.now();
  const estimateMin = Math.min(24 * 60, Math.max(1, Math.round(init.estimateMin ?? 30)));
  const task: Task = {
    id: newId(),
    tags: [],
    importance: 2,
    energy: 'mid',
    status: 'inbox',
    createdAt: now,
    updatedAt: now,
    ...init,
    // Same bounds as the task editor; a chunk never exceeds the estimate.
    estimateMin,
    minChunkMin: Math.min(estimateMin, Math.max(1, Math.round(init.minChunkMin ?? 15))),
  };
  await undoable('タスクを追加', () => db.tasks.add(task));
  return task;
}

export async function updateTask(id: string, patch: Partial<Task>) {
  await undoable('タスクを変更', () => db.tasks.update(id, { ...patch, updatedAt: Date.now() }));
}

export async function deleteTask(id: string) {
  const [, entry] = await undoableEntry('タスクを削除', async () => {
    await db.blocks.where('taskId').equals(id).modify({ taskId: undefined });
    await db.tasks.delete(id);
  });
  return entry;
}

/** Returns the undo entry (null if nothing changed). */
export async function toggleTaskDone(task: Task) {
  // Re-read inside the transaction so a stale UI copy never decides the new status.
  const [, entry] = await undoableEntry(task.status === 'done' ? 'タスクを未完了に戻す' : 'タスクを完了', async () => {
    const cur = await db.tasks.get(task.id);
    if (!cur) return;
    let status: Task['status'] = 'done';
    if (cur.status === 'done') {
      const planned = await db.blocks.where('taskId').equals(cur.id).count();
      status = planned ? 'planned' : 'inbox';
    }
    await db.tasks.update(cur.id, { status, updatedAt: Date.now() });
  });
  return entry;
}

/** Shutdown: move an unfinished task back to the inbox / drop it (its future blocks are removed). */
export async function settleTask(id: string, to: 'inbox' | 'dropped' | 'tomorrow', tomorrowStart?: number) {
  const label = to === 'dropped' ? 'タスクをやめる' : to === 'inbox' ? 'タスクをInboxへ戻す' : 'タスクを明日へ';
  const [, entry] = await undoableEntry(label, async () => {
    const t = await db.tasks.get(id);
    if (!t) return;
    const now = Date.now();
    // Remaining time for this task: future blocks go, an in-progress block ends now.
    const rest = await db.blocks
      .where('taskId')
      .equals(id)
      .filter((b) => b.end > now)
      .toArray();
    for (const b of rest) {
      if (b.start < now) await db.blocks.update(b.id, { end: now });
      else await db.blocks.delete(b.id);
    }
    if (to === 'tomorrow' && tomorrowStart != null) {
      await addBlock({ title: t.title, taskId: t.id, start: tomorrowStart, end: tomorrowStart + t.estimateMin * MIN });
      await db.tasks.update(id, { status: 'planned', updatedAt: now });
    } else {
      await db.tasks.update(id, { status: to === 'dropped' ? 'dropped' : 'inbox', updatedAt: now });
    }
  });
  return entry;
}

// ---------- blocks ----------

type BlockInit = Omit<Block, 'id' | 'tz' | 'source' | 'kind'> & Partial<Block>;

/** Inside a transaction: add a block and mark its task planned. */
async function addBlock(init: BlockInit): Promise<Block> {
  const block: Block = { id: newId(), tz: localTz(), source: 'user', kind: 'flex', ...init };
  await db.blocks.add(block);
  if (block.taskId) {
    const task = await db.tasks.get(block.taskId);
    if (task && task.status === 'inbox') await db.tasks.update(task.id, { status: 'planned', updatedAt: Date.now() });
  }
  return block;
}

export async function createBlock(init: BlockInit): Promise<Block> {
  return undoable('予定を追加', () => addBlock(init));
}

export async function updateBlock(id: string, patch: Partial<Block>, label = '予定を変更') {
  await undoable(label, () => db.blocks.update(id, patch), { coalesce: `upd:${id}:${Object.keys(patch).join()}` });
}

/**
 * Move/resize relative to the *stored* block (not possibly-stale UI state),
 * so rapid key repeats compose correctly. End never goes below start + minMs.
 * Rapid repeats coalesce into one undo step.
 */
export async function nudgeBlock(id: string, dStart: number, dEnd: number, minMs = 15 * MIN) {
  await undoable(
    dStart ? '予定を移動' : '予定の長さを変更',
    async () => {
      const b = await db.blocks.get(id);
      if (!b) return;
      const start = b.start + dStart;
      const end = Math.max(start + minMs, b.end + dEnd);
      await db.blocks.update(id, { start, end });
    },
    { coalesce: `nudge:${id}:${dStart ? 'move' : 'size'}` },
  );
}

/** Set absolute times (drag in week view). */
export async function setBlockTimes(id: string, start: number, end: number) {
  await undoable('予定を移動', () => db.blocks.update(id, { start, end }));
}

export async function toggleBlockKind(id: string) {
  await undoable('固定の切替', async () => {
    const b = await db.blocks.get(id);
    if (b) await db.blocks.update(id, { kind: b.kind === 'hard' ? 'flex' : 'hard' });
  });
}

/** Delete one block (for an occurrence of a series: only this date, recorded as an exception). */
export async function deleteBlock(id: string) {
  const [, entry] = await undoableEntry('予定を削除', async () => {
    const block = await db.blocks.get(id);
    if (!block) return;
    await db.blocks.delete(id);
    if (block.recurrenceId && block.occ) {
      const r = await db.recurrences.get(block.recurrenceId);
      if (r && !r.exdates.includes(block.occ)) await db.recurrences.update(r.id, { exdates: [...r.exdates, block.occ] });
    }
    if (block.taskId) {
      const rest = await db.blocks.where('taskId').equals(block.taskId).count();
      const task = await db.tasks.get(block.taskId);
      if (!rest && task?.status === 'planned') await db.tasks.update(task.id, { status: 'inbox', updatedAt: Date.now() });
    }
  });
  return entry;
}

/** Schedule a task on the timeline at the given time. */
export async function scheduleTask(task: Task, start: number) {
  return undoable('タスクを配置', () => addBlock({ title: task.title, taskId: task.id, start, end: start + task.estimateMin * MIN }));
}

/** Like scheduleTask, but returns the undo entry (for a toast with 元に戻す). */
export async function placeTask(task: Task, start: number) {
  return undoableEntry('タスクを配置', () => addBlock({ title: task.title, taskId: task.id, start, end: start + task.estimateMin * MIN }));
}

/** Move several blocks at once (push-down); returns the undo entry (null if nothing changed). */
export async function moveBlocks(label: string, moves: { id: string; start: number; end: number }[], extra?: { id: string; end: number }) {
  const [, entry] = await undoableEntry(label, async () => {
    if (extra) await db.blocks.update(extra.id, { end: extra.end });
    for (const m of moves) await db.blocks.update(m.id, { start: m.start, end: m.end });
  });
  return entry;
}

export interface PlanApply {
  moves: { blockId: string; prev: { start: number; end: number }; start: number; end: number }[];
  creates: { taskId: string; title: string; start: number; end: number }[];
}

/**
 * Apply (part of) an auto-schedule proposal as one undo step. Items whose block / task
 * changed since the proposal was made are skipped (counted in `skipped`).
 */
export async function applyPlan(p: PlanApply) {
  let applied = 0;
  let skipped = 0;
  const [, entry] = await undoableEntry('おまかせ配置', async () => {
    for (const m of p.moves) {
      const b = await db.blocks.get(m.blockId);
      if (!b || b.start !== m.prev.start || b.end !== m.prev.end) {
        skipped++;
        continue;
      }
      await db.blocks.update(m.blockId, { start: m.start, end: m.end });
      applied++;
    }
    for (const c of p.creates) {
      const t = await db.tasks.get(c.taskId);
      if (!t || t.status === 'done' || t.status === 'dropped') {
        skipped++;
        continue;
      }
      await addBlock({ title: c.title, taskId: c.taskId, start: c.start, end: c.end, source: 'auto' });
      applied++;
    }
  });
  return { entry, applied, skipped };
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
  // A date without a time (「明日」「12/10」) is the task's deadline, at the end of that day.
  const hasDate = !!p.date || p.dayOffset != null;
  const task = await createTask({
    title: p.title,
    tags: p.tags,
    importance: p.importance ?? 2,
    estimateMin: p.durationMin ?? 30,
    deadline: hasDate ? atMinute(resolveDay(p, viewDay), 23 * 60 + 59) : undefined,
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

/**
 * Log completed steps as TimerSessions (game timers: as PlaySessions, never focus).
 * Must run inside a transaction covering sessions + plays + tasks.
 */
export async function logSteps(t: Timer, steps: CompletedStep[]) {
  const loggable = steps.filter(isLoggable);
  if (!loggable.length) return;
  if (t.purpose === 'play') {
    await db.plays.bulkAdd(loggable.map((c) => ({ id: newId(), timerId: t.id, start: c.start, end: c.end, activeMs: c.activeMs, source: 'timer' as const })));
    return;
  }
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
      // Idle time the user chose to exclude while this step ran (see db/idle.ts).
      idleMs: Math.min(c.activeMs, idleWithin(t, c.start, c.end)),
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
  return db.transaction('rw', [db.timers, db.sessions, db.plays, db.tasks], async () => {
    const t = await db.timers.get(id);
    if (!t) return undefined;
    const r = fn(t, Date.now());
    const next = 'timer' in r ? r.timer : r;
    await db.timers.put(next);
    if ('timer' in r && r.partial) await logSteps(next, [r.partial]);
    return next;
  });
}

// ---------- game time (DESIGN.md 3.6) ----------
// Not in the global Undo history: the pet dialog offers its own 元に戻す for these.

/** Record game time played outside a timer. Counted for today (it never starts before today). */
export async function addPlay(minutes: number, now = Date.now()): Promise<PlaySession> {
  const ms = Math.round(Math.min(720, Math.max(1, minutes))) * MIN;
  const play: PlaySession = { id: newId(), start: Math.max(dayStart(now), now - ms), end: now, activeMs: ms, source: 'manual' };
  await db.plays.add(play);
  return play;
}

/** Delete a game record; returns it so it can be put back. */
export async function deletePlay(id: string): Promise<PlaySession | undefined> {
  return db.transaction('rw', db.plays, async () => {
    const p = await db.plays.get(id);
    if (p) await db.plays.delete(id);
    // An auto record would come back with the next sync from Tempo Watch: remember it was deleted.
    if (p && isAutoPlayId(p.id)) dismissAutoPlay(p.id);
    return p;
  });
}

export async function restorePlay(p: PlaySession) {
  await db.plays.put(p);
  if (isAutoPlayId(p.id)) undismissAutoPlay(p.id);
}
