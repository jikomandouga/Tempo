/**
 * The pet that grows with focus (DESIGN.md 3.6) — the pure part.
 * XP is never stored: it is recomputed from the records since the pet was born, so editing or
 * deleting records, or changing the settings, always gives a consistent answer. Only the highest
 * stage already announced is stored (settings.pet.seenStage), so the pet never shrinks.
 */
import type { PenaltyLevel, PetKind, PetSettings, PetSkin, PlaySession, Timer, TimerSession } from '../../db/types';
import { idleWithin } from '../../db/idle';
import { elapsedMs } from '../timer/engine';
import { dateKey, keyToDay, shiftKey } from '../../lib/recurrence';
import { MIN } from '../../lib/time';

export const STAGES = [
  { name: 'たまご', xp: 0 },
  { name: 'ちびっこ', xp: 30 },
  { name: 'こども', xp: 300 },
  { name: 'わかもの', xp: 1200 },
  { name: 'おとな', xp: 3000 },
  { name: 'でんせつ', xp: 6000 },
] as const;
export const MAX_STAGE = STAGES.length - 1;

/** The looks (same rules), each with its own default name. */
export const PET_KINDS: readonly PetKind[] = ['tama', 'girl'];
export const KIND_LABEL: Record<PetKind, string> = { tama: 'いきもの', girl: '女の子' };
export const DEFAULT_PET_NAMES: Record<PetKind, string> = { tama: 'ちくたま', girl: 'こよみ' };
/** Reaching the daily focus goal. */
export const GOAL_BONUS = 30;
/** Per day of the current goal streak, up to STREAK_CAP days. */
export const STREAK_BONUS = 10;
export const STREAK_CAP = 5;
/** Focus earns game time: +10 min per full hour of focus, up to +60. */
export const EARN_PER_HOUR = 10;
export const EARN_CAP = 60;
/** XP lost per minute of game time over the allowance. */
export const PENALTY_RATE: Record<PenaltyLevel, number> = { gentle: 1, normal: 2, strict: 4 };
/** With no allowance at all, this much overtime makes the pet sick. */
export const SICK_OVER_NO_BUDGET = 15;
/** Coins (real rewards, P5): 1 per COIN_FOCUS_MIN of focus, +COIN_GOAL for the goal; none on a day with overtime. */
export const COIN_FOCUS_MIN = 10;
export const COIN_GOAL = 5;
export const coinsFor = (focusMin: number, goalMet: boolean, overMin: number) => (overMin > 0 ? 0 : Math.floor(focusMin / COIN_FOCUS_MIN) + (goalMet ? COIN_GOAL : 0));

/** Looks unlocked by growing (the shown stage, which never drops, so a skin never locks again). */
export const SKINS: readonly { id: PetSkin; name: string; stage: number }[] = [
  { id: 'default', name: 'いつもの', stage: 0 },
  { id: 'sakura', name: 'さくら', stage: 2 },
  { id: 'mint', name: 'ミント', stage: 3 },
  { id: 'yozora', name: 'よぞら', stage: 4 },
  { id: 'kin', name: 'きんいろ', stage: 5 },
];
export const skinUnlocked = (skin: PetSkin, stage: number) => stage >= (SKINS.find((s) => s.id === skin)?.stage ?? Infinity);
/** The look to draw: the chosen one, or the default while it is locked. */
export const shownSkin = (skin: PetSkin, stage: number): PetSkin => (skinUnlocked(skin, stage) ? skin : 'default');

/** Focus that makes a day count as a good one (げんき). */
export const GOOD_FOCUS_MIN = 25;

export type Mood = 'sick' | 'sad' | 'happy' | 'good' | 'normal';

export const MOOD_LABEL: Record<Mood, string> = { sick: 'ぐったり', sad: 'しょんぼり', happy: 'ごきげん', good: 'げんき', normal: 'ふつう' };

export const petName = (pet: Pick<PetSettings, 'name' | 'kind'>) => pet.name || DEFAULT_PET_NAMES[pet.kind] || DEFAULT_PET_NAMES.tama;

export function stageFor(xp: number): number {
  let s = 0;
  STAGES.forEach((st, i) => {
    if (xp >= st.xp) s = i;
  });
  return s;
}

