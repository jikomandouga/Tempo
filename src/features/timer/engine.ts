/**
 * Pure timer engine. All functions take `now` explicitly so they are testable
 * and never depend on tick frequency (DESIGN.md 5.2: endAt is the source of truth).
 */
import type { PomodoroConfig, Timer, TimerSpec, TimerStep, TimerType } from '../../db/types';
import { newId } from '../../lib/id';
import { MIN } from '../../lib/time';

export interface CompletedStep {
  step: TimerStep;
  stepIndex: number;
  start: number;
  end: number;
  activeMs: number;
}

export interface TimerLink {
  taskId?: string;
  blockId?: string;
}

/** Minimum active time for a step to be logged as a TimerSession. */
export const MIN_SESSION_MS = 60_000;

export function makeTimer(
  init: { type: TimerType; label: string; steps: TimerStep[]; autoAdvance: boolean } & TimerLink,
  now: number,
): Timer {
  const first = init.steps[0];
  return {
    id: newId(),
    type: init.type,
    label: init.label,
    taskId: init.taskId,
    blockId: init.blockId,
    state: 'running',
    createdAt: now,
    steps: init.steps,
    stepIndex: 0,
    autoAdvance: init.autoAdvance,
    stepStartedAt: now,
    endAt: first ? now + first.durationMs : undefined,
    resumedAt: now,
    elapsedMs: 0,
    laps: [],
  };
}

export function countdown(label: string, ms: number, now: number, link: TimerLink = {}): Timer {
  return makeTimer({ type: 'countdown', label, steps: [{ label, durationMs: ms, kind: 'work' }], autoAdvance: false, ...link }, now);
}

export function stopwatch(label: string, now: number, link: TimerLink = {}): Timer {
  return makeTimer({ type: 'stopwatch', label, steps: [], autoAdvance: false, ...link }, now);
}

export function pomodoroSteps(cfg: PomodoroConfig): TimerStep[] {
  const steps: TimerStep[] = [];
  const sets = Math.max(1, Math.round(cfg.setsBeforeLong));
  for (let i = 0; i < sets; i++) {
    steps.push({ label: `作業 ${i + 1}/${sets}`, durationMs: cfg.workMin * MIN, kind: 'work' });
    steps.push(
      i < sets - 1
        ? { label: '短い休憩', durationMs: cfg.shortMin * MIN, kind: 'break' }
        : { label: '長い休憩', durationMs: cfg.longMin * MIN, kind: 'break' },
    );
  }
  return steps;
}

export function pomodoro(label: string, cfg: PomodoroConfig, now: number, link: TimerLink = {}): Timer {
  return makeTimer({ type: 'pomodoro', label, steps: pomodoroSteps(cfg), autoAdvance: cfg.autoAdvance, ...link }, now);
}

export function intervalSteps(workSec: number, restSec: number, rounds: number): TimerStep[] {
  const steps: TimerStep[] = [];
  const n = Math.max(1, Math.round(rounds));
  for (let i = 0; i < n; i++) {
    steps.push({ label: `ワーク ${i + 1}/${n}`, durationMs: workSec * 1000, kind: 'work' });
    if (restSec > 0 && i < n - 1) steps.push({ label: 'レスト', durationMs: restSec * 1000, kind: 'break' });
  }
  return steps;
}

export function interval(label: string, workSec: number, restSec: number, rounds: number, now: number, link: TimerLink = {}): Timer {
  return makeTimer({ type: 'interval', label, steps: intervalSteps(workSec, restSec, rounds), autoAdvance: true, ...link }, now);
}

// ---------- saved timers (specs) ----------

/** 「25分」「1時間」「1時間30分」「40秒」「2分30秒」 — never a long decimal. */
export function minutesText(minutes: number): string {
  const sec = Math.round(minutes * 60);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return [h ? `${h}時間` : '', m ? `${m}分` : '', s ? `${s}秒` : ''].join('') || '0分';
}

/** Display name of a spec when it has no label. */
export function specTitle(spec: TimerSpec): string {
  if (spec.label) return spec.label;
  switch (spec.type) {
    case 'countdown':
      return `${minutesText(spec.minutes)}タイマー`;
    case 'stopwatch':
      return 'ストップウォッチ';
    case 'pomodoro':
      return 'ポモドーロ';
    case 'interval':
      return 'インターバル';
  }
}

