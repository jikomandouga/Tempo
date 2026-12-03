/**
 * Auto-rescheduling (DESIGN.md 3.3). Pure: produces a proposal (moves / new blocks /
 * overflow); the user reviews the diff and applies all or part of it.
 *
 *  - Hard blocks, recurring blocks, past and in-progress blocks never move.
 *  - Future flex blocks stay where they are unless they collide (minimal change).
 *  - Displaced flex blocks + unscheduled tasks are placed greedily by priority
 *    (2·urgency + importance/3), each into the best free slot (energy fit, earliness,
 *    fits-whole, deadline), splitting tasks into chunks ≥ minChunk.
 *  - Anything that does not fit is reported as overflow, never silently dropped.
 */
import type { Block, Energy, Task } from '../../db/types';
import { addDays, atMinute, dayStart, HOUR, MIN, minuteOfDay } from '../../lib/time';

export interface WorkHours {
  fromMin: number;
  toMin: number;
  /** 0 = Sunday … 6 = Saturday */
  days: number[];
}
export interface EnergySpan {
  fromMin: number;
  toMin: number;
  level: Energy;
}

export interface PlanInput {
  now: number;
  /** Local midnight of the first day, and of the day after the last one. */
  from: number;
  to: number;
  work: WorkHours;
  energy: EnergySpan[];
  /** Every block that ends after `from` (tasks with a block after `to` count as scheduled). */
  blocks: Block[];
  tasks: Task[];
  factor: (t: Task) => number;
}

/** `group`: the chunks of one split task share it, so they are accepted/rejected together. */
export type PlanChange =
  | { kind: 'move'; key: string; group: string; blockId: string; taskId?: string; title: string; prev: { start: number; end: number }; start: number; end: number }
  | { kind: 'create'; key: string; group: string; taskId: string; title: string; start: number; end: number; part?: [number, number] };

export interface Overflow {
  key: string;
  title: string;
  taskId?: string;
  blockId?: string;
  minutes: number;
}
export interface Warning {
  taskId: string;
  title: string;
  message: string;
}
export interface PlanResult {
  changes: PlanChange[];
  overflow: Overflow[];
  warnings: Warning[];
}

type Slot = { s: number; e: number };
const STEP = 15 * MIN;
const ceilStep = (t: number) => Math.ceil(t / STEP) * STEP;
/** Minutes the planner reserves for a task (estimate × correction, in 15-minute steps). */
export const plannedMinutes = (estimateMin: number, factor: number) => ceilStep(Math.max(STEP, estimateMin * factor * MIN)) / MIN;
const LV: Record<Energy, number> = { low: 0, mid: 1, high: 2 };

export function energyAt(profile: EnergySpan[], t: number): Energy {
  const m = minuteOfDay(t);
  return profile.find((p) => m >= p.fromMin && m < p.toMin)?.level ?? 'mid';
}

/** Remove busy intervals from slots (both sorted by start). */
export function subtract(slots: Slot[], busy: Slot[]): Slot[] {
  let out = slots;
  for (const b of busy) {
    const next: Slot[] = [];
    for (const s of out) {
      if (b.e <= s.s || b.s >= s.e) next.push(s);
      else {
        if (b.s > s.s) next.push({ s: s.s, e: b.s });
        if (b.e < s.e) next.push({ s: b.e, e: s.e });
      }
    }
    out = next;
  }
  return out.filter((s) => s.e - s.s >= STEP).sort((a, b) => a.s - b.s);
}

const overlaps = (a: Slot, b: Slot) => a.s < b.e && b.s < a.e;

interface Item {
  key: string;
  title: string;
  taskId?: string;
  block?: Block;
  task?: Task;
  needMs: number;
  minChunkMs: number;
  energy: Energy;
  deadline?: number;
  score: number;
}

