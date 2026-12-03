/** Push-down (DESIGN.md 3.2): extend a block and move the following flex blocks of that day. */
import { db } from '../../db/db';
import { moveBlocks } from '../../db/actions';
import { addDays, dayStart, fmtClock, nextDayStart } from '../../lib/time';
import { toast } from '../../store/toast';
import { undoToast } from '../../store/undoToast';
import { pushDown } from './planner';

export async function extendAndPush(blockId: string, newEnd: number) {
  const b = await db.blocks.get(blockId);
  if (!b || newEnd <= b.end) return;
  const d0 = dayStart(b.start);
  const d1 = nextDayStart(b.start);
  const sameDay = await db.blocks
    .where('start')
    .between(addDays(d0, -1), d1, true, false)
    .filter((x) => x.end > d0)
    .toArray();
  const r = pushDown(sameDay, b.id, newEnd, d1);
  const entry = await moveBlocks('予定を延長して押し下げ', r.moves, { id: b.id, end: newEnd });
  const parts = [`「${b.title || '予定'}」を ${fmtClock(newEnd)} まで延長`];
  if (r.moves.length) parts.push(`後ろの${r.moves.length}件を押し下げ`);
  if (r.hitsHard) parts.push('固定の予定と重なっています');
  if (r.overflow.length) parts.push(`${r.overflow.length}件は日付をまたぐため動かしていません`);
  // An inline 元に戻す: touch devices have no Ctrl+Z.
  undoToast(parts.join('・'), entry, r.hitsHard || r.overflow.length ? 'warn' : 'success');
}

const FIVE = 5 * 60_000;

/**
 * After a block-linked timer is extended past its block's end, offer to extend the block
 * too. The new end is read from the timer when the user accepts (repeated +5 clicks replace
 * the offer instead of stacking stale ones).
 */
export async function offerPushForTimer(timerId: string) {
  const t = await db.timers.get(timerId);
  if (!t?.blockId || t.endAt == null) return;
  const b = await db.blocks.get(t.blockId);
  if (!b || t.endAt <= b.end) return;
  toast({
    key: `push:${b.id}`,
    message: `タイマーが予定「${b.title || '予定'}」の終わり(${fmtClock(b.end)})を超えます`,
    action: {
      label: '予定も延長して後ろを押し下げ',
      run: async () => {
        const cur = await db.timers.get(timerId);
        const end = cur?.endAt ?? t.endAt!;
        await extendAndPush(b.id, Math.ceil(end / FIVE) * FIVE);
      },
    },
    ttl: 15_000,
  });
}
