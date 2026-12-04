import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../db/db';
import type { Timer } from '../../db/types';
import { addPlay, deletePlay, mutateTimer, restorePlay } from '../../db/actions';
import { DEFAULT_SETTINGS, ensurePetBorn, getSettings, markStageSeen, normalizeSettings, updatePet } from '../../db/settings';
import { buildBackup, restoreBackup, validateBackup, type Backup } from '../../db/backup';
import { newId } from '../../lib/id';
import { dayStart, MIN } from '../../lib/time';
import * as E from '../timer/engine';
import { OVERTIME_LABEL, playLeftMs, startOvertime, startPlay } from './play';

const game = (t: Timer): Timer => ({ ...t, purpose: 'play' });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 2, 15)); // Wednesday 15:00
  await Promise.all(db.tables.map((t) => t.clear()));
});
afterEach(() => vi.useRealTimers());

async function focusToday(minutes: number) {
  const start = dayStart(Date.now()) + 9 * 60 * MIN;
  await db.sessions.add({ id: newId(), timerId: 'w', label: '作業', tags: [], start, end: start + minutes * MIN, activeMs: minutes * MIN, idleMs: 0 });
}

describe('game timers', () => {
  it('log to plays, never as focus', async () => {
    const now = Date.now();
    const g = game(E.countdown('ゲーム', 30 * MIN, now - 20 * MIN));
    const w = E.stopwatch('作業', now - 10 * MIN);
    await db.timers.bulkAdd([g, w]);
    await mutateTimer(g.id, E.stop);
    await mutateTimer(w.id, E.stop);
    expect(await db.plays.toArray()).toMatchObject([{ timerId: g.id, activeMs: 20 * MIN, source: 'timer' }]);
    expect((await db.sessions.toArray()).map((s) => s.timerId)).toEqual([w.id]);
  });

  it('ignore +5分 and typed times; a restart stays game time', () => {
    const now = Date.now();
    const g = game(E.countdown('ゲーム', 30 * MIN, now));
    expect(E.extend(g, 5 * MIN, now)).toBe(g);
    expect(E.setTime(g, 50 * MIN, now)).toBe(g);
    expect(E.restart(g, now).purpose).toBe('play');
  });

  it('🎮 starts a countdown for what is left today; pressing again pauses and resumes the same timer', async () => {
    await focusToday(130); // +20 min earned
    await addPlay(30);
    const r = (await startPlay())!;
    expect(r.kind).toBe('countdown');
    expect(r.timer).toMatchObject({ purpose: 'play', type: 'countdown' });
    expect(r.timer.steps[0].durationMs).toBe((60 + 20 - 30) * MIN);

    vi.setSystemTime(Date.now() + 10 * MIN);
    expect(await playLeftMs()).toBe(40 * MIN);

    expect((await startPlay())!.timer.state).toBe('paused');
    expect((await startPlay())!.timer.state).toBe('running');
    expect(await db.timers.count()).toBe(1);
  });

  it('with nothing left it records overtime, replacing finished game timers', async () => {
    await addPlay(60);
    const old: Timer = { ...game(E.stopwatch('ゲーム', Date.now() - 5 * MIN)), state: 'done', resumedAt: undefined };
    await db.timers.add(old);
    const r = (await startPlay())!;
    expect(r.kind).toBe('overtime');
    expect(r.timer).toMatchObject({ type: 'stopwatch', label: OVERTIME_LABEL, purpose: 'play' });
    expect((await db.timers.toArray()).map((t) => t.id)).toEqual([r.timer.id]);
  });

  it('延長 resumes a paused game timer, or starts recording overtime after the countdown', async () => {
    const r = (await startPlay())!;
    await startPlay(); // pause
    const resumed = await startOvertime();
    expect(resumed).toMatchObject({ id: r.timer.id, state: 'running' });

    await mutateTimer(r.timer.id, (t) => ({ ...t, state: 'done', endAt: undefined, resumedAt: undefined }));
    const over = await startOvertime();
    expect(over).toMatchObject({ type: 'stopwatch', purpose: 'play', state: 'running' });
    expect(await db.timers.count()).toBe(1);
  });
});

describe('game records', () => {
  it('count for today, are bounded, and can be deleted and put back', async () => {
    vi.setSystemTime(new Date(2026, 11, 2, 0, 20));
    const p = await addPlay(45);
    expect(p).toMatchObject({ start: dayStart(Date.now()), activeMs: 45 * MIN, source: 'manual' });
    expect((await addPlay(5000)).activeMs).toBe(720 * MIN);
    const gone = await deletePlay(p.id);
    expect(await db.plays.get(p.id)).toBeUndefined();
    await restorePlay(gone!);
    expect(await db.plays.get(p.id)).toEqual(p);
  });

  it('are backed up; older backups without them still load', async () => {
    await addPlay(20);
    const b = JSON.parse(JSON.stringify(await buildBackup())) as Backup;
    await db.plays.clear();
    const v = validateBackup(b);
    if (typeof v === 'string') throw new Error(v);
    await restoreBackup(v);
    expect(await db.plays.count()).toBe(1);

    const { plays: _, ...older } = b.tables;
    const v2 = validateBackup({ ...b, tables: older });
    if (typeof v2 === 'string') throw new Error(v2);
    expect(v2.tables.plays).toEqual([]);
    expect(validateBackup({ ...b, tables: { ...b.tables, plays: [{ id: 'x', start: 1, end: 2 }] } })).toMatch(/plays/);
  });
});

describe('pet settings', () => {
  it('are checked field by field', () => {
    const raw = { goalMin: 99999, budgetMin: -5, penalty: 'x', born: 'bad', name: '  タマ  ', seenStage: 9, earn: 'yes', kind: 'robot' };
    expect(normalizeSettings({ pet: raw as never }).pet).toEqual({ ...DEFAULT_SETTINGS.pet, goalMin: 720, budgetMin: 0, name: 'タマ', seenStage: 5, born: undefined });
    expect(normalizeSettings({}).pet).toEqual(DEFAULT_SETTINGS.pet);
    // Rows saved before there was a choice of look are the round creature.
    expect(normalizeSettings({ pet: { ...DEFAULT_SETTINGS.pet, kind: undefined as never } }).pet.kind).toBe('tama');
    expect(normalizeSettings({ pet: { ...DEFAULT_SETTINGS.pet, kind: 'girl' } }).pet.kind).toBe('girl');
    for (const born of ['0001-01-01', '2026-02-30', '2026-13-01', '2026-1-1']) expect(normalizeSettings({ pet: { ...DEFAULT_SETTINGS.pet, born } }).pet.born).toBeUndefined();
    expect(normalizeSettings({ pet: { ...DEFAULT_SETTINGS.pet, born: '2024-02-29' } }).pet.born).toBe('2024-02-29');
  });

  it('the birthday is set once; each stage is announced once', async () => {
    await ensurePetBorn();
    vi.setSystemTime(new Date(2026, 11, 5, 9));
    await ensurePetBorn();
    await updatePet({ name: 'ポチ' });
    expect((await getSettings()).pet).toMatchObject({ born: '2026-12-02', name: 'ポチ' });

    expect(await markStageSeen(1)).toBe(true);
    expect(await markStageSeen(1)).toBe(false);
    expect(await markStageSeen(0)).toBe(false);
    expect((await getSettings()).pet.seenStage).toBe(1);
  });
});
