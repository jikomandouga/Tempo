import { describe, expect, it } from 'vitest';
import type { PetSettings, Timer } from '../../db/types';
import { MIN } from '../../lib/time';
import { countdown, pause, pomodoro, stopwatch } from '../timer/engine';
import { allowanceMin, bornKey, coinsFor, computePet, liveFocusIn, MAX_DAYS, petName, shownSkin, skinUnlocked, tally, type Usage } from './pet';
import { badgesFor } from './badges';
import { shiftKey } from '../../lib/recurrence';

// 2026-11-30 is a Monday; "now" is Wednesday 2026-12-02 15:00 local time.
const NOW = new Date(2026, 11, 2, 15).getTime();
const WORK = [1, 2, 3, 4, 5];
const base: PetSettings = { enabled: true, kind: 'tama', name: '', born: '2026-11-30', goalMin: 120, budgetMin: 60, earn: true, penalty: 'normal', seenStage: 0, detect: false, skin: 'default', seenBadges: [] };
const pet = (p: Partial<PetSettings> = {}): PetSettings => ({ ...base, ...p });
/** Usage per day key: [focus minutes, game minutes]. */
const U = (days: Record<string, [number, number]>) =>
  new Map<string, Usage>(Object.entries(days).map(([k, [f, p]]) => [k, { focusMs: f * MIN, playMs: p * MIN }]));

describe('XP and bonuses', () => {
  it('counts focus minutes, the goal bonus and a growing streak bonus; today cannot break the streak', () => {
    const s = computePet(pet(), WORK, U({ '2026-11-30': [130, 0], '2026-12-01': [125, 0], '2026-12-02': [10, 0] }), NOW);
    expect(s.week.map((d) => d.delta)).toEqual([130 + 30 + 10, 125 + 30 + 20, 10]);
    expect(s.xp).toBe(355);
    expect(s.streak).toBe(2);
    expect(s.stage).toBe(2); // こども (300+)
    expect(s.next).toBe(1200);
    expect(s.mood).toBe('normal');
  });

  it('caps the streak bonus at +50', () => {
    const days: Record<string, [number, number]> = {};
    for (let d = 24; d <= 30; d++) days[`2026-11-${d}`] = [120, 0];
    const s = computePet(pet({ born: '2026-11-24' }), [0, 1, 2, 3, 4, 5, 6], U(days), new Date(2026, 10, 30, 20).getTime());
    expect(s.week.map((d) => d.streakXp)).toEqual([10, 20, 30, 40, 50, 50, 50]);
    expect(s.streak).toBe(7);
  });

  it('a missed working day breaks the streak; a quiet weekend does not, a weekend goal still counts', () => {
    // Fri goal, Sat nothing, Sun goal, Mon goal, Tue missed, Wed (today) goal.
    const s = computePet(
      pet({ born: '2026-11-27' }),
      WORK,
      U({ '2026-11-27': [120, 0], '2026-11-29': [120, 0], '2026-11-30': [120, 0], '2026-12-02': [120, 0] }),
      NOW,
    );
    expect(s.week.map((d) => d.streak)).toEqual([1, 1, 2, 3, 0, 1]);
    expect(s.week.map((d) => d.streakXp)).toEqual([10, 0, 20, 30, 0, 10]);
  });

  it('ignores records from before the pet was born (or before today when it has no birthday)', () => {
    const usage = U({ '2026-11-20': [500, 0], '2026-12-02': [40, 0] });
    expect(computePet(pet(), WORK, usage, NOW).xp).toBe(40);
    expect(computePet(pet({ born: undefined }), WORK, usage, NOW).week).toHaveLength(1);
    expect(computePet(pet({ born: '2027-01-01' }), WORK, usage, NOW).xp).toBe(40);
  });

  it('replays at most ten years', () => {
    expect(bornKey({ born: '1999-01-01' }, NOW)).toBe(shiftKey('2026-12-02', -MAX_DAYS));
    expect(computePet(pet({ born: '1999-01-01' }), WORK, U({}), NOW).week).toHaveLength(7);
  });
});

