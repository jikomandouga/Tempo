import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { createFromParsed } from './actions';
import { parseQuickInput } from '../lib/nlparse';
import { addDays, atMinute, dayStart } from '../lib/time';

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('quick input → task', () => {
  it('a date without a time becomes the deadline (end of that day)', async () => {
    const today = dayStart(Date.now());
    const r = await createFromParsed(parseQuickInput('レポート 明日 45分'), today);
    expect(r?.kind).toBe('task');
    if (r?.kind !== 'task') return;
    expect(r.task.title).toBe('レポート');
    expect(r.task.estimateMin).toBe(45);
    expect(r.task.deadline).toBe(atMinute(addDays(today, 1), 23 * 60 + 59));
  });

  it('no date, no deadline', async () => {
    const r = await createFromParsed(parseQuickInput('レポート 45分'), dayStart(Date.now()));
    expect(r?.kind === 'task' && r.task.deadline).toBeFalsy();
  });
});
