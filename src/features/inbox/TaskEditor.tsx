/**
 * Inline task editor: everything the planner uses (DESIGN.md 3.3) — estimate, minimum chunk,
 * deadline, importance, energy — plus title, tags and notes. One save = one undo step.
 */
import { useState } from 'react';
import type { Energy, Importance, Task } from '../../db/types';
import { updateTask } from '../../db/actions';
import { Seg } from '../../design/Seg';

const pad = (n: number) => String(n).padStart(2, '0');
/** epoch ms → value for <input type="datetime-local"> in local time. */
export function toLocalInput(t?: number): string {
  if (t == null) return '';
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fromLocalInput(v: string): number | undefined {
  if (!v) return undefined;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : undefined;
}
/** 「#仕事 資料, 急ぎ」 → ['仕事','資料','急ぎ'] (deduplicated). */
export function parseTags(v: string): string[] {
  return [...new Set(v.split(/[\s,、#]+/).map((s) => s.trim()).filter(Boolean))];
}
const clampInt = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);

export function TaskEditor({ task, onClose }: { task: Task; onClose: () => void }) {
  const [title, setTitle] = useState(task.title);
  // Strings so a field can be emptied while typing; parsed on save.
  const [estimate, setEstimate] = useState(String(task.estimateMin));
  const [chunk, setChunk] = useState(String(task.minChunkMin));
  const [deadline, setDeadline] = useState(toLocalInput(task.deadline));
  const [importance, setImportance] = useState<Importance>(task.importance);
  const [energy, setEnergy] = useState<Energy>(task.energy);
  const [tags, setTags] = useState(task.tags.map((t) => `#${t}`).join(' '));
  const [notes, setNotes] = useState(task.notes ?? '');
  const id = `te-${task.id}`;

  const save = async () => {
    const est = clampInt(Number(estimate), 1, 24 * 60, task.estimateMin);
    await updateTask(task.id, {
      title: title.trim() || task.title,
      estimateMin: est,
      minChunkMin: Math.min(est, clampInt(Number(chunk), 1, 24 * 60, task.minChunkMin)),
      deadline: fromLocalInput(deadline),
      importance,
      energy,
      tags: parseTags(tags),
      notes: notes.trim() || undefined,
    });
    onClose();
  };

  return (
    <form
      className="task-editor"
      aria-label={`「${task.title}」を編集`}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <label className="task-editor__wide">
        <span>タイトル</span>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus required />
      </label>
      <label>
        <span>見積もり(分)</span>
        <input className="input tnum" type="number" min={1} max={1440} step={1} value={estimate} onChange={(e) => setEstimate(e.target.value)} required />
      </label>
      <label title="おまかせ配置で分割するとき、これより短く刻まない">
        <span>最小の区切り(分)</span>
        <input className="input tnum" type="number" min={1} max={1440} step={1} value={chunk} onChange={(e) => setChunk(e.target.value)} required />
      </label>
      <div className="task-editor__wide task-editor__field">
        <label htmlFor={`${id}-due`}>締切</label>
        <span className="task-editor__row">
          <input id={`${id}-due`} className="input tnum" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          {deadline && (
            <button type="button" className="btn btn--ghost btn--small" onClick={() => setDeadline('')} aria-label="締切をなしにする">
              なし
            </button>
          )}
        </span>
      </div>
      <div className="task-editor__wide task-editor__field">
        <span>重要度</span>
        <Seg label="重要度" value={String(importance) as '1' | '2' | '3'} options={[['1', '低'], ['2', '中'], ['3', '高']]} onChange={(v) => setImportance(Number(v) as Importance)} />
      </div>
      <div className="task-editor__wide task-editor__field">
        <span>必要な集中力</span>
        <Seg label="必要な集中力(エネルギー)" value={energy} options={[['high', '高'], ['mid', '中'], ['low', '低']]} onChange={setEnergy} />
      </div>
      <label className="task-editor__wide">
        <span>タグ</span>
        <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="#仕事 #資料" />
      </label>
      <label className="task-editor__wide">
        <span>メモ</span>
        <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <div className="task-editor__actions task-editor__wide">
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          キャンセル
        </button>
        <button className="btn btn--primary">保存</button>
      </div>
    </form>
  );
}
