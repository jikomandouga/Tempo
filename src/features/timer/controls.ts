/** Timer commands shared by the panel, focus view, palette and timeline. */
import { addTimers, createPresetUnique, deletePreset, mutateTimer, removeTimer, restorePreset, touchPreset } from '../../db/actions';
import { getSettings } from '../../db/settings';
import type { Timer, TimerPreset, TimerSpec } from '../../db/types';
import { notifyPermission, requestNotifyPermission } from '../../adapters/notify';
import { unlockAudio } from '../../adapters/audio';
import { toast } from '../../store/toast';
import { MIN } from '../../lib/time';
import * as E from './engine';
import { offerPushForTimer } from '../schedule/push';

let askedNotify = false;

/** Ask for notification permission at the first timer start, with the reason (not on app launch). */
export function maybeAskNotify() {
  if (askedNotify || notifyPermission() !== 'default') return;
  askedNotify = true;
  toast({
    message: 'タブが裏にあってもタイマー終了を知らせるには、通知を許可してください。',
    action: { label: '通知を許可', run: () => void requestNotifyPermission() },
    ttl: 15_000,
  });
}

export type Link = E.TimerLink;

/**
 * Start one or more timers at the same instant (one shared `now`, one bulk write),
 * so a set's timers tick in lockstep and appear together.
 */
export async function startSpecs(specs: TimerSpec[], link: Link = {}): Promise<Timer[]> {
  if (!specs.length) return [];
  unlockAudio();
  const { pomodoro } = await getSettings();
  const now = Date.now();
  // Same start instant for all; createdAt is offset by 1ms per item only to keep the list order stable.
  const timers = specs.map((s, i) => ({ ...E.timerFromSpec(s, now, pomodoro, link), createdAt: now + i }));
  await addTimers(timers);
  // New timers join the parallel list; the large display stays as the user chose it.
  maybeAskNotify();
  return timers;
}

const one = async (spec: TimerSpec, link: Link = {}) => (await startSpecs([spec], link))[0];

export const startCountdown = (label: string, minutes: number, link: Link = {}) => one({ type: 'countdown', label, minutes }, link);
export const startStopwatch = (label = '', link: Link = {}) => one({ type: 'stopwatch', label }, link);
export const startPomodoro = (label = '', link: Link = {}) => one({ type: 'pomodoro', label }, link);
export const startInterval = (label: string, workSec: number, restSec: number, rounds: number) =>
  one({ type: 'interval', label, workSec, restSec, rounds });

/** Start a saved timer (or every timer of a saved set) simultaneously. */
export async function startPreset(p: TimerPreset) {
  await startSpecs(p.items);
  await touchPreset(p.id);
  if (p.items.length > 1) toast({ message: `「${p.name}」の${p.items.length}個のタイマーを同時に開始しました`, tone: 'success' });
}

/** Start several saved timers at once (their items are combined and started together). */
export async function startPresets(ps: TimerPreset[]) {
  const items = ps.flatMap((p) => p.items);
  await startSpecs(items);
  await Promise.all(ps.map((p) => touchPreset(p.id)));
  if (items.length > 1) toast({ message: `${items.length}個のタイマーを同時に開始しました`, tone: 'success' });
}

/** Normalize a spec for saving (timers started from a block can have fractional minutes). */
function forSaving(s: TimerSpec): TimerSpec {
  return E.sanitizeSpec(s.type === 'countdown' ? { ...s, minutes: Math.round(s.minutes) } : s);
}

function defaultName(specs: TimerSpec[]): string {
  const names = specs.map(E.specTitle);
  const joined = names.join('・');
  return joined.length <= 24 ? joined : `${names[0]} ほか${names.length - 1}件`;
}

/**
 * Save specs as one saved timer (1 item) or a set (2+ items).
 * Skips an exact duplicate of an existing saved timer.
 */
export async function saveSpecs(specs: TimerSpec[], name?: string) {
  const items = specs.map(forSaving);
  if (!items.length) return;
  const { preset: p, duplicate } = await createPresetUnique(name ?? defaultName(items), items, E.specKey);
  if (duplicate) {
    toast({ message: `「${p.name}」としてすでに保存されています` });
    return p;
  }
  toast({
    message: items.length > 1 ? `${items.length}個のタイマーをセット「${p.name}」として保存しました` : `「${p.name}」を保存しました`,
    tone: 'success',
  });
  return p;
}

export const saveTimers = (ts: Timer[], name?: string) => saveSpecs(ts.map(E.specOfTimer), name);

export async function removePreset(p: TimerPreset) {
  await deletePreset(p.id);
  toast({ message: `「${p.name}」を削除しました`, action: { label: '元に戻す', run: () => void restorePreset(p) } });
}

export const pauseTimer = (id: string) => mutateTimer(id, E.pause);
export const resumeTimer = (id: string) => {
  unlockAudio();
  return mutateTimer(id, E.resume);
};
/** Decide pause vs resume from the stored state (inside the transaction), not the rendered copy. */
export const togglePause = (t: Timer) => {
  unlockAudio();
  return mutateTimer(t.id, (cur, now) => (cur.state === 'running' ? E.pause(cur, now) : cur.state === 'paused' ? E.resume(cur, now) : cur));
};
export const extendTimer = async (id: string, minutes: number) => {
  const t = await mutateTimer(id, (t, now) => E.extend(t, minutes * MIN, now));
  if (t?.purpose === 'play') {
    toast({ message: '🎮 ゲームタイマーに +5分 はありません。時間が来たら「延長」で超過として記録できます', key: 'play' });
    return t;
  }
  // Running over the planned block: offer to push the rest of the day down.
  if (t?.blockId) void offerPushForTimer(id);
  return t;
};
export const stopTimer = (id: string) => mutateTimer(id, E.stop);
export const renameTimer = (id: string, label: string) => mutateTimer(id, (t) => E.rename(t, label));
/** Type a new time (remaining time, or the length of a reset countdown). */
export const setTimerTime = (id: string, ms: number) => mutateTimer(id, (t, now) => E.setTime(t, ms, now));
export const skipStep = (id: string) => mutateTimer(id, E.skip);
export const lapTimer = (id: string) => mutateTimer(id, E.lap);
export const restartTimer = (id: string) => mutateTimer(id, E.restart);
export const dismissTimer = (id: string) => removeTimer(id);

/** The timer that drives the tab title, Focus view and "+" shortcut. */
export function primaryTimer(timers: Timer[] | undefined, preferredId?: string): Timer | undefined {
  if (!timers?.length) return undefined;
  // An explicit choice wins even when finished (so it can be seen, restarted or dismissed).
  const pref = timers.find((t) => t.id === preferredId);
  if (pref) return pref;
  const active = timers.filter((t) => t.state !== 'done');
  return active.find((t) => t.state === 'running') ?? active[0] ?? timers[0];
}
