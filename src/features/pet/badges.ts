/**
 * Badges (P5): small milestones, computed from the pet's ledger like XP (never stored, except
 * which ones were already celebrated: settings.pet.seenBadges).
 */
import type { DayLedger, PetState } from './pet';
import { GOOD_FOCUS_MIN, MAX_STAGE } from './pet';

export interface Badge {
  id: string;
  icon: string;
  name: string;
  /** How to earn it (shown while locked too). */
  hint: string;
  /** The day it was earned ('YYYY-MM-DD'), or undefined while locked. */
  on?: string;
  /** Earned (a stage badge can be earned without a day: the stage never drops). */
  earned: boolean;
}

interface Def {
  id: string;
  icon: string;
  name: string;
  hint: string;
  /** The first day it was met, or true when met without a day. */
  test: (days: DayLedger[], state: PetState, todayKey: string) => string | boolean;
}

/** The first day where the running total of `f` reaches `n`. */
const firstTotal = (days: DayLedger[], f: (d: DayLedger) => number, n: number) => {
  let sum = 0;
  for (const d of days) {
    sum += f(d);
    if (sum >= n) return d.key;
  }
  return false;
};
const firstStreak = (days: DayLedger[], n: number) => days.find((d) => d.streak >= n)?.key ?? false;
/** A stage reached by XP on some day, or held from before (the stage never drops). */
const stageDay = (days: DayLedger[], state: PetState, stage: number, xp: number) => days.find((d) => d.xp >= xp)?.key ?? state.stage >= stage;

/** Days in a row, all finished (not today), with no overtime, and some game time in them. */
export const GUARD_DAYS = 7;
function guardedWeek(days: DayLedger[], todayKey: string): string | false {
  const done = days.filter((d) => d.key < todayKey);
  for (let end = GUARD_DAYS - 1; end < done.length; end++) {
    const win = done.slice(end - GUARD_DAYS + 1, end + 1);
    if (win.every((d) => d.overMin === 0) && win.some((d) => d.playMin > 0)) return done[end].key;
  }
  return false;
}

export const BADGES: readonly Def[] = [
  { id: 'first-focus', icon: '🌱', name: 'はじめの一歩', hint: `1日に${GOOD_FOCUS_MIN}分集中する`, test: (d) => d.find((x) => x.focusMin >= GOOD_FOCUS_MIN)?.key ?? false },
  { id: 'hatched', icon: '🐣', name: 'たまごがかえった', hint: 'XP を 30 ためる', test: (d, s) => stageDay(d, s, 1, 30) },
  { id: 'goal-1', icon: '🎯', name: 'はじめての目標達成', hint: '1日の目標を達成する', test: (d) => firstTotal(d, (x) => (x.goalMet ? 1 : 0), 1) },
  { id: 'goal-10', icon: '🏅', name: '目標達成 10日', hint: '目標を達成した日が 10日', test: (d) => firstTotal(d, (x) => (x.goalMet ? 1 : 0), 10) },
  { id: 'goal-50', icon: '🏆', name: '目標達成 50日', hint: '目標を達成した日が 50日', test: (d) => firstTotal(d, (x) => (x.goalMet ? 1 : 0), 50) },
  { id: 'streak-3', icon: '🔥', name: '3日連続', hint: '目標を 3日続けて達成する', test: (d) => firstStreak(d, 3) },
  { id: 'streak-7', icon: '💪', name: '7日連続', hint: '目標を 7日続けて達成する', test: (d) => firstStreak(d, 7) },
  { id: 'focus-10h', icon: '⏳', name: '集中 10時間', hint: '集中した時間の合計が 10時間', test: (d) => firstTotal(d, (x) => x.focusMin, 600) },
  { id: 'focus-100h', icon: '💎', name: '集中 100時間', hint: '集中した時間の合計が 100時間', test: (d) => firstTotal(d, (x) => x.focusMin, 6000) },
  { id: 'guard-week', icon: '🛡️', name: 'ゲームを守った1週間', hint: `ゲームを上限内におさえて ${GUARD_DAYS}日すごす(ゲームをした日を含む)`, test: (d, _s, t) => guardedWeek(d, t) },
  { id: 'legend', icon: '👑', name: 'でんせつ', hint: '最後の段階まで育てる', test: (d, s) => stageDay(d, s, MAX_STAGE, 6000) },
];

export function badgesFor(state: PetState): Badge[] {
  const todayKey = state.today.key;
  return BADGES.map((b) => {
    const r = b.test(state.ledger, state, todayKey);
    return { id: b.id, icon: b.icon, name: b.name, hint: b.hint, on: typeof r === 'string' ? r : undefined, earned: r !== false };
  });
}
