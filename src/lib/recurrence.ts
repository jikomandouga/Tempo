/**
 * Recurrence rules (an RRULE-compatible subset) and their expansion into occurrences.
 * Dates are local calendar keys ('YYYY-MM-DD') and times are wall-clock ('HH:mm'), so a
 * weekly 9:00 meeting stays at 9:00 across DST changes.
 */
import { atMinute, MIN } from './time';

export type Freq = 'daily' | 'weekly' | 'monthly';

export interface RRule {
  freq: Freq;
  /** Every n days / weeks / months (≥1). */
  interval: number;
  /** weekly only: weekdays, 0 = Sunday … 6 = Saturday. Defaults to dtstart's weekday. */
  byDay?: number[];
  /** monthly only: day of month (1–31). Defaults to dtstart's day. Months without that day are skipped. */
  byMonthDay?: number;
  /** Last date (inclusive) an occurrence may fall on. */
  until?: string;
}

export interface Occurrence {
  occ: string;
  start: number;
  end: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function dateKey(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parts(key: string): [number, number, number] {
  const [y, m, d] = key.split('-').map(Number);
  return [y, m, d];
}

/** Local midnight of a date key. */
export function keyToDay(key: string): number {
  const [y, m, d] = parts(key);
  return new Date(y, m - 1, d).getTime();
}

/** Calendar-day number (DST-proof: computed in UTC from the date fields). */
const dayNum = (key: string) => {
  const [y, m, d] = parts(key);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
};
const weekday = (key: string) => {
  const [y, m, d] = parts(key);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
/** Monday-based week number. */
const weekNum = (key: string) => Math.floor((dayNum(key) - ((weekday(key) + 6) % 7)) / 7);

export function shiftKey(key: string, days: number): string {
  const [y, m, d] = parts(key);
  return dateKey(new Date(y, m - 1, d + days).getTime());
}

export function hhmm(t: number): string {
  const d = new Date(t);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function hhmmToMin(s: string): number {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
}

export function occursOn(rule: RRule, dtstart: string, key: string): boolean {
  if (key < dtstart) return false;
  if (rule.until && key > rule.until) return false;
  const iv = Math.max(1, Math.floor(rule.interval || 1));
  switch (rule.freq) {
    case 'daily':
      return (dayNum(key) - dayNum(dtstart)) % iv === 0;
    case 'weekly': {
      const days = rule.byDay?.length ? rule.byDay : [weekday(dtstart)];
      return days.includes(weekday(key)) && (weekNum(key) - weekNum(dtstart)) % iv === 0;
    }
    case 'monthly': {
      const [y0, m0, d0] = parts(dtstart);
      const [y, m, d] = parts(key);
      const months = (y - y0) * 12 + (m - m0);
      return months % iv === 0 && d === (rule.byMonthDay ?? d0);
    }
  }
}

export interface RecurrenceLike {
  rule: RRule;
  dtstart: string;
  startLocal: string;
  durationMin: number;
  exdates: string[];
}

/** Occurrences whose date is in [fromKey, toKey) — exdates excluded. */
export function expand(r: RecurrenceLike, fromKey: string, toKey: string): Occurrence[] {
  const out: Occurrence[] = [];
  let key = fromKey < r.dtstart ? r.dtstart : fromKey;
  const ex = new Set(r.exdates);
  const startMin = hhmmToMin(r.startLocal);
  // Guard against runaway loops (a range is at most a few months in practice).
  for (let i = 0; key < toKey && i < 1000; i++, key = shiftKey(key, 1)) {
    if (r.rule.until && key > r.rule.until) break;
    if (ex.has(key) || !occursOn(r.rule, r.dtstart, key)) continue;
    const start = atMinute(keyToDay(key), startMin);
    out.push({ occ: key, start, end: start + r.durationMin * MIN });
  }
  return out;
}

const WD = '日月火水木金土';

export function ruleLabel(rule: RRule, dtstart: string): string {
  const iv = Math.max(1, rule.interval || 1);
  let s: string;
  if (rule.freq === 'daily') s = iv === 1 ? '毎日' : `${iv}日ごと`;
  else if (rule.freq === 'weekly') {
    const days = [...(rule.byDay?.length ? rule.byDay : [weekday(dtstart)])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const weekdays = days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d));
    const names = weekdays ? '平日' : days.map((d) => WD[d]).join('・') + '曜';
    s = iv === 1 ? (weekdays ? '平日' : `毎週 ${names}`) : `${iv}週ごと ${names}`;
  } else {
    const d = rule.byMonthDay ?? parts(dtstart)[2];
    s = iv === 1 ? `毎月${d}日` : `${iv}か月ごと ${d}日`;
  }
  return rule.until ? `${s}(${rule.until.slice(5).replace('-', '/')}まで)` : s;
}

export type RulePreset = 'daily' | 'weekdays' | 'weekly' | 'biweekly' | 'monthly';

export function presetRule(p: RulePreset, dtstart: string): RRule {
  switch (p) {
    case 'daily':
      return { freq: 'daily', interval: 1 };
    case 'weekdays':
      return { freq: 'weekly', interval: 1, byDay: [1, 2, 3, 4, 5] };
    case 'weekly':
      return { freq: 'weekly', interval: 1, byDay: [weekday(dtstart)] };
    case 'biweekly':
      return { freq: 'weekly', interval: 2, byDay: [weekday(dtstart)] };
    case 'monthly':
      return { freq: 'monthly', interval: 1, byMonthDay: parts(dtstart)[2] };
  }
}

export const RULE_PRESETS: { id: RulePreset; label: (dtstart: string) => string }[] = [
  { id: 'daily', label: () => '毎日' },
  { id: 'weekdays', label: () => '平日(月〜金)' },
  { id: 'weekly', label: (k) => `毎週 ${WD[weekday(k)]}曜` },
  { id: 'biweekly', label: (k) => `隔週 ${WD[weekday(k)]}曜` },
  { id: 'monthly', label: (k) => `毎月${parts(k)[2]}日` },
];

/** RFC 5545 text (for export / interop). */
export function toRRuleString(rule: RRule): string {
  const p = [`FREQ=${rule.freq.toUpperCase()}`];
  if (rule.interval > 1) p.push(`INTERVAL=${rule.interval}`);
  if (rule.freq === 'weekly' && rule.byDay?.length) p.push(`BYDAY=${rule.byDay.map((d) => ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][d]).join(',')}`);
  if (rule.freq === 'monthly' && rule.byMonthDay) p.push(`BYMONTHDAY=${rule.byMonthDay}`);
  if (rule.until) p.push(`UNTIL=${rule.until.replace(/-/g, '')}`);
  return p.join(';');
}