export function planSchedule(inp: PlanInput): PlanResult {
  const planStart = Math.max(inp.from, ceilStep(inp.now));
  const changes: PlanChange[] = [];
  const overflow: Overflow[] = [];
  const warnings: Warning[] = [];

  // 1. Working windows.
  let slots: Slot[] = [];
  for (let d = inp.from; d < inp.to; d = addDays(d, 1)) {
    if (!inp.work.days.includes(new Date(d).getDay())) continue;
    const s = Math.max(atMinute(d, inp.work.fromMin), planStart);
    const e = Math.min(atMinute(d, inp.work.toMin), inp.to);
    if (e - s >= STEP) slots.push({ s, e });
  }

  // 2. Which blocks stay put.
  const fixed: Slot[] = [];
  const movable: Block[] = [];
  for (const b of inp.blocks) {
    if (b.end <= planStart) continue;
    const pinned = b.kind === 'hard' || !!b.recurrenceId || b.start < planStart || b.start >= inp.to;
    if (pinned) fixed.push({ s: b.start, e: b.end });
    else movable.push(b);
  }
  const kept: Slot[] = [];
  const displaced: Block[] = [];
  for (const b of [...movable].sort((a, c) => a.start - c.start || a.end - c.end)) {
    const iv = { s: b.start, e: b.end };
    if (fixed.some((f) => overlaps(f, iv)) || kept.some((k) => overlaps(k, iv))) displaced.push(b);
    else kept.push(iv);
  }
  slots = subtract(slots, [...fixed, ...kept].sort((a, b) => a.s - b.s));

  // 3. What needs a place.
  const items: Item[] = displaced.map((b) => {
    const task = b.taskId ? inp.tasks.find((t) => t.id === b.taskId) : undefined;
    return {
      key: `b:${b.id}`,
      title: b.title || '予定',
      taskId: b.taskId,
      block: b,
      task,
      needMs: b.end - b.start,
      minChunkMs: b.end - b.start, // a displaced block moves as one piece
      energy: task?.energy ?? 'mid',
      deadline: task?.deadline,
      score: 100, // already planned once: re-place before new work
    };
  });
  const scheduled = new Set(inp.blocks.filter((b) => b.taskId && b.end > inp.now).map((b) => b.taskId!));
  for (const t of inp.tasks) {
    if (t.status === 'done' || t.status === 'dropped' || scheduled.has(t.id)) continue;
    const needMs = plannedMinutes(t.estimateMin, inp.factor(t)) * MIN;
    const slackH = t.deadline != null ? (t.deadline - planStart - needMs) / HOUR : Infinity;
    const urgency = t.deadline == null ? 0 : slackH <= 1 ? 1 : 1 / slackH;
    items.push({
      key: `t:${t.id}`,
      title: t.title,
      taskId: t.id,
      task: t,
      needMs,
      minChunkMs: Math.min(needMs, Math.max(STEP, ceilStep(t.minChunkMin * MIN))),
      energy: t.energy,
      deadline: t.deadline,
      score: 2 * urgency + t.importance / 3,
    });
  }
  items.sort((a, b) => b.score - a.score || (a.deadline ?? Infinity) - (b.deadline ?? Infinity) || a.key.localeCompare(b.key));

  // 4. Greedy placement.
  for (const it of items) {
    let remaining = it.needMs;
    const placed: Slot[] = [];
    while (remaining > 0) {
      let best: { start: number; len: number; value: number } | null = null;
      for (const slot of slots) {
        // Candidate starts: the gap's start, plus each energy-band boundary inside it
        // (so a low-energy task in a long gap can pick the afternoon dip, not just 9:00).
        const day = dayStart(slot.s);
        const starts = [slot.s, ...inp.energy.map((p) => ceilStep(atMinute(day, p.fromMin))).filter((t) => t > slot.s && t < slot.e)];
        // A displaced block may also sit as close as possible to where it was (end of a gap before it).
        if (it.block) {
          const near = Math.min(Math.max(it.block.start, slot.s), slot.e - remaining);
          // Snapping down must not leave the gap (a hard block may end off the 15-min grid).
          const snapped = Math.floor(near / STEP) * STEP;
          if (snapped > slot.s) starts.push(snapped);
        }
        for (const start of starts) {
          const room = slot.e - start;
          let len = Math.min(remaining, room);
          // Never leave a remainder smaller than the minimum chunk.
          if (len < remaining && remaining - len < it.minChunkMs) len = remaining - it.minChunkMs;
          if (len < Math.min(it.minChunkMs, remaining) || len <= 0) continue;
          const end = start + len;
          const fit = 1 - Math.abs(LV[it.energy] - LV[energyAt(inp.energy, start)]) / 2;
          const days = Math.floor((day - inp.from) / (24 * HOUR));
          // A displaced block cares mostly about staying near its original time.
          let value = (it.block ? 0.5 : 2) * fit + (len === remaining ? 1 : 0) - 0.6 * days - 0.02 * ((start - planStart) / HOUR);
          if (it.block) value -= (0.5 * Math.abs(start - it.block.start)) / HOUR;
          if (it.deadline != null && end > it.deadline) value -= 10;
          if (!best || value > best.value) best = { start, len, value };
        }
      }
      if (!best) break;
      const piece = { s: best.start, e: best.start + best.len };
      placed.push(piece);
      remaining -= best.len;
      slots = subtract(slots, [piece]);
    }

    if (it.block) {
      if (placed.length) changes.push({ kind: 'move', key: it.key, group: it.key, blockId: it.block.id, taskId: it.taskId, title: it.title, prev: { start: it.block.start, end: it.block.end }, start: placed[0].s, end: placed[0].e });
      else overflow.push({ key: it.key, title: it.title, taskId: it.taskId, blockId: it.block.id, minutes: Math.round(it.needMs / MIN) });
    } else {
      placed.sort((a, b) => a.s - b.s);
      placed.forEach((p, i) =>
        changes.push({ kind: 'create', key: `${it.key}#${i}`, group: it.key, taskId: it.taskId!, title: it.title, start: p.s, end: p.e, part: placed.length > 1 ? [i + 1, placed.length] : undefined }),
      );
      if (remaining > 0) overflow.push({ key: it.key, title: it.title, taskId: it.taskId, minutes: Math.round(remaining / MIN) });
    }
    const lastEnd = placed.length ? Math.max(...placed.map((p) => p.e)) : Infinity;
    if (it.taskId && it.deadline != null && (remaining > 0 || lastEnd > it.deadline)) {
      warnings.push({ taskId: it.taskId, title: it.title, message: '締切に間に合いません' });
    }
  }

  changes.sort((a, b) => a.start - b.start);
  return { changes, overflow, warnings };
}

