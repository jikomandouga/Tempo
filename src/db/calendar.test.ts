import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { clearHistory, undo } from './history';
import { buildICS, importEvents } from './calendar';
import { buildBackup, restoreBackup, validateBackup } from './backup';
import { createBlock, createTask } from './actions';
import { setRepeat } from './recurring';
import { parseICS } from '../lib/ics';
import { presetRule } from '../lib/recurrence';
import { addDays, dayStart, HOUR } from '../lib/time';

const tomorrow = addDays(dayStart(Date.now()), 1);
const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  clearHistory();
});

const cal = (title: string) =>
  [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'UID:one@example',
    `SUMMARY:${title}`,
    `DTSTART:${stamp(tomorrow + 10 * HOUR)}`,
    `DTEND:${stamp(tomorrow + 11 * HOUR)}`,
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:series@example',
    'SUMMARY:毎日の朝会',
    `DTSTART:${stamp(tomorrow + 9 * HOUR)}`,
    `DTEND:${stamp(tomorrow + 9.25 * HOUR)}`,
    'RRULE:FREQ=DAILY;COUNT=5',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:old@example',
    'SUMMARY:昔の予定',
    'DTSTART:20200101T010000Z',
    'DTEND:20200101T020000Z',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

describe('calendar import', () => {
  it('imports, then updates by UID instead of duplicating; one undo step', async () => {
    const r1 = await importEvents(parseICS(cal('会議')));
    expect(r1.report).toMatchObject({ added: 2, series: 1, old: 1 });
    const blocks = await db.blocks.toArray();
    expect(blocks.filter((b) => b.title === '毎日の朝会')).toHaveLength(5);
    expect(blocks.find((b) => b.title === '会議')?.kind).toBe('hard');

    const r2 = await importEvents(parseICS(cal('会議(場所変更)')));
    expect(r2.report).toMatchObject({ added: 0, updated: 2 });
    expect((await db.blocks.toArray()).filter((b) => b.title.startsWith('会議'))).toHaveLength(1);
    expect((await db.blocks.toArray()).filter((b) => b.title === '毎日の朝会')).toHaveLength(5);

    await undo(); // second import
    await undo(); // first import
    expect(await db.blocks.count()).toBe(0);
    expect(await db.recurrences.count()).toBe(0);
  });

  it('round-trips the app\'s own export', async () => {
    const b = await createBlock({ title: '定例', start: tomorrow + 13 * HOUR, end: tomorrow + 14 * HOUR, kind: 'hard' });
    await setRepeat(b.id, presetRule('weekly', '2000-01-03'));
    await createBlock({ title: '単発', start: tomorrow + 15 * HOUR, end: tomorrow + 16 * HOUR });
    const { text } = await buildICS();
    const parsed = parseICS(text);
    expect(parsed.events.filter((e) => e.rule)).toHaveLength(1);
    expect(parsed.events.filter((e) => !e.rule)).toHaveLength(1);

    // Re-importing Tempo's own file updates the native rows instead of duplicating them.
    const r = await importEvents(parsed);
    expect(r.report.added).toBe(0);
    const all = await db.blocks.toArray();
    expect(all.filter((x) => x.title === '単発')).toHaveLength(1);
    const days = all.filter((x) => x.title === '定例').map((x) => dayStart(x.start));
    expect(new Set(days).size).toBe(days.length);
    expect(await db.recurrences.count()).toBe(1);
  });

  it('expands long COUNT rules and skips series that ended long ago', async () => {
    const p = parseICS(
      [
        'BEGIN:VCALENDAR',
        'BEGIN:VEVENT',
        'UID:monthly@example',
        'SUMMARY:月次',
        'DTSTART:20260115T010000Z',
        'DTEND:20260115T020000Z',
        'RRULE:FREQ=MONTHLY;COUNT=36',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'UID:ended@example',
        'SUMMARY:終わったシリーズ',
        'DTSTART:20200106T010000Z',
        'DTEND:20200106T020000Z',
        'RRULE:FREQ=WEEKLY;UNTIL=20200301T000000Z',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'),
    );
    expect(p.events.find((e) => e.uid === 'monthly@example')?.rule?.until).toBe('2028-12-15');
    const r = await importEvents(p);
    expect(r.report).toMatchObject({ series: 1, old: 1 });
  });
});

describe('calendar cancellations', () => {
  const ev = (lines: string[]) => ['BEGIN:VCALENDAR', ...lines, 'END:VCALENDAR'].join('\r\n');
  const day2 = (h: number) => stamp(addDays(tomorrow, 2) + h * HOUR);

  it('drops a cancelled occurrence from a series and removes a cancelled single event', async () => {
    await importEvents(parseICS(cal('会議')));
    expect((await db.blocks.toArray()).filter((b) => b.title === '毎日の朝会')).toHaveLength(5);
    const p = parseICS(
      ev([
        'BEGIN:VEVENT', 'UID:series@example', `RECURRENCE-ID:${day2(9)}`, 'STATUS:CANCELLED', `DTSTART:${day2(9)}`, 'END:VEVENT',
        'BEGIN:VEVENT', 'UID:one@example', 'STATUS:CANCELLED', `DTSTART:${stamp(tomorrow + 10 * HOUR)}`, 'END:VEVENT',
      ]),
    );
    expect(p.cancelled).toHaveLength(2);
    expect(p.skipped.cancelled).toBe(2);
    const r = await importEvents(p);
    expect(r.report.removed).toBe(2);
    const blocks = await db.blocks.toArray();
    expect(blocks.filter((b) => b.title === '毎日の朝会')).toHaveLength(4);
    expect(blocks.some((b) => b.title === '会議')).toBe(false);
    const rec = await db.recurrences.where('icsUid').equals('series@example').first();
    expect(rec?.exdates).toHaveLength(1);

    // One undo brings both back.
    await undo();
    expect((await db.blocks.toArray()).filter((b) => b.title === '毎日の朝会')).toHaveLength(5);
    expect((await db.blocks.toArray()).some((b) => b.title === '会議')).toBe(true);
  });

  it('a master plus its cancelled occurrence in one file never generates that date', async () => {
    const p = parseICS(
      ev([
        'BEGIN:VEVENT', 'UID:s2@example', 'SUMMARY:朝会', `DTSTART:${stamp(tomorrow + 9 * HOUR)}`, `DTEND:${stamp(tomorrow + 9.5 * HOUR)}`, 'RRULE:FREQ=DAILY;COUNT=4', 'END:VEVENT',
        'BEGIN:VEVENT', 'UID:s2@example', `RECURRENCE-ID:${day2(9)}`, 'STATUS:CANCELLED', `DTSTART:${day2(9)}`, 'END:VEVENT',
      ]),
    );
    await importEvents(p);
    expect((await db.blocks.toArray()).filter((b) => b.title === '朝会')).toHaveLength(3);
  });

  it('a cancelled series also removes its coming overrides; undo restores everything', async () => {
    await importEvents(
      parseICS(
        ev([
          'BEGIN:VEVENT', 'UID:s3@example', 'SUMMARY:朝会', `DTSTART:${stamp(tomorrow + 9 * HOUR)}`, `DTEND:${stamp(tomorrow + 9.5 * HOUR)}`, 'RRULE:FREQ=DAILY;COUNT=4', 'END:VEVENT',
          'BEGIN:VEVENT', 'UID:s3@example', 'SUMMARY:朝会(変更)', `RECURRENCE-ID:${day2(9)}`, `DTSTART:${day2(11)}`, `DTEND:${day2(11.5)}`, 'END:VEVENT',
        ]),
      ),
    );
    expect(await db.blocks.count()).toBe(4);
    const r = await importEvents(parseICS(ev(['BEGIN:VEVENT', 'UID:s3@example', 'STATUS:CANCELLED', `DTSTART:${stamp(tomorrow + 9 * HOUR)}`, 'END:VEVENT'])));
    expect(r.report.removed).toBe(2);
    expect(await db.blocks.count()).toBe(0);
    await undo();
    expect(await db.blocks.count()).toBe(4);
    expect(await db.recurrences.count()).toBe(1);
  });

  it('a cancelled series removes the series and its coming occurrences', async () => {
    await importEvents(parseICS(cal('会議')));
    const r = await importEvents(parseICS(ev(['BEGIN:VEVENT', 'UID:series@example', 'STATUS:CANCELLED', `DTSTART:${stamp(tomorrow + 9 * HOUR)}`, 'END:VEVENT'])));
    expect(r.report.removed).toBe(1);
    expect(await db.recurrences.count()).toBe(0);
    expect((await db.blocks.toArray()).filter((b) => b.title === '毎日の朝会')).toHaveLength(0);
  });
});

describe('backup', () => {
  it('validates and restores everything', async () => {
    await createTask({ title: 'T' });
    await createBlock({ title: 'B', start: tomorrow, end: tomorrow + HOUR });
    const backup = JSON.parse(JSON.stringify(await buildBackup()));
    await Promise.all([db.tasks.clear(), db.blocks.clear()]);
    await createTask({ title: 'あとから' });
    const v = validateBackup(backup);
    if (typeof v === 'string') throw new Error(v);
    await restoreBackup(v);
    expect((await db.tasks.toArray()).map((t) => t.title)).toEqual(['T']);
    expect(await db.blocks.count()).toBe(1);
  });

  it('rejects foreign or broken files with a reason', () => {
    expect(validateBackup({ foo: 1 })).toMatch(/Tempo/);
    expect(validateBackup({ app: 'tempo', version: 99, tables: {} })).toMatch(/バージョン/);
    expect(validateBackup({ app: 'tempo', version: 1, tables: { blocks: [{ id: 'x', start: 5, end: 1, kind: 'flex' }] } })).toMatch(/blocks/);
  });
});
