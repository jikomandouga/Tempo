import type { RRule } from '../lib/recurrence';

export type ID = string;
export type EpochMs = number;
export type Energy = 'high' | 'mid' | 'low';
export type Importance = 1 | 2 | 3;

export interface Task {
  id: ID;
  title: string;
  notes?: string;
  tags: string[];
  importance: Importance;
  energy: Energy;
  estimateMin: number;
  minChunkMin: number;
  deadline?: EpochMs;
  status: 'inbox' | 'planned' | 'done' | 'dropped';
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface Block {
  id: ID;
  taskId?: ID;
  title: string;
  start: EpochMs;
  end: EpochMs;
  tz: string;
  kind: 'hard' | 'flex';
  source: 'user' | 'auto' | 'ics';
  /** Set on an occurrence of a recurring series. */
  recurrenceId?: ID;
  /** The occurrence's local date ('YYYY-MM-DD'); unique per series. */
  occ?: string;
  /** UID of the calendar event this came from (re-importing updates instead of duplicating). */
  icsUid?: string;
}

/** A recurring series. Occurrences are materialized as Blocks (recurrenceId + occ). */
export interface Recurrence {
  id: ID;
  rule: RRule;
  /** Local date of the first occurrence, 'YYYY-MM-DD'. */
  dtstart: string;
  /** Wall-clock start 'HH:mm' (stays the same across DST). */
  startLocal: string;
  durationMin: number;
  tz: string;
  /** Dates whose occurrence was deleted. */
  exdates: string[];
  /** No taskId: a task has one status, so occurrences must not share it. */
  template: { title: string; kind: Block['kind'] };
  createdAt: EpochMs;
  icsUid?: string;
}

export type TimerType = 'countdown' | 'stopwatch' | 'pomodoro' | 'interval';

/** Recipe for creating a timer — what a saved timer stores. */
export type TimerSpec =
  | { type: 'countdown'; label: string; minutes: number }
  | { type: 'stopwatch'; label: string }
  | { type: 'pomodoro'; label: string }
  | { type: 'interval'; label: string; workSec: number; restSec: number; rounds: number };

/** A saved timer. One item = single timer; several items = a set started together. */
export interface TimerPreset {
  id: ID;
  name: string;
  items: TimerSpec[];
  order: number;
  createdAt: EpochMs;
  lastUsedAt?: EpochMs;
}

export interface TimerStep {
  label: string;
  durationMs: number;
  kind: 'work' | 'break';
}

/**
 * Timer state model (DESIGN.md 5.2):
 *  running → endAt (epoch ms) is the source of truth; resumedAt marks when the current run began
 *  paused  → remainingMs is kept; elapsedMs holds active time accumulated in the current step
 *  done    → finished or stopped; firedAt is set when the end alarm rang
 * Stopwatches have no steps/endAt and use only elapsedMs + resumedAt.
 */
export interface Timer {
  id: ID;
  type: TimerType;
  label: string;
  taskId?: ID;
  blockId?: ID;
  state: 'running' | 'paused' | 'done';
  createdAt: EpochMs;
  steps: TimerStep[];
  stepIndex: number;
  autoAdvance: boolean;
  stepStartedAt?: EpochMs;
  endAt?: EpochMs;
  remainingMs?: number;
  resumedAt?: EpochMs;
  elapsedMs: number;
  laps: number[];
  firedAt?: EpochMs;
  /** Idle spans the user chose to exclude; applied to steps as they are logged. */
  idleSpans?: [EpochMs, EpochMs][];
  /** Set when the user stopped (reset) it; a timer that ran to the end leaves this unset. */
  reset?: boolean;
  /** The recipe this timer was made from (lets a running timer be saved). */
  spec?: TimerSpec;
  /** 'play': game time (DESIGN.md 3.6). Logged to `plays`, never as focus. */
  purpose?: 'play';
}

/** Game time (DESIGN.md 3.6). Kept apart from TimerSession so it never counts as focus. */
export interface PlaySession {
  id: ID;
  timerId?: ID;
  start: EpochMs;
  end: EpochMs;
  activeMs: number;
  /** 'auto': a PC game Tempo Watch noticed (id = 'auto-' + its session id). */
  source: 'timer' | 'manual' | 'auto';
  /** The game's name (auto records). */
  label?: string;
}

export interface TimerSession {
  id: ID;
  timerId: ID;
  taskId?: ID;
  label: string;
  tags: string[];
  start: EpochMs;
  end: EpochMs;
  activeMs: number;
  idleMs: number;
  estimateMin?: number;
}

export type PenaltyLevel = 'gentle' | 'normal' | 'strict';

/** How the pet looks (DESIGN.md 3.6): the round creature or an anime-style girl. Same rules. */
export type PetKind = 'tama' | 'girl';
/** Outfits/colors unlocked as the pet grows (P5). */
export type PetSkin = 'default' | 'sakura' | 'mint' | 'yozora' | 'kin';

/** The pet that grows with focus (DESIGN.md 3.6). */
export interface PetSettings {
  enabled: boolean;
  kind: PetKind;
  /** Empty until the user names it (shown as the default name). */
  name: string;
  /** Local date 'YYYY-MM-DD' the pet was born; XP counts from this day. Set once. */
  born?: string;
  /** Daily focus goal (minutes). */
  goalMin: number;
  /** Daily game time allowed before the penalty (minutes). */
  budgetMin: number;
  /** Focus earns extra game time (+10 min per 60 min of focus, up to +60). */
  earn: boolean;
  penalty: PenaltyLevel;
  /** Highest stage already announced; the stage never drops below it. */
  seenStage: number;
  /** Record PC games automatically through Tempo Watch (DESIGN.md 3.6). */
  detect: boolean;
  /** Chosen look (falls back to 'default' while locked). */
  skin: PetSkin;
  /** Badges already announced (each is celebrated once). */
  seenBadges: string[];
}

/** A real-life reward the user set for themselves, bought with coins (P5). */
export interface Reward {
  id: ID;
  name: string;
  /** Coins, 1..9999. */
  cost: number;
  order: number;
}

/** A reward taken: coins spent. The name and cost are copied (the reward may change later). */
export interface Redemption {
  id: ID;
  rewardId: ID;
  name: string;
  cost: number;
  at: EpochMs;
}

export interface PomodoroConfig {
  workMin: number;
  shortMin: number;
  longMin: number;
  setsBeforeLong: number;
  autoAdvance: boolean;
}

export interface Settings {
  id: 'app';
  theme: 'system' | 'light' | 'dark';
  density: 'normal' | 'compact';
  reducedMotion: 'system' | 'on' | 'off';
  pomodoro: PomodoroConfig;
  volume: number;
  dayStartHour: number;
  /** Where auto-scheduling may place work. */
  workHours: { fromMin: number; toMin: number; days: number[] };
  /** Energy level by time of day (used to match tasks to slots). */
  energyProfile: { fromMin: number; toMin: number; level: Energy }[];
  /** Use learned estimate factors when auto-scheduling. */
  autoCorrect: boolean;
  /** When the last JSON backup was downloaded (for the reminder). */
  lastBackupAt?: EpochMs;
  /** Calm reminders (DESIGN.md 3.5). */
  reminders: { timer5: boolean; blockSoon: boolean; hardStart: boolean };
  /** Reminders stay silent in this range (may wrap past midnight). Off when undefined. */
  quietHours?: { fromMin: number; toMin: number };
  /** Ask to exclude idle time after this many minutes without input (0 = off). */
  idleMin: number;
  pet: PetSettings;
}
