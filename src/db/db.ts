import Dexie, { type EntityTable } from 'dexie';
import type { Block, Settings, Task, Timer, TimerSession } from './types';

export class TempoDB extends Dexie {
  tasks!: EntityTable<Task, 'id'>;
  blocks!: EntityTable<Block, 'id'>;
  timers!: EntityTable<Timer, 'id'>;
  sessions!: EntityTable<TimerSession, 'id'>;
  settings!: EntityTable<Settings, 'id'>;

  constructor() {
    super('tempo');
    // Schema v1. Bump the version and add an upgrade() for every schema change.
    this.version(1).stores({
      tasks: 'id, status, updatedAt',
      blocks: 'id, start, taskId',
      timers: 'id, state, createdAt',
      sessions: 'id, start, taskId, timerId',
      settings: 'id',
    });
  }
}

export const db = new TempoDB();
