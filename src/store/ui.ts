import { create } from 'zustand';
import { dayStart } from '../lib/time';

export type View = 'today' | 'week' | 'focus' | 'insights';

interface UIState {
  view: View;
  day: number;
  inboxOpen: boolean;
  paletteOpen: boolean;
  settingsOpen: boolean;
  shutdownOpen: boolean;
  petOpen: boolean;
  selectedBlockId?: string;
  editingBlockId?: string;
  focusTimerId?: string;
  setView: (v: View) => void;
  setDay: (d: number) => void;
  toggleInbox: () => void;
  setPalette: (open: boolean) => void;
  setSettings: (open: boolean) => void;
  setShutdown: (open: boolean) => void;
  setPetOpen: (open: boolean) => void;
  selectBlock: (id?: string) => void;
  editBlock: (id?: string) => void;
  setFocusTimer: (id?: string) => void;
  /** Show a block in Today (switching day/view), optionally starting its title edit. */
  openBlock: (id: string, start: number, edit?: boolean) => void;
}

const readInbox = () => {
  try {
    return localStorage.getItem('tempo.inboxOpen') !== '0';
  } catch {
    return true;
  }
};

const readBigTimer = () => {
  try {
    return localStorage.getItem('tempo.bigTimer') ?? undefined;
  } catch {
    return undefined;
  }
};

export const useUI = create<UIState>((set) => ({
  view: 'today',
  day: dayStart(Date.now()),
  inboxOpen: readInbox(),
  paletteOpen: false,
  settingsOpen: false,
  shutdownOpen: false,
  petOpen: false,
  focusTimerId: readBigTimer(),
  setView: (view) => set({ view }),
  setDay: (d) => set({ day: dayStart(d), selectedBlockId: undefined, editingBlockId: undefined }),
  toggleInbox: () =>
    set((s) => {
      try {
        localStorage.setItem('tempo.inboxOpen', s.inboxOpen ? '0' : '1');
      } catch {
        /* per-viewer convenience only */
      }
      return { inboxOpen: !s.inboxOpen };
    }),
  setPalette: (paletteOpen) => set({ paletteOpen }),
  setSettings: (settingsOpen) => set({ settingsOpen }),
  setShutdown: (shutdownOpen) => set({ shutdownOpen }),
  setPetOpen: (petOpen) => set({ petOpen }),
  selectBlock: (selectedBlockId) => set({ selectedBlockId }),
  // Starting an edit selects the block; ending one (undefined) leaves the selection alone,
  // so a blur caused by clicking another block doesn't override that new selection.
  editBlock: (editingBlockId) => set(editingBlockId ? { editingBlockId, selectedBlockId: editingBlockId } : { editingBlockId: undefined }),
  // Remembered per viewer so the timer shown large survives a reload.
  setFocusTimer: (focusTimerId) => {
    try {
      if (focusTimerId) localStorage.setItem('tempo.bigTimer', focusTimerId);
      else localStorage.removeItem('tempo.bigTimer');
    } catch {
      /* per-viewer convenience only */
    }
    set({ focusTimerId });
  },
  openBlock: (id, start, edit = false) => set({ view: 'today', day: dayStart(start), selectedBlockId: id, editingBlockId: edit ? id : undefined }),
}));
