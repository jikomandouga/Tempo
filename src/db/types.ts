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
  /** The recipe this timer was made from (lets a running timer be saved). */
  spec?: TimerSpec;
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
}
