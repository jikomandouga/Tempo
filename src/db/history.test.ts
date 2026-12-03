import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { clearHistory, redo, revert, undo, useHistory } from './history';
import { createBlock, createTask, deleteBlock, deleteTask, moveBlocks, nudgeBlock, scheduleTask, updateBlock } from './actions';
import { deleteSeriesFrom, ensureOccurrences, setRepeat } from './recurring';
import { presetRule } from '../lib/recurrence';
import { addDays, dayStart, HOUR, MIN } from '../lib/time';

const day = addDays(dayStart(Date.now()), 1);

beforeEach(async () => {
  await Promise.all([db.tasks.clear(), db.blocks.clear(), db.recurrences.clear()]);
  clearHistory();
});

describe('undo/redo', () => {
  it('push-down returns an entry; reverting it restores the extended and the pushed blocks', async () => {
    const d = addDays(dayStart(Date.now()), 1);
    const a = await createBlock({ title: 'A', start: d + 9 * HOUR, end: d + 10 * HOUR });
    const b = await createBlock({ title: 'B', start: d + 10 * HOUR, end: d + 11 * HOUR });
    const entry = await moveBlocks('押し下げ', [{ id: b.id, start: d + 10.5 * HOUR, end: d + 11.5 * HOUR }], { id: a.id, end: d + 10.5 * HOUR });
    expect(entry).not.toBeNull();
    expect((await db.blocks.get(b.id))?.start).toBe(d + 10.5 * HOUR);
    expect(await revert(entry!)).toBe(true);
    expect((await db.blocks.get(a.id))?.end).toBe(d + 10 * HOUR);
    expect((await db.blocks.get(b.id))?.start).toBe(d + 10 * HOUR);
  });


  it('undoes and redoes a create', async () => {
    const b = await createBlock({ title: 'A', start: day + 9 * HOUR, end: day + 10 * HOUR });
    expect(await db.blocks.count()).toBe(1);
    expect((await undo()).ok).toBe(true);
    expect(await db.blocks.get(b.id)).toBeUndefined();
    expect((await redo()).ok).toBe(true);
    expect((await db.blocks.get(b.id))?.title).toBe('A');
  });

  it('restores a scheduled task to the inbox in one step', async () => {
    const t = await createTask({ title: 'T' });
    await scheduleTask(t, day + 9 * HOUR);
    expect((await db.tasks.get(t.id))?.status).toBe('planned');
    await undo();
    expect(await db.blocks.count()).toBe(0);
    expect((await db.tasks.get(t.id))?.status).toBe('inbox');
  });

  it('restores block links when a deleted task is undone', async () => {
    const t = await createTask({ title: 'T' });
    const b = await scheduleTask(t, day + 9 * HOUR);
    await deleteTask(t.id);
    expect((await db.blocks.get(b.id))?.taskId).toBeUndefined();
    await undo();
    expect((await db.blocks.get(b.id))?.taskId).toBe(t.id);
    expect(await db.tasks.get(t.id)).toBeTruthy();
  });

  it('coalesces rapid nudges into one step', async () => {
    const b = await createBlock({ title: 'A', start: day + 9 * HOUR, end: day + 10 * HOUR });
    await nudgeBlock(b.id, 15 * MIN, 15 * MIN);
    await nudgeBlock(b.id, 15 * MIN, 15 * MIN);
    await nudgeBlock(b.id, 15 * MIN, 15 * MIN);
    expect(useHistory.getState().undo).toHaveLength(2);
    await undo();
    expect((await db.blocks.get(b.id))?.start).toBe(day + 9 * HOUR);
  });

  it('a new action clears redo', async () => {
    await createBlock({ title: 'A', start: day, end: day + HOUR });
    await undo();
    await createBlock({ title: 'B', start: day, end: day + HOUR });
    expect((await redo()).ok).toBe(false);
  });

  it('refuses to undo over changes made outside history', async () => {
    const b = await createBlock({ title: 'A', start: day, end: day + HOUR });
    await updateBlock(b.id, { title: 'B' });
    await db.blocks.update(b.id, { title: 'C' }); // e.g. another tab without history
    const r = await undo();
    expect(r.ok).toBe(false);
    expect((await db.blocks.get(b.id))?.title).toBe('C');
  });

  it('reverts a specific older entry when its rows are untouched', async () => {
    const a = await createBlock({ title: 'A', start: day, end: day + HOUR });
    const entry = await deleteBlock(a.id);
    await createBlock({ title: 'B', start: day + 2 * HOUR, end: day + 3 * HOUR });
    expect(await revert(entry!)).toBe(true);
    expect(await db.blocks.count()).toBe(2);
  });
});

