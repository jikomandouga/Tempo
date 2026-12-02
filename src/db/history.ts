/**
 * Global Undo/Redo (DESIGN.md 3.2 / 5.4). Every schedule-changing write runs through
 * `undoable(label, fn)`: Dexie hooks record the before-image of each tasks / blocks /
 * recurrences row the transaction touches, and the after-image is read when it ends.
 * Undo puts the before-images back, redo the after-images. Timers and sessions are not
 * tracked (time already spent can't be undone).
 */
import Dexie, { type Transaction } from 'dexie';
import { create } from 'zustand';
import { db } from './db';

type TableName = 'tasks' | 'blocks' | 'recurrences';
const TRACKED: TableName[] = ['tasks', 'blocks', 'recurrences'];

interface Change {
  table: TableName;
  id: string;
  before?: unknown;
  after?: unknown;
}
export interface Entry {
  label: string;
  changes: Change[];
  at: number;
  coalesce?: string;
}

const LIMIT = 200;
const COALESCE_MS = 1500;
const COLLECT = Symbol('tempo.undo');
type Collecting = Transaction & { [COLLECT]?: Map<string, Change> };

function collector(): Map<string, Change> | undefined {
  for (let tx = Dexie.currentTransaction as Collecting | null | undefined; tx; tx = tx.parent as Collecting | undefined) {
    if (tx[COLLECT]) return tx[COLLECT];
  }
  return undefined;
}

function note(table: TableName, id: string, before: unknown) {
  const c = collector();
  const key = `${table}:${id}`;
  // Keep the first before-image: later writes in the same transaction don't replace it.
  if (c && !c.has(key)) c.set(key, { table, id, before: before === undefined ? undefined : Dexie.deepClone(before) });
}

let hooked = false;
function hook() {
  if (hooked) return;
  hooked = true;
  for (const name of TRACKED) {
    const t = db.table(name);
    t.hook('creating', (pk, obj) => note(name, (obj as { id: string }).id ?? pk, undefined));
    t.hook('updating', (_mods, pk, obj) => note(name, pk as string, obj));
    t.hook('deleting', (pk, obj) => note(name, pk as string, obj));
  }
}
hook();

// ---------- stacks (zustand so the UI can show availability) ----------

interface HistoryState {
  undo: Entry[];
  redo: Entry[];
  /** Bumped whenever undo/redo/revert rewrites rows (views re-sync derived data, e.g. occurrences). */
  rev: number;
}
export const useHistory = create<HistoryState>(() => ({ undo: [], redo: [], rev: 0 }));
const bump = () => useHistory.setState((s) => ({ rev: s.rev + 1 }));

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Only the entry recorded last may absorb a repeat (an undo/redo in between resets this). */
let lastRecorded: Entry | null = null;

function record(e: Entry) {
  useHistory.setState((s) => {
    const top = s.undo[s.undo.length - 1];
    if (top && top === lastRecorded && e.coalesce && top.coalesce === e.coalesce && e.at - top.at < COALESCE_MS) {
      // Merge rapid repeats (e.g. holding Shift+↓) into one step: keep the oldest before-image.
      const merged = new Map(top.changes.map((c) => [`${c.table}:${c.id}`, { ...c }]));
      for (const c of e.changes) {
        const k = `${c.table}:${c.id}`;
        const m = merged.get(k);
        if (m) m.after = c.after;
        else merged.set(k, c);
      }
      const changes = [...merged.values()].filter((c) => !same(c.before, c.after));
      const rest = s.undo.slice(0, -1);
      const next = { ...top, changes, at: e.at };
      lastRecorded = changes.length ? next : null;
      return { undo: changes.length ? [...rest, next] : rest, redo: [] };
    }
    lastRecorded = e;
    return { undo: [...s.undo, e].slice(-LIMIT), redo: [] };
  });
}

/** Serialize undo/redo/revert so key repeats can't interleave. */
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

/**
 * Run `fn` in one rw transaction over the tracked tables and record it as one undo step.
 * Returns fn's result and the recorded entry (null when nothing changed).
 */