describe('game time', () => {
  it('earns +10 min per full hour of focus, at most +60, only when enabled', () => {
    expect(allowanceMin(pet(), 59)).toBe(60);
    expect(allowanceMin(pet(), 130)).toBe(80);
    expect(allowanceMin(pet(), 900)).toBe(120);
    expect(allowanceMin(pet({ earn: false }), 900)).toBe(60);
  });

  it.each([
    ['gentle', 140],
    ['normal', 120],
    ['strict', 80],
  ] as const)('overtime costs XP (%s) and resets the streak', (penalty, xp) => {
    // Tue: goal (160 XP, streak 1). Wed: 80 min of games and no focus, 20 min over.
    const usage = U({ '2026-12-01': [120, 0], '2026-12-02': [0, 80] });
    const s = computePet(pet({ born: '2026-12-01', penalty }), WORK, usage, NOW);
    expect(s.today.overMin).toBe(20);
    expect(s.xp).toBe(xp);
    expect(s.streak).toBe(0);
  });

  it('never takes XP below 0', () => {
    const s = computePet(pet({ born: '2026-12-02' }), WORK, U({ '2026-12-02': [0, 300] }), NOW);
    expect(s.xp).toBe(0);
    expect(s.today.delta).toBe(0);
    expect(s.today.penaltyXp).toBe(480);
  });

  it('overtime on a goal day keeps the goal bonus but no streak bonus', () => {
    const s = computePet(pet({ born: '2026-12-02' }), WORK, U({ '2026-12-02': [120, 90] }), NOW);
    // Allowance 60 + 20 earned = 80; 10 over.
    expect(s.today).toMatchObject({ allowanceMin: 80, overMin: 10, goalXp: 30, streakXp: 0, penaltyXp: 20, delta: 130 });
  });
});

describe('stages', () => {
  it('never shrinks below the announced stage, and says how far it is from recovering', () => {
    const s = computePet(pet({ born: '2026-12-02', seenStage: 2 }), WORK, U({ '2026-12-02': [100, 0] }), NOW);
    expect(s.stage).toBe(2);
    expect(s.reached).toBe(1);
    expect(s.stalled).toBe(200);
    expect(s.progress).toBe(0);
  });

  it('reports a stage reached above the announced one', () => {
    const s = computePet(pet({ born: '2026-12-02', seenStage: 0 }), WORK, U({ '2026-12-02': [45, 0] }), NOW);
    expect(s.reached).toBe(1);
    expect(s.stage).toBe(1);
    expect(s.stalled).toBe(0);
    expect(s.progress).toBeCloseTo((45 - 30) / (300 - 30));
  });

  it('a penalty after growth stalls the pet but keeps its peak', () => {
    const s = computePet(pet({ born: '2026-12-01' }), WORK, U({ '2026-12-01': [320, 0], '2026-12-02': [0, 150] }), NOW);
    expect(s.peak).toBe(320 + 30 + 10);
    expect(s.stage).toBe(2);
    expect(s.xp).toBe(360 - 90 * 2);
    expect(s.stalled).toBe(300 - 180);
  });
});

