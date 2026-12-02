/** Calendar (ICS) import/export against the database. */
import { db } from './db';
import { undoableEntry } from './history';
import { ensureOccurrences, isPristine } from './recurring';
import type { Block, Recurrence } from './types';
import { newId } from '../lib/id';
import { exportICS, type ParseResult } from '../lib/ics';
import { dateKey, hhmm } from '../lib/recurrence';
import { addDays, dayStart, localTz, MIN } from '../lib/time';

export async function buildICS(): Promise<{ text: string; count: number }> {
  const [blocks, recurrences] = await Promise.all([db.blocks.toArray(), db.recurrences.toArray()]);
  const text = exportICS({ blocks, recurrences, isPristine });
  return { text, count: (text.match(/BEGIN:VEVENT/g) ?? []).length };
}

export interface ImportReport {
  added: number;
  updated: number;
  series: number;
  old: number;
}

/** Events that ended more than this long ago are not imported (keeps old calendars light). */
const KEEP_PAST_DAYS = 30;

/**
 * Apply parsed events as one undo step. Events are matched by UID, so importing the same
 * calendar again updates instead of duplicating. Calendar events default to fixed blocks.
 */
export async function importEvents(parsed: ParseResult, now = Date.now()) {
  const cutoff = addDays(dayStart(now), -KEEP_PAST_DAYS);
  const report: ImportReport = { added: 0, updated: 0, series: 0, old: 0 };
  const masters = parsed.events.filter((e) => e.rule);
  const overrides = parsed.events.filter((e) => e.recurrenceOf);
  const singles = parsed.events.filter((e) => !e.rule && !e.recurrenceOf);

  // Occurrences are (re)generated from here on; older ones are left as they are.
  const regenFrom = Math.max(cutoff, addDays(dayStart(now), -7));
  const [, entry] = await undoableEntry('カレンダーを読み込み', async () => {
    for (const m of masters) {
      const extra = overrides.filter((o) => o.uid === m.uid).map((o) => o.recurrenceOf!);
      const fields = {
        rule: m.rule!,
        dtstart: dateKey(m.start),
        startLocal: hhmm(m.start),
        durationMin: Math.max(1, Math.round((m.end - m.start) / MIN)),
        tz: localTz(),
        exdates: [...new Set([...(m.exdates ?? []), ...extra])].sort(),
        template: { title: m.title, kind: m.kind },
      };
      const prev = await db.recurrences.where('icsUid').equals(m.uid).first();
      if (prev) {
        // Untouched occurrences are regenerated from the new definition; edited ones stay.
        const occ = await db.blocks.where('recurrenceId').equals(prev.id).toArray();
        for (const b of occ) if (b.start >= regenFrom && isPristine(b, prev)) await db.blocks.delete(b.id);
        await db.recurrences.update(prev.id, fields);
        report.updated++;
      } else {
        const r: Recurrence = { id: newId(), createdAt: now, icsUid: m.uid, ...fields };
        await db.recurrences.add(r);
        report.added++;
      }
      report.series++;
    }

    for (const e of [...singles, ...overrides]) {
      if (e.end < cutoff) {
        report.old++;
        continue;
      }
      const key = e.recurrenceOf ? `${e.uid}#${e.recurrenceOf}` : e.uid;
      const prev = await db.blocks.where('icsUid').equals(key).first();
      if (prev) {
        await db.blocks.update(prev.id, { title: e.title, start: e.start, end: e.end, kind: e.kind });
        report.updated++;
      } else {
        const b: Block = { id: newId(), title: e.title, start: e.start, end: e.end, kind: e.kind, tz: localTz(), source: 'ics', icsUid: key };
        await db.blocks.add(b);
        report.added++;
      }
    }
    // Occurrences for the coming weeks, inside the same undo step.
    await ensureOccurrences(regenFrom, addDays(dayStart(now), 56));
  });
  return { report, entry };
}
