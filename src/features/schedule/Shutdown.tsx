import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { settleTask, toggleTaskDone } from '../../db/actions';
import { type Entry, revert } from '../../db/history';
import { ensureOccurrences } from '../../db/recurring';
import { getSettings } from '../../db/settings';
import type { Task } from '../../db/types';
import { Icon } from '../../design/Icon';
import { useModalDialog } from '../../design/useModalDialog';
import { addDays, atMinute, dayStart, fmtClock, fmtDay, fmtMinutes, MIN } from '../../lib/time';
import { useUI } from '../../store/ui';
import { computeFactors, factorFor, MIN_SAMPLES } from './estimate';
import { liveFocusIn } from '../pet/pet';
import { usePet } from '../pet/usePet';
import { planSchedule } from './planner';

/** First free slot tomorrow (work hours, around fixed blocks) for this task. */
async function tomorrowStart(task: Task): Promise<number> {
  const d = addDays(dayStart(Date.now()), 1);
  await ensureOccurrences(d, addDays(d, 1));
  const [s, blocks] = await Promise.all([getSettings(), db.blocks.where('start').between(d, addDays(d, 1), true, false).toArray()]);
  const r = planSchedule({
    now: d,
    from: d,
    to: addDays(d, 1),
    work: { ...s.workHours, days: [0, 1, 2, 3, 4, 5, 6] },
    energy: s.energyProfile,
    blocks: blocks.filter((b) => b.taskId !== task.id).map((b) => ({ ...b, kind: 'hard' as const })),
    tasks: [{ ...task, status: 'inbox', minChunkMin: task.estimateMin }],
    factor: () => 1,
  });
  return r.changes[0]?.start ?? atMinute(d, s.workHours.fromMin);
}

/**
 * Evening shutdown (DESIGN.md 2.3-4): look back on today, then decide where each
 * unfinished task goes — tomorrow, back to the inbox, or dropped.
 */