describe('mood', () => {
  const mood = (days: Record<string, [number, number]>, p: Partial<PetSettings> = {}) => computePet(pet(p), WORK, U(days), NOW).mood;

  it('is sick when today goes over by the allowance or more, or on 2 of the last 3 days', () => {
    expect(mood({ '2026-12-02': [0, 120] })).toBe('sick');
    expect(mood({ '2026-11-30': [0, 65], '2026-12-01': [0, 65], '2026-12-02': [130, 0] })).toBe('sick');
  });

  it('is sad after any overtime today, or after two working days without focus', () => {
    expect(mood({ '2026-12-02': [130, 90] })).toBe('sad');
    expect(mood({ '2026-11-30': [0, 0], '2026-12-01': [0, 0], '2026-12-02': [0, 0] })).toBe('sad');
    // Only one working day since birth before today: too early to be sad.
    expect(mood({ '2026-12-02': [0, 0] }, { born: '2026-12-01' })).toBe('normal');
  });

  it('is happy at the goal, good after 25 minutes, otherwise normal', () => {
    expect(mood({ '2026-12-01': [30, 0], '2026-12-02': [120, 0] })).toBe('happy');
    expect(mood({ '2026-12-01': [30, 0], '2026-12-02': [25, 0] })).toBe('good');
    expect(mood({ '2026-12-01': [30, 0], '2026-12-02': [24, 0] })).toBe('normal');
  });

  it('with no allowance, 15 minutes of games make it sick', () => {
    const p = { budgetMin: 0, earn: false, born: '2026-12-02' };
    expect(mood({ '2026-12-02': [0, 14] }, p)).toBe('sad');
    expect(mood({ '2026-12-02': [0, 15] }, p)).toBe('sick');
  });
});

describe('names', () => {
  it('the default name follows the look; a given name is kept', () => {
    expect(petName({ name: '', kind: 'tama' })).toBe('ちくたま');
    expect(petName({ name: '', kind: 'girl' })).toBe('こよみ');
    expect(petName({ name: 'モチ', kind: 'girl' })).toBe('モチ');
  });
});

describe('tally', () => {
  it('sums net focus and game time per day, including what is being timed now', () => {
    const at = (h: number) => new Date(2026, 11, 2, h).getTime();
    const work = countdown('作業', 50 * MIN, at(14)); // ended at 14:50 but not processed yet: counts 50
    const paused = pause(stopwatch('記録', at(13)), at(13) + 20 * MIN);
    const game: Timer = { ...countdown('ゲーム', 30 * MIN, NOW - 10 * MIN), purpose: 'play' };
    const onBreak = { ...pomodoro('ポモ', { workMin: 25, shortMin: 5, longMin: 15, setsBeforeLong: 4, autoAdvance: true }, NOW - MIN), stepIndex: 1 };
    const done: Timer = { ...stopwatch('済', at(9)), state: 'done', elapsedMs: 60 * MIN, resumedAt: undefined };
    const m = tally(
      [
        { start: at(9), activeMs: 30 * MIN, idleMs: 10 * MIN },
        { start: at(11), activeMs: 25 * MIN },
        { start: new Date(2026, 11, 1, 23).getTime(), activeMs: 40 * MIN },
      ],
      [{ start: at(10), activeMs: 15 * MIN }],
      [work, paused, game, onBreak, done],
      NOW,
    );
    expect(m.get('2026-12-01')).toEqual({ focusMs: 40 * MIN, playMs: 0 });
    const today = m.get('2026-12-02')!;
    // 20 + 25 logged, 50 running, 20 paused; the break and the finished timer add nothing.
    expect(today.focusMs).toBe((20 + 25 + 50 + 20) * MIN);
    expect(today.playMs).toBe((15 + 10) * MIN);
  });

  it('liveFocusIn: work being timed now, on the clock minute, only when it started in the range', () => {
    const d0 = new Date(2026, 11, 2).getTime();
    const d1 = new Date(2026, 11, 3).getTime();
    const work = countdown('作業', 50 * MIN, NOW - 10.5 * MIN);
    const game: Timer = { ...countdown('ゲーム', 30 * MIN, NOW - 10 * MIN), purpose: 'play' };
    const sinceYesterday = stopwatch('夜から', new Date(2026, 11, 1, 23).getTime());
    // 15:00:40 counts as 15:00, like the pet: 10.5 minutes of work; game time and yesterday's step add nothing.
    expect(liveFocusIn([work, game, sinceYesterday], NOW + 40_000, d0, d1)).toBe(10.5 * MIN);
    expect(liveFocusIn([sinceYesterday], NOW, new Date(2026, 11, 1).getTime(), d0)).toBe(16 * 60 * MIN);
  });

  it('subtracts idle time already excluded from a running step', () => {
    const t: Timer = { ...stopwatch('作業', NOW - 30 * MIN), idleSpans: [[NOW - 20 * MIN, NOW - 10 * MIN]] };
    expect(tally([], [], [t], NOW).get('2026-12-02')?.focusMs).toBe(20 * MIN);
  });
});

