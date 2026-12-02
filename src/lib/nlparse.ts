/**
 * Rule-based quick-input parser (Japanese + basic English). No LLM.
 *   "会議 15時 30分 #仕事 !固定"   → block 15:00–15:30, hard, tag 仕事
 *   "資料作成 45分 #仕事 !高"       → task, estimate 45, importance 3
 *   "明日 10:00-11:30 レビュー"     → block tomorrow
 *   "5分"                          → duration only (palette offers a timer)
 */
import type { Importance } from '../db/types';

export interface Parsed {
  title: string;
  /** Days from today (今日=0, 明日=1 ...). */
  dayOffset?: number;
  /** Explicit calendar date. */
  date?: { month: number; day: number };
  startMin?: number;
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
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return undefined;
  return h * 60 + min;
}

export function parseQuickInput(input: string): Parsed {
  let s = ` ${input.normalize('NFKC')} `;
  const out: Parsed = { title: '', tags: [], hard: false };
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = s.match(re);
    if (m && m.index != null) {
      fn(m);
      s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
      return true;
    }
    return false;
  };

  // tags
  while (take(/#([^\s#!]+)/, (m) => out.tags.push(m[1])));

  // flags
  while (
    take(/!(固定|hard|高|中|低|high|mid|low)/i, (m) => {
      const f = m[1].toLowerCase();
      if (f === '固定' || f === 'hard') out.hard = true;
      else out.importance = f === '高' || f === 'high' ? 3 : f === '低' || f === 'low' ? 1 : 2;
    })
  );

  // relative day
  take(/明後日|あさって/, () => (out.dayOffset = 2)) ||
    take(/明日|あした|\btomorrow\b/i, () => (out.dayOffset = 1)) ||
    take(/今日|きょう|\btoday\b/i, () => (out.dayOffset = 0));

  // explicit date
  take(/(\d{1,2})月(\d{1,2})日/, (m) => (out.date = { month: Number(m[1]), day: Number(m[2]) })) ||
    take(/(?<![\d:：])(\d{1,2})\/(\d{1,2})(?![\d:：])/, (m) => (out.date = { month: Number(m[1]), day: Number(m[2]) }));

  // time range or single time
  const ranged = take(RANGE_RE, (m) => {
    const a = timeTokenToMinutes(m[1]);
    let b = timeTokenToMinutes(m[2]);
    // "午後1時-3時" → inherit pm for the second token
    if (a != null && b != null && b <= a && b + 720 > a && b < 720 && /午後|pm/i.test(m[1])) b += 720;
    if (a != null) out.startMin = a;
    if (a != null && b != null && b > a) out.endMin = b;
  });
  if (!ranged) take(SINGLE_RE, (m) => (out.startMin = timeTokenToMinutes(m[1])));

  // durations: hours (+ optional minutes), then minutes
  take(/(\d+(?:\.\d+)?)\s*(?:時間|h(?:ours?|rs?)?\b)(?:\s*(\d+)\s*(?:分間?|m(?:in(?:utes?|s)?)?\b))?/i, (m) => {
    out.durationMin = Math.round(Number(m[1]) * 60) + (m[2] ? Number(m[2]) : 0);
  }) ||
    take(/(\d+)\s*(?:分間?|m(?:in(?:utes?|s)?)?\b)/i, (m) => (out.durationMin = Number(m[1])));

  out.title = s
    .replace(/\s+/g, ' ')
    .replace(/^[\s、。,.]+|[\s、。,.]+$/g, '')
    .trim();
  return out;
}
