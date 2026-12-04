/**
 * Calm notifications (DESIGN.md 3.5) — the pure part: which reminders are due between two checks.
 *  - gentle: in-app toast + soft sound (5 minutes left, next block in 5 minutes)
 *  - strong: OS notification + sound (a fixed block starts)
 * Focus mode mutes the gentle tier; quiet hours mute every reminder. Timer-end alarms are not
 * reminders (the user started them) and are handled by the timer runtime.
 */
import type { Block, Timer } from '../../db/types';
import { fmtClock, MIN } from '../../lib/time';

export interface ReminderPrefs {
  timer5: boolean;
  blockSoon: boolean;
  hardStart: boolean;
}

export interface QuietHours {
  fromMin: number;
  toMin: number;
}

export interface Reminder {
  key: string;
  tier: 'gentle' | 'strong';
  title: string;
  body: string;
  /** For the 5-minutes-left reminder: the timer it is about (offers +5分). */
  timerId?: string;
  /** The instant the reminder is about (used to drop stale ones). */
  at: number;
}

/** A reminder is only delivered within this long after its moment (no flood after sleep/reload). */
export const WINDOW_MS = 2 * MIN;
/** Strong reminders tolerate background-tab timer throttling (checks may run only once a minute). */
export const STRONG_WINDOW_MS = 5 * MIN;
const LEAD_MS = 5 * MIN;
/** "5 minutes left" only makes sense for steps long enough to plan around. */
const MIN_STEP_MS = 15 * MIN;

export function inQuietHours(q: QuietHours | undefined, now: number): boolean {
  if (!q || q.fromMin === q.toMin) return false;
  const d = new Date(now);
  const m = d.getHours() * 60 + d.getMinutes();
  // A range like 22:00–07:00 wraps past midnight.
  return q.fromMin < q.toMin ? m >= q.fromMin && m < q.toMin : m >= q.fromMin || m < q.toMin;
}

export interface ReminderInput {
  timers: Timer[];
  blocks: Block[];
  prefs: ReminderPrefs;
  quiet?: QuietHours;
  focusMode: boolean;
}

/** Reminders whose moment falls in (since, now], newest window only. */
export function dueReminders(inp: ReminderInput, since: number, now: number): Reminder[] {
  if (inQuietHours(inp.quiet, now)) return [];
  const hitIn = (at: number, window: number) => at > Math.max(since, now - window) && at <= now;
  const hit = (at: number) => hitIn(at, WINDOW_MS);
  const out: Reminder[] = [];

  if (inp.prefs.timer5 && !inp.focusMode) {
    for (const t of inp.timers) {
      const step = t.steps[t.stepIndex];
      if (t.state !== 'running' || t.endAt == null || !step || step.kind !== 'work' || step.durationMs < MIN_STEP_MS) continue;
      if (t.type !== 'countdown' && t.type !== 'pomodoro') continue;
      const at = t.endAt - LEAD_MS;
      // Keyed by endAt: extending the timer re-arms the warning. Never at/after the end itself.
      if (!hit(at) || t.endAt <= now) continue;
      const key = `t5:${t.id}:${t.stepIndex}:${t.endAt}`;
      // Game time: a heads-up to save, without +5分 (it is extended only as recorded overtime).
      if (t.purpose === 'play') out.push({ key, tier: 'gentle', title: '🎮 ゲーム残り5分', body: 'セーブの準備を', at });
      else out.push({ key, tier: 'gentle', title: `「${t.label}」残り5分`, body: 'そろそろ区切りの準備を', at, timerId: t.id });
    }
  }

  // A block that already has its own running timer needs no extra nudge.
  const timed = new Set(inp.timers.filter((t) => t.state !== 'done' && t.blockId).map((t) => t.blockId));
  for (const b of inp.blocks) {
    if (timed.has(b.id)) continue;
    const title = b.title || '無題の予定';
    if (inp.prefs.blockSoon && !inp.focusMode && b.start > now && hit(b.start - LEAD_MS)) {
      out.push({ key: `b5:${b.id}:${b.start}`, tier: 'gentle', title: `5分後: ${title}`, body: `${fmtClock(b.start)}から`, at: b.start - LEAD_MS });
    }
    if (inp.prefs.hardStart && b.kind === 'hard' && hitIn(b.start, STRONG_WINDOW_MS) && b.end > now) {
      out.push({ key: `bs:${b.id}:${b.start}`, tier: 'strong', title: `${title} の時間です`, body: `${fmtClock(b.start)}〜${fmtClock(b.end)}(固定の予定)`, at: b.start });
    }
  }
  return out;
}
