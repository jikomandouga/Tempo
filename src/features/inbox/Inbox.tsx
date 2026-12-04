import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { Task } from '../../db/types';
import { createFromParsed, deleteTask, toggleTaskDone } from '../../db/actions';
import { undoToast } from '../../store/undoToast';
import { Icon } from '../../design/Icon';
import { parseQuickInput } from '../../lib/nlparse';
import { fmtClock, fmtDay, fmtMinutes, HOUR } from '../../lib/time';
import { TaskEditor } from './TaskEditor';
import { placeTaskToday } from '../schedule/placeToday';
import { toast } from '../../store/toast';
import { useUI } from '../../store/ui';
import { startCountdown, togglePause } from '../timer/controls';
import { TASK_MIME } from '../schedule/Timeline';
import { ParsedChips } from '../palette/ParsedChips';
import { useSettings } from '../../db/settings';
import { computeFactors, factorFor } from '../schedule/estimate';
import { plannedMinutes } from '../schedule/planner';

const IMPORTANCE = { 1: '低', 2: '中', 3: '高' } as const;
const ENERGY = { high: '高', mid: '中', low: '低' } as const;

/** 「12/5 18:00」, with the year only when it differs. */
function fmtDeadline(t: number): string {
  const d = new Date(t);
  const y = d.getFullYear() !== new Date().getFullYear() ? `${d.getFullYear()}/` : '';
  return `${y}${d.getMonth() + 1}/${d.getDate()} ${fmtClock(t)}`;
}

/** ▶ on a task: pause/resume its unfinished timer if there is one, else start a new one. */
async function startForTask(task: Task) {
  const existing = await db.timers.filter((t) => t.taskId === task.id && t.state !== 'done').first();
  if (existing) await togglePause(existing);
  else await startCountdown(task.title, task.estimateMin, { taskId: task.id });
}

function TaskItem({ task, factor, running, onDelete }: { task: Task; factor: number; running: boolean; onDelete: (t: Task) => void }) {
  const [editing, setEditing] = useState(false);
  // After the editor closes, keyboard focus returns to the task (not <body>).
  const titleRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      titleRef.current?.focus();
    }
  }, [editing]);
  const done = task.status === 'done';
  // Exactly what auto-placement reserves; shown only when the correction changes it.
  const corrected = plannedMinutes(task.estimateMin, factor);
  const showCorrected = !done && factor !== 1 && corrected !== plannedMinutes(task.estimateMin, 1);
  if (editing) {
    return (
      <li className="task task--editing">
        <TaskEditor
          task={task}
          onClose={() => {
            refocus.current = true;
            setEditing(false);
          }}
        />
      </li>
    );
  }
  const dueSoon = task.deadline != null && !done && task.deadline - Date.now() < 24 * HOUR;
  return (
    <li
      data-task={task.id}
      className={`task ${done ? 'task--done' : ''}`}
      draggable={!done}
      onDragStart={(e) => {
        e.dataTransfer.setData(TASK_MIME, task.id);
        e.dataTransfer.setData('text/plain', task.title);
        e.dataTransfer.effectAllowed = 'copy';
      }}
    >
      <button className={`check ${done ? 'check--on' : ''}`} onClick={() => toggleTaskDone(task)} aria-label={done ? '未完了に戻す' : '完了にする'} aria-pressed={done}>
        {done && <Icon name="check" size={12} />}
      </button>
      <div className="task__body">
        <button ref={titleRef} type="button" className="task__title task__title--btn" onClick={() => setEditing(true)} title="クリックで編集(見積もり・締切など)">
          {task.title}
        </button>
        <span className="task__meta">
          <span className="tag tnum">
            {fmtMinutes(task.estimateMin)}
            {showCorrected && (
              <span className="est-hint" title={`過去の実績から、おまかせ配置では ${fmtMinutes(corrected)} として扱います`}>
                {' '}→ ≈{fmtMinutes(corrected)}
              </span>
            )}
          </span>
          {task.deadline != null && (
            <span className={`tag tnum ${dueSoon ? 'tag--due' : ''}`} title="締切">
              締切 {fmtDeadline(task.deadline)}
            </span>
          )}
          {task.importance !== 2 && <span className={`tag tag--imp${task.importance}`}>重要度 {IMPORTANCE[task.importance]}</span>}
          {task.energy !== 'mid' && <span className="tag">集中 {ENERGY[task.energy]}</span>}
          {task.status === 'planned' && <span className="tag tag--planned">配置済み</span>}
          {task.tags.map((t) => (
            <span key={t} className="tag">
              #{t}
            </span>
          ))}
          {task.notes && (
            <span className="tag" title={task.notes}>
              メモ
            </span>
          )}
        </span>
      </div>
      {!done && (
        <button
          className="btn btn--icon btn--ghost"
          onClick={() => void startForTask(task)}
          aria-label={running ? `${task.title} のタイマーを一時停止` : `${task.title} のタイマーを開始`}
          title={running ? 'タイマーを一時停止' : 'タイマー開始'}
        >
          <Icon name={running ? 'pause' : 'play'} size={14} />
        </button>
      )}
      {task.status === 'inbox' && (
        <button className="btn btn--icon btn--ghost task__del" onClick={() => void placeTaskToday(task)} aria-label={`${task.title} を今日の空き時間に配置`} title="今日の空き時間に配置">
          <Icon name="calendar" size={14} />
        </button>
      )}
      <button className="btn btn--icon btn--ghost task__del" onClick={() => setEditing(true)} aria-label={`${task.title} を編集`} title="編集">
        <Icon name="pencil" size={14} />
      </button>
      <button
        className="btn btn--icon btn--ghost task__del"
        onClick={() => onDelete(task)}
        aria-label={`${task.title} を削除`}
      >
        <Icon name="trash" size={14} />
      </button>
    </li>
  );
}