export interface PushResult {
  moves: { id: string; start: number; end: number }[];
  /** Blocks that would be pushed past the end of the day (left in place). */
  overflow: string[];
  /** The extended block itself would run into a fixed block. */
  hitsHard: boolean;
}

/**
 * Push later flex blocks on the same day down so they start after `newEnd`
 * (fixed blocks are jumped over). Nothing is pushed past `dayEnd`.
 */
export function pushDown(blocks: Block[], fromBlockId: string, newEnd: number, dayEnd: number): PushResult {
  const self = blocks.find((b) => b.id === fromBlockId);
  if (!self) return { moves: [], overflow: [], hitsHard: false };
  const later = blocks.filter((b) => b.id !== self.id && b.start >= self.start && b.start < dayEnd).sort((a, b) => a.start - b.start);
  // Fixed blocks matter even if they started earlier (e.g. one that overlaps self's end).
  const hard = blocks.filter((b) => b.id !== self.id && (b.kind === 'hard' || b.recurrenceId) && b.end > self.end && b.start < dayEnd);
  const out: { id: string; start: number; end: number }[] = [];
  const overflow: string[] = [];
  const hitsHard = hard.some((h) => h.start < newEnd && h.end > self.end);
  let cursor = newEnd;
  for (const b of later) {
    if (b.kind === 'hard' || b.recurrenceId) continue;
    if (b.start >= cursor) break; // no more collisions: stop (minimal change)
    const dur = b.end - b.start;
    let s = cursor;
    // Jump over any fixed block this would collide with.
    for (let moved = true; moved; ) {
      moved = false;
      for (const h of hard) {
        if (s < h.end && h.start < s + dur) {
          s = h.end;
          moved = true;
        }
      }
    }
    if (s + dur > dayEnd) {
      overflow.push(b.id);
      continue;
    }
    out.push({ id: b.id, start: s, end: s + dur });
    cursor = s + dur;
  }
  return { moves: out, overflow, hitsHard };
}