/** Short description of what a spec does: "9分", "40秒/20秒×8". */
export function specSummary(spec: TimerSpec): string {
  switch (spec.type) {
    case 'countdown':
      return minutesText(spec.minutes);
    case 'stopwatch':
      return 'ストップウォッチ';
    case 'pomodoro':
      return 'ポモドーロ';
    case 'interval':
      return `${spec.workSec}秒/${spec.restSec}秒×${spec.rounds}`;
  }
}

const clampNum = (v: number, lo: number, hi: number, fallback: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);

/** Keep specs within sane bounds (form input, old/corrupt stored presets). */
export function sanitizeSpec(s: TimerSpec): TimerSpec {
  switch (s.type) {
    case 'countdown':
      return { ...s, minutes: clampNum(s.minutes, 1, 24 * 60, 5) };
    case 'interval':
      return {
        ...s,
        workSec: Math.round(clampNum(s.workSec, 1, 3600, 40)),
        restSec: Math.round(clampNum(s.restSec, 0, 3600, 0)),
        rounds: Math.round(clampNum(s.rounds, 1, 99, 1)),
      };
    default:
      return s;
  }
}

/** Build a running timer from a spec. All timers of a set get the same `now`, so they start together. */
export function timerFromSpec(raw: TimerSpec, now: number, pomo: PomodoroConfig, link: TimerLink = {}): Timer {
  // Countdowns started from a block may be shorter than a minute-granular spec allows.
  const spec = raw.type === 'countdown' ? { ...raw, minutes: clampNum(raw.minutes, 1 / 60, 24 * 60, 5) } : sanitizeSpec(raw);
  const label = specTitle(spec);
  let t: Timer;
  switch (spec.type) {
    case 'countdown':
      t = countdown(label, spec.minutes * MIN, now, link);
      break;
    case 'stopwatch':
      t = stopwatch(label, now, link);
      break;
    case 'pomodoro':
      t = pomodoro(label, pomo, now, link);
      break;
    case 'interval':
      t = interval(label, spec.workSec, spec.restSec, spec.rounds, now, link);
      break;
  }
  return { ...t, spec };
}

/** Recover a spec from a timer (older timers have no `spec` stored). */
export function specOfTimer(t: Timer): TimerSpec {
  if (t.spec) return t.spec;
  switch (t.type) {
    case 'countdown':
      return { type: 'countdown', label: t.label, minutes: Math.max(1, Math.round((t.steps[0]?.durationMs ?? MIN) / MIN)) };
    case 'stopwatch':
      return { type: 'stopwatch', label: t.label };
    case 'pomodoro':
      return { type: 'pomodoro', label: t.label };
    case 'interval': {
      const work = t.steps.find((s) => s.kind === 'work');
      const rest = t.steps.find((s) => s.kind === 'break');
      return {
        type: 'interval',
        label: t.label,
        workSec: Math.round((work?.durationMs ?? 0) / 1000),
        restSec: Math.round((rest?.durationMs ?? 0) / 1000),
        rounds: t.steps.filter((s) => s.kind === 'work').length,
      };
    }
  }
}

/** Canonical key (independent of property order; empty label = default title). */
export function specKey(s: TimerSpec): string {
  const base = [s.type, specTitle(s)];
  if (s.type === 'countdown') base.push(String(s.minutes));
  if (s.type === 'interval') base.push(String(s.workSec), String(s.restSec), String(s.rounds));
  return base.join('|');
}

export const sameSpec = (a: TimerSpec, b: TimerSpec) => specKey(a) === specKey(b);

/** Active time spent in the current step (or total, for a stopwatch). */
export function elapsedMs(t: Timer, now: number): number {
  const live = t.state === 'running' && t.resumedAt != null ? Math.max(0, now - t.resumedAt) : 0;
  return t.elapsedMs + live;
}

export function remainingMs(t: Timer, now: number): number {
  if (t.type === 'stopwatch') return 0;
  if (t.state === 'running') return Math.max(0, (t.endAt ?? now) - now);
  if (t.state === 'paused') return Math.max(0, t.remainingMs ?? 0);
  return 0;
}

/**
 * Remaining time to show. A timer that ran to the end shows 0:00; one the user stopped (reset)
 * shows the length it would run again (its first step, which "restart" begins with).
 */
