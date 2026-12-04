/**
 * Rule-based quick-input parser (Japanese + basic English). No LLM.
 *   "会議 15時 30分 #仕事 !固定"   → block 15:00–15:30, hard, tag 仕事
 *   "資料作成 45分 #仕事 !高"       → task, estimate 45, importance 3
 *   "明日 10:00-11:30 レビュー"     → block tomorrow
 *   "5分"                          → duration only (palette offers a timer)
 * Only tokens that parse to a valid value are removed from the title; anything
 * invalid ("25:00", "0分", "2/30") stays in the title so nothing is silently lost.
 */
import type { Importance } from '../db/types';

export interface Parsed {
  title: string;
  /** Days from today (今日=0, 明日=1 ...). */
  dayOffset?: number;
  /** Explicit calendar date (year omitted → resolved by the caller). */
  date?: { year?: number; month: number; day: number };
  startMin?: number;
  /** Minutes from the start day's midnight; > 1440 means it ends the next day. */
  endMin?: number;
  durationMin?: number;
  tags: string[];
  hard: boolean;
  importance?: Importance;
}

const TIME = String.raw`(?:(?:午前|午後)\s*)?\d{1,2}(?:[:：]\d{2}|時(?!間)(?:\d{1,2}分|半)?)(?:\s*[ap]m\b)?|\d{1,2}\s*[ap]m\b`;
const RANGE_RE = new RegExp(String.raw`(${TIME})\s*[-~〜～–]\s*(${TIME})`, 'i');
const SINGLE_RE = new RegExp(String.raw`(${TIME})(?:\s*から)?`, 'i');

export function timeTokenToMinutes(tok: string): number | undefined {
  const m = tok.match(/(\d{1,2})(?:[:：](\d{2})|時(?:(\d{1,2})分|(半))?)?/);
  if (!m) return undefined;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : m[3] ? Number(m[3]) : m[4] ? 30 : 0;
  const pm = /午後|pm/i.test(tok);
  const am = /午前|am/i.test(tok);
  if ((pm || am) && h > 12) return undefined;
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return undefined;
  return h * 60 + min;
}

/** Valid calendar date? (Feb 30 → false). Year defaults to a leap year so 2/29 is accepted. */
export function isValidDate(month: number, day: number, year = 2024): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const d = new Date(year, month - 1, day);
  return d.getMonth() === month - 1 && d.getDate() === day;
}

export function parseQuickInput(input: string): Parsed {
  let s = ` ${input.normalize('NFKC')} `;
  const out: Parsed = { title: '', tags: [], hard: false };
  /** Remove the first match only if `fn` accepts it (returns anything but false). */
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => boolean | void) => {
    const m = s.match(re);
    if (!m || m.index == null) return false;
    if (fn(m) === false) return false;
    s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
    return true;
  };

  // tags
  while (take(/#([^\s#!]+)/, (m) => void (out.tags.includes(m[1]) || out.tags.push(m[1]))));

  // flags
  while (
    take(/!(固定|hard|高|中|低|high|mid|low)/i, (m) => {
      const f = m[1].toLowerCase();
      if (f === '固定' || f === 'hard') out.hard = true;
      else out.importance = f === '高' || f === 'high' ? 3 : f === '低' || f === 'low' ? 1 : 2;
    })
  );

  // relative day
  take(/明後日|あさって/, () => void (out.dayOffset = 2)) ||
    take(/明日|あした|\btomorrow\b/i, () => void (out.dayOffset = 1)) ||
    take(/今日|きょう|\btoday\b/i, () => void (out.dayOffset = 0));

  // explicit date: 2026/12/24, 2026年12月24日, 12月24日, 12/24
  const setDate = (y: string | undefined, mo: string, d: string) => {
    const year = y ? Number(y) : undefined;
    const month = Number(mo);
    const day = Number(d);
    if (!isValidDate(month, day, year)) return false;
    out.date = { year, month, day };
  };
  take(/(?<!\d)(\d{4})[/\-年](\d{1,2})[/\-月](\d{1,2})日?(?!\d)/, (m) => setDate(m[1], m[2], m[3])) ||
    take(/(\d{1,2})月(\d{1,2})日/, (m) => setDate(undefined, m[1], m[2])) ||
    take(/(?<![\d:：/])(\d{1,2})\/(\d{1,2})(?![\d:：/])/, (m) => setDate(undefined, m[1], m[2]));

  // time range or single time
  const ranged = take(RANGE_RE, (m) => {
    const a = timeTokenToMinutes(m[1]);
    let b = timeTokenToMinutes(m[2]);
    if (a == null || b == null) return false;
    // "午後1時-3時" → the second token inherits pm
    if (b <= a && b < 720 && b + 720 > a && /午後|pm/i.test(m[1]) && !/午前|am/i.test(m[2])) b += 720;
    // "23:00-1:00" → ends the next day
    if (b <= a) b += 1440;
    out.startMin = a;
    out.endMin = b;
  });
  if (!ranged)
    take(SINGLE_RE, (m) => {
      const a = timeTokenToMinutes(m[1]);
      if (a == null) return false;
      out.startMin = a;
    });

  // durations: hours (+ optional minutes), then minutes. Zero/negative is ignored.
  take(/(\d+(?:\.\d+)?)\s*(?:時間|h(?:ours?|rs?)?\b)(?:\s*(\d+)\s*(?:分間?|m(?:in(?:utes?|s)?)?\b))?/i, (m) => {
    const v = Math.round(Number(m[1]) * 60) + (m[2] ? Number(m[2]) : 0);
    if (!(v > 0)) return false;
    out.durationMin = v;
  }) ||
    take(/(\d+)\s*(?:分間?|m(?:in(?:utes?|s)?)?\b)/i, (m) => {
      const v = Number(m[1]);
      if (!(v > 0)) return false;
      out.durationMin = v;
    });

  out.title = s
    .replace(/\s+/g, ' ')
    .replace(/^[\s、。,.]+|[\s、。,.]+$/g, '')
    .trim();
  return out;
}
