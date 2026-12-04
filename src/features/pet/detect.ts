/**
 * Automatic game time from Tempo Watch (DESIGN.md 3.6).
 *  - Tempo Watch's journal is the record: finished sessions become `plays` (id 'auto-' + its id),
 *    so syncing again, or from several tabs, never counts twice. Deleted ones stay deleted.
 *  - The game being played now counts as live game time (see livePlays) until its record arrives.
 *  - 5 minutes before and when the allowance runs out: a reminder and an alarm, once per game.
 *  - A manual 🎮 timer still running when a game is detected is stopped (it would count twice).
 */
import { useEffect } from 'react';
import { db } from '../../db/db';
import { mutateTimer } from '../../db/actions';
import { getSettings } from '../../db/settings';
import type { PlaySession } from '../../db/types';
import { playAlarm } from '../../adapters/audio';
import { notify } from '../../adapters/notify';
import { toast } from '../../store/toast';
import { fmtMinutes, MIN } from '../../lib/time';
import * as E from '../timer/engine';
import { claimOnce } from '../notify/claim';
import { inQuietHours } from '../notify/reminders';
import { autoPlayId, type DetectedGame, isDismissed, useDetect, watchUrl } from './detectStore';
import { petName } from './pet';
import { isPlay, playLeftMs } from './play';

export const POLL_MS = 3000;
const SYNC_MS = 60_000;
const SINCE_MS = 30 * 24 * 60 * MIN;
/** Shorter sessions are launch blips or crashes, not play. */
export const MIN_AUTO_MS = MIN;
export const WARN_LEFT_MS = 5 * MIN;

interface WatchSession {
  id: string;
  name: string;
  start: number;
  end: number;
}

/** Store finished sessions that are not recorded yet (and were not deleted by the user). */
export async function importSessions(list: WatchSession[]): Promise<number> {
  const rows: PlaySession[] = list
    .filter((s) => typeof s?.id === 'string' && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end - s.start >= MIN_AUTO_MS)
    .map((s) => ({ id: autoPlayId(s.id), start: s.start, end: s.end, activeMs: s.end - s.start, source: 'auto' as const, label: String(s.name ?? '').slice(0, 80) }))
    .filter((p) => !isDismissed(p.id));
  if (!rows.length) return 0;
  return db.transaction('rw', db.plays, async () => {
    const have = await db.plays.bulkGet(rows.map((r) => r.id));
    const fresh = rows.filter((_, i) => !have[i]);
    if (fresh.length) await db.plays.bulkAdd(fresh);
    return fresh.length;
  });
}

async function syncSessions(base: string, now: number) {
  try {
    const res = await fetch(`${base}/sessions?since=${now - SINCE_MS}`, { cache: 'no-store' });
    if (!res.ok) return;
    const body = (await res.json()) as { sessions?: WatchSession[] };
    await importSessions(body.sessions ?? []);
  } catch {
    /* Tempo Watch went away: the next status poll says so */
  }
}

/** A game started: stop a manual game timer (counted twice otherwise) and say what is left. */
export async function onGameStart(g: DetectedGame, now = Date.now()) {
  const open = (await db.timers.toArray()).filter((t) => isPlay(t) && t.state !== 'done');
  for (const t of open) await mutateTimer(t.id, E.stop);
  if (!(await claimOnce(`auto-start-${g.id}`, now))) return;
  // On the clock's minute, like the pet card, so the two say the same.
  const left = await playLeftMs(Math.floor(now / MIN) * MIN);
  const switched = open.length ? '(🎮 タイマーは止めて、自動の記録に切り替えました)' : '';
  toast({
    message: left > 0 ? `🎮 「${g.name}」を記録しています。今日の残り ${fmtMinutes(Math.floor(left / MIN))}${switched}` : `🎮 「${g.name}」を記録しています。今日のゲーム時間は残っていません${switched}`,
    tone: left > 0 ? undefined : 'warn',
    key: 'play',
  });
}

/** Over the allowance: an alarm once per game. Almost there: a calm reminder (not in quiet hours). */
export async function checkLimit(g: DetectedGame, now = Date.now()) {
  const left = await playLeftMs(now);
  const s = await getSettings();
  if (left <= 0) {
    if (!(await claimOnce(`auto-over-${g.id}`, now))) return;
    const sad = s.pet.enabled ? `${petName(s.pet)}が悲しんでいます` : '';
    playAlarm('end');
    void notify('🎮 ゲームの時間を超えました', `「${g.name}」をやめると、超過はここで止まります。${sad}`, `auto-over-${g.id}`);
    toast({ message: `🎮 ゲームの時間を超えました。ここからは超過です。${sad}`, tone: 'warn', key: 'play', ttl: 60_000 });
  } else if (left <= WARN_LEFT_MS && !inQuietHours(s.quietHours, now)) {
    if (!(await claimOnce(`auto-warn-${g.id}`, now))) return;
    playAlarm('soft');
    toast({ message: `🎮 今日のゲーム時間は、あと${fmtMinutes(Math.ceil(left / MIN))}です`, key: 'play' });
  }
}

/** Mount once (the pet provider does): polls Tempo Watch while detection is on. */
export function useGameDetect(on: boolean) {
  useEffect(() => {
    const set = useDetect.getState().set;
    if (!on) {
      set({ conn: 'off', playing: null });
      return;
    }
    set({ conn: 'checking', playing: null });
    const base = watchUrl();
    let worker: Worker;
    try {
      worker = new Worker(new URL('./detect.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      set({ conn: 'missing' });
      return;
    }
    // Turned off while a poll was being handled: drop what is left of it (no stale state or alarms).
    let stopped = false;
    let prev: DetectedGame | null = null;
    let lastSync = 0;
    let queue = Promise.resolve();
    const handle = async (m: { ok: boolean; data?: { playing?: DetectedGame | null } }) => {
      if (stopped) return;
      const now = Date.now();
      if (!m.ok) {
        set({ conn: 'missing', playing: null });
        prev = null;
        return;
      }
      const p = m.data?.playing;
      const playing = p && typeof p.id === 'string' && Number.isFinite(p.start) ? { id: p.id, name: String(p.name ?? ''), start: p.start } : null;
      const was = useDetect.getState().conn;
      set({ conn: 'ok', playing });
      // Sync when connecting, when a game ends (its record is ready), and now and then.
      if (was !== 'ok' || prev?.id !== playing?.id || now - lastSync > SYNC_MS) {
        lastSync = now;
        await syncSessions(base, now);
        if (stopped) return;
      }
      if (playing && prev?.id !== playing.id) await onGameStart(playing, now);
      if (stopped) return;
      prev = playing;
      if (playing) await checkLimit(playing, now);
    };
    worker.onmessage = (e) => {
      if (stopped) return;
      queue = queue.then(() => handle(e.data)).catch(() => undefined);
    };
    worker.postMessage({ type: 'start', url: base, everyMs: POLL_MS });
    return () => {
      stopped = true;
      worker.terminate();
      set({ conn: 'off', playing: null });
    };
  }, [on]);
}
