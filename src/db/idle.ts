/**
 * Excluding idle time (DESIGN.md 3.1): after the user confirms "exclude", the idle span is
 * subtracted from already-logged sessions, and remembered on running timers so the step
 * that is still in progress gets it when it is logged.
 */
import { db } from './db';
import type { Timer } from './types';

export type Span = [number, number];

export const overlap = (a: Span, b: Span) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));

/** Merge overlapping/adjacent spans (sorted output). */
export function mergeSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else out.push([s[0], s[1]]);
  }
  return out;
}

/** Idle ms inside [start, end] according to the timer's excluded spans. */
export function idleWithin(t: Pick<Timer, 'idleSpans'>, start: number, end: number): number {
  return (t.idleSpans ?? []).reduce((a, s) => a + overlap(s, [start, end]), 0);
}

/**
 * The part of an idle span during which a running timer was actually counting:
 * from when it last (re)started, so paused time is never subtracted twice.
 */
export function runningPart(t: Timer, span: Span): Span | null {
  if (t.state !== 'running') return null;
  // Game time is not focus: never ask about (or subtract) idle time while playing.
  if (t.purpose === 'play') return null;
  // Breaks are never recorded as focus, so being away during one is expected.
  if (t.steps[t.stepIndex]?.kind === 'break') return null;
  const from = Math.max(span[0], t.resumedAt ?? span[0]);
  return from < span[1] ? [from, span[1]] : null;
}

export interface IdleApplied {
  sessions: { id: string; delta: number }[];
  timers: { id: string; span: Span }[];
}

/** Minutes of recorded/recording time that an idle span touches (for the prompt). */
export async function idleImpactMs(span: Span): Promise<number> {
  const [sessions, timers] = await Promise.all([db.sessions.where('start').below(span[1]).filter((s) => s.end > span[0]).toArray(), db.timers.toArray()]);
  let ms = 0;
  for (const s of sessions) ms = Math.max(ms, Math.min(overlap([s.start, s.end], span), s.activeMs - (s.idleMs ?? 0)));
  for (const t of timers) {
    const p = runningPart(t, span);
    if (p) ms = Math.max(ms, p[1] - p[0]);
  }
  return ms;
}

export async function excludeIdle(span: Span): Promise<IdleApplied> {
  return db.transaction('rw', db.sessions, db.timers, async () => {
    const applied: IdleApplied = { sessions: [], timers: [] };
    const sessions = await db.sessions.where('start').below(span[1]).filter((s) => s.end > span[0]).toArray();
    for (const s of sessions) {
      const delta = Math.min(overlap([s.start, s.end], span), Math.max(0, s.activeMs - (s.idleMs ?? 0)));
      if (delta <= 0) continue;
      await db.sessions.update(s.id, { idleMs: (s.idleMs ?? 0) + delta });
      applied.sessions.push({ id: s.id, delta });
    }
    for (const t of await db.timers.toArray()) {
      const p = runningPart(t, span);
      if (!p) continue;
      await db.timers.update(t.id, { idleSpans: mergeSpans([...(t.idleSpans ?? []), p]) });
      applied.timers.push({ id: t.id, span: p });
    }
    return applied;
  });
}

/** Undo an exclusion, including sessions those timers logged after it was applied. */
export async function revertIdle(a: IdleApplied): Promise<void> {
  await db.transaction('rw', db.sessions, db.timers, async () => {
    const touched = new Set<string>();
    for (const { id, delta } of a.sessions) {
      const s = await db.sessions.get(id);
      if (!s) continue;
      touched.add(id);
      await db.sessions.update(id, { idleMs: Math.max(0, (s.idleMs ?? 0) - delta) });
    }
    for (const { id, span } of a.timers) {
      const t = await db.timers.get(id);
      if (t?.idleSpans) {
        // Remove exactly this span's coverage (spans may have been merged with others).
        const rest: Span[] = [];
        for (const s of t.idleSpans) {
          if (s[0] < span[0]) rest.push([s[0], Math.min(s[1], span[0])]);
          if (s[1] > span[1]) rest.push([Math.max(s[0], span[1]), s[1]]);
        }
        await db.timers.update(id, { idleSpans: rest.filter((s) => s[1] > s[0]) });
      }
      const later = await db.sessions.where('timerId').equals(id).toArray();
      for (const s of later) {
        if (touched.has(s.id)) continue;
        const d = Math.min(overlap([s.start, s.end], span), s.idleMs ?? 0);
        if (d > 0) await db.sessions.update(s.id, { idleMs: (s.idleMs ?? 0) - d });
      }
    }
  });
}
