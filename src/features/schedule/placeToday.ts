/**
 * 「今日に配置」: put one Inbox task into the first free gap today — inside working hours if it
 * fits there, otherwise anywhere before midnight. The touch-friendly alternative to dragging.
 */
import { db } from '../../db/db';
import { placeTask } from '../../db/actions';
import { ensureOccurrences } from '../../db/recurring';
import { getSettings } from '../../db/settings';
import type { Task } from '../../db/types';
import { atMinute, dayStart, fmtClock, MIN, nextDayStart } from '../../lib/time';
import { toast } from '../../store/toast';
import { undoToast } from '../../store/undoToast';

/** Earliest start ≥ from where [start, start+dur) overlaps no busy span and ends ≤ to. */
export function firstGap(busy: [number, number][], from: number, to: number, dur: number): number | null {
  let t = from;
  for (const [s, e] of [...busy].sort((a, b) => a[0] - b[0])) {
    if (e <= t) continue;
    if (s >= t + dur) break;
    t = Math.max(t, e);
  }
  return t + dur <= to ? t : null;
}

export async function placeTaskToday(task: Task, now = Date.now()) {
  const day = dayStart(now);
  const end = nextDayStart(now);
  await ensureOccurrences(day, end); // repeating events count as busy even if not yet shown
  const blocks = await db.blocks.where('start').below(end).filter((b) => b.end > day).toArray();
  const busy = blocks.map((b) => [b.start, b.end] as [number, number]);
  const from = Math.ceil(now / (5 * MIN)) * 5 * MIN;
  const dur = task.estimateMin * MIN;
  const { workHours } = await getSettings();
  const workFrom = Math.max(from, atMinute(day, workHours.fromMin));
  const start = firstGap(busy, workFrom, atMinute(day, workHours.toMin), dur) ?? firstGap(busy, from, end, dur);
  if (start == null) {
    toast({ message: `今日は「${task.title}」が入る空き時間がありません`, tone: 'warn' });
    return null;
  }
  const [, entry] = await placeTask(task, start);
  undoToast(`「${task.title}」を ${fmtClock(start)}〜${fmtClock(start + dur)} に配置しました`, entry, 'success');
  return start;
}
