import { useEffect, useMemo, useRef } from 'react';
import { Icon } from '../../design/Icon';
import { fmtClock, fmtDay, fmtMinutes, isSameDay, MIN } from '../../lib/time';
import { applyChosen, usePlan } from './plan';
import type { PlanChange } from './planner';

/**
 * Review panel for an auto-schedule proposal: the timeline shows the proposal as dashed
 * ghosts; here each item can be kept or dropped before anything is written.
 */
export function PlanPanel() {
  const { result, chosen, toggle, close, from, to } = usePlan();
  const ref = useRef<HTMLElement>(null);
  const restore = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!result) return;
    restore.current = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => restore.current?.focus?.();
  }, [result]);

  const groups = useMemo(() => {
    const m = new Map<string, PlanChange[]>();
    for (const c of result?.changes ?? []) m.set(c.group, [...(m.get(c.group) ?? []), c]);
    return [...m.entries()];
  }, [result]);

  // A kept item that lands where an un-kept move would have vacated: it would overlap.
  const clashes = useMemo(() => {
    const stay = (result?.changes ?? []).filter((c) => c.kind === 'move' && !chosen.has(c.group)).map((c) => (c.kind === 'move' ? c.prev : { start: 0, end: 0 }));
    return new Set(
      (result?.changes ?? []).filter((c) => chosen.has(c.group) && stay.some((p) => c.start < p.end && p.start < c.end)).map((c) => c.group),
    );
  }, [result, chosen]);

  if (!result) return null;
  const multiDay = to - from > 86_400_000 * 1.5;
  const count = groups.filter(([g]) => chosen.has(g)).length;

  const time = (c: PlanChange) => `${multiDay ? fmtDay(c.start) + ' ' : ''}${fmtClock(c.start)}〜${fmtClock(c.end)}`;

  return (
    <aside
      ref={ref}
      className="plan glass"
      aria-label="おまかせ配置の提案"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
      }}
    >
      <header className="plan__head">
        <h2>
          <Icon name="sparkle" size={16} /> おまかせ配置の提案
        </h2>
        <button className="btn btn--ghost btn--icon" onClick={close} aria-label="提案を破棄して閉じる">
          <Icon name="close" />
        </button>
      </header>
      <p className="muted small">点線の枠が提案です。チェックを外した項目は反映しません。確定するまで予定は変わりません。</p>

      {groups.length === 0 ? (
        <p className="small">空き時間に配置できるものはありませんでした。</p>
      ) : (
        <ul className="plan__list">
          {groups.map(([g, cs]) => {
            const c = cs[0];
            const on = chosen.has(g);
            return (
              <li key={g} className={`plan__item ${on ? '' : 'is-off'}`}>
                <label>
                  <input type="checkbox" checked={on} onChange={() => toggle(g)} />
                  <span className="plan__body">
                    <span className="plan__title">
                      <span className={`tag ${c.kind === 'move' ? 'tag--move' : 'tag--new'}`}>{c.kind === 'move' ? '移動' : cs.length > 1 ? `分割 ${cs.length}` : '配置'}</span>
                      {c.title}
                    </span>
                    {c.kind === 'move' ? (
                      <span className="muted small tnum">
                        {multiDay && !isSameDay(c.prev.start, c.start) ? fmtDay(c.prev.start) + ' ' : ''}
                        {fmtClock(c.prev.start)} → {time(c)}
                      </span>
                    ) : (
                      cs.map((x) => (
                        <span key={x.key} className="muted small tnum">
                          {time(x)}({fmtMinutes((x.end - x.start) / MIN)})
                        </span>
                      ))
                    )}
                    {clashes.has(g) && <span className="warn small">⚠ 外した「移動」の予定と重なります</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {result.overflow.length > 0 && (
        <section className="plan__extra">
          <h3 className="small">入りきらなかったもの</h3>
          <ul>
            {result.overflow.map((o) => (
              <li key={o.key} className="small">
                {o.title} <span className="muted tnum">(残り {fmtMinutes(o.minutes)})</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {result.warnings.length > 0 && (
        <section className="plan__extra">
          {result.warnings.map((w) => (
            <p key={w.taskId} className="warn small">
              ⚠ {w.title}: {w.message}
            </p>
          ))}
        </section>
      )}

      <footer className="plan__foot">
        <button className="btn btn--primary" onClick={() => void applyChosen()} disabled={!count}>
          <Icon name="check" size={14} /> {count}件を確定
        </button>
        <button className="btn btn--ghost" onClick={close}>
          破棄
        </button>
      </footer>
    </aside>
  );
}
