/**
 * Estimate correction (DESIGN.md 3.4): ratio = actual / estimate, EWMA (α=0.3) per tag,
 * clamped to 0.8–2.0. Tags with < 5 samples fall back to the global factor; a task with
 * several tags uses the largest qualified tag factor (errs on the safe side).
 */
import type { Task, TimerSession } from '../../db/types';
import { MIN } from '../../lib/time';

const ALPHA = 0.3;
const LO = 0.8;
const HI = 2.0;
export const MIN_SAMPLES = 5;

export interface Stat {
  ratio: number;
  samples: number;
}
export interface Factors {
  global: Stat;
  byTag: Map<string, Stat>;
}

const clamp = (v: number) => Math.min(HI, Math.max(LO, v));
// Clamp each sample before blending, so one forgotten timer can't peg the factor.
const push = (s: Stat | undefined, x: number): Stat => {
  const cx = clamp(x);
  return s ? { ratio: clamp(ALPHA * cx + (1 - ALPHA) * s.ratio), samples: s.samples + 1 } : { ratio: cx, samples: 1 };
};

export function computeFactors(tasks: Task[], sessions: TimerSession[]): Factors {
  // Per task: total active time (all its sessions) and when it was last worked on.
  const actual = new Map<string, number>();
  const lastEnd = new Map<string, number>();
  for (const s of sessions) {
    if (!s.taskId) continue;
    actual.set(s.taskId, (actual.get(s.taskId) ?? 0) + Math.max(0, s.activeMs - (s.idleMs ?? 0)));
    lastEnd.set(s.taskId, Math.max(lastEnd.get(s.taskId) ?? 0, s.end));
  }
  let global: Stat = { ratio: 1, samples: 0 };
  let seeded = false;
  const byTag = new Map<string, Stat>();
  // Oldest first, so the most recent work weighs the most. Untimed completions are skipped.
  const done = tasks
    .filter((t) => t.status === 'done' && t.estimateMin > 0 && (actual.get(t.id) ?? 0) > 0)
    .sort((a, b) => (lastEnd.get(a.id)! - lastEnd.get(b.id)!) || a.updatedAt - b.updatedAt);
  for (const t of done) {
    const x = actual.get(t.id)! / MIN / t.estimateMin;
    global = push(seeded ? global : undefined, x);
    seeded = true;
    for (const tag of new Set(t.tags)) byTag.set(tag, push(byTag.get(tag), x));
  }
  return { global, byTag };
}

export function factorFor(f: Factors, task: Pick<Task, 'tags'>): number {
  const g = f.global.samples >= MIN_SAMPLES ? f.global.ratio : 1;
  const qualified = task.tags.map((t) => f.byTag.get(t)).filter((s): s is Stat => !!s && s.samples >= MIN_SAMPLES);
  return qualified.length ? Math.max(...qualified.map((s) => s.ratio)) : g;
}
