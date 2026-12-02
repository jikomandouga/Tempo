import { describe, expect, it } from 'vitest';
import { expand, occursOn, presetRule, ruleLabel, toRRuleString } from './recurrence';

describe('recurrence', () => {
  it('daily with interval', () => {
    const r = { freq: 'daily' as const, interval: 2 };
    expect(occursOn(r, '2026-12-01', '2026-12-01')).toBe(true);
    expect(occursOn(r, '2026-12-01', '2026-12-02')).toBe(false);
    expect(occursOn(r, '2026-12-01', '2026-12-03')).toBe(true);
    expect(occursOn(r, '2026-12-01', '2026-11-29')).toBe(false);
  });

  it('weekdays', () => {
    const r = presetRule('weekdays', '2026-12-01');
    // 2026-12-05 is Saturday, 12-07 Monday
    expect(occursOn(r, '2026-12-01', '2026-12-05')).toBe(false);
    expect(occursOn(r, '2026-12-01', '2026-12-07')).toBe(true);
    expect(ruleLabel(r, '2026-12-01')).toBe('平日');
  });

  it('biweekly counts Monday-based weeks', () => {
    const r = presetRule('biweekly', '2026-12-02'); // Wednesday
    expect(occursOn(r, '2026-12-02', '2026-12-09')).toBe(false);
    expect(occursOn(r, '2026-12-02', '2026-12-16')).toBe(true);
    expect(ruleLabel(r, '2026-12-02')).toBe('2週ごと 水曜');
  });

  it('monthly skips months without the day', () => {
    const r = presetRule('monthly', '2027-01-31');
    const occ = expand({ rule: r, dtstart: '2027-01-31', startLocal: '09:00', durationMin: 30, exdates: [] }, '2027-01-01', '2027-06-01');
    expect(occ.map((o) => o.occ)).toEqual(['2027-01-31', '2027-03-31', '2027-05-31']);
  });

  it('until, exdates and wall-clock start across DST', () => {
    const occ = expand(
      { rule: { freq: 'daily', interval: 1, until: '2027-03-30' }, dtstart: '2027-03-25', startLocal: '09:30', durationMin: 45, exdates: ['2027-03-27'] },
      '2027-03-01',
      '2027-04-10',
    );
    expect(occ.map((o) => o.occ)).toEqual(['2027-03-25', '2027-03-26', '2027-03-28', '2027-03-29', '2027-03-30']);
    for (const o of occ) {
      expect(new Date(o.start).getHours()).toBe(9);
      expect(new Date(o.start).getMinutes()).toBe(30);
      expect(o.end - o.start).toBe(45 * 60_000);
    }
  });

  it('serializes to RRULE text', () => {
    expect(toRRuleString({ freq: 'weekly', interval: 2, byDay: [1, 3], until: '2027-01-31' })).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270131');
  });
});
