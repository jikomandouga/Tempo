/** Full JSON backup / restore (DESIGN.md 3.2, 5.3: browser storage can be evicted). */
import { db } from './db';
import { clearHistory } from './history';
import { updateSettings } from './settings';
import type { Block, PlaySession, Recurrence, Redemption, Reward, Settings, Task, TimerPreset, TimerSession } from './types';

export const BACKUP_VERSION = 1;

export interface Backup {
  app: 'tempo';
  version: number;
  exportedAt: number;
  tables: {
    tasks: Task[];
    blocks: Block[];
    recurrences: Recurrence[];
    sessions: TimerSession[];
    presets: TimerPreset[];
    settings: Settings[];
    /** Game time (added later: older backups have none). */
    plays: PlaySession[];
    /** Real rewards and what was taken (added later: older backups have none). */
    rewards: Reward[];
    redemptions: Redemption[];
  };
}

export async function buildBackup(now = Date.now()): Promise<Backup> {
  const [tasks, blocks, recurrences, sessions, presets, settings, plays, rewards, redemptions] = await Promise.all([
    db.tasks.toArray(),
    db.blocks.toArray(),
    db.recurrences.toArray(),
    db.sessions.toArray(),
    db.presets.toArray(),
    db.settings.toArray(),
    db.plays.toArray(),
    db.rewards.toArray(),
    db.redemptions.toArray(),
  ]);
  return { app: 'tempo', version: BACKUP_VERSION, exportedAt: now, tables: { tasks, blocks, recurrences, sessions, presets, settings, plays, rewards, redemptions } };
}

export async function markBackedUp(at = Date.now()) {
  await updateSettings({ lastBackupAt: at });
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown) => typeof x === 'string' && x.length > 0;
const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
const cost = (x: unknown) => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= 9999;

/** Required fields per table — enough to keep the app from crashing on bad input. */
const CHECKS: Record<keyof Backup['tables'], (r: Record<string, unknown>) => boolean> = {
  tasks: (r) => str(r.id) && typeof r.title === 'string' && str(r.status) && Array.isArray(r.tags) && num(r.estimateMin),
  blocks: (r) => str(r.id) && num(r.start) && num(r.end) && (r.end as number) > (r.start as number) && (r.kind === 'hard' || r.kind === 'flex'),
  recurrences: (r) => str(r.id) && isObj(r.rule) && str(r.dtstart) && str(r.startLocal) && num(r.durationMin) && Array.isArray(r.exdates) && isObj(r.template),
  sessions: (r) => str(r.id) && num(r.start) && num(r.end) && num(r.activeMs),
  presets: (r) => str(r.id) && typeof r.name === 'string' && Array.isArray(r.items),
  settings: (r) => r.id === 'app',
  plays: (r) =>
    str(r.id) && num(r.start) && num(r.end) && num(r.activeMs) && (r.activeMs as number) >= 0 && (r.label === undefined || typeof r.label === 'string'),
  rewards: (r) => str(r.id) && str(r.name) && cost(r.cost) && num(r.order),
  redemptions: (r) => str(r.id) && typeof r.rewardId === 'string' && typeof r.name === 'string' && cost(r.cost) && num(r.at),
};

/** Returns the backup, or a message explaining why the file can't be used. */
export function validateBackup(x: unknown): Backup | string {
  if (!isObj(x) || x.app !== 'tempo') return 'Tempo のバックアップファイルではありません';
  if (!num(x.version) || (x.version as number) > BACKUP_VERSION) return 'このバージョンのアプリでは読み込めないバックアップです';
  if (!isObj(x.tables)) return 'バックアップの中身が壊れています';
  const t = x.tables as Record<string, unknown>;
  for (const [name, ok] of Object.entries(CHECKS)) {
    const rows = t[name] ?? [];
    if (!Array.isArray(rows)) return `「${name}」の形式が正しくありません`;
    const bad = rows.findIndex((r) => !isObj(r) || !ok(r));
    if (bad !== -1) return `「${name}」の${bad + 1}件目が正しくありません`;
  }
  return {
    app: 'tempo',
    version: x.version as number,
    exportedAt: num(x.exportedAt) ? (x.exportedAt as number) : 0,
    tables: Object.fromEntries(Object.keys(CHECKS).map((k) => [k, (t[k] ?? []) as unknown[]])) as Backup['tables'],
  };
}

export function summarize(b: Backup) {
  return { tasks: b.tables.tasks.length, blocks: b.tables.blocks.length, recurrences: b.tables.recurrences.length, sessions: b.tables.sessions.length, presets: b.tables.presets.length, plays: b.tables.plays.length, rewards: b.tables.rewards.length, redemptions: b.tables.redemptions.length };
}

/**
 * Replace all schedule data with the backup in one transaction (all or nothing).
 * Running timers are left alone. Undo history is cleared: it refers to rows that are gone.
 */
export async function restoreBackup(b: Backup) {
  await db.transaction('rw', [db.tasks, db.blocks, db.recurrences, db.sessions, db.presets, db.settings, db.plays, db.rewards, db.redemptions], async () => {
    await Promise.all([db.tasks.clear(), db.blocks.clear(), db.recurrences.clear(), db.sessions.clear(), db.presets.clear(), db.settings.clear(), db.plays.clear(), db.rewards.clear(), db.redemptions.clear()]);
    await db.tasks.bulkPut(b.tables.tasks);
    await db.blocks.bulkPut(b.tables.blocks);
    await db.recurrences.bulkPut(b.tables.recurrences);
    await db.sessions.bulkPut(b.tables.sessions);
    await db.presets.bulkPut(b.tables.presets);
    await db.settings.bulkPut(b.tables.settings);
    await db.plays.bulkPut(b.tables.plays);
    await db.rewards.bulkPut(b.tables.rewards);
    await db.redemptions.bulkPut(b.tables.redemptions);
  });
  clearHistory();
}
