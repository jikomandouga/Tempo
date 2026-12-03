/** Delivers calm reminders (see reminders.ts) — once per moment, across tabs. */
import { extendTimer } from '../timer/controls';
import { useEffect } from 'react';
import { db } from '../../db/db';
import { getSettings } from '../../db/settings';
import { playAlarm } from '../../adapters/audio';
import { notify } from '../../adapters/notify';
import { toast } from '../../store/toast';
import { useUI } from '../../store/ui';
import { MIN } from '../../lib/time';
import { dueReminders, type Reminder, STRONG_WINDOW_MS } from './reminders';

const CHECK_MS = 15_000;
const FIRED_KEY = 'tempo.firedReminders';
const KEEP_MS = 36 * 60 * MIN;

/** Claim a reminder for this tab: a Web Lock serializes tabs, localStorage remembers what fired. */
async function claim(r: Reminder, now: number): Promise<boolean> {
  const mark = () => {
    try {
      const fired = JSON.parse(localStorage.getItem(FIRED_KEY) ?? '{}') as Record<string, number>;
      if (fired[r.key]) return false;
      for (const [k, t] of Object.entries(fired)) if (now - t > KEEP_MS) delete fired[k];
      fired[r.key] = now;
      localStorage.setItem(FIRED_KEY, JSON.stringify(fired));
      return true;
    } catch {
      // Storage blocked: deliver anyway (a rare duplicate beats a silent miss).
      return true;
    }
  };
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request(`tempo-reminder-${r.key}`, { ifAvailable: true }, (lock) => (lock ? mark() : false));
  }
  return mark();
}

function deliver(r: Reminder) {
  if (r.tier === 'strong') {
    playAlarm('step');
    void notify(r.title, r.body, r.key);
    toast({ message: `${r.title} — ${r.body}`, tone: 'warn', key: r.key });
  } else {
    playAlarm('soft');
    const id = r.timerId;
    toast({ message: `${r.title}(${r.body})`, key: r.key, action: id ? { label: '+5分', run: () => void extendTimer(id, 5) } : undefined });
  }
}

/** Mount once at the app root. */
export function useReminders() {
  useEffect(() => {
    let since = Date.now() - STRONG_WINDOW_MS;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        const now = Date.now();
        const [s, timers, blocks] = await Promise.all([
          getSettings(),
          db.timers.toArray(),
          db.blocks.where('start').between(now - 10 * MIN, now + 10 * MIN, true, true).toArray(),
        ]);
        const due = dueReminders({ timers, blocks, prefs: s.reminders, quiet: s.quietHours, focusMode: useUI.getState().view === 'focus' }, since, now);
        since = now;
        for (const r of due) if (await claim(r, now)) deliver(r);
      } finally {
        busy = false;
      }
    };
    void check();
    const h = setInterval(() => void check(), CHECK_MS);
    const onVis = () => document.visibilityState === 'visible' && void check();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(h);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
}
