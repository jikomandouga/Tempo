import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/db';
import { deletePlay, restorePlay } from '../../db/actions';
import { DEFAULT_SETTINGS } from '../../db/settings';
import { dayStart, MIN } from '../../lib/time';
import { useToasts } from '../../store/toast';
import * as E from '../timer/engine';
import { checkLimit, importSessions, onGameStart } from './detect';
import { autoPlayId, livePlays, useDetect } from './detectStore';
import { playLeftMs, startPlay } from './play';

// A tiny localStorage for node (deleted auto records and "already alerted" keys live there).
const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const NOW = new Date(2026, 11, 2, 15).getTime();
const at = (h: number, m = 0) => new Date(2026, 11, 2, h, m).getTime();
// Every toast shown (same-key toasts replace each other on screen, so count them as they come).
let shown: string[] = [];
useToasts.subscribe((s, prev) => {
  const last = s.toasts[s.toasts.length - 1];
  if (last && last !== prev.toasts[prev.toasts.length - 1]) shown.push(last.message);
});
const messages = () => shown;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  store.clear();
  useToasts.setState({ toasts: [] });
  shown = [];
  useDetect.setState({ conn: 'off', playing: null });
  await Promise.all(db.tables.map((t) => t.clear()));
  await db.settings.put({ ...DEFAULT_SETTINGS, pet: { ...DEFAULT_SETTINGS.pet, born: '2026-12-01', detect: true } });
});
afterEach(() => vi.useRealTimers());

describe('records from Tempo Watch', () => {
  it('are imported once, skip blips, and stay deleted when the user deletes them', async () => {
    const list = [
      { id: 's1', name: 'Hades', start: at(10), end: at(10, 40) },
      { id: 'blip', name: 'Crash', start: at(11), end: at(11) + 20_000 },
    ];
    expect(await importSessions(list)).toBe(1);
    expect(await importSessions(list)).toBe(0); // again, or from another tab: nothing new
    const p = (await db.plays.get(autoPlayId('s1')))!;
    expect(p).toMatchObject({ source: 'auto', label: 'Hades', activeMs: 40 * MIN });

    await deletePlay(p.id);
    expect(await importSessions(list)).toBe(0);
    expect(await db.plays.count()).toBe(0);
    await restorePlay(p); // 元に戻す
    await db.plays.clear();
    expect(await importSessions(list)).toBe(1);
  });

  it('the game being played counts as game time until its record arrives', async () => {
    const g = { id: 's2', name: 'Hades', start: NOW - 25 * MIN };
    useDetect.setState({ conn: 'ok', playing: g });
    expect(await playLeftMs()).toBe(35 * MIN); // 60 allowed, 25 played
    expect(livePlays([], g)).toEqual([{ start: g.start }]);
    await importSessions([{ id: 's2', name: 'Hades', start: g.start, end: NOW }]);
    expect(await playLeftMs()).toBe(35 * MIN); // not twice
    useDetect.setState({ conn: 'missing' });
    expect(livePlays([])).toEqual([]);
  });
});

describe('while a game is detected', () => {
  it('a running 🎮 timer is stopped (logged), and 🎮 does not start another one', async () => {
    const t = { ...E.countdown('ゲーム', 60 * MIN, NOW - 10 * MIN), purpose: 'play' as const };
    await db.timers.add(t);
    const g = { id: 's3', name: 'Celeste', start: NOW };
    useDetect.setState({ conn: 'ok', playing: g });
    await onGameStart(g);
    expect((await db.timers.get(t.id))?.state).toBe('done');
    expect(await db.plays.count()).toBe(1); // the 10 minutes of the timer
    expect(messages().join()).toContain('自動の記録に切り替えました');

    expect(await startPlay()).toBeNull();
    expect((await db.timers.toArray()).filter((x) => x.state !== 'done')).toHaveLength(0);
  });

  it('warns 5 minutes before the limit, and rings once when it is over', async () => {
    const g = { id: 's4', name: 'Hades', start: NOW - 56 * MIN };
    useDetect.setState({ conn: 'ok', playing: g });
    await checkLimit(g);
    expect(messages().join()).toContain('あと4分');
    await checkLimit(g);
    expect(messages()).toHaveLength(1);

    vi.setSystemTime(NOW + 5 * MIN);
    await checkLimit(g);
    await checkLimit(g);
    expect(messages().filter((m) => m.includes('超えました'))).toHaveLength(1);
    expect(messages()).toHaveLength(2); // the warning, then the alarm: each once
    expect(messages().join()).toContain('ちくたまが悲しんでいます');
  });

  it('starting a game with nothing left only says it is over', async () => {
    await db.plays.add({ id: 'p', start: dayStart(NOW) + 9 * 60 * MIN, end: dayStart(NOW) + 10 * 60 * MIN, activeMs: 60 * MIN, source: 'manual' });
    const g = { id: 's5', name: 'Hades', start: NOW };
    useDetect.setState({ conn: 'ok', playing: g });
    await checkLimit(g);
    expect(messages()).toHaveLength(1);
    expect(messages()[0]).toContain('超えました');
  });
});
