export const MIN = 60_000;
export const HOUR = 60 * MIN;

/** Local midnight of the given date, as epoch ms. */
export function dayStart(d: Date | number): number {
  const x = new Date(d);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
}

/** Local midnight of the following day (DST-safe: built from calendar fields, not +24h). */
export function nextDayStart(d: Date | number): number {
  const x = new Date(d);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1).getTime();
}

export function addDays(d: Date | number, n: number): number {
  const x = new Date(d);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate() + n).getTime();
}

/** Wall-clock minute-of-day → epoch ms on the given local day (DST-safe). */
export function atMinute(day: Date | number, minuteOfDay: number): number {
  const x = new Date(day);
  return new Date(x.getFullYear(), x.getMonth(), x.getDate(), 0, minuteOfDay).getTime();
}

/** Wall-clock minutes since local midnight. */
export function minuteOfDay(t: number): number {
  const x = new Date(t);
  return x.getHours() * 60 + x.getMinutes() + x.getSeconds() / 60;
}

export function isSameDay(a: number, b: number): boolean {
  return dayStart(a) === dayStart(b);
}

export function snap(min: number, step = 15): number {
  return Math.round(min / step) * step;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function fmtClock(t: number): string {
  const x = new Date(t);
  return `${x.getHours()}:${pad(x.getMinutes())}`;
}

/** 1:05:09 / 25:00 / 0:42 style countdown text. */
export function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Stopwatch text with tenths: 3:07.4 */
export function fmtElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 100));
  const tenths = total % 10;
  const secs = Math.floor(total / 10);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return (h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`) + `.${tenths}`;
}

export function fmtMinutes(min: number): string {
  // Round first, so 59.6 is 「1時間」, not 「60分」 (and 119.6 not 「1時間60分」).
  const total = Math.max(0, Math.round(min));
  if (total < 60) return `${total}分`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}時間${m}分` : `${h}時間`;
}

const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
export function fmtDay(t: number): string {
  const x = new Date(t);
  return `${x.getMonth() + 1}月${x.getDate()}日(${WEEK[x.getDay()]})`;
}

export const localTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * A time typed into a timer: 「25」 = 25 minutes, 「12:30」 = 12 min 30 s, 「1:05:00」 = 1 h 5 min,
 * 「90秒」/「1時間」/「45分」 also work. Full-width digits are accepted. Returns ms, or null if invalid.
 */
export function parseTimeInput(raw: string): number | null {
  const s = raw.normalize('NFKC').trim().replace(/\s+/g, '');
  if (!s) return null;
  const colon = /^(\d+)(?::(\d{1,2}))(?::(\d{1,2}))?$/.exec(s);
  if (colon) {
    const [a, b, c] = [colon[1], colon[2], colon[3]].map((x) => (x == null ? null : Number(x)));
    if (c != null) return b! < 60 && c < 60 ? (a! * 3600 + b! * 60 + c) * 1000 : null;
    return b! < 60 ? (a! * 60 + b!) * 1000 : null;
  }
  const units = /^(?:(\d+(?:\.\d+)?)時間)?(?:(\d+(?:\.\d+)?)分)?(?:(\d+)秒)?$/.exec(s);
  if (units && (units[1] || units[2] || units[3])) {
    return Math.round((Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0)) * 1000);
  }
  if (/^\d+(?:\.\d+)?$/.test(s)) return Math.round(Number(s) * 60_000);
  return null;
}