/** Game time allowed today (minutes): the budget, plus what focus earned. */
export function allowanceMin(pet: Pick<PetSettings, 'budgetMin' | 'earn'>, focusMin: number): number {
  return pet.budgetMin + (pet.earn ? Math.min(EARN_CAP, Math.floor(focusMin / 60) * EARN_PER_HOUR) : 0);
}

export interface Usage {
  /** Net focus (work sessions minus excluded idle time). */
  focusMs: number;
  playMs: number;
}

/** Active time of the current step so far; a step past its end (not processed yet) stops at the end. */
const activeSoFar = (t: Timer, now: number) => elapsedMs(t, t.endAt != null ? Math.min(now, t.endAt) : now);

/** Net focus of a work step still being timed (it becomes a session when it ends). */
export function liveFocusMs(t: Timer, now: number): number {
  if (t.purpose === 'play' || t.state === 'done') return 0;
  if (t.steps[t.stepIndex]?.kind === 'break') return 0;
  const active = activeSoFar(t, now);
  if (active <= 0) return 0;
  return Math.max(0, active - idleWithin(t, t.stepStartedAt ?? now - active, now));
}

/** Game time of a game timer that has not been logged yet. */
export function livePlayMs(t: Timer, now: number): number {
  return t.purpose === 'play' && t.state !== 'done' ? activeSoFar(t, now) : 0;
}

/**
 * Focus of the work steps being timed now that started in [from, to), on the clock's minute as the
 * pet counts it, so other totals of today's focus (today's progress, the evening look-back) agree with it.
 */
export function liveFocusIn(timers: Timer[], now: number, from: number, to: number): number {
  const minute = Math.floor(now / MIN) * MIN;
  let ms = 0;
  for (const t of timers) {
    const f = liveFocusMs(t, minute);
    const start = t.stepStartedAt ?? minute - f;
    if (f > 0 && start >= from && start < to) ms += f;
  }
  return ms;
}

/** A game being played now that is not recorded yet (Tempo Watch). */
export interface LivePlay {
  start: number;
}

/**
 * Focus and game time per local day (by start), including what is being timed right now:
 * running timers, and a detected game (until its record arrives).
 */
export function tally(
  sessions: (Pick<TimerSession, 'start' | 'activeMs'> & { idleMs?: number })[],
  plays: Pick<PlaySession, 'start' | 'activeMs'>[],
  timers: Timer[],
  now: number,
  live: LivePlay[] = [],
): Map<string, Usage> {
  const m = new Map<string, Usage>();
  const add = (start: number, focusMs: number, playMs: number) => {
    const k = dateKey(start);
    const u = m.get(k) ?? { focusMs: 0, playMs: 0 };
    u.focusMs += focusMs;
    u.playMs += playMs;
    m.set(k, u);
  };
  for (const s of sessions) add(s.start, Math.max(0, s.activeMs - (s.idleMs ?? 0)), 0);
  for (const p of plays) add(p.start, 0, Math.max(0, p.activeMs));
  for (const t of timers) {
    const f = liveFocusMs(t, now);
    const p = livePlayMs(t, now);
    if (f > 0 || p > 0) add(t.stepStartedAt ?? now - f - p, f, p);
  }
  for (const l of live) if (now > l.start) add(l.start, 0, now - l.start);
  return m;
}

export interface DayLedger {
  key: string;
  workday: boolean;
  focusMin: number;
  playMin: number;
  allowanceMin: number;
  overMin: number;
  goalMet: boolean;
  /** 1 XP per minute of focus. */
  focusXp: number;
  goalXp: number;
  streakXp: number;
  /** XP taken for overtime. */
  penaltyXp: number;
  /** Net change over the day (XP never goes below 0). */
  delta: number;
  /** XP at the end of the day (now, for today). */
  xp: number;
  /** Goal streak after this day. */
  streak: number;
  /** Coins earned this day. */
  coins: number;
}

export interface PetState {
  stage: number;
  xp: number;
  /** Highest end-of-day XP so far. */
  peak: number;
  /** Stage reached by XP alone (may be above the announced one: time to celebrate). */
  reached: number;
  /** XP of the next stage (null at the last one). */
  next: number | null;
  /** XP still missing to get back to the current stage after a penalty (0 = growing). */
  stalled: number;
  /** 0..1 towards the next stage. */
  progress: number;
  mood: Mood;
  streak: number;
  today: DayLedger;
  /** Up to the last 7 days since birth, oldest first (today last). */
  week: DayLedger[];
  /** Every day since birth, oldest first (today last). */
  ledger: DayLedger[];
  /** Coins earned since birth (spending is subtracted by the caller). */
  coins: number;
}

