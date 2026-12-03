/**
 * iCalendar (RFC 5545) export / import — pure functions, no DB.
 *  - One-off blocks export in UTC; recurring series export as a master VEVENT with
 *    DTSTART;TZID + RRULE + EXDATE, edited occurrences as RECURRENCE-ID overrides.
 *  - Import supports UTC / TZID / floating times, DTEND or DURATION, a common RRULE
 *    subset (DAILY/WEEKLY/MONTHLY, INTERVAL, BYDAY, BYMONTHDAY, UNTIL, COUNT), EXDATE and
 *    RECURRENCE-ID. All-day events and unsupported rules are reported, not guessed.
 */
import type { Block, Recurrence } from '../db/types';
import { dateKey, expand, hhmmToMin, keyToDay, type RRule, shiftKey } from './recurrence';
import { atMinute, MIN } from './time';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

// ---------- text helpers ----------

export function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}
export function unescapeText(s: string): string {
  return s.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

/** Fold to 75 octets per line (UTF-8 aware, never splitting a character). */
export function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = out.length ? 74 : 75; // continuation lines start with a space
    if (bytes + b > limit) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const utcStamp = (t: number) => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
};
const localStamp = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
};

// ---------- export ----------

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function rruleText(r: RRule): string {
  const p = [`FREQ=${r.freq.toUpperCase()}`];
  if (r.interval > 1) p.push(`INTERVAL=${r.interval}`);
  if (r.freq === 'weekly' && r.byDay?.length) p.push(`BYDAY=${r.byDay.map((d) => BYDAY[d]).join(',')}`);
  if (r.freq === 'monthly' && r.byMonthDay) p.push(`BYMONTHDAY=${r.byMonthDay}`);
  // With a TZID start, UNTIL must be UTC: the end of the last local day.
  if (r.until) p.push(`UNTIL=${utcStamp(keyToDay(shiftKey(r.until, 1)) - 1000)}`);
  return p.join(';');
}

export interface ExportInput {
  blocks: Block[];
  recurrences: Recurrence[];
  /** Predicate: is this occurrence unchanged from its series (then the RRULE covers it)? */
  isPristine: (b: Block, r: Recurrence) => boolean;
  now?: number;
  calName?: string;
}

