import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { dayStart, fmtMinutes, nextDayStart } from '../../lib/time';

/** Today's progress (goal-gradient): focus time logged and tasks completed. */
export function DaySummary({ now }: { now: number }) {
  const d0 = dayStart(now);
  const d1 = nextDayStart(now);
  const data = useLiveQuery(async () => {
    const [sessions, blocks, doneToday] = await Promise.all([
      db.sessions.where('start').between(d0, d1).toArray(),
      db.blocks.where('start').between(d0, d1).toArray(),
      db.tasks.where('updatedAt').between(d0, d1).filter((t) => t.status === 'done').count(),
    ]);
    const plannedTaskIds = new Set(blocks.filter((b) => b.taskId).map((b) => b.taskId!));
    const plannedTasks = (await db.tasks.bulkGet([...plannedTaskIds])).filter((t) => !!t && t.status !== 'dropped');
    const plannedDone = plannedTasks.filter((t) => t?.status === 'done').length;
    return {
      focusMin: sessions.reduce((a, s) => a + Math.max(0, s.activeMs - (s.idleMs ?? 0)), 0) / 60_000,
      sessions: sessions.length,
      planned: plannedTasks.length,
      plannedDone,
      doneToday,
    };
  }, [d0, d1]);

  const pct = data && data.planned ? Math.round((data.plannedDone / data.planned) * 100) : 0;
  return (
    <section className="card summary" aria-label="今日の進捗">
      <h2 className="card__title">今日の進捗</h2>
      <div className="summary__bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="計画したタスクの完了率">
        <span style={{ width: `${pct}%` }} />
      </div>
      <dl className="summary__stats">
        <div>
          <dt>完了率</dt>
          <dd className="tnum">
            {data?.plannedDone ?? 0}/{data?.planned ?? 0}
          </dd>
        </div>
        <div>
          <dt>集中時間</dt>
          <dd className="tnum">{fmtMinutes(data?.focusMin ?? 0)}</dd>
        </div>
        <div>
          <dt>完了タスク</dt>
          <dd className="tnum">{data?.doneToday ?? 0}</dd>
        </div>
      </dl>
    </section>
  );
}
