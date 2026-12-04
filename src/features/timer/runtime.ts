/**
 * Timer runtime: connects the pure engine to storage, the worker, audio and notifications.
 * Double-ring prevention (DESIGN.md 5.2): Web Lock with ifAvailable, then a Dexie
 * transaction that re-checks the stored timer — only the tab that actually advances it rings.
 */
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { Timer } from '../../db/types';
import { logSteps } from '../../db/actions';
import { advance, type CompletedStep, isDue } from './engine';
import { playAlarm } from '../../adapters/audio';
import { notify } from '../../adapters/notify';
import { toast } from '../../store/toast';
import { fmtMinutes } from '../../lib/time';
import { announcePlayEnd } from '../pet/play';

const LATE_MS = 60_000;

async function processDue(id: string) {
  const run = async () => {
    const res = await db.transaction('rw', [db.timers, db.sessions, db.plays, db.tasks], async () => {
      const t = await db.timers.get(id);
      const now = Date.now();
      if (!t || !isDue(t, now)) return null;
      const { timer, completed } = advance(t, now);
      // Lateness of the most recent step: after a multi-step catch-up the last one may have just ended.
      const lateMs = now - (completed[completed.length - 1]?.end ?? now);
      await db.timers.put(timer);
      await logSteps(timer, completed);
      return { timer, completed, lateMs };
    });
    if (res) announce(res.timer, res.completed, res.lateMs);
  };
  if (typeof navigator !== 'undefined' && navigator.locks) {
    await navigator.locks.request(`tempo-alarm-${id}`, { ifAvailable: true }, async (lock) => {
      if (lock) await run();
    });
  } else {
    await run();
  }
}

function announce(t: Timer, completed: CompletedStep[], lateMs: number) {
  const last = completed[completed.length - 1];
  const finished = t.state === 'done';
  // Game time ran out: its own message, offering recorded overtime instead of +5分.
  if (finished && t.purpose === 'play') {
    void announcePlayEnd(t, lateMs, LATE_MS);
    return;
  }
  if (lateMs > LATE_MS) {
    toast({ message: `「${t.label}」は${fmtMinutes(lateMs / 60_000)}前に${finished ? '終了し' : '区切りを迎え'}ました`, tone: 'warn' });
    playAlarm('soft');
    return;
  }
  const next = t.steps[t.stepIndex];
  const title = finished ? `⏰ ${t.label} 終了` : `${last?.step.label ?? t.label} 終了`;
  const body = finished ? 'タイマーが終了しました' : `次: ${next?.label ?? ''}${t.state === 'paused' ? '(開始待ち)' : ''}`;
  playAlarm(finished ? 'end' : 'step');
  void notify(title, body, t.id);
  toast({ message: `${title} — ${body}`, tone: finished ? 'success' : 'info' });
}

/** Mount once at the app root. */
export function useTimerRuntime(timers: Timer[] | undefined) {
  const [worker, setWorker] = useState<Worker | null>(null);

  useEffect(() => {
    let w: Worker | null = null;
    try {
      w = new Worker(new URL('./alarm.worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ type: string; id: string }>) => {
        if (e.data?.type === 'due') void processDue(e.data.id);
      };
      setWorker(w);
    } catch {
      w = null;
    }
    return () => w?.terminate();
  }, []);

  // Keep the worker's watch list in sync; also catch timers already overdue (e.g. after reload).
  useEffect(() => {
    if (!timers) return;
    const running = timers.filter((t) => t.state === 'running' && t.endAt != null);
    worker?.postMessage({ type: 'set', timers: running.map((t) => ({ id: t.id, endAt: t.endAt })) });
    const now = Date.now();
    for (const t of running) if (isDue(t, now)) void processDue(t.id);
    // Main-thread backup next to the worker: precise while the tab is visible, and the path a
    // faked clock (E2E) can drive. Double delivery is prevented by the lock + transaction.
    const handles = running.filter((t) => !isDue(t, now)).map((t) => setTimeout(() => void processDue(t.id), t.endAt! - now + 20));
    return () => handles.forEach(clearTimeout);
  }, [timers, worker]);

  // Fallback when workers are unavailable.
  useEffect(() => {
    if (worker) return;
    const h = setInterval(async () => {
      const now = Date.now();
      const due = await db.timers.where('state').equals('running').filter((t) => isDue(t, now)).toArray();
      for (const t of due) void processDue(t.id);
    }, 500);
    return () => clearInterval(h);
  }, [worker]);

  // Warn before closing the tab while a timer runs (alarms cannot ring once closed).
  useEffect(() => {
    const anyRunning = timers?.some((t) => t.state === 'running');
    if (!anyRunning) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [timers]);
}

export function useTimers(): Timer[] | undefined {
  return useLiveQuery(() => db.timers.orderBy('createdAt').toArray(), []);
}

/** Frame-synced clock for display only (never used to decide when a timer ends). */
export function useNow(active: boolean, intervalMs = 0): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) {
      setNow(Date.now());
      const h = setInterval(() => setNow(Date.now()), 30_000);
      return () => clearInterval(h);
    }
    if (intervalMs > 0) {
      const h = setInterval(() => setNow(Date.now()), intervalMs);
      return () => clearInterval(h);
    }
    let raf = 0;
    const loop = () => {
      setNow(Date.now());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, intervalMs]);
  return now;
}
