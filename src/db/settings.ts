import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import type { PetSettings, PetSkin, Settings } from './types';
import { dateKey, keyToDay } from '../lib/recurrence';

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
  pet: { enabled: true, kind: 'tama', name: '', goalMin: 120, budgetMin: 60, earn: true, penalty: 'normal', seenStage: 0, detect: false, skin: 'default', seenBadges: [] },
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const intIn = (v: unknown, lo: number, hi: number, fallback: number) => (isNum(v) ? Math.round(Math.min(hi, Math.max(lo, v))) : fallback);

/** A real calendar date, not before the app existed (XP replays every day since: no endless loops). */
const isBirthday = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= '2020-01-01' && dateKey(keyToDay(v)) === v;

const SKIN_IDS: PetSkin[] = ['default', 'sakura', 'mint', 'yozora', 'kin'];

/** Pet settings from storage or a backup: every field checked (it drives XP for months). */
function normalizePet(raw: Partial<PetSettings> | undefined): PetSettings {
  const d = DEFAULT_SETTINGS.pet;
  const p = raw ?? {};
  return {
    enabled: typeof p.enabled === 'boolean' ? p.enabled : d.enabled,
    kind: p.kind === 'tama' || p.kind === 'girl' ? p.kind : d.kind,
    name: typeof p.name === 'string' ? p.name.trim().slice(0, 20) : d.name,
    born: isBirthday(p.born) ? p.born : undefined,
    goalMin: intIn(p.goalMin, 10, 720, d.goalMin),
    budgetMin: intIn(p.budgetMin, 0, 720, d.budgetMin),
    earn: typeof p.earn === 'boolean' ? p.earn : d.earn,
    penalty: p.penalty === 'gentle' || p.penalty === 'normal' || p.penalty === 'strict' ? p.penalty : d.penalty,
    seenStage: intIn(p.seenStage, 0, 5, d.seenStage),
    detect: typeof p.detect === 'boolean' ? p.detect : d.detect,
    skin: SKIN_IDS.includes(p.skin as PetSkin) ? (p.skin as PetSkin) : d.skin,
    seenBadges: Array.isArray(p.seenBadges) ? [...new Set(p.seenBadges.filter((b): b is string => typeof b === 'string' && b.length <= 40))].slice(0, 100) : [],
  };
}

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
    pet: normalizePet(row.pet),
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

/** Change some pet settings (read inside the transaction so concurrent edits are not lost). */
export async function updatePet(patch: Partial<PetSettings>): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const cur = await getSettings();
    await db.settings.put({ ...cur, pet: normalizePet({ ...cur.pet, ...patch }), id: 'app' });
  });
}

/** Record that a stage was announced. True only for the first caller (other tabs stay quiet). */
export async function markStageSeen(stage: number): Promise<boolean> {
  return db.transaction('rw', db.settings, async () => {
    const cur = await getSettings();
    if (stage <= cur.pet.seenStage) return false;
    await db.settings.put({ ...cur, pet: normalizePet({ ...cur.pet, seenStage: stage }), id: 'app' });
    return true;
  });
}

/** Record badges as announced. Returns only the ones this call claimed (other tabs stay quiet). */
export async function claimBadges(ids: string[]): Promise<string[]> {
  return db.transaction('rw', db.settings, async () => {
    const cur = await getSettings();
    const fresh = ids.filter((id) => !cur.pet.seenBadges.includes(id));
    if (fresh.length) await db.settings.put({ ...cur, pet: normalizePet({ ...cur.pet, seenBadges: [...cur.pet.seenBadges, ...fresh] }), id: 'app' });
    return fresh;
  });
}

/** The pet is born the first day the app runs with this feature; stored once, never moved. */
export async function ensurePetBorn(now = Date.now()): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const cur = await getSettings();
    if (!cur.pet.born) await db.settings.put({ ...cur, pet: { ...cur.pet, born: dateKey(now) }, id: 'app' });
  });
}
