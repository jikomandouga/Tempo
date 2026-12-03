/** Recurring series: create, split, end, and materialize occurrences as blocks. */
import { db } from './db';
import { undoableEntry } from './history';
import type { Block, Recurrence } from './types';
import { newId } from '../lib/id';
import { dateKey, expand, hhmm, presetRule, type RRule, shiftKey } from '../lib/recurrence';
import { addDays, dayStart, localTz, MIN } from '../lib/time';

/** How far ahead occurrences are created when a series is made (more are added as views scroll). */
export const HORIZON_DAYS = 56;

/** Deterministic id: two tabs (or an undo → redo) materializing the same occurrence write the same row. */
const occId = (recId: string, occ: string) => `${recId}~${occ}`;

/** Whether an occurrence still looks exactly like its series (safe to regenerate / remove). */
export function isPristine(b: Block, r: Recurrence): boolean {
  return (
    b.occ != null &&
    dateKey(b.start) === b.occ &&
    hhmm(b.start) === r.startLocal &&
    Math.round((b.end - b.start) / MIN) === r.durationMin &&
    b.title === r.template.title &&
    b.kind === r.template.kind
  );
}

/** Must run inside a transaction covering blocks + recurrences. */
async function materializeOne(r: Recurrence, fromKey: string, toKey: string) {
  for (const o of expand(r, fromKey, toKey)) {
    const exists = await db.blocks.where('[recurrenceId+occ]').equals([r.id, o.occ]).count();
    if (exists) continue;
    await db.blocks.put({
      id: occId(r.id, o.occ),
      title: r.template.title,
      kind: r.template.kind,
      start: o.start,
      end: o.end,
      tz: r.tz,
      source: 'user',
      recurrenceId: r.id,
      occ: o.occ,
    });
  }
}

/**
 * Make sure every series has its occurrences in [from, to) (epoch ms, local midnights).
 * Idempotent, and not recorded in undo history. Also cleans up rows that undo/redo can
 * leave behind after occurrences were added lazily:
 *  - occurrences whose series no longer exists,
 *  - untouched occurrences outside their series (before dtstart, after until, on an exdate).
 */
export async function ensureOccurrences(from: number, to: number) {
  const fromKey = dateKey(from);
  const toKey = dateKey(to);
  await db.transaction('rw', db.blocks, db.recurrences, async () => {
    const recs = await db.recurrences.toArray();
    const byId = new Map(recs.map((r) => [r.id, r]));
    const stale: string[] = [];
    await db.blocks
      .where('recurrenceId')
      .above('')
      .each((b) => {
        const r = byId.get(b.recurrenceId!);
        if (!r) stale.push(b.id);
        else if (b.occ && isPristine(b, r) && (b.occ < r.dtstart || (r.rule.until && b.occ > r.rule.until) || r.exdates.includes(b.occ))) stale.push(b.id);
      });
    if (stale.length) await db.blocks.bulkDelete(stale);
    for (const r of recs) await materializeOne(r, fromKey, toKey);
  });
}

/**
 * End a series before `occKey`: occurrences from that date on are removed if untouched
 * and detached (kept as normal blocks) if the user edited them. `keepId` is left alone.
 * Returns the dates of the detached (edited) occurrences. Must run inside an undoable tx.
 */
async function endSeriesFrom(r: Recurrence, occKey: string, keepId?: string): Promise<string[]> {
  const detached: string[] = [];
  const later = await db.blocks.where('recurrenceId').equals(r.id).filter((b) => b.id !== keepId && (b.occ ?? '') >= occKey).toArray();
  for (const b of later) {
    if (isPristine(b, r)) await db.blocks.delete(b.id);
    else {
      if (b.occ) detached.push(b.occ);
      await db.blocks.update(b.id, { recurrenceId: undefined, occ: undefined });
    }
  }
  if (occKey <= r.dtstart) {
    // Nothing of the series is left before occKey: detach any remaining rows and drop it.
    await db.blocks.where('recurrenceId').equals(r.id).filter((b) => b.id !== keepId).modify({ recurrenceId: undefined, occ: undefined });
    await db.recurrences.delete(r.id);
  } else {
    await db.recurrences.update(r.id, { rule: { ...r.rule, until: shiftKey(occKey, -1) } });
  }
  return detached;
}