export function displayRemainingMs(t: Timer, now: number): number {
  if (t.state === 'done' && t.type !== 'stopwatch') return t.reset ? (t.steps[0]?.durationMs ?? 0) : 0;
  return remainingMs(t, now);
}

/** 0..1 progress of the current step. A reset timer reads as fresh (empty ring). */
export function progress(t: Timer, now: number): number {
  if (t.type === 'stopwatch') return 0;
  if (t.state === 'done') return t.reset ? 0 : 1;
  const e = elapsedMs(t, now);
  const r = remainingMs(t, now);
  return e + r > 0 ? e / (e + r) : 0;
}

export function currentStep(t: Timer): TimerStep | undefined {
  return t.steps[t.stepIndex];
}

export function isDue(t: Timer, now: number): boolean {
  return t.state === 'running' && t.endAt != null && t.endAt <= now;
}

export function pause(t: Timer, now: number): Timer {
  if (t.state !== 'running') return t;
  return {
    ...t,
    state: 'paused',
    remainingMs: t.type === 'stopwatch' ? undefined : Math.max(0, (t.endAt ?? now) - now),
    endAt: undefined,
    elapsedMs: elapsedMs(t, now),
    resumedAt: undefined,
  };
}

export function resume(t: Timer, now: number): Timer {
  if (t.state !== 'paused') return t;
  return {
    ...t,
    state: 'running',
    endAt: t.type === 'stopwatch' ? undefined : now + (t.remainingMs ?? 0),
    remainingMs: undefined,
    resumedAt: now,
    stepStartedAt: t.stepStartedAt ?? now,
  };
}

/** Add time. A finished countdown is re-armed with the extra time. */
export function extend(t: Timer, ms: number, now: number): Timer {
  // Game time is extended only on purpose, as recorded overtime (features/pet/play.ts).
  if (t.type === 'stopwatch' || t.purpose === 'play') return t;
  if (t.state === 'running') return { ...t, endAt: (t.endAt ?? now) + ms };
  if (t.state === 'paused') return { ...t, remainingMs: (t.remainingMs ?? 0) + ms };
  // A reset countdown is waiting to be started: grow its length instead of starting it.
  if (t.reset && t.type === 'countdown') return setTime(t, (t.steps[0]?.durationMs ?? 0) + ms, now);
  // A reset Pomodoro/interval restarts from its first step with 開始; +5分 has no clear meaning.
  if (t.reset) return t;
  // Re-arm a finished timer as a fresh segment: the previous run was already logged,
  // so elapsed/start must reset or the next session would double-count it.
  return {
    ...t,
    state: 'running',
    endAt: now + ms,
    resumedAt: now,
    stepStartedAt: now,
    elapsedMs: 0,
    firedAt: undefined,
    reset: undefined,
  };
}

export function lap(t: Timer, now: number): Timer {
  if (t.type !== 'stopwatch' || t.state === 'done') return t;
  return { ...t, laps: [...t.laps, elapsedMs(t, now)] };
}

function partialOf(t: Timer, now: number): CompletedStep | undefined {
  const active = elapsedMs(t, now);
  if (active <= 0) return undefined;
  const step = currentStep(t) ?? { label: t.label, durationMs: active, kind: 'work' as const };
  return { step, stepIndex: t.stepIndex, start: t.stepStartedAt ?? now - active, end: now, activeMs: active };
}

/** Stop manually: returns the finished timer and the partial step to log (if any). */
export function stop(t: Timer, now: number): { timer: Timer; partial?: CompletedStep } {
  if (t.state === 'done') return { timer: t };
  const partial = partialOf(t, now);
  return {
    timer: { ...t, state: 'done', endAt: undefined, remainingMs: undefined, resumedAt: undefined, elapsedMs: elapsedMs(t, now), reset: true },
    partial,
  };
}

