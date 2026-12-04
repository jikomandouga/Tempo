import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { Block, Timer } from '../../db/types';
import { createBlock, deleteBlock, nudgeBlock, scheduleTask, toggleBlockKind, updateBlock } from '../../db/actions';
import { useSettings } from '../../db/settings';
import { Icon } from '../../design/Icon';
import { layoutColumns } from '../../lib/layout';
import { addDays, fmtClock, fmtMinutes, isSameDay, MIN, nextDayStart } from '../../lib/time';
import { ruleLabel } from '../../lib/recurrence';
import { useUI } from '../../store/ui';
import { startCountdown, togglePause } from '../timer/controls';
import { extendAndPush, offerApplyToFollowing, removeBlockWithUndo, RepeatMenu, useEnsureOccurrences, usePlanPreview, useRecurrences } from './blockUi';
import { proposePlan } from './plan';

const STEP = 15;
export const TASK_MIME = 'application/x-tempo-task';

type Drag = {
  mode: 'create' | 'move' | 'resize';
  id?: string;
  /** Original block, for move/resize (keeps full duration of blocks that cross midnight). */
  block?: Block;
  originMin: number;
  grabOffset: number;
  startMin: number;
  endMin: number;
  startY: number;
  moved: boolean;
  /** Touch: the grid pans vertically, so a drag scrolls (pointercancel) and only a tap creates. */
  touch?: boolean;
};

const floorStep = (m: number) => Math.floor(m / STEP) * STEP;
const roundStep = (m: number) => Math.round(m / STEP) * STEP;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Timeline position = elapsed minutes since local midnight (epoch offset), not wall-clock
 * fields. On DST days this keeps start < end and durations exact; it is also the inverse
 * of `day + min * MIN`, which is used when committing drags.
 */
const offsetMin = (t: number, day: number) => (t - day) / MIN;

function span(b: Block, day: number, dayMin: number) {
  const s = clamp(offsetMin(b.start, day), 0, dayMin);
  const e = clamp(offsetMin(b.end, day), 0, dayMin);
  return { s, e: Math.max(e, s + 5) };
}

/**
 * Space / ▶ on a block (DESIGN.md 2.2: 開始/一時停止): if the block already has an unfinished
 * timer, pause or resume it instead of starting a second one.
 */
export async function startForBlock(b: Block, now: number) {
  const existing = await db.timers.filter((t) => t.blockId === b.id && t.state !== 'done').first();
  if (existing) return togglePause(existing);
  const inProgress = now >= b.start && now < b.end;
  const ms = inProgress ? b.end - now : b.end - b.start;
  return startCountdown(b.title || '予定', Math.max(1, ms / MIN), { taskId: b.taskId, blockId: b.id });
}

export type EditEnd ={ via: 'enter' | 'escape' | 'blur'; deleted: boolean };

export function TitleEditor({ block, isNew, onDone }: { block: Block; isNew: boolean; onDone: (r: EditEnd) => void }) {
  const [value, setValue] = useState(block.title);
  const done = useRef(false);
  const finish = async (via: EditEnd['via']) => {
    if (done.current) return;
    done.current = true;
    const v = value.trim();
    let deleted = false;
    if (via !== 'escape' && v) {
      if (v !== block.title) {
        await updateBlock(block.id, { title: v }, '予定の名前を変更');
        if (!isNew) offerApplyToFollowing(block);
      }
    } else if (isNew && !block.title) {
      await deleteBlock(block.id);
      deleted = true;
    }
    onDone({ via, deleted });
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
        if (e.nativeEvent.isComposing) return; // Enter/Escape belong to the IME while composing
        if (e.key === 'Enter') void finish('enter');
        if (e.key === 'Escape') void finish('escape');
      }}
      onBlur={() => void finish('blur')}
    />
  );
}