async function startSeries(b: Block, rule: RRule, exdates: string[] = []): Promise<Recurrence> {
  const dtstart = dateKey(b.start);
  const r: Recurrence = {
    id: newId(),
    rule,
    dtstart,
    startLocal: hhmm(b.start),
    durationMin: Math.max(1, Math.round((b.end - b.start) / MIN)),
    tz: localTz(),
    exdates: [...new Set(exdates.filter((d) => d > dtstart))].sort(),
    template: { title: b.title, kind: b.kind },
    createdAt: Date.now(),
  };
  await db.recurrences.add(r);
  await db.blocks.update(b.id, { recurrenceId: r.id, occ: dtstart });
  const from = Math.max(dayStart(b.start), dayStart(Date.now()));
  await materializeOne(r, dateKey(from), dateKey(addDays(from, HORIZON_DAYS)));
  return r;
}

/** Keep a weekly single-day / monthly rule on the block's (possibly new) date. */
function retarget(rule: RRule, dtstart: string): RRule {
  if (rule.freq === 'weekly' && (rule.byDay?.length ?? 0) <= 1) return { ...presetRule('weekly', dtstart), interval: rule.interval, until: rule.until };
  if (rule.freq === 'monthly') return { ...presetRule('monthly', dtstart), interval: rule.interval, until: rule.until };
  return rule;
}

/**
 * Set / change / stop repetition, starting at this block.
 *  - normal block + rule → new series starting here
 *  - occurrence + rule   → the old series ends before this date; a new one starts here
 *  - occurrence + 'same' → "apply to following": same rule (and exceptions), with this
 *                          block's title / time / length
 *  - occurrence + null   → stop repeating from here on (this block stays as a normal block)
 * Edited later occurrences are kept as normal blocks, and their dates are excluded from
 * the new series so they aren't duplicated.
 */
/** Returns the undo entry (null when nothing changed, e.g. the block is gone). */
export async function setRepeat(blockId: string, rule: RRule | 'same' | null) {
  const label = rule === null ? '繰り返しを停止' : rule === 'same' ? '以降の予定に適用' : '繰り返しを設定';
  const [, entry] = await undoableEntry(label, async () => {
    const b = await db.blocks.get(blockId);
    if (!b) return;
    const old = b.recurrenceId ? await db.recurrences.get(b.recurrenceId) : undefined;
    let carry: string[] = [];
    if (old) {
      // b.occ is the original date even if the block was moved to another day.
      const detached = await endSeriesFrom(old, b.occ ?? dateKey(b.start), b.id);
      carry = rule === 'same' ? [...old.exdates, ...detached] : detached;
      await db.blocks.update(b.id, { recurrenceId: undefined, occ: undefined });
    }
    if (rule === null) return;
    const base = rule === 'same' ? old?.rule : rule;
    if (!base) return;
    const next: RRule = rule === 'same' ? retarget(base, dateKey(b.start)) : { ...base };
    if (next.until && next.until < dateKey(b.start)) delete next.until;
    const fresh = await db.blocks.get(b.id);
    if (fresh) await startSeries(fresh, next, carry);
  });
  return entry;
}

/** Delete this occurrence and every later one. */
export async function deleteSeriesFrom(blockId: string) {
  const [, entry] = await undoableEntry('繰り返しの予定を削除', async () => {
    const b = await db.blocks.get(blockId);
    const r = b?.recurrenceId ? await db.recurrences.get(b.recurrenceId) : undefined;
    if (!b || !r) return;
    await endSeriesFrom(r, b.occ ?? dateKey(b.start), b.id);
    await db.blocks.delete(b.id);
  });
  return entry;
}
