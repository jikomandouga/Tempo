/** Insights aggregations (pure). Sessions are the timer work logs (idle time excluded). */
import type { Energy, Task, TimerSession } from '../../db/types';
import { addDays, dayStart, HOUR, MIN } from '../../lib/time';
import type { EnergySpan, WorkHours } from '../schedule/planner';

const activeOf = (s: TimerSession) => Math.max(0, s.activeMs - (s.idleMs ?? 0));

/** Focus minutes per local day for `days` days starting at `from` (local midnight). */
export function dailyFocus(sessions: TimerSession[], from: number, days: number): { day: number; min: number }[] {
  const out = Array.from({ length: days }, (_, i) => ({ day: addDays(from, i), min: 0 }));
  const byDay = new Map(out.map((d) => [d.day, d]));
  for (const s of sessions) {
    const d = byDay.get(dayStart(s.start));
    if (d) d.min += activeOf(s) / MIN;
  }
  return out;
}

/**
 * Focus minutes by hour of day (0–23). A session spanning several hours is split
 * across them in proportion to wall time (active time spread evenly).
 */
export function hourlyFocus(sessions: TimerSession[]): number[] {
  const h = new Array(24).fill(0);
  for (const s of sessions) {
    const span = s.end - s.start;
    if (span <= 0) continue;
    const rate = activeOf(s) / span;
    for (let t = s.start; t < s.end; ) {
      const d = new Date(t);
      const next = Math.min(s.end, new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime());
      h[d.getHours()] += ((next - t) * rate) / MIN;
      t = next;
    }
  }
  return h;
}

export interface EstimateRow {
  task: Task;
  actualMin: number;
  ratio: number;
  at: number;
}

/** Done tasks with timed work: estimate vs actual, most recent first. */
export function estimateRows(tasks: Task[], sessions: TimerSession[]): EstimateRow[] {
  const actual = new Map<string, number>();
  const last = new Map<string, number>();
  for (const s of sessions) {
    if (!s.taskId) continue;
    actual.set(s.taskId, (actual.get(s.taskId) ?? 0) + activeOf(s));
    last.set(s.taskId, Math.max(last.get(s.taskId) ?? 0, s.end));
  }
  return tasks
    .filter((t) => t.status === 'done' && t.estimateMin > 0 && (actual.get(t.id) ?? 0) > 0)
    .map((t) => ({ task: t, actualMin: actual.get(t.id)! / MIN, ratio: actual.get(t.id)! / MIN / t.estimateMin, at: last.get(t.id)! }))
    .sort((a, b) => b.at - a.at);
}

export const LEARN_MIN_SESSIONS = 10;
export const LEARN_MIN_DAYS = 5;

/**
 * Learn an energy profile from when focus actually happens (DESIGN.md P3): within work
 * hours, the busiest third of hours → high, the quietest third → low, the rest → mid.
 * Outside work hours stays mid. Needs ≥10 sessions on ≥5 days in the last 4 weeks.
 */
export function learnEnergy(sessions: TimerSession[], work: WorkHours, now: number): { profile: EnergySpan[]; hourly: number[] } | { need: { sessions: number; days: number } } {
  const recent = sessions.filter((s) => s.start >= now - 28 * 24 * HOUR && activeOf(s) > 0);
  const days = new Set(recent.map((s) => dayStart(s.start))).size;
  if (recent.length < LEARN_MIN_SESSIONS || days < LEARN_MIN_DAYS) return { need: { sessions: recent.length, days } };
  const hourly = hourlyFocus(recent);
  const first = Math.floor(work.fromMin / 60);
  const last = Math.ceil(work.toMin / 60); // exclusive
  const hours = Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i);
  const vals = hours.map((h) => hourly[h]).sort((a, b) => b - a);
  const third = Math.max(1, Math.round(hours.length / 3));
  // Thresholds rather than ranks, so equally-busy hours always get the same level.
  const hiCut = vals[third - 1];
  const loCut = vals[vals.length - third];
  const level = new Map<number, Energy>();
  for (const h of hours) {
    const v = hourly[h];
    level.set(h, hiCut === loCut ? 'mid' : v > 0 && v >= hiCut ? 'high' : v <= loCut ? 'low' : 'mid');
  }
  const profile: EnergySpan[] = [];
  for (let h = 0; h < 24; h++) {
    const lv = level.get(h) ?? 'mid';
    const prev = profile[profile.length - 1];
    if (prev && prev.level === lv && prev.toMin === h * 60) prev.toMin = (h + 1) * 60;
    else profile.push({ fromMin: h * 60, toMin: (h + 1) * 60, level: lv });
  }
  return { profile, hourly };
}
