/** "おまかせ配置": build a proposal, preview it as ghosts, apply all or part. */
import { create } from 'zustand';
import { db } from '../../db/db';
import { applyPlan } from '../../db/actions';
import { ensureOccurrences } from '../../db/recurring';
import { getSettings } from '../../db/settings';
import { addDays } from '../../lib/time';
import { toast } from '../../store/toast';
import { undoToast } from '../../store/undoToast';
import { computeFactors, factorFor } from './estimate';
import { type PlanChange, type PlanResult, planSchedule } from './planner';

interface PlanState {
  result: PlanResult | null;
  from: number;
  to: number;
  /** Groups of changes the user keeps (all by default). */
  chosen: Set<string>;
  toggle: (group: string) => void;
  close: () => void;
}

export const usePlan = create<PlanState>((set) => ({
  result: null,
  from: 0,
  to: 0,
  chosen: new Set(),
  toggle: (key) =>
    set((s) => {
      const n = new Set(s.chosen);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return { chosen: n };
    }),
  close: () => set({ result: null, chosen: new Set() }),
}));

export async function proposePlan(from: number, to: number) {
  await ensureOccurrences(from, to);
  const now = Date.now();
  // From "now", not `from`: a task already scheduled between now and the planned range
  // (e.g. today, when planning tomorrow) must count as scheduled.
  const since = Math.min(from, now);
  const [blocks, tasks, sessions, s] = await Promise.all([
    db.blocks.where('start').aboveOrEqual(addDays(since, -1)).filter((b) => b.end > since).toArray(),
    db.tasks.toArray(),
    db.sessions.toArray(),
    getSettings(),
  ]);
  const f = computeFactors(tasks, sessions);
  const result = planSchedule({
    now,
    from,
    to,
    work: s.workHours,
    energy: s.energyProfile,
    blocks,
    tasks,
    factor: (t) => (s.autoCorrect ? factorFor(f, t) : 1),
  });
  // Nothing to show: say so instead of opening an empty panel.
  if (!result.changes.length && !result.overflow.length && !result.warnings.length) {
    usePlan.getState().close();
    toast({ message: '動かす予定も、配置するタスクもありません' });
    return;
  }
  usePlan.setState({ result, from, to, chosen: new Set(result.changes.map((c) => c.group)) });
}

export async function applyChosen() {
  const { result, chosen, close } = usePlan.getState();
  if (!result) return;
  const picked = result.changes.filter((c) => chosen.has(c.group));
  close();
  if (!picked.length) return;
  const moves = picked.filter((c): c is Extract<PlanChange, { kind: 'move' }> => c.kind === 'move');
  const creates = picked.filter((c): c is Extract<PlanChange, { kind: 'create' }> => c.kind === 'create');
  const r = await applyPlan({
    moves: moves.map((m) => ({ blockId: m.blockId, prev: m.prev, start: m.start, end: m.end })),
    creates: creates.map((c) => ({ taskId: c.taskId, title: c.title, start: c.start, end: c.end })),
  });
  const msg = `${r.applied}件を配置しました` + (r.skipped ? `(${r.skipped}件は提案後に変更されたためスキップ)` : '');
  undoToast(msg, r.entry, 'success');
}
