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
  /** Blocks/series removed because the calendar marks them cancelled. */
  removed: number;
}

/** Events that ended more than this long ago are not imported (keeps old calendars light). */
const KEEP_PAST_DAYS = 30;

/** `${id}@tempo` is the UID Tempo's own export gives rows that did not come from a calendar. */
const nativeId = (uid: string) => (uid.endsWith('@tempo') ? uid.slice(0, -'@tempo'.length) : undefined);

/**
 * Apply parsed events as one undo step. Events are matched by UID, so importing the same
 * calendar again updates instead of duplicating. Calendar events default to fixed blocks.
 */
export async function importEvents(parsed: ParseResult, now = Date.now()) {
  const cutoff = addDays(dayStart(now), -KEEP_PAST_DAYS);
  const report: ImportReport = { added: 0, updated: 0, series: 0, old: 0, removed: 0 };
  const masters = parsed.events.filter((e) => e.rule);
  const overrides = parsed.events.filter((e) => e.recurrenceOf);
  const singles = parsed.events.filter((e) => !e.rule && !e.recurrenceOf);

  // Occurrences are (re)generated from here on; older ones are left as they are.
  const regenFrom = Math.max(cutoff, addDays(dayStart(now), -7));
  const [, entry] = await undoableEntry('カレンダーを読み込み', async () => {
    for (const m of masters) {
      if (m.rule!.until && m.rule!.until < dateKey(cutoff)) {
        // A series that ended long ago: same cutoff as single events.
        report.old++;
        continue;
      }
      const own = nativeId(m.uid);
      const prev = (await db.recurrences.where('icsUid').equals(m.uid).first()) ?? (own ? await db.recurrences.get(own) : undefined);
      // A calendar's overrides become standalone blocks, so their dates leave the series.
      // Tempo's own series keep their edited occurrences in place (matched below), so no exdate.
      const native = !!prev && !prev.icsUid;
      const extra = native ? [] : overrides.filter((o) => o.uid === m.uid).map((o) => o.recurrenceOf!);
      const fields = {
        rule: m.rule!,
        dtstart: dateKey(m.start),
        startLocal: hhmm(m.start),
        durationMin: Math.max(1, Math.round((m.end - m.start) / MIN)),
        tz: localTz(),
        exdates: [...new Set([...(m.exdates ?? []), ...extra])].sort(),
        template: { ...prev?.template, title: m.title, kind: m.kind },
      };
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
      const own = nativeId(e.uid);
      const prev =
        (await db.blocks.where('icsUid').equals(key).first()) ??
        // Tempo's own export: native rows have no icsUid, the UID is `${id}@tempo`
        // (an edited occurrence is exported as the series UID + RECURRENCE-ID).
        (own ? (e.recurrenceOf ? await db.blocks.where('[recurrenceId+occ]').equals([own, e.recurrenceOf]).first() : await db.blocks.get(own)) : undefined);
      if (prev) {
        await db.blocks.update(prev.id, { title: e.title, start: e.start, end: e.end, kind: e.kind });
        report.updated++;
      } else {
        const b: Block = { id: newId(), title: e.title, start: e.start, end: e.end, kind: e.kind, tz: localTz(), source: 'ics', icsUid: key };
        await db.blocks.add(b);
        report.added++;
      }
    }
    for (const c of parsed.cancelled ?? []) {
      const own = nativeId(c.uid);
      const rec = (await db.recurrences.where('icsUid').equals(c.uid).first()) ?? (own ? await db.recurrences.get(own) : undefined);
      if (c.recurrenceOf) {
        // One occurrence cancelled: drop it from the series so it is not generated again.
        if (rec) {
          if (!rec.exdates.includes(c.recurrenceOf)) await db.recurrences.update(rec.id, { exdates: [...rec.exdates, c.recurrenceOf].sort() });
          const occ = await db.blocks.where('[recurrenceId+occ]').equals([rec.id, c.recurrenceOf]).first();
          if (occ) {
            await db.blocks.delete(occ.id);
            report.removed++;
          }
        }
        // A previously imported override of that occurrence.
        const ov = await db.blocks.where('icsUid').equals(`${c.uid}#${c.recurrenceOf}`).toArray();
        for (const b of ov) await db.blocks.delete(b.id);
        report.removed += ov.length;
        continue;
      }
      // The whole event or series cancelled.
      const single = (await db.blocks.where('icsUid').equals(c.uid).first()) ?? (own && !rec ? await db.blocks.get(own) : undefined);
      if (single && !single.recurrenceId) {
        await db.blocks.delete(single.id);
        report.removed++;
      }
      if (rec) {
        // Coming occurrences go; past ones stay as a record, detached from the removed series.
        const occ = await db.blocks.where('recurrenceId').equals(rec.id).toArray();
        for (const b of occ) {
          if (b.start >= dayStart(now)) await db.blocks.delete(b.id);
          else await db.blocks.update(b.id, { recurrenceId: undefined, occ: undefined });
        }
        await db.recurrences.delete(rec.id);
        report.removed++;
      }
      // Imported overrides are standalone blocks (icsUid `${uid}#date`): coming ones go too.
      const ovs = await db.blocks.where('icsUid').startsWith(`${c.uid}#`).filter((b) => b.start >= dayStart(now)).toArray();
      for (const b of ovs) await db.blocks.delete(b.id);
      report.removed += ovs.length;
    }
    // Occurrences for the coming weeks, inside the same undo step.
    await ensureOccurrences(regenFrom, addDays(dayStart(now), 56));
  });
  return { report, entry };
}
