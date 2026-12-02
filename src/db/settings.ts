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
};

export function useSettings(): Settings {
  const row = useLiveQuery(() => db.settings.get('app'), []);
  return row ? { ...DEFAULT_SETTINGS, ...row, pomodoro: { ...DEFAULT_SETTINGS.pomodoro, ...row.pomodoro } } : DEFAULT_SETTINGS;
}

export async function getSettings(): Promise<Settings> {
  const row = await db.settings.get('app');
  return row ? { ...DEFAULT_SETTINGS, ...row, pomodoro: { ...DEFAULT_SETTINGS.pomodoro, ...row.pomodoro } } : DEFAULT_SETTINGS;
}

export async function updateSettings(patch: Partial<Omit<Settings, 'id'>>): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const cur = await getSettings();
    await db.settings.put({ ...cur, ...patch, id: 'app' });
  });
}
