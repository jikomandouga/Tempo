/** Block helpers shared by the day timeline and the week view. */
import { useEffect, useMemo, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { deleteBlock } from '../../db/actions';
import { type Entry, useHistory } from '../../db/history';
import { deleteSeriesFrom, ensureOccurrences, setRepeat } from '../../db/recurring';
import type { Block, Recurrence } from '../../db/types';
import { Icon } from '../../design/Icon';
import { dateKey, presetRule, RULE_PRESETS, ruleLabel } from '../../lib/recurrence';
import { MIN } from '../../lib/time';
import { toast } from '../../store/toast';
import { undoToast } from '../../store/undoToast';
import { usePlan } from './plan';

/** Materialize recurring occurrences for the visible range. */
export function useEnsureOccurrences(from: number, to: number) {
  // Re-run after undo/redo: they can remove or restore a series whose occurrences were
  // added lazily for this range.
  const rev = useHistory((s) => s.rev);
  useEffect(() => {
    void ensureOccurrences(from, to);
  }, [from, to, rev]);
}

export function useRecurrences(): Map<string, Recurrence> {
  const list = useLiveQuery(() => db.recurrences.toArray(), []);
  return useMemo(() => new Map((list ?? []).map((r) => [r.id, r])), [list]);
}

export async function removeBlockWithUndo(b: Block) {
  const entry = await deleteBlock(b.id);
  undoToast(b.recurrenceId ? `「${b.title || '予定'}」のこの回を削除しました` : `「${b.title || '予定'}」を削除しました`, entry);
}

/** After editing one occurrence: offer to carry the change to the rest of the series. */
export function offerApplyToFollowing(b: Block) {
  if (!b.recurrenceId) return;
  toast({
    key: `follow:${b.recurrenceId}`,
    message: 'この回だけ変更しました',
    action: {
      label: '以降すべてに適用',
      run: async () => {
        const entry = await setRepeat(b.id, 'same');
        if (entry) undoToast('この回以降の予定に適用しました', entry, 'success');
      },
    },
  });
}

export { extendAndPush } from './push';

/** Proposed changes from "おまかせ配置" falling in [from, to), plus the blocks they move away. */
export function usePlanPreview(from: number, to: number) {
  const result = usePlan((s) => s.result);
  const chosen = usePlan((s) => s.chosen);
  return useMemo(() => {
    const ghosts = (result?.changes ?? []).filter((c) => chosen.has(c.group) && c.start < to && c.end > from);
    const leaving = new Set((result?.changes ?? []).filter((c) => c.kind === 'move' && chosen.has(c.group)).map((c) => (c.kind === 'move' ? c.blockId : '')));
    return { ghosts, leaving, active: !!result };
  }, [result, chosen, from, to]);
}

/** Popover to set / change / stop repetition of a block. */
export function RepeatMenu({ block, rec, onClose }: { block: Block; rec?: Recurrence; onClose: (refocus: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const key = block.occ ?? dateKey(block.start);
  // The parent re-renders every frame while timers run: keep the latest callback in a ref
  // so the mount effect (initial focus, outside-click listener) runs once.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && closeRef.current(false);
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, []);

  /** `gone`: the block itself is removed, so there is nothing to put focus back on. */
  const pick = async (fn: () => Promise<Entry | null>, msg: string, gone = false) => {
    onClose(!gone);
    const entry = await fn();
    if (entry) undoToast(msg, entry, 'success');
  };

  return (
    <div
      ref={ref}
      className="menu glass"
      role="menu"
      aria-label="繰り返し"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
        const i = items.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === 'Escape') onClose(true);
        else if (e.key === 'ArrowDown') {
          e.preventDefault();
          items[(i + 1) % items.length]?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          items[(i - 1 + items.length) % items.length]?.focus();
        }
      }}
    >
      {rec && <div className="menu__note small muted">現在: {ruleLabel(rec.rule, rec.dtstart)}</div>}
      {RULE_PRESETS.map((p) => (
        <button key={p.id} role="menuitem" className="menu__item" onClick={() => pick(() => setRepeat(block.id, presetRule(p.id, dateKey(block.start))), `${p.label(dateKey(block.start))}の繰り返しにしました`)}>
          <Icon name="repeat" size={14} /> {p.label(dateKey(block.start))}
          {rec ? <span className="muted small">(この回から)</span> : null}
        </button>
      ))}
      {rec && (
        <>
          <hr />
          <button role="menuitem" className="menu__item" onClick={() => pick(() => setRepeat(block.id, null), 'この回以降の繰り返しを止めました')}>
            <Icon name="close" size={14} /> この回から繰り返さない
          </button>
          <button role="menuitem" className="menu__item menu__item--danger" onClick={() => pick(() => deleteSeriesFrom(block.id), `${key.slice(5).replace('-', '/')}以降の回を削除しました`, true)}>
            <Icon name="trash" size={14} /> この回以降をすべて削除
          </button>
        </>
      )}
    </div>
  );
}

export const durationMin = (b: Block) => Math.round((b.end - b.start) / MIN);
