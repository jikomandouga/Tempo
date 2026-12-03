import { describe, expect, it } from 'vitest';
import type { Block, Recurrence } from '../db/types';
import { escapeText, exportICS, fold, parseDuration, parseICS, parseRRule, unescapeText, unfold, zonedToEpoch } from './ics';
import { atMinute } from './time';

const day = new Date(2027, 0, 4).getTime(); // Monday
const blk = (p: Partial<Block>): Block => ({ id: 'b1', title: '会議', start: atMinute(day, 600), end: atMinute(day, 660), tz: 'Asia/Tokyo', kind: 'hard', source: 'user', ...p });

describe('ics text helpers', () => {
  it('escapes and unescapes', () => {
    const s = 'a,b;c\\d\ne';
    expect(unescapeText(escapeText(s))).toBe(s);
  });
  it('folds at 75 octets without splitting characters', () => {
    const line = 'SUMMARY:' + 'あ'.repeat(60);
    const folded = fold(line);
    for (const l of folded.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(unfold(folded)[0]).toBe(line);
  });
  it('parses durations', () => {
    expect(parseDuration('PT1H30M')).toBe(90 * 60_000);
    expect(parseDuration('P1DT2H')).toBe(26 * 3600_000);
    expect(parseDuration('P2W')).toBe(14 * 86400_000);
    expect(parseDuration('bad')).toBeNull();
  });
  it('converts zoned wall time, including DST', () => {
    expect(zonedToEpoch(2027, 1, 4, 9, 0, 0, 'Asia/Tokyo')).toBe(Date.UTC(2027, 0, 4, 0, 0, 0));
    expect(zonedToEpoch(2027, 7, 1, 9, 0, 0, 'America/New_York')).toBe(Date.UTC(2027, 6, 1, 13, 0, 0)); // EDT
    expect(zonedToEpoch(2027, 1, 1, 9, 0, 0, 'America/New_York')).toBe(Date.UTC(2027, 0, 1, 14, 0, 0)); // EST
  });
});

describe('RRULE parsing', () => {
  it('maps DAILY;BYDAY to weekly days and COUNT/UNTIL', () => {
    expect(parseRRule('FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR', '2027-01-04')).toEqual({ rule: { freq: 'weekly', interval: 1, byDay: [1, 2, 3, 4, 5] }, count: undefined });
    expect(parseRRule('FREQ=WEEKLY;INTERVAL=2;BYDAY=WE;COUNT=3', '2027-01-06')).toMatchObject({ count: 3 });
    expect(parseRRule('FREQ=MONTHLY;BYMONTHDAY=15;UNTIL=20270630T145959Z', '2027-01-15')).toMatchObject({ rule: { until: '2027-06-30' } });
  });
  it('reports unsupported rules', () => {
    expect(parseRRule('FREQ=YEARLY', '2027-01-01')).toHaveProperty('unsupported');
    expect(parseRRule('FREQ=MONTHLY;BYDAY=2TU', '2027-01-01')).toHaveProperty('unsupported');
    expect(parseRRule('FREQ=WEEKLY;BYSETPOS=1', '2027-01-01')).toHaveProperty('unsupported');
  });
});

describe('import', () => {
  it('reads UTC / TZID / floating events, overrides, exdates and skips all-day', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:a',
      'SUMMARY:UTC会議',
      'DTSTART:20270104T010000Z',
      'DURATION:PT45M',
      'BEGIN:VALARM',
      'TRIGGER:-PT10M',
      'END:VALARM',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:b',
      'SUMMARY:朝会',
      'DTSTART;TZID=Asia/Tokyo:20270104T090000',
      'DTEND;TZID=Asia/Tokyo:20270104T091500',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4',
      'EXDATE;TZID=Asia/Tokyo:20270106T090000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:b',
      'RECURRENCE-ID;TZID=Asia/Tokyo:20270111T090000',
      'SUMMARY:朝会(延長)',
      'DTSTART;TZID=Asia/Tokyo:20270111T090000',
      'DTEND;TZID=Asia/Tokyo:20270111T100000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:c',
      'SUMMARY:祝日',
      'DTSTART;VALUE=DATE:20270111',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:d',
      'STATUS:CANCELLED',
      'DTSTART:20270104T010000Z',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const r = parseICS(ics);
    expect(r.skipped).toMatchObject({ allDay: 1, cancelled: 1 });
    expect(r.cancelled).toEqual([{ uid: 'd' }]);
    const a = r.events.find((e) => e.uid === 'a')!;
    expect(a.end - a.start).toBe(45 * 60_000);
    const master = r.events.find((e) => e.uid === 'b' && e.rule)!;
    expect(master.rule).toMatchObject({ freq: 'weekly', byDay: [1, 3], until: '2027-01-13' });
    expect(master.exdates).toEqual(['2027-01-06']);
    expect(r.events.find((e) => e.recurrenceOf)?.recurrenceOf).toBe('2027-01-11');
  });
});

describe('export → import round trip', () => {
  it('keeps titles, times, kinds, rules and exceptions', () => {
    const rec: Recurrence = {
      id: 'r1',
      rule: { freq: 'weekly', interval: 1, byDay: [1], until: '2027-03-01' },
      dtstart: '2027-01-04',
      startLocal: '09:30',
      durationMin: 30,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      exdates: ['2027-01-18'],
      template: { title: '週次, 定例', kind: 'hard' },
      createdAt: 0,
    };
    const edited = blk({ id: 'o1', title: '週次(場所変更)', recurrenceId: 'r1', occ: '2027-01-11', start: atMinute(day + 7 * 86400_000, 600), end: atMinute(day + 7 * 86400_000, 630) });
    const single = blk({ id: 's1', title: 'ひとり作業', kind: 'flex' });
    const text = exportICS({ blocks: [edited, single], recurrences: [rec], isPristine: () => false, now: 0 });
    expect(text).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=');
    const r = parseICS(text);
    const m = r.events.find((e) => e.rule)!;
    expect(m.title).toBe('週次, 定例');
    expect(new Date(m.start).getHours()).toBe(9);
    expect(m.rule).toMatchObject({ freq: 'weekly', byDay: [1], until: '2027-03-01' });
    expect(m.exdates).toEqual(['2027-01-18']);
    expect(r.events.find((e) => e.recurrenceOf === '2027-01-11')?.title).toBe('週次(場所変更)');
    const s = r.events.find((e) => e.title === 'ひとり作業')!;
    expect(s).toMatchObject({ start: single.start, end: single.end, kind: 'flex' });
  });
});