export function Shutdown() {
  const open = useUI((s) => s.shutdownOpen);
  const setOpen = useUI((s) => s.setShutdown);
  const ref = useRef<HTMLDialogElement>(null);
  const [last, setLast] = useState<{ message: string; entry: Entry | null } | null>(null);
  // Tasks sent to tomorrow from this dialog: their only today-block may have been a future
  // one (now deleted), so they are remembered to keep showing them as 予定済み.
  const [movedIds, setMovedIds] = useState<ReadonlySet<string>>(new Set());
  // A fresh evening starts without the previous message.
  useEffect(() => {
    if (!open) {
      setLast(null);
      setMovedIds(new Set());
    }
  }, [open]);

  useModalDialog(ref, open);
  const pet = usePet();

  const d0 = dayStart(Date.now());
  const d1 = addDays(d0, 1);
  const data = useLiveQuery(async () => {
    if (!open) return null;
    const [blocks, tasks, allSessions, timers] = await Promise.all([db.blocks.where('start').between(d0, d1, true, false).toArray(), db.tasks.toArray(), db.sessions.toArray(), db.timers.toArray()]);
    const sessions = allSessions.filter((x) => x.start >= d0 && x.start < d1);
    const todayTaskIds = new Set(blocks.filter((b) => b.taskId).map((b) => b.taskId!));
    // Tasks moved to tomorrow from here are shown as 予定済み only while that later block exists;
    // they never come back as undecided unless today still has a block for them.
    const allIds = new Set([...todayTaskIds, ...movedIds]);
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const pick = (ids: Iterable<string>) => [...ids].map((id) => byId.get(id)).filter((t): t is Task => !!t && t.status !== 'dropped');
    const planned = pick(todayTaskIds);
    const tracked = pick(allIds);
    // Also count tasks finished today straight from the Inbox (as the day summary does).
    const doneToday = tasks.filter((t) => t.status === 'done' && t.updatedAt >= d0 && t.updatedAt < d1 && !allIds.has(t.id));
    // Already given a later slot (e.g. "明日へ" just now): no longer needs a decision.
    const later = await db.blocks.where('start').aboveOrEqual(d1).filter((b) => !!b.taskId && allIds.has(b.taskId)).toArray();
    const next = new Map<string, number>();
    for (const b of later) next.set(b.taskId!, Math.min(next.get(b.taskId!) ?? Infinity, b.start));
    const spent = new Map<string, number>();
    for (const s of sessions) if (s.taskId) spent.set(s.taskId, (spent.get(s.taskId) ?? 0) + Math.max(0, s.activeMs - (s.idleMs ?? 0)));
    return {
      done: [...tracked.filter((t) => t.status === 'done'), ...doneToday],
      open: planned.filter((t) => t.status !== 'done' && !next.has(t.id)),
      moved: tracked.filter((t) => t.status !== 'done' && next.has(t.id)).map((t) => ({ t, at: next.get(t.id)! })),
      focusMs: sessions.reduce((a, s) => a + Math.max(0, s.activeMs - (s.idleMs ?? 0)), 0),
      timers,
      spent,
      factors: computeFactors(tasks, allSessions),
    };
  }, [open, d0, d1, movedIds]);

  const factorNote = useMemo(() => {
    if (!data) return null;
    const g = data.factors.global;
    if (g.samples < MIN_SAMPLES) return `見積もり補正:記録が${MIN_SAMPLES}件たまると、実績に合わせて見積もりを自動で補正します(いま${g.samples}件)`;
    const tags = [...data.factors.byTag.entries()].filter(([, s]) => s.samples >= MIN_SAMPLES && s.ratio >= 1.2).sort((a, b) => b[1].ratio - a[1].ratio);
    const top = tags[0];
    return top
      ? `#${top[0]} は見積もりの平均 ${top[1].ratio.toFixed(1)} 倍かかっています。おまかせ配置ではこの係数で時間を確保します。`
      : `見積もり補正係数:全体 ×${factorFor(data.factors, { tags: [] }).toFixed(2)}`;
  }, [data]);

  const settle = async (t: Task, to: 'tomorrow' | 'inbox' | 'dropped') => {
    const start = to === 'tomorrow' ? await tomorrowStart(t) : undefined;
    const entry = await settleTask(t.id, to, start);
    if (to === 'tomorrow') setMovedIds((s) => new Set([...s, t.id]));
    // This is a modal dialog: toasts behind it can't be seen or clicked, so feedback and
    // undo are shown inside it.
    setLast({
      entry,
      message: to === 'tomorrow' ? `「${t.title}」を明日 ${fmtClock(start!)} に移しました` : to === 'inbox' ? `「${t.title}」をInboxに戻しました` : `「${t.title}」をやめました`,
    });
  };

  const complete = async (t: Task) => {
    const entry = await toggleTaskDone(t);
    setLast({ entry, message: `「${t.title}」を完了にしました` });
  };

  const undoLast = async () => {
    if (!last?.entry) return;
    const ok = await revert(last.entry);
    setLast(ok ? { entry: null, message: '元に戻しました' } : { entry: null, message: 'その後に変更されたため、元に戻せません' });
  };

  return (
    <dialog ref={ref} className="settings shutdown glass" onClose={() => setOpen(false)} aria-labelledby="shutdown-title">
      <header className="settings__head">
        <h2 id="shutdown-title">
          <Icon name="moon" size={18} /> 1日の終わりに
        </h2>
        <button className="btn btn--ghost btn--icon" onClick={() => setOpen(false)} aria-label="閉じる">
          <Icon name="close" />
        </button>
      </header>
      {data && (
        <>
          <section>
            <h3>今日の実績</h3>
            <p className="shutdown__stats">
              <span>
                <strong className="tnum">{data.done.length}</strong> 件完了
              </span>
              <span>
                集中 <strong className="tnum">{fmtMinutes(Math.floor((data.focusMs + liveFocusIn(data.timers, Date.now(), d0, d1)) / MIN))}</strong>
              </span>
            </p>
            {pet && (
              <p className="shutdown__pet small tnum">
                今日の{pet.name}:<strong>{pet.state.today.delta >= 0 ? '+' : '−'}{Math.abs(pet.state.today.delta)} XP</strong>(集中 {fmtMinutes(pet.state.today.focusMin)}・ゲーム{' '}
                {fmtMinutes(pet.state.today.playMin)} / 上限 {fmtMinutes(pet.state.today.allowanceMin)})
              </p>
            )}
            {data.done.length > 0 && (
              <ul className="shutdown__list">
                {data.done.map((t) => (
                  <li key={t.id} className="muted small">
                    <Icon name="check" size={12} /> {t.title}
                    {data.spent.get(t.id) ? <span className="tnum">(実績 {fmtMinutes(data.spent.get(t.id)! / MIN)} / 見積もり {fmtMinutes(t.estimateMin)})</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <h3>終わらなかったタスク</h3>
            {data.moved.length > 0 && (
              <ul className="shutdown__list">
                {data.moved.map(({ t, at }) => (
                  <li key={t.id} className="muted small">
                    <Icon name="chevR" size={12} /> {t.title}({fmtDay(at)} {fmtClock(at)} に予定済み)
                  </li>
                ))}
              </ul>
            )}
            {data.open.length === 0 ? (
              <p className="small">{data.moved.length ? '残りのタスクの行き先が決まりました。お疲れさまでした。' : '今日の予定のタスクはすべて片づきました。お疲れさまでした。'}</p>
            ) : (
              <ul className="shutdown__list">
                {data.open.map((t) => (
                  <li key={t.id} className="shutdown__task">
                    <span className="shutdown__name">{t.title}</span>
                    <span className="shutdown__acts">
                      <button className="btn btn--small" onClick={() => void complete(t)}>
                        <Icon name="check" size={12} /> 完了
                      </button>
                      <button className="btn btn--small btn--primary" onClick={() => settle(t, 'tomorrow')}>
                        明日へ
                      </button>
                      <button className="btn btn--small" onClick={() => settle(t, 'inbox')}>
                        Inboxへ
                      </button>
                      <button className="btn btn--small btn--ghost" onClick={() => settle(t, 'dropped')}>
                        やめる
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <div className="shutdown__status small" role="status" aria-live="polite">
            {last && (
              <>
                <span>{last.message}</span>
                {last.entry && (
                  <button className="btn btn--small btn--ghost" onClick={() => void undoLast()}>
                    <Icon name="undo" size={12} /> 元に戻す
                  </button>
                )}
              </>
            )}
          </div>
          {factorNote && <p className="note small">{factorNote}</p>}
          <footer className="plan__foot">
            <button
              className="btn"
              onClick={() => {
                setOpen(false);
                useUI.getState().setDay(d1);
                useUI.getState().setView('today');
              }}
            >
              明日の予定を見る
            </button>
          </footer>
        </>
      )}
    </dialog>
  );
}