/** At most this many days are replayed (a damaged birthday can never stall the page). */
export const MAX_DAYS = 3650;

/** The local date the pet counts from: its birthday, or today when not born yet. */
export function bornKey(pet: Pick<PetSettings, 'born'>, now: number): string {
  const today = dateKey(now);
  const born = pet.born && pet.born <= today ? pet.born : today;
  const oldest = shiftKey(today, -MAX_DAYS);
  return born < oldest ? oldest : born;
}

/**
 * Replay every day since birth.
 *  - XP: focus minutes, +GOAL_BONUS for the goal, +STREAK_BONUS × streak (capped), minus overtime × rate.
 *  - Streak: a goal day extends it, overtime resets it, a missed goal resets it on a working day
 *    (other days only count when something happened). Today cannot break it before it is over.
 */
export function computePet(pet: PetSettings, workDays: number[], usage: Map<string, Usage>, now: number): PetState {
  const todayKey = dateKey(now);
  const rate = PENALTY_RATE[pet.penalty];
  const days: DayLedger[] = [];
  let xp = 0;
  let peak = 0;
  let streak = 0;
  for (let key = bornKey(pet, now); key <= todayKey; key = shiftKey(key, 1)) {
    const u = usage.get(key);
    const focusMin = Math.floor((u?.focusMs ?? 0) / MIN);
    const playMin = Math.floor((u?.playMs ?? 0) / MIN);
    const workday = workDays.includes(new Date(keyToDay(key)).getDay());
    const allowance = allowanceMin(pet, focusMin);
    const overMin = Math.max(0, playMin - allowance);
    const goalMet = focusMin >= pet.goalMin;
    if (overMin > 0) streak = 0;
    else if (goalMet) streak += 1;
    else if (workday && key !== todayKey) streak = 0;
    const goalXp = goalMet ? GOAL_BONUS : 0;
    const streakXp = goalMet && overMin === 0 ? STREAK_BONUS * Math.min(streak, STREAK_CAP) : 0;
    const penaltyXp = overMin * rate;
    const before = xp;
    xp = Math.max(0, xp + focusMin + goalXp + streakXp - penaltyXp);
    peak = Math.max(peak, xp);
    days.push({ key, workday, focusMin, playMin, allowanceMin: allowance, overMin, goalMet, focusXp: focusMin, goalXp, streakXp, penaltyXp, delta: xp - before, xp, streak, coins: coinsFor(focusMin, goalMet, overMin) });
  }

  const today = days[days.length - 1];
  const reached = stageFor(peak);
  const stage = Math.max(reached, Math.min(MAX_STAGE, pet.seenStage));
  const floor = STAGES[stage].xp;
  const next = stage < MAX_STAGE ? STAGES[stage + 1].xp : null;
  const progress = next == null ? 1 : Math.min(1, Math.max(0, (xp - floor) / (next - floor)));

  // Mood, first match wins.
  const overDays = days.slice(-3).filter((d) => d.overMin > 0).length;
  const sickAt = today.allowanceMin > 0 ? today.allowanceMin : SICK_OVER_NO_BUDGET;
  const prevWork = days.slice(0, -1).filter((d) => d.workday).slice(-2);
  const neglected = today.focusMin === 0 && prevWork.length === 2 && prevWork.every((d) => d.focusMin === 0);
  let mood: Mood = 'normal';
  if ((today.overMin > 0 && today.overMin >= sickAt) || overDays >= 2) mood = 'sick';
  else if (today.overMin > 0 || neglected) mood = 'sad';
  else if (today.goalMet) mood = 'happy';
  else if (today.focusMin >= GOOD_FOCUS_MIN) mood = 'good';

  return { stage, xp, peak, reached, next, stalled: Math.max(0, floor - xp), progress, mood, streak: today.streak, today, week: days.slice(-7), ledger: days, coins: days.reduce((n, d) => n + d.coins, 0) };
}
