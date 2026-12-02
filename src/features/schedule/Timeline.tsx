import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { Block, Timer } from '../../db/types';
import { createBlock, deleteBlock, nudgeBlock, scheduleTask, toggleBlockKind, updateBlock } from '../../db/actions';
import { useSettings } from '../../db/settings';
import { Icon } from '../../design/Icon';
import { layoutColumns } from '../../lib/layout';
import { addDays, atMinute, fmtClock, fmtMinutes, isSameDay, MIN, minuteOfDay, nextDayStart } from '../../lib/time';
import { toast } from '../../store/toast';
import { useUI } from '../../store/ui';
import { startCountdown } from '../timer/controls';

const DAY_MIN = 1440;
const STEP = 15;
export const TASK_MIME = 'application/x-tempo-task';

type Drag = {
  mode: 'create' | 'move' | 'resize';
  id?: string;
  originMin: number;
  grabOffset: number;
  startMin: number;
  endMin: number;
  startY: number;
  moved: boolean;
};

const floorStep = (m: number) => Math.floor(m / STEP) * STEP;
const roundStep = (m: number) => Math.round(m / STEP) * STEP;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function span(b: Block, day: number, dayEnd: number) {
  const s = b.start <= day ? 0 : minuteOfDay(b.start);
  const e = b.end >= dayEnd ? DAY_MIN : minuteOfDay(b.end);
  return { s, e: Math.max(e, s + 5) };
}

export function startForBlock(b: Block, now: number) {
  const inProgress = now >= b.start && now < b.end;
  const ms = inProgress ? b.end - now : b.end - b.start;
  return startCountdown(b.title || '予定', Math.max(1, ms / MIN), { taskId: b.taskId, blockId: b.id });
}

async function removeWithUndo(b: Block) {
  await deleteBlock(b.id);
  toast({
    message: `「${b.title || '予定'}」を削除しました`,
    action: { label: '元に戻す', run: () => void createBlock(b) },
  });
}

function TitleEditor({ block, isNew, onDone }: { block: Block; isNew: boolean; onDone: () => void }) {
  const [value, setValue] = useState(block.title);
  const done = useRef(false);
  const finish = async (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const v = value.trim();
    if (save && v) await updateBlock(block.id, { title: v });
    else if (isNew && !block.title) await deleteBlock(block.id);
    onDone();
  };
  return (
    <input
      className="block__input"
      autoFocus
      value={value}
      placeholder="予定のタイトル"
      aria-label="予定のタイトル"
      onChange={(e) => setValue(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) void finish(true);
        if (e.key === 'Escape') void finish(false);
      }}
      onBlur={() => void finish(true)}
    />
  );
}

