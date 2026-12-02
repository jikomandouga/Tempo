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
