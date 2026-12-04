/** Reading the records the pet is computed from (DESIGN.md 3.6). */
import { db } from '../../db/db';
import type { PetSettings, PlaySession, Timer, TimerSession } from '../../db/types';
import { keyToDay } from '../../lib/recurrence';
import { bornKey } from './pet';

export interface PetRecords {
  sessions: TimerSession[];
  plays: PlaySession[];
  timers: Timer[];
}

/**
 * Sessions and game records since `fromMs`, plus the timers, as one consistent snapshot:
 * a step that has just been logged is never counted both as a session and as live time.
 */
export function readPetRecords(fromMs: number): Promise<PetRecords> {
  return db.transaction('r', [db.sessions, db.plays, db.timers], async () => {
    const [sessions, plays, timers] = await Promise.all([
      db.sessions.where('start').aboveOrEqual(fromMs).toArray(),
      db.plays.where('start').aboveOrEqual(fromMs).toArray(),
      db.timers.toArray(),
    ]);
    return { sessions, plays, timers };
  });
}

/** Start of the pet's first day (today when it has no birthday yet). */
export const bornMs = (pet: Pick<PetSettings, 'born'>, now: number) => keyToDay(bornKey(pet, now));
