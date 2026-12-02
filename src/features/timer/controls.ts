/** Timer commands shared by the panel, focus view, palette and timeline. */
import { addTimer, mutateTimer, removeTimer } from '../../db/actions';
import { getSettings } from '../../db/settings';
import type { Timer } from '../../db/types';
import { notifyPermission, requestNotifyPermission } from '../../adapters/notify';
import { unlockAudio } from '../../adapters/audio';
import { toast } from '../../store/toast';
import { useUI } from '../../store/ui';
import { MIN } from '../../lib/time';
import * as E from './engine';

let askedNotify = false;

/** Ask for notification permission at the first timer start, with the reason (not on app launch). */
function maybeAskNotify() {
  if (askedNotify || notifyPermission() !== 'default') return;
  askedNotify = true;
  toast({
    message: 'タブが裏にあってもタイマー終了を知らせるには、通知を許可してください。',
    action: { label: '通知を許可', run: () => void requestNotifyPermission() },
    ttl: 15_000,
  });
}

async function start(t: Timer) {
  unlockAudio();
  await addTimer(t);
  useUI.getState().setFocusTimer(t.id);
  maybeAskNotify();
  return t;
}

export type Link = E.TimerLink;

export const startCountdown = (label: string, minutes: number, link: Link = {}) =>
  start(E.countdown(label || `${minutes}分タイマー`, minutes * MIN, Date.now(), link));

export const startStopwatch = (label = 'ストップウォッチ', link: Link = {}) => start(E.stopwatch(label, Date.now(), link));

export async function startPomodoro(label = 'ポモドーロ', link: Link = {}) {
  const s = await getSettings();
  return start(E.pomodoro(label, s.pomodoro, Date.now(), link));
}

export const startInterval = (label: string, workSec: number, restSec: number, rounds: number) =>
  start(E.interval(label || 'インターバル', workSec, restSec, rounds, Date.now()));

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
export const extendTimer = (id: string, minutes: number) => mutateTimer(id, (t, now) => E.extend(t, minutes * MIN, now));
export const stopTimer = (id: string) => mutateTimer(id, E.stop);
export const skipStep = (id: string) => mutateTimer(id, E.skip);
export const lapTimer = (id: string) => mutateTimer(id, E.lap);
export const restartTimer = (id: string) => mutateTimer(id, E.restart);
export const dismissTimer = (id: string) => removeTimer(id);

/** The timer that drives the tab title, Focus view and "+" shortcut. */
export function primaryTimer(timers: Timer[] | undefined, preferredId?: string): Timer | undefined {
  if (!timers?.length) return undefined;
  const pref = timers.find((t) => t.id === preferredId && t.state !== 'done');
  if (pref) return pref;
  const active = timers.filter((t) => t.state !== 'done');
  return active.find((t) => t.state === 'running') ?? active[0] ?? timers.find((t) => t.id === preferredId);
}