export function Timeline({ now, timers }: { now: number; timers: Timer[] }) {
  const { day, setDay, selectedBlockId, selectBlock, editingBlockId, editBlock } = useUI();
  const settings = useSettings();
  const ppm = settings.density === 'compact' ? 0.8 : 1.2;
  const dayEnd = nextDayStart(day);
  const isToday = isSameDay(now, day);

  const blocks =
    useLiveQuery(
      () =>
        db.blocks
          .where('start')
          .between(addDays(day, -1), dayEnd, true, false)
          .filter((b) => b.end > day)
          .toArray(),
      [day, dayEnd],
    ) ?? [];
  const tasks = useLiveQuery(() => db.tasks.toArray(), []) ?? [];
  const taskById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const [drag, setDrag] = useState<Drag | null>(null);
  const newIds = useRef(new Set<string>());
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const blockRefs = useRef(new Map<string, HTMLDivElement>());

  const sorted = useMemo(() => [...blocks].sort((a, b) => a.start - b.start || a.end - b.end), [blocks]);
  const spans = useMemo(
    () =>
      sorted.map((b) => {
        const sp = drag && drag.id === b.id && drag.moved ? { s: drag.startMin, e: drag.endMin } : span(b, day, dayEnd);
        return { b, ...sp };
      }),
    [sorted, drag, day, dayEnd],
  );
  const cols = useMemo(() => layoutColumns(spans.map((x) => ({ id: x.b.id, start: x.s, end: x.e }))), [spans]);
  const runningBlockIds = useMemo(() => new Set(timers.filter((t) => t.state === 'running' && t.blockId).map((t) => t.blockId!)), [timers]);

  // Scroll to "now" (today) or the start of the working day.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = isToday ? minuteOfDay(Date.now()) - 90 : settings.dayStartHour * 60;
    el.scrollTop = Math.max(0, target * ppm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, ppm]);

  // Keep keyboard focus on the selected block.
  useEffect(() => {
    if (!selectedBlockId || editingBlockId) return;
    const el = blockRefs.current.get(selectedBlockId);
    if (el && document.activeElement !== el && scrollRef.current?.contains(document.activeElement)) el.focus();
  }, [selectedBlockId, editingBlockId]);

  const yToMin = (clientY: number) => {
    const r = gridRef.current!.getBoundingClientRect();
    return clamp((clientY - r.top) / ppm, 0, DAY_MIN);
  };

  const onGridPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    const m = floorStep(yToMin(e.clientY));
    e.currentTarget.setPointerCapture(e.pointerId);
    selectBlock(undefined);
    setDrag({ mode: 'create', originMin: m, grabOffset: 0, startMin: m, endMin: Math.min(DAY_MIN, m + 30), startY: e.clientY, moved: false });
  };

  const onBlockPointerDown = (e: React.PointerEvent, b: Block, s: number, en: number) => {
    if (e.button !== 0 || editingBlockId === b.id) return;
    e.stopPropagation();
    const resize = (e.target as HTMLElement).dataset.handle === 'resize';
    gridRef.current!.setPointerCapture(e.pointerId);
    selectBlock(b.id);
    setDrag({
      mode: resize ? 'resize' : 'move',
      id: b.id,
      originMin: s,
      grabOffset: yToMin(e.clientY) - s,
      startMin: s,
      endMin: en,
      startY: e.clientY,
      moved: false,
    });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const m = yToMin(e.clientY);
    const moved = drag.moved || Math.abs(e.clientY - drag.startY) > 4;
    if (drag.mode === 'create') {
      const a = drag.originMin;
      const b = Math.max(a + STEP, Math.ceil(m / STEP) * STEP);
      setDrag({ ...drag, moved, startMin: Math.min(a, floorStep(m)), endMin: m < a ? a + STEP : clamp(b, a + STEP, DAY_MIN) });
    } else if (drag.mode === 'move') {
      const dur = drag.endMin - drag.startMin;
      const s = clamp(roundStep(m - drag.grabOffset), 0, DAY_MIN - dur);
      setDrag({ ...drag, moved, startMin: s, endMin: s + dur });
    } else {
      const en = clamp(roundStep(m), drag.startMin + STEP, DAY_MIN);
      setDrag({ ...drag, moved, endMin: en });
    }
  };

  const onPointerUp = async () => {
    const d = drag;
    setDrag(null);
    if (!d) return;
    if (d.mode === 'create') {
      const b = await createBlock({ title: '', start: atMinute(day, d.startMin), end: atMinute(day, d.endMin) });
      newIds.current.add(b.id);
      editBlock(b.id);
      return;
    }
    if (d.moved && d.id) await updateBlock(d.id, { start: atMinute(day, d.startMin), end: atMinute(day, d.endMin) });
  };

  const onKeyDown = async (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT' || editingBlockId) return;
    const idx = sorted.findIndex((b) => b.id === selectedBlockId);
    const sel = sorted[idx];
    const up = e.key === 'ArrowUp';
    const down = e.key === 'ArrowDown';
    if ((up || down) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      const next = idx === -1 ? sorted[0] : sorted[clamp(idx + (down ? 1 : -1), 0, sorted.length - 1)];
      if (next) {
        selectBlock(next.id);
        blockRefs.current.get(next.id)?.focus();
      }
      return;
    }
    if (!sel) return;
    const delta = (down ? STEP : up ? -STEP : 0) * MIN;
    if (delta && e.shiftKey) {
      e.preventDefault();
      await nudgeBlock(sel.id, delta, delta);
    } else if (delta && e.altKey) {
      e.preventDefault();
      await nudgeBlock(sel.id, 0, delta, STEP * MIN);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      editBlock(sel.id);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      selectBlock(undefined);
      await removeWithUndo(sel);
    } else if (e.key === ' ') {
      e.preventDefault();
      await startForBlock(sel, Date.now());
    } else if (e.key.toLowerCase() === 'h') {
      e.preventDefault();
      await toggleBlockKind(sel.id);
    } else if (e.key === 'Escape') {
      selectBlock(undefined);
    }
  };

  const onDrop = async (e: React.DragEvent) => {
    const id = e.dataTransfer.getData(TASK_MIME);
    if (!id) return;
    e.preventDefault();
    const task = await db.tasks.get(id);
    if (!task) return;
    const m = floorStep(yToMin(e.clientY));
    const b = await scheduleTask(task, atMinute(day, m));
    selectBlock(b.id);
  };

  const hours = Array.from({ length: 24 }, (_, h) => h);
  const nowTop = minuteOfDay(now) * ppm;
  const plannedMin = spans.reduce((a, x) => a + (x.e - x.s), 0);

  return (
    <section className="timeline card" aria-label="タイムライン" onKeyDown={onKeyDown}>
      <header className="timeline__head">
        <div className="daynav">
          <button className="btn btn--ghost btn--icon" onClick={() => setDay(addDays(day, -1))} aria-label="前の日">
            <Icon name="chevL" />
          </button>
          <button className="btn btn--ghost" onClick={() => setDay(Date.now())} disabled={isToday}>
            今日
          </button>
          <button className="btn btn--ghost btn--icon" onClick={() => setDay(addDays(day, 1))} aria-label="次の日">
            <Icon name="chevR" />
          </button>
        </div>
        <h1 className="timeline__day">
          {new Date(day).getMonth() + 1}月{new Date(day).getDate()}日
          <span className="muted">({'日月火水木金土'[new Date(day).getDay()]})</span>
        </h1>
        <span className="muted small">予定 {fmtMinutes(plannedMin)}</span>
      </header>
      <div className="timeline__scroll" ref={scrollRef}>
        <div className="timeline__body" style={{ height: DAY_MIN * ppm }}>
          <div className="timeline__hours" aria-hidden="true">
            {hours.map((h) => (
              <div key={h} className="hour" style={{ top: h * 60 * ppm }}>
                <span>{h}:00</span>
              </div>
            ))}
          </div>
          <div
            className="timeline__grid"
            ref={gridRef}
            role="list"
            aria-label="予定の一覧。上下キーで選択、Shift+上下で移動、Alt+上下で長さ変更、Enterで名前変更、Spaceでタイマー開始、Hで固定切替、Deleteで削除"
            tabIndex={0}
            style={{ backgroundSize: `100% ${60 * ppm}px` }}
            onPointerDown={onGridPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => setDrag(null)}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(TASK_MIME)) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
              }
            }}
            onDrop={onDrop}
          >
            {spans.map(({ b, s, e: en }) => {
              const pl = cols.get(b.id) ?? { col: 0, cols: 1 };
              const task = b.taskId ? taskById.get(b.taskId) : undefined;
              const selected = selectedBlockId === b.id;
              const editing = editingBlockId === b.id;
              const live = isToday && now >= b.start && now < b.end;
              const height = (en - s) * ppm;
              const label = `${fmtClock(b.start)}〜${fmtClock(b.end)} ${b.title || '無題'}${b.kind === 'hard' ? '(固定)' : ''}`;
              return (
                <div
                  key={b.id}
                  ref={(el) => {
                    if (el) blockRefs.current.set(b.id, el);
                    else blockRefs.current.delete(b.id);
                  }}
                  role="listitem"
                  aria-label={label}
                  aria-current={live ? 'time' : undefined}
                  tabIndex={selected ? 0 : -1}
                  className={[
                    'block',
                    `block--${b.kind}`,
                    selected && 'block--selected',
                    live && 'block--live',
                    task?.status === 'done' && 'block--done',
                    drag?.id === b.id && drag.moved && 'block--dragging',
                    height < 30 && 'block--short',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    top: s * ppm,
                    height,
                    left: `calc(${(pl.col / pl.cols) * 100}% + 2px)`,
                    width: `calc(${100 / pl.cols}% - 4px)`,
                  }}
                  onPointerDown={(e) => onBlockPointerDown(e, b, s, en)}
                  onDoubleClick={() => editBlock(b.id)}
                  onFocus={() => selectedBlockId !== b.id && selectBlock(b.id)}
                >
                  <div className="block__row">
                    {b.kind === 'hard' && <Icon name="lock" size={12} title="固定" />}
                    {runningBlockIds.has(b.id) && <span className="pulse" aria-label="タイマー実行中" />}
                    {editing ? (
                      <TitleEditor
                        block={b}
                        isNew={newIds.current.has(b.id)}
                        onDone={() => {
                          newIds.current.delete(b.id);
                          editBlock(undefined);
                          selectBlock(b.id);
                          // The input unmounts; hand focus back to the block so keyboard editing continues.
                          requestAnimationFrame(() => blockRefs.current.get(b.id)?.focus());
                        }}
                      />
                    ) : (
                      <span className="block__title">{b.title || <span className="muted">無題</span>}</span>
                    )}
                  </div>
                  {height >= 40 && (
                    <div className="block__time tnum">
                      {fmtClock(b.start)}〜{fmtClock(b.end)}
                    </div>
                  )}
                  {selected && !editing && (
                    <div className="block__actions" onPointerDown={(e) => e.stopPropagation()}>
                      <button className="btn btn--icon btn--tiny" onClick={() => startForBlock(b, Date.now())} aria-label="タイマー開始 (Space)" title="タイマー開始 (Space)">
                        <Icon name="play" size={12} />
                      </button>
                      <button
                        className="btn btn--icon btn--tiny"
                        onClick={() => updateBlock(b.id, { kind: b.kind === 'hard' ? 'flex' : 'hard' })}
                        aria-label={b.kind === 'hard' ? '固定を解除 (H)' : '固定にする (H)'}
                        aria-pressed={b.kind === 'hard'}
                        title="固定の切替 (H)"
                      >
                        <Icon name="lock" size={12} />
                      </button>
                      <button
                        className="btn btn--icon btn--tiny"
                        onClick={() => {
                          selectBlock(undefined);
                          void removeWithUndo(b);
                        }}
                        aria-label="削除 (Delete)"
                        title="削除 (Delete)"
                      >
                        <Icon name="trash" size={12} />
                      </button>
                    </div>
                  )}
                  <div className="block__handle" data-handle="resize" aria-hidden="true" />
                </div>
              );
            })}
            {drag?.mode === 'create' && (
              <div className="block block--ghost" style={{ top: drag.startMin * ppm, height: (drag.endMin - drag.startMin) * ppm }} aria-hidden="true">
                <span className="block__time tnum">
                  {fmtClock(atMinute(day, drag.startMin))}〜{fmtClock(atMinute(day, drag.endMin))}
                </span>
              </div>
            )}
            {isToday && (
              <div className="nowline" style={{ top: nowTop }} aria-hidden="true">
                <span>{fmtClock(now)}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
