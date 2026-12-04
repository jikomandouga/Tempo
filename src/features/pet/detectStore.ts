/**
 * What Tempo Watch reports (DESIGN.md 3.6), shared by the pet, game time and settings.
 * Auto records are written from Tempo Watch's own journal (it is the source of truth), so they are
 * identified by its session id and never counted twice; deleted ones are remembered here so the
 * next sync does not bring them back.
 */
import { create } from 'zustand';
import type { PlaySession } from '../../db/types';

export const WATCH_URL = 'http://127.0.0.1:47615';
const URL_KEY = 'tempo.watchUrl';
const DISMISSED_KEY = 'tempo.dismissedAutoPlays';
const KEEP_MS = 31 * 24 * 60 * 60_000;

/** Tempo Watch's address (overridable for tests and other ports). */
export function watchUrl(): string {
  try {
    return localStorage.getItem(URL_KEY) || WATCH_URL;
  } catch {
    return WATCH_URL;
  }
}

export const AUTO_PREFIX = 'auto-';
export const autoPlayId = (sessionId: string) => AUTO_PREFIX + sessionId;
export const isAutoPlayId = (id: string) => id.startsWith(AUTO_PREFIX);

export interface DetectedGame {
  /** Tempo Watch's session id. */
  id: string;
  name: string;
  start: number;
}

export type WatchConn = 'off' | 'checking' | 'ok' | 'missing';

interface DetectState {
  conn: WatchConn;
  playing: DetectedGame | null;
  set: (s: Partial<Pick<DetectState, 'conn' | 'playing'>>) => void;
}

export const useDetect = create<DetectState>((set) => ({
  conn: 'off',
  playing: null,
  set: (s) => set(s),
}));

/** The game being played now, if detection is on and connected. */
export const livePlaying = () => {
  const s = useDetect.getState();
  return s.conn === 'ok' ? s.playing : null;
};

/** The detected game as live play time, unless its record is already in `plays`. */
export function livePlays(plays: Pick<PlaySession, 'id'>[], playing = livePlaying()): { start: number }[] {
  if (!playing) return [];
  const id = autoPlayId(playing.id);
  return plays.some((p) => p.id === id) ? [] : [{ start: playing.start }];
}

function readDismissed(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
function writeDismissed(d: Record<string, number>) {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(d));
  } catch {
    /* storage blocked: a deleted auto record may come back once */
  }
}

/** The user deleted this auto record: don't import it again. */
export function dismissAutoPlay(id: string, now = Date.now()) {
  const d = readDismissed();
  for (const [k, t] of Object.entries(d)) if (now - t > KEEP_MS) delete d[k];
  d[id] = now;
  writeDismissed(d);
}
export function undismissAutoPlay(id: string) {
  const d = readDismissed();
  if (!(id in d)) return;
  delete d[id];
  writeDismissed(d);
}
export const isDismissed = (id: string) => id in readDismissed();
