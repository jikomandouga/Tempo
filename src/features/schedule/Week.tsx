import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { Block, Timer } from '../../db/types';
import { createBlock, nudgeBlock, scheduleTask, setBlockTimes, toggleBlockKind } from '../../db/actions';
import { useSettings } from '../../db/settings';
import { Icon } from '../../design/Icon';
import { layoutColumns } from '../../lib/layout';
import { ruleLabel } from '../../lib/recurrence';
import { addDays, atMinute, dayStart, fmtClock, fmtMinutes, MIN, minuteOfDay } from '../../lib/time';
import { useUI } from '../../store/ui';
import { extendAndPush, offerApplyToFollowing, removeBlockWithUndo, RepeatMenu, useEnsureOccurrences, usePlanPreview, useRecurrences } from './blockUi';
import { proposePlan } from './plan';
import { startForBlock, TASK_MIME, TitleEditor } from './Timeline';

const STEP = 15;
const WD = '日月火水木金土';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const floorStep = (m: number) => Math.floor(m / STEP) * STEP;
const roundStep = (m: number) => Math.round(m / STEP) * STEP;

/** Monday of the week containing `t`. */
export const weekStart = (t: number) => addDays(dayStart(t), -((new Date(t).getDay() + 6) % 7));

/**
 * Week layout uses wall-clock minutes for the vertical position (a shared hour rail for 7
 * days; on a DST day this keeps 9:00 level with 9:00 on the other days). Commits go through
 * `atMinute(day, min)` and moves keep the block's real duration.
 */
type Seg = { b: Block; col: number; s: number; e: number; first: boolean };

type Drag = {
  mode: 'create' | 'move' | 'resize';
  block?: Block;
  col: number;
  originCol: number;
  originMin: number;
  grabOffset: number;
  startMin: number;
  endMin: number;
  startX: number;
  startY: number;
  moved: boolean;
  /** Touch: the grid pans vertically, so a drag scrolls (pointercancel) and only a tap creates. */
  touch?: boolean;
};