describe('recurring series', () => {
  it('materializes occurrences and skips deleted dates', async () => {
    const b = await createBlock({ title: '朝会', start: day + 9 * HOUR, end: day + 9.5 * HOUR });
    await setRepeat(b.id, presetRule('daily', '2000-01-01'));
    const occ = await db.blocks.where('recurrenceId').notEqual('').toArray();
    expect(occ.length).toBeGreaterThan(30);
    const second = occ.sort((x, y) => x.start - y.start)[1];
    await deleteBlock(second.id);
    await ensureOccurrences(day, addDays(day, 10));
    expect(await db.blocks.get(second.id)).toBeUndefined();
    expect(await db.blocks.where('[recurrenceId+occ]').equals([second.recurrenceId!, second.occ!]).count()).toBe(0);
  });

  it('undoing series creation removes later-materialized occurrences too', async () => {
    const b = await createBlock({ title: '朝会', start: day + 9 * HOUR, end: day + 9.5 * HOUR });
    await setRepeat(b.id, presetRule('daily', '2000-01-01'));
    await ensureOccurrences(day, addDays(day, 200));
    await undo(); // undo setRepeat
    await ensureOccurrences(day, addDays(day, 1));
    expect(await db.blocks.count()).toBe(1);
    expect((await db.blocks.get(b.id))?.recurrenceId).toBeUndefined();
  });

  it('apply-to-following splits the series and keeps edited occurrences', async () => {
    const b = await createBlock({ title: '朝会', start: day + 9 * HOUR, end: day + 9.5 * HOUR });
    await setRepeat(b.id, presetRule('daily', '2000-01-01'));
    const all = (await db.blocks.toArray()).sort((x, y) => x.start - y.start);
    const third = all[2];
    const fifth = all[4];
    await updateBlock(fifth.id, { title: '特別回' }); // edited by hand
    await updateBlock(third.id, { title: '新・朝会', start: third.start + HOUR, end: third.end + HOUR });
    await setRepeat(third.id, 'same');
    const after = (await db.blocks.toArray()).sort((x, y) => x.start - y.start);
    expect(after[0].title).toBe('朝会');
    expect(after[1].title).toBe('朝会');
    expect(after[2].title).toBe('新・朝会');
    expect(after[3].title).toBe('新・朝会');
    expect(new Date(after[3].start).getHours()).toBe(10);
    expect(after.find((x) => x.id === fifth.id)?.title).toBe('特別回');
    expect(after.find((x) => x.id === fifth.id)?.recurrenceId).toBeUndefined();
    const recs = await db.recurrences.toArray();
    expect(recs).toHaveLength(2);
    // One undo restores the original series.
    await undo();
    expect(await db.recurrences.count()).toBe(1);
  });

  it('split keeps deleted dates deleted and does not duplicate edited ones', async () => {
    const b = await createBlock({ title: '朝会', start: day + 9 * HOUR, end: day + 9.5 * HOUR });
    await setRepeat(b.id, presetRule('daily', '2000-01-01'));
    const all = (await db.blocks.toArray()).sort((x, y) => x.start - y.start);
    await deleteBlock(all[5].id);
    await updateBlock(all[6].id, { title: '特別回' });
    await setRepeat(all[2].id, 'same');
    await ensureOccurrences(day, addDays(day, 20));
    const keys = (await db.blocks.toArray()).map((x) => new Date(x.start).toDateString());
    expect(keys.filter((k) => k === new Date(all[5].start).toDateString())).toHaveLength(0);
    expect(keys.filter((k) => k === new Date(all[6].start).toDateString())).toHaveLength(1);
  });

  it('redo of a split after lazy materialization leaves no duplicates', async () => {
    const b = await createBlock({ title: '朝会', start: day + 9 * HOUR, end: day + 9.5 * HOUR });
    await setRepeat(b.id, presetRule('daily', '2000-01-01'));
    const all = (await db.blocks.toArray()).sort((x, y) => x.start - y.start);
    await setRepeat(all[2].id, 'same');
    await undo();
    await ensureOccurrences(day, addDays(day, 90)); // old series grows past the split point
    expect((await redo()).ok).toBe(true);
    await ensureOccurrences(day, addDays(day, 90));
    const perDay = new Map<string, number>();
    for (const x of await db.blocks.toArray()) {
      const k = new Date(x.start).toDateString();
      perDay.set(k, (perDay.get(k) ?? 0) + 1);
    }
    expect([...perDay.values()].every((n) => n === 1)).toBe(true);
  });

  it('deletes this and following occurrences', async () => {
    const b = await createBlock({ title: '朝会', start: day + 9 * HOUR, end: day + 9.5 * HOUR });
    await setRepeat(b.id, presetRule('daily', '2000-01-01'));
    const all = (await db.blocks.toArray()).sort((x, y) => x.start - y.start);
    await deleteSeriesFrom(all[3].id);
    await ensureOccurrences(day, addDays(day, 60));
    expect(await db.blocks.count()).toBe(3);
  });

  it('stopping at the first occurrence removes the series entirely', async () => {
    const b = await createBlock({ title: '朝会', start: day + 9 * HOUR, end: day + 9.5 * HOUR });
    await setRepeat(b.id, presetRule('daily', '2000-01-01'));
    await setRepeat(b.id, null);
    expect(await db.recurrences.count()).toBe(0);
    expect(await db.blocks.count()).toBe(1);
    expect((await db.blocks.get(b.id))?.recurrenceId).toBeUndefined();
  });
});
