/**
 * Game time (DESIGN.md 3.6). 🎮 starts a countdown for what is left of today's allowance;
 * going on past it is a deliberate choice that starts a stopwatch recording the overtime.
 * Game timers log to `plays` (never focus), have no +5分 / time edit / save, and only one
 * is open at a time.
 */
import { db } from '../../db/db';
import { getSettings } from '../../db/settings';
import type { Timer } from '../../db/types';
import { unlockAudio } from '../../adapters/audio';
import { notify } from '../../adapters/notify';
import { playAlarm } from '../../adapters/audio';
import { toast } from '../../store/toast';
import { dateKey } from '../../lib/recurrence';
import { dayStart, fmtMinutes, MIN } from '../../lib/time';
import * as E from '../timer/engine';
import { maybeAskNotify } from '../timer/controls';
import { allowanceMin, tally } from './pet';
import { readPetRecords } from './data';
import { livePlaying, livePlays } from './detectStore';

export const PLAY_LABEL = 'ゲーム';
export const OVERTIME_LABEL = 'ゲーム(延長)';

export const isPlay = (t: Pick<Timer, 'purpose'>) => t.purpose === 'play';

/** Game time left today in ms (negative: over), counting live timers and a detected game. Call inside a transaction or alone. */
export async function playLeftMs(now = Date.now()): Promise<number> {
  const { pet } = await getSettings();
  const r = await readPetRecords(dayStart(now));
  const u = tally(r.sessions, r.plays, r.timers, now, livePlays(r.plays)).get(dateKey(now));
  return allowanceMin(pet, Math.floor((u?.focusMs ?? 0) / MIN)) * MIN - (u?.playMs ?? 0);
}

const overtimeTimer = (now: number): Timer => ({ ...E.stopwatch(OVERTIME_LABEL, now), purpose: 'play' });

/** Finished game timers are already logged; a new one replaces them. */
async function clearDone(timers: Timer[]) {
  const done = timers.filter((t) => isPlay(t) && t.state === 'done').map((t) => t.id);
  if (done.length) await db.timers.bulkDelete(done);
}

export type PlayStart = { kind: 'toggled' | 'countdown' | 'overtime'; timer: Timer; leftMs?: number };

/**
 * 🎮: pause/resume the open game timer; otherwise start a countdown for what is left today,
 * or (nothing left) a stopwatch that records the overtime.
 * null while Tempo Watch is recording a game (it would be counted twice).
 */
export async function startPlay(): Promise<PlayStart | null> {
  unlockAudio();
  const auto = livePlaying();
  if (auto) {
    toast({ message: `🎮 「${auto.name}」は自動で記録しています。タイマーは要りません`, key: 'play' });
    return null;
  }
  const res = await db.transaction('rw', [db.timers, db.sessions, db.plays, db.settings], async (): Promise<PlayStart> => {
    const now = Date.now();
    const timers = await db.timers.toArray();
    const open = timers.find((t) => isPlay(t) && t.state !== 'done');
    if (open) {
      const timer = open.state === 'running' ? E.pause(open, now) : E.resume(open, now);
      await db.timers.put(timer);
      return { kind: 'toggled', timer };
    }
    const leftMs = await playLeftMs(now);
    await clearDone(timers);
    // Less than a minute left is not worth a countdown: it is overtime from the start.
    const timer = leftMs >= MIN ? { ...E.countdown(PLAY_LABEL, Math.floor(leftMs / 1000) * 1000, now), purpose: 'play' as const } : overtimeTimer(now);
    await db.timers.add(timer);
    return { kind: leftMs >= MIN ? 'countdown' : 'overtime', timer, leftMs };
  });
  if (res.kind !== 'toggled') maybeAskNotify();
  if (res.kind === 'countdown') toast({ message: `🎮 ゲームタイマーを開始しました(今日の残り ${fmtMinutes((res.leftMs ?? 0) / MIN)})`, key: 'play' });
  if (res.kind === 'overtime') toast({ message: '🎮 今日のゲーム時間は残っていません。ここからは超過として記録します', tone: 'warn', key: 'play' });
  return res;
}

/** Keep playing after the allowance ran out: a stopwatch that records the overtime. */
export async function startOvertime(): Promise<Timer> {
  unlockAudio();
  return db.transaction('rw', db.timers, async () => {
    const now = Date.now();
    const timers = await db.timers.toArray();
    const open = timers.find((t) => isPlay(t) && t.state !== 'done');
    if (open) {
      if (open.state !== 'paused') return open;
      const resumed = E.resume(open, now);
      await db.timers.put(resumed);
      return resumed;
    }
    await clearDone(timers);
    const t = overtimeTimer(now);
    await db.timers.add(t);
    return t;
  });
}

/** The allowance ran out (called by the timer runtime once, in the tab that processed it). */
export async function announcePlayEnd(t: Timer, lateMs: number, lateLimitMs: number) {
  const { pet } = await getSettings();
  const late = lateMs > lateLimitMs;
  const sad = pet.enabled ? '(ペットが悲しみます)' : '';
  playAlarm(late ? 'soft' : 'end');
  if (!late) void notify('🎮 ゲームの時間が終わりました', `続けるとここからは超過になります${sad}`, t.id);
  toast({
    message: late ? `🎮 ゲームの時間は${fmtMinutes(lateMs / MIN)}前に終わりました` : '🎮 ゲームの時間が終わりました',
    tone: 'warn',
    key: 'play',
    ttl: 60_000,
    action: { label: pet.enabled ? '延長する(ペットが悲しむ)' : '延長する', run: () => void startOvertime() },
  });
}