describe('coins, skins and badges (P5)', () => {
  it('coins: 1 per 10 min of focus, +5 for the goal, none on an overtime day', () => {
    expect(coinsFor(125, true, 0)).toBe(17);
    expect(coinsFor(9, false, 0)).toBe(0);
    expect(coinsFor(200, true, 1)).toBe(0);
    const s = computePet(pet(), WORK, U({ '2026-11-30': [130, 0], '2026-12-01': [60, 200], '2026-12-02': [35, 0] }), NOW);
    expect(s.ledger.map((d) => d.coins)).toEqual([18, 0, 3]);
    expect(s.coins).toBe(21);
  });

  it('skins unlock with the shown stage (never relock) and fall back to the default while locked', () => {
    expect(skinUnlocked('default', 0)).toBe(true);
    expect(skinUnlocked('sakura', 1)).toBe(false);
    expect(skinUnlocked('sakura', 2)).toBe(true);
    expect(skinUnlocked('kin', 5)).toBe(true);
    expect(shownSkin('mint', 2)).toBe('default');
    expect(shownSkin('mint', 3)).toBe('mint');
    // A penalty lowers XP, but the announced stage (seenStage) keeps the skin.
    const s = computePet(pet({ seenStage: 3 }), WORK, U({ '2026-11-30': [0, 300] }), NOW);
    expect(s.stage).toBe(3);
    expect(skinUnlocked('mint', s.stage)).toBe(true);
  });

  it('badges: earned on the first day they are met, locked ones keep their hint', () => {
    const s = computePet(pet(), WORK, U({ '2026-11-30': [130, 0], '2026-12-01': [125, 0], '2026-12-02': [125, 0] }), NOW);
    const b = Object.fromEntries(badgesFor(s).map((x) => [x.id, x]));
    expect(b['first-focus'].on).toBe('2026-11-30');
    expect(b['hatched'].on).toBe('2026-11-30');
    expect(b['goal-1'].on).toBe('2026-11-30');
    expect(b['streak-3'].on).toBe('2026-12-02');
    expect(b['goal-10'].earned).toBe(false);
    expect(b['goal-10'].hint).toMatch(/10日/);
    expect(b['legend'].earned).toBe(false);
  });

  it('a stage badge held from before counts without a day', () => {
    const s = computePet(pet({ seenStage: 5 }), WORK, U({}), NOW);
    const legend = badgesFor(s).find((x) => x.id === 'legend')!;
    expect(legend.earned).toBe(true);
    expect(legend.on).toBeUndefined();
  });

  it('guard week: 7 finished days without overtime and with some play; today never counts', () => {
    const at = new Date(2026, 11, 10, 12).getTime();
    const days: Record<string, [number, number]> = {};
    for (let d = 1; d <= 9; d++) days[`2026-12-0${d}`] = [0, d === 4 ? 30 : 0];
    const guard = (u: Record<string, [number, number]>, born = '2026-12-01') =>
      badgesFor(computePet(pet({ born }), WORK, U(u), at)).find((x) => x.id === 'guard-week')!;
    expect(guard(days).on).toBe('2026-12-07');
    // No game at all: nothing was guarded.
    expect(guard({}).earned).toBe(false);
    // Overtime on day 5 breaks every window that holds it; 6..9 + today is not 7 finished days.
    expect(guard({ ...days, '2026-12-05': [0, 200] }).earned).toBe(false);
    // Only 6 finished days since birth (today is the 7th): not yet.
    expect(guard(days, '2026-12-04').earned).toBe(false);
  });
});