export async function undoableEntry<T>(label: string, fn: () => Promise<T>, opts: { coalesce?: string } = {}): Promise<[T, Entry | null]> {
  // Nested call (already inside an undoable transaction): just run, the outer one records.
  if (collector()) return [await fn(), null];
  let entry: Entry | null = null;
  const result = await db.transaction('rw', db.tasks, db.blocks, db.recurrences, async (tx) => {
    const c = new Map<string, Change>();
    (tx as Collecting)[COLLECT] = c;
    const r = await fn();
    (tx as Collecting)[COLLECT] = undefined;
    const changes: Change[] = [];
    for (const ch of c.values()) {
      ch.after = await db.table(ch.table).get(ch.id);
      if (!same(ch.before, ch.after)) changes.push(ch);
    }
    if (changes.length) entry = { label, changes, at: Date.now(), coalesce: opts.coalesce };
    return r;
  });
  if (entry) record(entry);
  return [result, entry];
}

export async function undoable<T>(label: string, fn: () => Promise<T>, opts: { coalesce?: string } = {}): Promise<T> {
  return (await undoableEntry(label, fn, opts))[0];
}

/** Apply one side of an entry, but only if every row still matches the other side. */
async function apply(e: Entry, dir: 'undo' | 'redo'): Promise<boolean> {
  return db.transaction('rw', db.tasks, db.blocks, db.recurrences, async () => {
    for (const c of e.changes) {
      const cur = await db.table(c.table).get(c.id);
      if (!same(cur, dir === 'undo' ? c.after : c.before)) return false;
    }
    const list = dir === 'undo' ? [...e.changes].reverse() : e.changes;
    for (const c of list) {
      const v = dir === 'undo' ? c.before : c.after;
      if (v === undefined) await db.table(c.table).delete(c.id);
      else await db.table(c.table).put(v);
    }
    return true;
  });
}

export type UndoResult = { ok: true; label: string } | { ok: false; reason: 'empty' | 'conflict'; label?: string };

const bumped = async <T>(p: Promise<T>) => {
  const r = await p;
  bump();
  return r;
};
export const undo = () => serial(() => bumped(undoNow()));
export const redo = () => serial(() => bumped(redoNow()));
export const revert = (e: Entry) => serial(() => bumped(revertNow(e)));

async function undoNow(): Promise<UndoResult> {
  lastRecorded = null;
  const e = useHistory.getState().undo.at(-1);
  if (!e) return { ok: false, reason: 'empty' };
  if (!(await apply(e, 'undo'))) {
    // The rows changed outside history (e.g. another tab): drop the stale entry.
    useHistory.setState((s) => ({ undo: s.undo.filter((x) => x !== e) }));
    return { ok: false, reason: 'conflict', label: e.label };
  }
  useHistory.setState((s) => ({ undo: s.undo.filter((x) => x !== e), redo: [...s.redo, e] }));
  return { ok: true, label: e.label };
}

async function redoNow(): Promise<UndoResult> {
  lastRecorded = null;
  const e = useHistory.getState().redo.at(-1);
  if (!e) return { ok: false, reason: 'empty' };
  if (!(await apply(e, 'redo'))) {
    useHistory.setState((s) => ({ redo: s.redo.filter((x) => x !== e) }));
    return { ok: false, reason: 'conflict', label: e.label };
  }
  useHistory.setState((s) => ({ redo: s.redo.filter((x) => x !== e), undo: [...s.undo, e] }));
  return { ok: true, label: e.label };
}

/**
 * Undo one specific entry (a toast's "元に戻す"), even if it is not the latest —
 * allowed only while none of its rows changed since.
 */
async function revertNow(e: Entry): Promise<boolean> {
  lastRecorded = null;
  if (!useHistory.getState().undo.includes(e)) return false;
  if (!(await apply(e, 'undo'))) return false;
  useHistory.setState((s) => ({ undo: s.undo.filter((x) => x !== e), redo: [...s.redo, e] }));
  return true;
}

/** Test helper. */
export function clearHistory() {
  lastRecorded = null;
  useHistory.setState({ undo: [], redo: [] });
  // Data was replaced wholesale (restore): views re-sync their recurring occurrences.
  bump();
}
