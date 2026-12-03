import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import type { Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  id: 'app',
  theme: 'system',
  density: 'normal',
  reducedMotion: 'system',
  pomodoro: { workMin: 25, shortMin: 5, longMin: 15, setsBeforeLong: 4, autoAdvance: true },
  volume: 0.5,
  dayStartHour: 7,
  workHours: { fromMin: 9 * 60, toMin: 18 * 60, days: [1, 2, 3, 4, 5] },
  energyProfile: [
    { fromMin: 0, toMin: 12 * 60, level: 'high' },
    { fromMin: 12 * 60, toMin: 15 * 60, level: 'low' },
    { fromMin: 15 * 60, toMin: 24 * 60, level: 'mid' },
  ],
  autoCorrect: true,
  reminders: { timer5: true, blockSoon: true, hardStart: true },
  idleMin: 15,
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Fill defaults and drop malformed nested values (a restored backup or an older version
 * may lack fields, and the planner/Insights render from these directly).
 */
export function normalizeSettings(row: Partial<Settings> | undefined): Settings {
  if (!row) return DEFAULT_SETTINGS;
  const wh = row.workHours;
  const okWork = !!wh && isNum(wh.fromMin) && isNum(wh.toMin) && wh.fromMin < wh.toMin && Array.isArray(wh.days);
  const ep = row.energyProfile;
  const okEnergy =
    Array.isArray(ep) && ep.length > 0 && ep.every((p) => p && isNum(p.fromMin) && isNum(p.toMin) && (p.level === 'high' || p.level === 'mid' || p.level === 'low'));
  return {
    ...DEFAULT_SETTINGS,
    ...row,
    id: 'app',
    pomodoro: { ...DEFAULT_SETTINGS.pomodoro, ...row.pomodoro },
    reminders: { ...DEFAULT_SETTINGS.reminders, ...row.reminders },
    idleMin: isNum(row.idleMin) && row.idleMin >= 0 ? row.idleMin : DEFAULT_SETTINGS.idleMin,
    quietHours: row.quietHours && isNum(row.quietHours.fromMin) && isNum(row.quietHours.toMin) ? row.quietHours : undefined,
    workHours: okWork ? wh! : DEFAULT_SETTINGS.workHours,
    energyProfile: okEnergy ? ep! : DEFAULT_SETTINGS.energyProfile,
  };
}

export function useSettings(): Settings {
  const row = useLiveQuery(() => db.settings.get('app'), []);
  return normalizeSettings(row);
}

export async function getSettings(): Promise<Settings> {
  return normalizeSettings(await db.settings.get('app'));
}

export async function updateSettings(patch: Partial<Omit<Settings, 'id'>>): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const cur = await getSettings();
    await db.settings.put({ ...cur, ...patch, id: 'app' });
  });
}