export function QuickAdd({ id }: { id?: string }) {
  const [value, setValue] = useState('');
  const day = useUI((s) => s.day);
  const parsed = useMemo(() => (value.trim() ? parseQuickInput(value) : null), [value]);

  const submit = async () => {
    if (!parsed) return;
    // Just a length (「25分」): the preview says タイマー, so start one, like the palette does.
    if (!parsed.title && parsed.startMin == null) {
      if (!parsed.durationMin) return;
      setValue('');
      await startCountdown('', parsed.durationMin);
      return;
    }
    // Clear first so text typed during the async write is not merged into this entry.
    setValue('');
    const r = await createFromParsed(parsed, day);
    if (!r) return;
    if (r.kind === 'block') toast({ message: `${fmtDay(r.block.start)} ${fmtClock(r.block.start)} に「${r.block.title}」を追加しました`, tone: 'success' });
  };

  return (
    <form
      className="quickadd"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input
        id={id}
        className="input"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault();
        }}
        placeholder="タスクや予定を追加(N)"
        aria-label="タスクや予定を追加。例: 資料作成 45分 #仕事 !高 / 会議 15時 30分 !固定"
        aria-describedby={id ? `${id}-hint` : undefined}
      />
      {parsed ? <ParsedChips p={parsed} /> : <p id={id ? `${id}-hint` : undefined} className="hint">例: 資料作成 45分 #仕事 !高 ・ 会議 15時 30分 !固定</p>}
    </form>
  );
}

export function Inbox() {
  const [showDone, setShowDone] = useState(false);
  const tasks = useLiveQuery(() => db.tasks.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const open = tasks.filter((t) => t.status === 'inbox');
  const planned = tasks.filter((t) => t.status === 'planned');
  const done = tasks.filter((t) => t.status === 'done');
  const settings = useSettings();
  // Only task sessions matter for estimate correction, and only when it is on.
  const sessions = useLiveQuery(() => (settings.autoCorrect ? db.sessions.filter((x) => !!x.taskId).toArray() : []), [settings.autoCorrect]);
  const factors = useMemo(() => (sessions && settings.autoCorrect ? computeFactors(tasks, sessions) : null), [tasks, sessions, settings.autoCorrect]);
  const factorOf = (t: Task) => (factors ? factorFor(factors, t) : 1);
  const runningTaskIds = useLiveQuery(async () => new Set((await db.timers.where('state').equals('running').toArray()).filter((t) => t.taskId).map((t) => t.taskId!)), []) ?? new Set<string>();

  /** Delete, then keep keyboard users in place: the next task in the same list, else the input. */
  const removeTask = async (t: Task) => {
    const list = t.status === 'inbox' ? open : t.status === 'planned' ? planned : done.slice(0, 30);
    const i = list.findIndex((x) => x.id === t.id);
    const nb = list[i + 1] ?? list[i - 1];
    const entry = await deleteTask(t.id);
    undoToast(`「${t.title}」を削除しました`, entry);
    requestAnimationFrame(() =>
      ((nb && document.querySelector<HTMLElement>(`[data-task="${nb.id}"] .task__title--btn`)) || document.getElementById('quickadd'))?.focus(),
    );
  };
  const item = (t: Task) => <TaskItem key={t.id} task={t} factor={factorOf(t)} running={runningTaskIds.has(t.id)} onDelete={(x) => void removeTask(x)} />;

  return (
    <aside className="inbox card" aria-label="Inbox">
      <h2 className="card__title">
        <Icon name="inbox" size={16} /> Inbox <span className="count">{open.length}</span>
      </h2>
      <QuickAdd id="quickadd" />
      {open.length === 0 && planned.length === 0 ? (
        <p className="muted small empty-note">タスクはまだありません。上の欄に書いてEnterで追加し、タイムラインへドラッグして配置します。</p>
      ) : (
        <>
          <ul className="tasks">
            {open.map(item)}
          </ul>
          {planned.length > 0 && (
            <>
              <h3 className="subhead">配置済み</h3>
              <ul className="tasks">
                {planned.map(item)}
              </ul>
            </>
          )}
        </>
      )}
      {done.length > 0 && (
        <>
          <button className="subhead subhead--toggle" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
            完了 ({done.length}) {showDone ? '▾' : '▸'}
          </button>
          {showDone && (
            <ul className="tasks">
              {done.slice(0, 30).map(item)}
            </ul>
          )}
        </>
      )}
    </aside>
  );
}
