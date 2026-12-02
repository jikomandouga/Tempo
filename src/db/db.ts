import Dexie, { type EntityTable } from 'dexie';
import type { Block, Recurrence, Settings, Task, Timer, TimerPreset, TimerSession } from './types';

export class TempoDB extends Dexie {
  tasks!: EntityTable<Task, 'id'>;
  blocks!: EntityTable<Block, 'id'>;
  timers!: EntityTable<Timer, 'id'>;
  sessions!: EntityTable<TimerSession, 'id'>;
  settings!: EntityTable<Settings, 'id'>;
  presets!: EntityTable<TimerPreset, 'id'>;
  recurrences!: EntityTable<Recurrence, 'id'>;

  constructor() {
    super('tempo');
    // Bump the version for every schema change (add an upgrade() when data must be transformed).
    this.version(1).stores({
      tasks: 'id, status, updatedAt',
      blocks: 'id, start, taskId',
      timers: 'id, state, createdAt',
      sessions: 'id, start, taskId, timerId',
      settings: 'id',
    });
    // v2: saved timers / timer sets.
    this.version(2).stores({ presets: 'id, order' });
    // v3: recurring series; occurrences are blocks keyed by [recurrenceId+occ].
    this.version(3).stores({
      blocks: 'id, start, taskId, recurrenceId, [recurrenceId+occ]',
      recurrences: 'id',
    });
    // v4: calendar (ICS) imports are matched by UID.
    this.version(4).stores({
      blocks: 'id, start, taskId, recurrenceId, [recurrenceId+occ], icsUid',
      recurrences: 'id, icsUid',
    });
  }
}

export const db = new TempoDB();