export function Week({ now, timers }: { now: number; timers: Timer[] }) {
  const { day, setDay, selectedBlockId, selectBlock, editingBlockId, editBlock, setView } = useUI();
  const settings = useSettings();
  const ppm = settings.density === 'compact' ? 0.7 : 0.9;
  const w0 = weekStart(day);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(w0, i)), [w0]);
  const w1 = addDays(w0, 7);
  useEnsureOccurrences(w0, w1);
  const recs = useRecurrences();
  const preview = usePlanPreview(w0, w1);

  const blocks =
    useLiveQuery(
      () =>
        db.blocks
          .where('start')
          .between(addDays(w0, -1), w1, true, false)
          .filter((b) => b.end > w0)
          .toArray(),
      [w0, w1],
    ) ?? [];
  // Same status cues as Today: running timer pulse, done tasks struck through.
  const runningBlockIds = useMemo(() => new Set(timers.filter((t) => t.state === 'running' && t.blockId).map((t) => t.blockId!)), [timers]);
  const doneTaskIds = useLiveQuery(async () => new Set(await db.tasks.where('status').equals('done').primaryKeys()), []) ?? new Set<string>();
  const sorted = useMemo(() => [...blocks].sort((a, b) => a.start - b.start || a.end - b.end), [blocks]);

  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const [repeatFor, setRepeatFor] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const blockRefs = useRef(new Map<string, HTMLDivElement>());
  const newIds = useRef(new Set<string>());

  // One segment per day a block touches (blocks crossing midnight appear in both columns).
  const segs = useMemo(() => {
    const out: Seg[] = [];
    for (const b of sorted) {
      days.forEach((d, col) => {
        const dEnd = addDays(d, 1);
        if (b.end <= d || b.start >= dEnd) return;
        const s = b.start <= d ? 0 : minuteOfDay(b.start);
        const e = b.end >= dEnd ? 1440 : Math.max(s + 5, s + (b.end - Math.max(b.start, d)) / MIN);
        // "first" = the block's first segment visible this week (it carries focus, editing, actions).
        out.push({ b, col, s, e: Math.min(1440, e), first: b.start >= d || col === 0 });
      });
    }
    return out;
  }, [sorted, days]);

  const layout = useMemo(() => {
    const m = new Map<string, { col: number; cols: number }>();
    for (let c = 0; c < 7; c++) {
      const lc = layoutColumns(segs.filter((x) => x.col === c).map((x) => ({ id: `${x.b.id}@${c}`, start: x.s, end: x.e })));
      lc.forEach((v, k) => m.set(k, v));
    }
    return m;
  }, [segs]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = Math.max(0, (settings.dayStartHour * 60 - 30) * ppm);
    // Phones scroll the week sideways: start at today's column (just right of the hour rail).
    const todayBtn = el?.querySelector<HTMLElement>('.week__day.is-today');
    if (el && todayBtn && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, todayBtn.offsetLeft - 52);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w0, ppm]);

  useEffect(() => {
    if (!selectedBlockId || editingBlockId) return;
    const el = blockRefs.current.get(selectedBlockId);
    if (el && document.activeElement !== el && scrollRef.current?.contains(document.activeElement)) el.focus();
  }, [selectedBlockId, editingBlockId]);

  const pos = (clientX: number, clientY: number) => {
    const r = gridRef.current!.getBoundingClientRect();
    return {
      col: clamp(Math.floor(((clientX - r.left) / r.width) * 7), 0, 6),
      min: clamp((clientY - r.top) / ppm, 0, 1440),
    };
  };

  const onGridPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !(e.target as HTMLElement).dataset.col) return;
    const p = pos(e.clientX, e.clientY);
    const m = floorStep(p.min);
    if (e.pointerType !== 'touch') gridRef.current!.setPointerCapture(e.pointerId); // touch: let the browser pan
    selectBlock(undefined);
    setDrag({ mode: 'create', col: p.col, originCol: p.col, originMin: m, grabOffset: 0, startMin: m, endMin: Math.min(1440, m + 30), startX: e.clientX, startY: e.clientY, moved: false, touch: e.pointerType === 'touch' });
  };

  const onBlockPointerDown = (e: React.PointerEvent, sg: Seg) => {
    if (e.button !== 0 || editingBlockId === sg.b.id) return;
    e.stopPropagation();
    // Touch: the first tap selects (the page can still scroll); a selected block can be dragged.
    if (e.pointerType === 'touch' && selectedBlockId !== sg.b.id) {
      selectBlock(sg.b.id);
      return;
    }
    const resize = (e.target as HTMLElement).dataset.handle === 'resize';
    gridRef.current!.setPointerCapture(e.pointerId);
    selectBlock(sg.b.id);
    const p = pos(e.clientX, e.clientY);
    setDrag({
      mode: resize ? 'resize' : 'move',
      block: sg.b,
      col: sg.col,
      originCol: sg.col,
      originMin: sg.s,
      grabOffset: p.min - sg.s,
      startMin: sg.s,
      endMin: sg.e,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const p = pos(e.clientX, e.clientY);
    const moved = d.moved || Math.abs(e.clientY - d.startY) > 4 || Math.abs(e.clientX - d.startX) > 8;
    if (d.mode === 'create') {
      const a = d.originMin;
      setDrag({ ...d, moved, startMin: Math.min(a, floorStep(p.min)), endMin: p.min < a ? a + STEP : clamp(Math.ceil(p.min / STEP) * STEP, a + STEP, 1440) });
    } else if (d.mode === 'move') {
      const dur = d.endMin - d.startMin;
      const s = clamp(roundStep(p.min - d.grabOffset), 0, 1440 - Math.min(dur, 1440));
      setDrag({ ...d, moved, col: p.col, startMin: s, endMin: s + dur });
    } else {
      setDrag({ ...d, moved, endMin: clamp(roundStep(p.min), d.startMin + STEP, 1440) });
    }
  };

  const onPointerUp = async () => {
    const d = dragRef.current;
    setDrag(null);
    if (!d) return;
    if (d.mode === 'create' && d.touch && d.moved) return; // a finger drag that did not turn into a scroll
    if (d.mode === 'create') {
      const start = atMinute(days[d.col], d.startMin);
      const b = await createBlock({ title: '', start, end: Math.max(start + STEP * MIN, atMinute(days[d.col], d.endMin)) });
      newIds.current.add(b.id);
      editBlock(b.id);
      return;
    }
    const b = d.block;
    if (!d.moved || !b) return;
    if (d.mode === 'move') {
      // The dragged segment may be the second half of a block crossing midnight: shift by the
      // segment's displacement so the whole block moves with it.
      const from = atMinute(days[d.originCol], d.originMin);
      const to = atMinute(days[d.col], d.startMin);
      if (to === from) return;
      await setBlockTimes(b.id, b.start + (to - from), b.end + (to - from));
    } else {
      const end = Math.max(b.start + STEP * MIN, atMinute(days[d.col], d.endMin));
      if (end === b.end) return;
      await setBlockTimes(b.id, b.start, end);
    }
    offerApplyToFollowing(b);
  };

  /** Delete, then keep keyboard users in place: focus a neighbor block, else the grid. */
  const removeAndRefocus = async (b: Block) => {
    const i = sorted.findIndex((x) => x.id === b.id);
    const nb = sorted[i + 1] ?? sorted[i - 1];
    selectBlock(nb?.id);
    await removeBlockWithUndo(b);
    requestAnimationFrame(() => (nb ? blockRefs.current.get(nb.id) : gridRef.current)?.focus());
  };

  const onKeyDown = async (e: React.KeyboardEvent) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'BUTTON' || editingBlockId) return;
    const idx = sorted.findIndex((b) => b.id === selectedBlockId);
    const sel = sorted[idx];
    const k = e.key;
    const arrow = k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight';
    if (arrow && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      let next: Block | undefined;
      if (!sel) next = sorted.find((b) => b.end > now) ?? sorted[0];
      else if (k === 'ArrowUp' || k === 'ArrowDown') next = sorted[clamp(idx + (k === 'ArrowDown' ? 1 : -1), 0, sorted.length - 1)];
      else {
        // Nearest block (by time of day) in the next/previous day that has one.
        const dir = k === 'ArrowRight' ? 1 : -1;
        const cur = dayStart(sel.start);
        const mod = minuteOfDay(sel.start);
        for (let i = 1; i < 7 && !next; i++) {
          const dd = addDays(cur, dir * i);
          const cands = sorted.filter((b) => dayStart(b.start) === dd);
          next = cands.sort((a, b) => Math.abs(minuteOfDay(a.start) - mod) - Math.abs(minuteOfDay(b.start) - mod))[0];
        }
      }
      if (next) {
        selectBlock(next.id);
        blockRefs.current.get(next.id)?.focus();
      }
      return;
    }
    if (!sel) return;
    if (e.shiftKey && (k === 'ArrowLeft' || k === 'ArrowRight')) {
      e.preventDefault();
      const nd = addDays(dayStart(sel.start), k === 'ArrowRight' ? 1 : -1);
      const ns = atMinute(nd, Math.round(minuteOfDay(sel.start)));
      await setBlockTimes(sel.id, ns, ns + (sel.end - sel.start));
      offerApplyToFollowing(sel);
    } else if (e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) {
      e.preventDefault();
      const dlt = (k === 'ArrowDown' ? STEP : -STEP) * MIN;
      await nudgeBlock(sel.id, dlt, dlt);
      offerApplyToFollowing(sel);
    } else if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) {
      e.preventDefault();
      await nudgeBlock(sel.id, 0, (k === 'ArrowDown' ? STEP : -STEP) * MIN, STEP * MIN);
      offerApplyToFollowing(sel);
    } else if (k === 'Enter') {
      e.preventDefault();
      editBlock(sel.id);
    } else if (k === 'Delete' || k === 'Backspace') {
      e.preventDefault();
      await removeAndRefocus(sel);
    } else if (k === ' ') {
      e.preventDefault();
      await startForBlock(sel, Date.now());
    } else if (k.toLowerCase() === 'h') {
      e.preventDefault();
      await toggleBlockKind(sel.id);
      offerApplyToFollowing(sel);
    } else if (k.toLowerCase() === 'r') {
      e.preventDefault();
      setRepeatFor(sel.id);
    } else if (k.toLowerCase() === 'e') {
      e.preventDefault();
      await extendAndPush(sel.id, sel.end + STEP * MIN);
    } else if (k === 'Escape') {
      selectBlock(undefined);
    }
  };

  const onDrop = async (e: React.DragEvent) => {
    const id = e.dataTransfer.getData(TASK_MIME);
    if (!id) return;
    e.preventDefault();
    const task = await db.tasks.get(id);
    if (!task) return;
    const p = pos(e.clientX, e.clientY);
    const b = await scheduleTask(task, atMinute(days[p.col], floorStep(p.min)));
    selectBlock(b.id);
  };

  const todayCol = days.findIndex((d) => d === dayStart(now));
  const total = sorted.reduce((a, b) => a + (Math.min(b.end, w1) - Math.max(b.start, w0)) / MIN, 0);
  const planFrom = Math.max(w0, dayStart(now));
  const title = `${new Date(w0).getMonth() + 1}月${new Date(w0).getDate()}日 〜 ${new Date(addDays(w0, 6)).getMonth() + 1}月${new Date(addDays(w0, 6)).getDate()}日`;
  const dragging = drag && drag.moved && drag.block ? drag : null;

  return (
    <section className="week card" aria-label="週の予定" onKeyDown={onKeyDown}>
      <header className="timeline__head">
        <div className="daynav">
          <button className="btn btn--ghost btn--icon" onClick={() => setDay(addDays(w0, -7))} aria-label="前の週">
            <Icon name="chevL" />
          </button>
          <button className="btn btn--ghost" onClick={() => setDay(Date.now())} disabled={todayCol !== -1}>
            今週
          </button>
          <button className="btn btn--ghost btn--icon" onClick={() => setDay(addDays(w0, 7))} aria-label="次の週">
            <Icon name="chevR" />
          </button>
        </div>
        <h1 className="timeline__day">{title}</h1>
        <span className="muted small">予定 {fmtMinutes(total)}</span>
        <div className="timeline__tools">
          <button className="btn btn--ghost" onClick={() => proposePlan(planFrom, w1)} disabled={w1 <= now} title="今週の残りの日に、Inboxのタスクと重なった予定を自動で配置する案を作ります">
            <Icon name="sparkle" size={16} /> おまかせ配置
          </button>
        </div>
      </header>

      <div className="timeline__scroll" ref={scrollRef}>
        <div className="week__canvas">
          <div className="week__days" role="group" aria-label="曜日">
            <span />
            {days.map((d, i) => (
              <button
                key={d}
                className={`week__day ${i === todayCol ? 'is-today' : ''} ${new Date(d).getDay() === 0 ? 'is-sun' : new Date(d).getDay() === 6 ? 'is-sat' : ''}`}
                onClick={() => {
                  setDay(d);
                  setView('today');
                }}
                aria-label={`${new Date(d).getMonth() + 1}月${new Date(d).getDate()}日(${WD[new Date(d).getDay()]})を開く`}
              >
                <span className="week__wd">{WD[new Date(d).getDay()]}</span>
                <span className="week__date tnum">{new Date(d).getDate()}</span>
              </button>
            ))}
          </div>
        <div className="week__body" style={{ height: 1440 * ppm }}>
          <div className="timeline__hours" aria-hidden="true">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="hour" style={{ top: h * 60 * ppm }}>
                <span>{h}:00</span>
              </div>
            ))}
          </div>
          <div
            className="week__grid"
            ref={gridRef}
            role="list"
            aria-label="週の予定。矢印キーで選択、Shift+上下で時刻、Shift+左右で日を移動、Alt+上下で長さ変更、Enterで名前変更、Spaceでタイマー開始、Hで固定切替、Rで繰り返し、Eで延長、Deleteで削除"
            tabIndex={0}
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
            {days.map((d, i) => (
              <div
                key={d}
                data-col={i}
                className={`week__col ${i === todayCol ? 'is-today' : ''}`}
                style={{ left: `${(i / 7) * 100}%`, width: `${100 / 7}%`, backgroundSize: `100% ${60 * ppm}px` }}
              />
            ))}

            {segs.map((sg) => {
              const { b } = sg;
              const pl = layout.get(`${b.id}@${sg.col}`) ?? { col: 0, cols: 1 };
              const isDragged = dragging?.block?.id === b.id;
              if (isDragged && !sg.first) return null;
              const col = isDragged ? dragging!.col : sg.col;
              const s = isDragged ? dragging!.startMin : sg.s;
              const e = isDragged ? dragging!.endMin : sg.e;
              const selected = selectedBlockId === b.id;
              const editing = editingBlockId === b.id && sg.first;
              const rec = b.recurrenceId ? recs.get(b.recurrenceId) : undefined;
              const height = (e - s) * ppm;
              return (
                <div
                  key={`${b.id}-${sg.col}`}
                  ref={(el) => {
                    if (!sg.first) return;
                    if (el) blockRefs.current.set(b.id, el);
                    else blockRefs.current.delete(b.id);
                  }}
                  role="listitem"
                  aria-label={`${WD[new Date(b.start).getDay()]} ${fmtClock(b.start)}〜${fmtClock(b.end)} ${b.title || '無題'}${b.kind === 'hard' ? '(固定)' : ''}${rec ? `(${ruleLabel(rec.rule, rec.dtstart)})` : ''}`}
                  tabIndex={selected && sg.first ? 0 : -1}
                  className={[
                    'block',
                    'block--week',
                    `block--${b.kind}`,
                    selected && 'block--selected',
                    now >= b.start && now < b.end && 'block--live',
                    b.taskId && doneTaskIds.has(b.taskId) && 'block--done',
                    isDragged && 'block--dragging',
                    height < 30 && 'block--short',
                    preview.leaving.has(b.id) && 'block--leaving',
                    repeatFor === b.id && sg.first && 'block--menu',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    top: s * ppm,
                    height: Math.max(8, height - 2),
                    left: `calc(${((col + (isDragged ? 0 : pl.col / pl.cols)) / 7) * 100}% + 2px)`,
                    width: `calc(${100 / 7 / (isDragged ? 1 : pl.cols)}% - 4px)`,
                    ...(now >= b.start && now < b.end ? { '--p': `${(((now - b.start) / (b.end - b.start)) * 100).toFixed(1)}%` } : {}),
                  }}
                  onPointerDown={(ev) => onBlockPointerDown(ev, sg)}
                  onDoubleClick={() => editBlock(b.id)}
                  onFocus={() => selectedBlockId !== b.id && selectBlock(b.id)}
                >
                  <div className="block__row">
                    {b.kind === 'hard' && <Icon name="lock" size={11} title="固定" />}
                    {rec && <Icon name="repeat" size={11} title={ruleLabel(rec.rule, rec.dtstart)} />}
                    {runningBlockIds.has(b.id) && <span className="pulse" aria-label="タイマー実行中" />}
                    {editing ? (
                      <TitleEditor
                        block={b}
                        isNew={newIds.current.has(b.id)}
                        onDone={({ via, deleted }) => {
                          newIds.current.delete(b.id);
                          editBlock(undefined);
                          if (via === 'blur') {
                            if (deleted && useUI.getState().selectedBlockId === b.id) selectBlock(undefined);
                            return;
                          }
                          if (deleted) return selectBlock(undefined);
                          selectBlock(b.id);
                          requestAnimationFrame(() => blockRefs.current.get(b.id)?.focus());
                        }}
                      />
                    ) : (
                      <span className="block__title">{b.title || <span className="muted">無題</span>}</span>
                    )}
                  </div>
                  {height >= 34 && (
                    <div className="block__time tnum">
                      {isDragged ? `${fmtClock(atMinute(days[col], s))}〜` : `${fmtClock(b.start)}〜${fmtClock(b.end)}`}
                    </div>
                  )}
                  {selected && sg.first && !editing && (
                    <div className="block__actions" onPointerDown={(ev) => ev.stopPropagation()}>
                      <button className="btn btn--icon btn--tiny" onClick={() => setRepeatFor(repeatFor === b.id ? null : b.id)} aria-label="繰り返し (R)" aria-haspopup="menu" aria-expanded={repeatFor === b.id} title="繰り返し (R)">
                        <Icon name="repeat" size={12} />
                      </button>
                      <button
                        className="btn btn--icon btn--tiny"
                        onClick={async () => {
                          await toggleBlockKind(b.id);
                          offerApplyToFollowing(b);
                        }}
                        aria-label={b.kind === 'hard' ? '固定を解除 (H)' : '固定にする (H)'}
                        aria-pressed={b.kind === 'hard'}
                        title="固定の切替 (H)"
                      >
                        <Icon name="lock" size={12} />
                      </button>
                      <button
                        className="btn btn--icon btn--tiny"
                        onClick={() => void removeAndRefocus(b)}
                        aria-label="削除 (Delete)"
                        title="削除 (Delete)"
                      >
                        <Icon name="trash" size={12} />
                      </button>
                    </div>
                  )}
                  {repeatFor === b.id && sg.first && (
                    <RepeatMenu
                      block={b}
                      rec={rec}
                      onClose={(refocus) => {
                        setRepeatFor(null);
                        if (refocus) requestAnimationFrame(() => blockRefs.current.get(b.id)?.focus());
                      }}
                    />
                  )}
                  {b.end <= addDays(days[sg.col], 1) && <div className="block__handle" data-handle="resize" aria-hidden="true" />}
                </div>
              );
            })}

            {preview.ghosts.flatMap((c) =>
              days.flatMap((d, i) => {
                const dEnd = addDays(d, 1);
                if (c.end <= d || c.start >= dEnd) return [];
                const s = c.start <= d ? 0 : minuteOfDay(c.start);
                const e = Math.min(1440, s + (Math.min(c.end, dEnd) - Math.max(c.start, d)) / MIN);
                return [
                  <div
                    key={`${c.key}-${i}`}
                    className={`block block--week block--proposal block--proposal-${c.kind}`}
                    style={{ top: s * ppm, height: Math.max(12, (e - s) * ppm), left: `calc(${(i / 7) * 100}% + 2px)`, width: `calc(${100 / 7}% - 4px)` }}
                    aria-hidden="true"
                  >
                    <div className="block__row">
                      <Icon name={c.kind === 'move' ? 'down' : 'sparkle'} size={11} />
                      <span className="block__title">{c.title}</span>
                    </div>
                  </div>,
                ];
              }),
            )}

            {drag?.mode === 'create' && !drag.touch && (
              <div
                className="block block--ghost block--week"
                style={{ top: drag.startMin * ppm, height: (drag.endMin - drag.startMin) * ppm, left: `calc(${(drag.col / 7) * 100}% + 2px)`, width: `calc(${100 / 7}% - 4px)` }}
                aria-hidden="true"
              >
                <span className="block__time tnum">
                  {fmtClock(atMinute(days[drag.col], drag.startMin))}〜{fmtClock(atMinute(days[drag.col], drag.endMin))}
                </span>
              </div>
            )}

            {todayCol !== -1 && (
              <div className="nowline" style={{ top: minuteOfDay(now) * ppm, left: `${(todayCol / 7) * 100}%`, width: `${100 / 7}%`, right: 'auto' }} aria-hidden="true" />
            )}
          </div>
        </div>
        </div>
      </div>
    </section>
  );
}