export function exportICS({ blocks, recurrences, isPristine, now = Date.now(), calName = 'Tempo' }: ExportInput): string {
  const L: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tempo//Timer & Schedule//JA', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escapeText(calName)}`];
  const stamp = utcStamp(now);
  const recById = new Map(recurrences.map((r) => [r.id, r]));
  const uidOf = (r: Recurrence) => r.icsUid ?? `${r.id}@tempo`;

  const event = (lines: string[]) => L.push('BEGIN:VEVENT', ...lines, 'END:VEVENT');
  const kindLines = (kind: Block['kind']) => [`TRANSP:${kind === 'hard' ? 'OPAQUE' : 'TRANSPARENT'}`, `X-TEMPO-KIND:${kind}`];

  for (const r of recurrences) {
    const start = atMinute(keyToDay(r.dtstart), hhmmToMin(r.startLocal));
    const lines = [
      `UID:${uidOf(r)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${r.tz}:${localStamp(start)}`,
      `DTEND;TZID=${r.tz}:${localStamp(start + r.durationMin * MIN)}`,
      `SUMMARY:${escapeText(r.template.title || '予定')}`,
      `RRULE:${rruleText(r.rule)}`,
      ...kindLines(r.template.kind),
    ];
    // Exceptions: deleted dates, plus dates whose occurrence was edited (exported as overrides).
    const edited = blocks.filter((b) => b.recurrenceId === r.id && b.occ && !isPristine(b, r));
    const ex = [...new Set([...r.exdates])].sort();
    if (ex.length) lines.push(`EXDATE;TZID=${r.tz}:${ex.map((k) => localStamp(atMinute(keyToDay(k), hhmmToMin(r.startLocal)))).join(',')}`);
    event(lines);
    for (const b of edited) {
      event([
        `UID:${uidOf(r)}`,
        `DTSTAMP:${stamp}`,
        `RECURRENCE-ID;TZID=${r.tz}:${localStamp(atMinute(keyToDay(b.occ!), hhmmToMin(r.startLocal)))}`,
        `DTSTART:${utcStamp(b.start)}`,
        `DTEND:${utcStamp(b.end)}`,
        `SUMMARY:${escapeText(b.title || '予定')}`,
        ...kindLines(b.kind),
      ]);
    }
  }

  for (const b of blocks) {
    if (b.recurrenceId && recById.has(b.recurrenceId)) continue; // covered by its series
    event([
      `UID:${b.icsUid ?? `${b.id}@tempo`}`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${utcStamp(b.start)}`,
      `DTEND:${utcStamp(b.end)}`,
      `SUMMARY:${escapeText(b.title || '予定')}`,
      ...kindLines(b.kind),
    ]);
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

// ---------- import ----------

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

export function unfold(text: string): string[] {
  return text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/).filter((l) => l.length);
}

export function parseLine(line: string): Prop | null {
  // name *(;param=value) : value — the first ':' outside quotes ends the parameters.
  let i = 0;
  let inQ = false;
  for (; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQ = !inQ;
    else if (c === ':' && !inQ) break;
  }
  if (i >= line.length) return null;
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const parts = head.match(/(?:[^;"]+|"[^"]*")+/g) ?? [];
  const name = (parts.shift() ?? '').toUpperCase();
  const params: Record<string, string> = {};
  for (const p of parts) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name, params, value };
}

/** Offset (ms) of `tz` from UTC at instant t, via Intl. */
function tzOffset(t: number, tz: string): number {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}

/** Wall-clock fields in a named zone → epoch ms (DST-aware; falls back to local time for an unknown zone). */
export function zonedToEpoch(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): number {
  try {
    const guess = Date.UTC(y, mo - 1, d, h, mi, s);
    let t = guess - tzOffset(guess, tz);
    t = guess - tzOffset(t, tz);
    return t;
  } catch {
    return new Date(y, mo - 1, d, h, mi, s).getTime();
  }
}

type When = { allDay: true; key: string } | { allDay: false; t: number };

export function parseWhen(value: string, params: Record<string, string>): When | null {
  const v = value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, Y, Mo, D, H, Mi, S, Z] = m;
  if (params.VALUE === 'DATE' || H === undefined) return { allDay: true, key: `${Y}-${Mo}-${D}` };
  const f = [+Y, +Mo, +D, +H, +Mi, +(S ?? 0)] as const;
  if (Z) return { allDay: false, t: Date.UTC(f[0], f[1] - 1, f[2], f[3], f[4], f[5]) };
  if (params.TZID) return { allDay: false, t: zonedToEpoch(...f, params.TZID.replace(/^\/+/, '')) };
  return { allDay: false, t: new Date(f[0], f[1] - 1, f[2], f[3], f[4], f[5]).getTime() };
}

export function parseDuration(v: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return null;
  const [, sign, w, d, h, mi, s] = m;
  const ms = ((+(w ?? 0) * 7 + +(d ?? 0)) * 86400 + +(h ?? 0) * 3600 + +(mi ?? 0) * 60 + +(s ?? 0)) * 1000;
  return sign === '-' ? -ms : ms;
}

export type RuleParse = { rule: RRule; count?: number } | { unsupported: string };

export function parseRRule(v: string, startKey: string): RuleParse {
  const kv = Object.fromEntries(
    v.split(';').map((p) => {
      const [k, ...rest] = p.split('=');
      return [k.toUpperCase(), rest.join('=')];
    }),
  );
  const freq = kv.FREQ?.toLowerCase();
  if (freq !== 'daily' && freq !== 'weekly' && freq !== 'monthly') return { unsupported: `FREQ=${kv.FREQ}` };
  const known = new Set(['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'UNTIL', 'COUNT', 'WKST']);
  const extra = Object.keys(kv).find((k) => !known.has(k));
  if (extra) return { unsupported: extra };
  const rule: RRule = { freq, interval: Math.max(1, parseInt(kv.INTERVAL ?? '1', 10) || 1) };
  if (kv.BYDAY) {
    if (freq !== 'weekly' && freq !== 'daily') return { unsupported: `BYDAY (${freq})` };
    const days = kv.BYDAY.split(',').map((d: string) => BYDAY.indexOf(d.trim().toUpperCase()));
    if (days.some((d: number) => d < 0)) return { unsupported: `BYDAY=${kv.BYDAY}` };
    if (freq === 'daily') {
      // DAILY;BYDAY=MO,...,FR is a common way to say "weekdays".
      if (rule.interval !== 1) return { unsupported: 'DAILY+BYDAY+INTERVAL' };
      rule.freq = 'weekly';
    }
    rule.byDay = [...new Set(days as number[])].sort();
  }
  if (kv.BYMONTHDAY) {
    const d = parseInt(kv.BYMONTHDAY, 10);
    if (freq !== 'monthly' || kv.BYMONTHDAY.includes(',') || !(d >= 1 && d <= 31)) return { unsupported: `BYMONTHDAY=${kv.BYMONTHDAY}` };
    rule.byMonthDay = d;
  }
  if (kv.UNTIL) {
    const w = parseWhen(kv.UNTIL, {});
    if (!w) return { unsupported: `UNTIL=${kv.UNTIL}` };
    rule.until = w.allDay ? w.key : dateKey(w.t);
    if (rule.until < startKey) rule.until = startKey;
  }
  const count = kv.COUNT ? parseInt(kv.COUNT, 10) : undefined;
  return { rule, count: count && count > 0 ? count : undefined };
}

export interface ParsedEvent {
  uid: string;
  title: string;
  start: number;
  end: number;
  kind: Block['kind'];
  rule?: RRule;
  /** Local date keys removed from the series. */
  exdates?: string[];
  /** For an override: the local date of the occurrence it replaces. */
  recurrenceOf?: string;
}

export interface ParseResult {
  events: ParsedEvent[];
  skipped: { allDay: number; cancelled: number; unsupported: string[]; invalid: number };
  /** STATUS:CANCELLED events: a whole event/series, or one occurrence (recurrenceOf = its local date). */
  cancelled: { uid: string; recurrenceOf?: string }[];
}

export function parseICS(text: string): ParseResult {
  const res: ParseResult = { events: [], skipped: { allDay: 0, cancelled: 0, unsupported: [], invalid: 0 }, cancelled: [] };
  let cur: Prop[] | null = null;
  let depth = 0; // nested components inside VEVENT (VALARM)
  for (const line of unfold(text)) {
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      if (p.value.toUpperCase() === 'VEVENT' && !cur) cur = [];
      else if (cur) depth++;
      continue;
    }
    if (p.name === 'END') {
      if (cur && depth) depth--;
      else if (cur && p.value.toUpperCase() === 'VEVENT') {
        handleEvent(cur, res);
        cur = null;
      }
      continue;
    }
    if (cur && !depth) cur.push(p);
  }
  return res;
}

function handleEvent(props: Prop[], res: ParseResult) {
  const get = (n: string) => props.find((p) => p.name === n);
  if (get('STATUS')?.value.toUpperCase() === 'CANCELLED') {
    res.skipped.cancelled++;
    const uid = get('UID')?.value.trim();
    if (uid) {
      const rid = get('RECURRENCE-ID');
      const w = rid && parseWhen(rid.value, rid.params);
      // A cancelled occurrence with an unreadable RECURRENCE-ID must not cancel the whole series.
      if (!rid) res.cancelled.push({ uid });
      else if (w) res.cancelled.push({ uid, recurrenceOf: w.allDay ? w.key : dateKey(w.t) });
    }
    return;
  }
  const ds = get('DTSTART');
  const start = ds && parseWhen(ds.value, ds.params);
  if (!start) {
    res.skipped.invalid++;
    return;
  }
  if (start.allDay) {
    res.skipped.allDay++;
    return;
  }
  let end: number | null = null;
  const de = get('DTEND');
  const du = get('DURATION');
  if (de) {
    const w = parseWhen(de.value, de.params);
    if (w && !w.allDay) end = w.t;
  } else if (du) {
    const ms = parseDuration(du.value);
    if (ms != null) end = start.t + ms;
  }
  if (end == null || end <= start.t) end = start.t + 30 * MIN;

  const uid = get('UID')?.value.trim() || `nouid-${start.t}-${get('SUMMARY')?.value ?? ''}`;
  const tempoKind = get('X-TEMPO-KIND')?.value.trim();
  const kind: Block['kind'] = tempoKind === 'flex' || tempoKind === 'hard' ? tempoKind : get('TRANSP')?.value.toUpperCase() === 'TRANSPARENT' ? 'flex' : 'hard';
  const ev: ParsedEvent = { uid, title: unescapeText(get('SUMMARY')?.value ?? '').trim() || '予定', start: start.t, end, kind };

  const rid = get('RECURRENCE-ID');
  if (rid) {
    const w = parseWhen(rid.value, rid.params);
    if (w) ev.recurrenceOf = w.allDay ? w.key : dateKey(w.t);
  }
  const rr = get('RRULE');
  if (rr && !rid) {
    const startKey = dateKey(start.t);
    const r = parseRRule(rr.value, startKey);
    if ('unsupported' in r) {
      res.skipped.unsupported.push(`${ev.title}(${r.unsupported})`);
    } else {
      ev.exdates = props
        .filter((p) => p.name === 'EXDATE')
        .flatMap((p) => p.value.split(',').map((v) => parseWhen(v, p.params)))
        .filter((w): w is When => !!w)
        .map((w) => (w.allDay ? w.key : dateKey(w.t)));
      ev.rule = r.rule;
      if (r.count) {
        // COUNT → UNTIL: the date of the count-th occurrence (exdates still count, per RFC).
        // `expand` caps one call at 1000 days, so walk in windows (up to ~10 years).
        const like = { rule: r.rule, dtstart: startKey, startLocal: '00:00', durationMin: 1, exdates: [] };
        const occ: ReturnType<typeof expand> = [];
        for (let from = startKey, w = 0; w < 4 && occ.length < r.count; w++) {
          const to = shiftKey(from, 900);
          occ.push(...expand(like, from, to));
          from = to;
        }
        const last = occ[Math.min(r.count, occ.length) - 1];
        if (last) ev.rule = { ...r.rule, until: r.rule.until && r.rule.until < last.occ ? r.rule.until : last.occ };
      }
    }
  }
  res.events.push(ev);
}

/** Trigger a file download in the browser. */
export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