/** Skip to the next step now (pomodoro/interval). Logs the partial current step. */
export function skip(t: Timer, now: number): { timer: Timer; partial?: CompletedStep } {
  if (t.state === 'done' || t.type === 'stopwatch') return { timer: t };
  const partial = partialOf(t, now);
  const nextIdx = t.stepIndex + 1;
  if (nextIdx >= t.steps.length) {
    // Skipping the last step ends the timer (not a reset).
    const r = stop(t, now);
    return { ...r, timer: { ...r.timer, reset: undefined } };
  }
  const next = t.steps[nextIdx];
  return {
    timer: {
      ...t,
      state: 'running',
      stepIndex: nextIdx,
      stepStartedAt: now,
      resumedAt: now,
      endAt: now + next.durationMs,
      remainingMs: undefined,
      elapsedMs: 0,
      firedAt: undefined,
    },
    partial,
  };
}

/** Restart from the first step, keeping id/label/links. */
export function restart(t: Timer, now: number): Timer {
  const fresh = makeTimer({ type: t.type, label: t.label, steps: t.steps, autoAdvance: t.autoAdvance, taskId: t.taskId, blockId: t.blockId }, now);
  return { ...fresh, id: t.id, createdAt: t.createdAt, spec: t.spec, purpose: t.purpose };
}

/**
 * Advance a due timer. Steps are chained from the previous endAt (not from `now`)
 * so intervals never drift; if the tab slept through several steps, all are completed.
 */
export function advance(t: Timer, now: number): { timer: Timer; completed: CompletedStep[] } {
  let cur: Timer = t;
  const completed: CompletedStep[] = [];
  let guard = 0;
  while (isDue(cur, now) && guard++ < 1000) {
    const step = cur.steps[cur.stepIndex];
    const end = cur.endAt as number;
    const activeMs = cur.elapsedMs + Math.max(0, end - (cur.resumedAt ?? end));
    completed.push({ step, stepIndex: cur.stepIndex, start: cur.stepStartedAt ?? end - activeMs, end, activeMs });
    const nextIdx = cur.stepIndex + 1;
    if (nextIdx < cur.steps.length) {
      const next = cur.steps[nextIdx];
      cur = cur.autoAdvance
        ? { ...cur, stepIndex: nextIdx, stepStartedAt: end, resumedAt: end, endAt: end + next.durationMs, elapsedMs: 0, firedAt: undefined }
        : {
            ...cur,
            stepIndex: nextIdx,
            state: 'paused',
            remainingMs: next.durationMs,
            endAt: undefined,
            resumedAt: undefined,
            stepStartedAt: undefined,
            elapsedMs: 0,
            firedAt: now,
          };
    } else {
      cur = { ...cur, state: 'done', endAt: undefined, resumedAt: undefined, elapsedMs: activeMs, firedAt: now };
    }
  }
  return { timer: cur, completed };
}

/** Whether a completed/partial step should be recorded as a TimerSession. */
export function isLoggable(c: CompletedStep): boolean {
  return c.step.kind === 'work' && c.activeMs >= MIN_SESSION_MS;
}

/** Longest time a user can type into a timer. */
export const MAX_SET_MS = 24 * 60 * MIN;

/**
 * Set a timer's time by hand. Running/paused: the remaining time of the current step.
 * A stopped or finished countdown: its length (it then waits, reset, to be started again);
 * an automatic label such as 「25分タイマー」 follows the new length.
 */
export function setTime(t: Timer, ms: number, now: number): Timer {
  const v = Math.round(Math.min(MAX_SET_MS, Math.max(1000, ms)) / 1000) * 1000;
  if (t.type === 'stopwatch' || t.purpose === 'play') return t;
  if (t.state === 'running') return { ...t, endAt: now + v };
  if (t.state === 'paused') return { ...t, remainingMs: v };
  if (t.type !== 'countdown') return t;
  const steps = t.steps.map((s, i) => (i === 0 ? { ...s, durationMs: v } : s));
  const autoLabel = t.spec?.type === 'countdown' && !t.spec.label && t.label === specTitle(t.spec);
  const spec: TimerSpec | undefined = t.spec?.type === 'countdown' ? { ...t.spec, minutes: v / MIN } : t.spec;
  return { ...t, steps, spec, reset: true, label: autoLabel && spec ? specTitle(spec) : t.label };
}

/** Rename a timer. An empty name goes back to the automatic one (「25分タイマー」…). */
export function rename(t: Timer, label: string): Timer {
  const v = label.trim().slice(0, 80);
  const spec = t.spec ? { ...t.spec, label: v } : undefined;
  const auto = spec ? specTitle({ ...spec, label: '' }) : t.label;
  return { ...t, label: v || auto, spec };
}