export function Timeline({ now, timers }: { now: number; timers: Timer[] }) {
  const { day, setDay, selectedBlockId, selectBlock, editingBlockId, editBlock } = useUI();
  const settings = useSettings();
  const ppm = settings.density === 'compact' ? 0.8 : 1.2;
  const dayEnd = nextDayStart(day);
  // 1440 normally; 1380 / 1500 on DST transition days.
  const dayMin = (dayEnd - day) / MIN;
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
  useEnsureOccurrences(day, dayEnd);
  const recs = useRecurrences();
  const preview = usePlanPreview(day, dayEnd);
  const [repeatFor, setRepeatFor] = useState<string | null>(null);

  const [drag, setDragState] = useState<Drag | null>(null);
  // Pointer events can arrive faster than React re-renders: the ref is the source of truth.
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const newIds = useRef(new Set<string>());
  const gridRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const blockRefs = useRef(new Map<string, HTMLDivElement>());

  const sorted = useMemo(() => [...blocks].sort((a, b) => a.start - b.start || a.end - b.end), [blocks]);
  const spans = useMemo(
    () =>
      sorted.map((b) => {
        const sp = drag && drag.id === b.id && drag.moved ? { s: drag.startMin, e: drag.endMin } : span(b, day, dayMin);
        return { b, ...sp };
      }),
    [sorted, drag, day, dayMin],
  );
  const cols = useMemo(() => layoutColumns(spans.map((x) => ({ id: x.b.id, start: x.s, end: x.e }))), [spans]);
  const runningBlockIds = useMemo(() => new Set(timers.filter((t) => t.state === 'running' && t.blockId).map((t) => t.blockId!)), [timers]);

  // Scroll to "now" (today) or the start of the working day.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = isToday ? offsetMin(Date.now(), day) - 90 : settings.dayStartHour * 60;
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
    return clamp((clientY - r.top) / ppm, 0, dayMin);
  };

  const onGridPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.target !== e.currentTarget) return;
    const m = floorStep(yToMin(e.clientY));
    if (e.pointerType !== 'touch') e.currentTarget.setPointerCapture(e.pointerId); // touch: let the browser pan
    selectBlock(undefined);
    setDrag({ mode: 'create', originMin: m, grabOffset: 0, startMin: m, endMin: Math.min(dayMin, m + 30), startY: e.clientY, moved: false, touch: e.pointerType === 'touch' });
  };

  const onBlockPointerDown = (e: React.PointerEvent, b: Block, s: number, en: number) => {
    if (e.button !== 0 || editingBlockId === b.id) return;
    e.stopPropagation();
    // Touch: the first tap selects (the page can still scroll); a selected block can be dragged.
    if (e.pointerType === 'touch' && selectedBlockId !== b.id) {
      selectBlock(b.id);
      return;
    }
    const resize = (e.target as HTMLElement).dataset.handle === 'resize';
    gridRef.current!.setPointerCapture(e.pointerId);
    selectBlock(b.id);
    setDrag({
      mode: resize ? 'resize' : 'move',
      id: b.id,
      block: b,
      originMin: s,
      grabOffset: yToMin(e.clientY) - s,
      startMin: s,
      endMin: en,
      startY: e.clientY,
      moved: false,
    });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const m = yToMin(e.clientY);
    const moved = drag.moved || Math.abs(e.clientY - drag.startY) > 4;
    if (drag.mode === 'create') {
      const a = drag.originMin;
      const b = Math.max(a + STEP, Math.ceil(m / STEP) * STEP);
      setDrag({ ...drag, moved, startMin: Math.min(a, floorStep(m)), endMin: m < a ? a + STEP : clamp(b, a + STEP, dayMin) });
    } else if (drag.mode === 'move') {
      const dur = drag.endMin - drag.startMin;
      const s = clamp(roundStep(m - drag.grabOffset), 0, dayMin - dur);
      setDrag({ ...drag, moved, startMin: s, endMin: s + dur });
    } else {
      const en = clamp(roundStep(m), drag.startMin + STEP, dayMin);
      setDrag({ ...drag, moved, endMin: en });
    }
  };

  const onPointerUp = async () => {
    const d = dragRef.current;
    setDrag(null);
    if (!d) return;
    const at = (min: number) => day + min * MIN; // inverse of offsetMin()
    if (d.mode === 'create' && d.touch && d.moved) return; // a finger drag that did not turn into a scroll
    if (d.mode === 'create') {
      const start = at(d.startMin);
      const b = await createBlock({ title: '', start, end: Math.max(start + STEP * MIN, at(d.endMin)) });
      newIds.current.add(b.id);
      editBlock(b.id);
      return;
    }
    if (!d.moved || !d.id || !d.block) return;
    if (d.mode === 'move') {
      const shift = at(d.startMin) - at(d.originMin); // keeps the full duration, even across midnight
      if (!shift) return;
      await nudgeBlock(d.id, shift, shift);
    } else {
      const end = Math.max(d.block.start + STEP * MIN, at(d.endMin));
      if (end === d.block.end) return;
      await updateBlock(d.id, { end }, '予定の長さを変更');
    }
    offerApplyToFollowing(d.block);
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
    // Let buttons/inputs handle their own Enter/Space.
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'BUTTON' || editingBlockId) return;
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
      offerApplyToFollowing(sel);
    } else if (delta && e.altKey) {
      e.preventDefault();
      await nudgeBlock(sel.id, 0, delta, STEP * MIN);
      offerApplyToFollowing(sel);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      editBlock(sel.id);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      await removeAndRefocus(sel);
    } else if (e.key === ' ') {
      e.preventDefault();
      await startForBlock(sel, Date.now());
    } else if (e.key.toLowerCase() === 'h') {
      e.preventDefault();
      await toggleBlockKind(sel.id);
      offerApplyToFollowing(sel);
    } else if (e.key.toLowerCase() === 'r') {
      e.preventDefault();
      setRepeatFor(sel.id);
    } else if (e.key.toLowerCase() === 'e') {
      e.preventDefault();
      await extendAndPush(sel.id, sel.end + STEP * MIN);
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
    const b = await scheduleTask(task, day + m * MIN);
    selectBlock(b.id);
  };

  // One row per elapsed hour; labels come from the real clock so DST days read e.g. 1:00, 3:00.
  const hours = Array.from({ length: Math.floor(dayMin / 60) }, (_, h) => h);
  const nowTop = offsetMin(now, day) * ppm;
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
        <span className="muted small timeline__planned">予定 {fmtMinutes(plannedMin)}</span>
        <div className="timeline__tools">
          <button
            className="btn btn--ghost"
            onClick={() => proposePlan(day, dayEnd)}
            disabled={dayEnd <= Date.now()}
            aria-label="おまかせ配置"
            title="Inboxのタスクと重なった予定を、空いている時間に自動で配置する案を作ります(確定するまで変更されません)"
          >
            <Icon name="sparkle" size={16} /> <span className="btn__label">おまかせ配置</span>
          </button>
          {isToday && (
            <button className="btn btn--ghost" onClick={() => useUI.getState().setShutdown(true)} aria-label="1日の終わりに" title="今日の振り返りと、終わらなかったタスクの行き先を決めます">
              <Icon name="moon" size={16} /> <span className="btn__label">1日の終わりに</span>
            </button>
          )}
        </div>
      </header>
      <div className="timeline__scroll" ref={scrollRef}>
        <div className="timeline__body" style={{ height: dayMin * ppm }}>
          <div className="timeline__hours" aria-hidden="true">
            {hours.map((h) => (
              <div key={h} className="hour" style={{ top: h * 60 * ppm }}>
                <span>{fmtClock(day + h * 60 * MIN)}</span>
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
              const rec = b.recurrenceId ? recs.get(b.recurrenceId) : undefined;
              const label = `${fmtClock(b.start)}〜${fmtClock(b.end)} ${b.title || '無題'}${b.kind === 'hard' ? '(固定)' : ''}${b.recurrenceId ? '(繰り返し)' : ''}`;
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
                    preview.leaving.has(b.id) && 'block--leaving',
                    repeatFor === b.id && 'block--menu',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  style={{
                    top: s * ppm,
                    // 2px gap so back-to-back blocks read as separate items.
                    height: Math.max(8, height - 2),
                    left: `calc(${(pl.col / pl.cols) * 100}% + 2px)`,
                    width: `calc(${100 / pl.cols}% - 4px)`,
                    ...(live ? { '--p': `${(((now - b.start) / (b.end - b.start)) * 100).toFixed(1)}%` } : {}),
                  }}
                  onPointerDown={(e) => onBlockPointerDown(e, b, s, en)}
                  onDoubleClick={() => editBlock(b.id)}
                  onFocus={() => selectedBlockId !== b.id && selectBlock(b.id)}
                >
                  <div className="block__row">
                    {b.kind === 'hard' && <Icon name="lock" size={12} title="固定" />}
                    {b.recurrenceId && <Icon name="repeat" size={12} title={rec ? ruleLabel(rec.rule, rec.dtstart) : '繰り返し'} />}
                    {runningBlockIds.has(b.id) && <span className="pulse" aria-label="タイマー実行中" />}
                    {editing ? (
                      <TitleEditor
                        block={b}
                        isNew={newIds.current.has(b.id)}
                        onDone={({ via, deleted }) => {
                          newIds.current.delete(b.id);
                          editBlock(undefined);
                          // Blur: the user moved focus elsewhere on purpose — leave selection and focus alone.
                          if (via === 'blur') {
                            if (deleted && useUI.getState().selectedBlockId === b.id) selectBlock(undefined);
                            return;
                          }
                          if (deleted) {
                            selectBlock(undefined);
                            return;
                          }
                          // Keyboard finish: the input unmounts, so hand focus back to the block.
                          selectBlock(b.id);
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
                      <button
                        className="btn btn--icon btn--tiny"
                        onClick={() => startForBlock(b, Date.now())}
                        aria-label={runningBlockIds.has(b.id) ? 'タイマーを一時停止 (Space)' : 'タイマー開始 (Space)'}
                        title={runningBlockIds.has(b.id) ? 'タイマーを一時停止 (Space)' : 'タイマー開始 (Space)'}
                      >
                        <Icon name={runningBlockIds.has(b.id) ? 'pause' : 'play'} size={12} />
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
                        onClick={() => setRepeatFor(repeatFor === b.id ? null : b.id)}
                        aria-label={rec ? `繰り返し: ${ruleLabel(rec.rule, rec.dtstart)} (R)` : '繰り返しを設定 (R)'}
                        aria-haspopup="menu"
                        aria-expanded={repeatFor === b.id}
                        aria-pressed={!!b.recurrenceId}
                        title="繰り返し (R)"
                        data-repeat-btn={b.id}
                      >
                        <Icon name="repeat" size={12} />
                      </button>
                      <button
                        className="btn btn--icon btn--tiny"
                        onClick={() => extendAndPush(b.id, b.end + STEP * MIN)}
                        aria-label="15分延長して後ろの予定を押し下げ (E)"
                        title="15分延長・後ろを押し下げ (E)"
                      >
                        <Icon name="down" size={12} />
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
                  {repeatFor === b.id && (
                    <RepeatMenu
                      block={b}
                      rec={rec}
                      onClose={(refocus) => {
                        setRepeatFor(null);
                        if (refocus) requestAnimationFrame(() => blockRefs.current.get(b.id)?.focus());
                      }}
                    />
                  )}
                  <div className="block__handle" data-handle="resize" aria-hidden="true" />
                </div>
              );
            })}
            {preview.ghosts.map((c) => (
              <div
                key={c.key}
                className={`block block--proposal block--proposal-${c.kind}`}
                style={{ top: Math.max(0, offsetMin(c.start, day)) * ppm, height: Math.max(12, (Math.min(dayMin, offsetMin(c.end, day)) - Math.max(0, offsetMin(c.start, day))) * ppm) }}
                aria-hidden="true"
              >
                <div className="block__row">
                  <Icon name={c.kind === 'move' ? 'down' : 'sparkle'} size={12} />
                  <span className="block__title">{c.title}</span>
                </div>
                <div className="block__time tnum">
                  {fmtClock(c.start)}〜{fmtClock(c.end)}
                </div>
              </div>
            ))}
            {drag?.mode === 'create' && !drag.touch && (
              <div className="block block--ghost" style={{ top: drag.startMin * ppm, height: (drag.endMin - drag.startMin) * ppm }} aria-hidden="true">
                <span className="block__time tnum">
                  {fmtClock(day + drag.startMin * MIN)}〜{fmtClock(day + drag.endMin * MIN)}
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
